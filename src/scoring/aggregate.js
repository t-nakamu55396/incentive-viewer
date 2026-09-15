'use strict';

const { parseNumber, parsePercent } = require('../data/csvLoader');
const { REVENUE_CAP, qualityTier, scaleTier } = require('./rules');

/**
 * スコア集計エンジン (M3)
 *
 * 合計 = 品質(Avr) + 生産性(Ave) + 収益力(Add) + 上長加点
 *   - 品質(Avr) … 対象工番の品質Ptの平均
 *   - 生産性(Ave)… 対象工番の生産性(%)の平均（非数値は除外）
 *   - 収益力(Add)… 対象工番の規模Ptの合計（上限 REVENUE_CAP=70）
 *   - 上長加点 … 0固定
 * ポイントの集計対象は 対象FLG が 1 で始まる工番のみ。
 *
 * 対象FLG が 1 で始まる工番を1件も持たない社員（＝すべての工番が対象FLG=0）は
 * 「インセンティブ対象外（不備）」社員として、品質・生産性・収益力をすべて0ptとし、
 * 集計.csv 由来の「不備理由」を付与してランキングに行として表示する（生産性は計算対象外）。
 */

// 抽出データCSVの正規化済みカラム名
const COL = {
  dept: '部署コード',
  empId: '社員番号',
  empName: '社員名',
  position: 'スキルポジション',
  project: '工番名', // 対象案件名
  workNo: '工番',
  targetFlg: '対象FLG',
  progress: '対工期（入力）',
  productivity: '生産性(%)',
  calcHours: '算出対象時間',
  totalHours: '総労働時間',
  revenueHours: '収益対応時間',
  revenue: '収益金額',
};

/**
 * 上長加点を取得する関数（マージポイント）。
 *
 * 現状: 常に 0 を返す（集計時には上長加点が適用されない）
 *
 * 将来実装予定:
 * - user_overrides.json から社員ごとの上長加点（johoKaten, -30～+30）を読み込む
 * - 例: function getManagerBonus(empId) {
 *   return overrides.employees[empId]?.johoKaten ?? 0;
 * }
 *
 * 注意:
 * - v2.15.0 以降は buildRanking() 実行後、applyUserOverrides() で上長加点が上書きされるため、
 *   この関数の戻り値は集計時には使用されない
 * - 上長加点の最終値は applyUserOverrides() 内で user_overrides.json から直接適用される
 *   （行: rankingService.js の line 73-75）
 * - この関数は将来的な拡張や互換性維持のために保持
 */
function getManagerBonus(/* empId */) {
  return 0;
}

/**
 * 賞判定の既定区分（基準pt.csv に賞判定セクションが無い旧レイアウト用のフォールバック）。
 * 通常は基準pt.csv の「賞判定」マスター（masters.awards）を参照する。
 */
const DEFAULT_AWARD_TIERS = [
  { maxRank: 1, 賞: 'トップ賞', 賞キー: 'top' },
  { maxRank: 20, 賞: '金賞', 賞キー: 'gold' },
  { maxRank: 50, 賞: '銀賞', 賞キー: 'silver' },
  { maxRank: 100, 賞: '銅賞', 賞キー: 'bronze' },
  { maxRank: 150, 賞: '期待賞', 賞キー: 'expect' },
  { maxRank: Infinity, 賞: '支給無し', 賞キー: 'none' },
];

/**
 * 最終順位（ソート後）に応じた賞名を、賞判定マスターを参照して判定する。
 * マスターは順位上限の昇順で、rank <= 上限 で最初に一致した区分を採用する。
 * @param {number} rank
 * @param {Array<{maxRank:number, 賞:string, 賞キー:string}>} [awardMaster] 基準pt.csv 由来の賞判定マスター
 * @returns {{賞: string, 賞キー: string}}
 */
function awardForRank(rank, awardMaster) {
  const tiers = Array.isArray(awardMaster) && awardMaster.length ? awardMaster : DEFAULT_AWARD_TIERS;
  for (const t of tiers) {
    if (rank <= t.maxRank) return { 賞: t.賞, 賞キー: t.賞キー };
  }
  const last = tiers[tiers.length - 1];
  return last ? { 賞: last.賞, 賞キー: last.賞キー } : { 賞: '支給無し', 賞キー: 'none' };
}

/** 対象FLGが「1」で始まるなら集計対象。 */
function isEligible(record) {
  return /^1/.test(String(record[COL.targetFlg]).trim());
}

/**
 * 【Phase 1】対象/対象外判定ロジックを一元化
 *
 * 社員・工番の対象判定を統一的に行う判定オブジェクトを生成。
 * 優先順位を明確にして、複雑性を低減。
 *
 * @param {Object} unifiedStore - 統合ストア
 * @returns {Object} 判定ヘルパーメソッド群
 */
function createTargetJudge(unifiedStore) {
  if (!unifiedStore || !unifiedStore.masters || !unifiedStore.overrides) {
    throw new Error('createTargetJudge: unifiedStore structure is invalid');
  }

  const { masters, overrides } = unifiedStore;
  const targetFlags = masters.targetFlags || {};
  const projectOverrides = overrides.projects || {};

  return {
    /**
     * 社員が対象か？
     * 優先度: targetFlags → デフォルト（対象）
     */
    isEmployeeTarget(empNo) {
      if (targetFlags.hasOwnProperty(empNo)) {
        return targetFlags[empNo].isTarget !== false;
      }
      return true; // デフォルト: 対象
    },

    /**
     * 工番が対象か？（社員ごと）
     * 優先度: projectOverrides → CSV基本値
     */
    isWorkTarget(empNo, workNo, csvIsEligible) {
      // Step 1: projectOverrides を最優先
      if (projectOverrides && projectOverrides[empNo]) {
        const empProjects = projectOverrides[empNo];
        if (empProjects.projects && empProjects.projects[workNo]) {
          return empProjects.projects[workNo].isTarget !== false;
        }
      }

      // Step 2: CSV基本値
      return csvIsEligible === '1';
    },

    /**
     * targetFlags と projectOverrides から上長加点を取得
     */
    getManagerBonus(empNo) {
      // 社員レベルの上長加点
      if (targetFlags[empNo] && targetFlags[empNo].johoKaten) {
        return targetFlags[empNo].johoKaten;
      }
      return 0;
    }
  };
}

/** 小数2桁に丸める。 */
function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * 生データ＋マスターから社員別ランキングを生成する。
 *
 * マスタ駆動型の改修（v2.17.0）:
 * - employeeMaster が渡された場合、その target_type から対象/対象外を判定
 * - 従来の excludedIds は後方互換性のため並行サポート
 *
 * Step 2 改修（v3.0.0）:
 * - projectOverrides が渡された場合、工番別の isTarget フラグから対象/対象外を判定
 * - 工番単位での除外が可能（社員ではなく工番ごとに対象/対象外を制御）
 *
 * @param {Array<Object>} records 抽出データのレコード配列
 * @param {{quality:Array, scale:Array, departments:Map}} masters
 * @param {Set<string>} [excludedIds] 集計.csv「対象外者」セクションの社員番号（FLG問わず完全除外）
 * @param {Map<string,Array<{工番:string,工番名:string}>>} [allWorks] 社員番号→全工番リスト（抽出データ(ALL).csv 由来）
 * @param {Map<string,string>} [aiRatings] 社員番号→AI評価テキスト（AI評価.csv 由来。社員名ホバー表示用）
 * @param {Set<string>} [validEmployeeIds] 集計.csv の有効社員番号（このSetに含まれる社員のみ処理対象）
 * @param {Map<string,Map>} [outOfScopeReasons] 工番→対象外理由（抽出データ.csv 由来）
 * @param {Object} [employeeMaster] employee_master.json（{employees: {emp_no: {target_type, out_of_scope_reason, ...}}}）
 * @param {Map<string,Map>} [projectOverrides] 社員番号→{工番→{isTarget, reason}}（user_overrides.json 由来、工番別フラグ）
 * @returns {Array<Object>} 合計降順・順位付きのランキング（「不備理由」フィールド廃止、v5.0.4）
 */
function buildRanking(records, masters, excludedIds = new Set(), allWorks = new Map(), aiRatings = new Map(), validEmployeeIds = new Set(), outOfScopeReasons = new Map(), employeeMaster = null, projectOverrides = null, allWorksWithHours = null) {
  // 【v5.0.3修復】employeeOverrides パラメータ削除 → employee_master.json が真実のソース
  // 【v5.0.4修復】reasons パラメータ削除 → 不備理由廃止、employee_master.json の out_of_scope_reason を使用
  const byEmployee = new Map();

  // 【v5.0.2修復】取得元統一：allWorksWithHours をベースに全工番を処理
  // records を recordsMap に変換（対象FLG・計算値参照用）
  const recordsMap = new Map();
  for (const rec of records) {
    const empId = String(rec[COL.empId]).trim();
    const workNo = String(rec[COL.workNo]).trim();
    if (empId && workNo) {
      const key = `${empId}|${workNo}`;
      recordsMap.set(key, rec);
    }
  }

  // allWorksWithHours が存在する場合：ALL.csv ベースでループ
  if (allWorksWithHours && allWorksWithHours instanceof Map && allWorksWithHours.size > 0) {
    for (const [empId, worksMap] of allWorksWithHours.entries()) {
      if (!empId || !worksMap || !(worksMap instanceof Map)) continue;

      // 【v5.0.3修復】社員対象判定の一元化：employee_master.json のみ参照
      let isExcluded = false;

      // employee_master.json が唯一の真実のソース
      if (employeeMaster && employeeMaster.employees && employeeMaster.employees[empId]) {
        const masterEmp = employeeMaster.employees[empId];
        // target_type === "対象外" の場合のみ除外（その他は対象）
        if (masterEmp.target_type === '対象外') {
          isExcluded = true;
        }
      } else if (excludedIds.has(empId)) {
        // employee_master に未登録の場合のみ excludedIds をチェック（後方互換性）
        isExcluded = true;
      }

      if (isExcluded) continue;

      // 有効社員リスト確認
      if (validEmployeeIds.size > 0 && !validEmployeeIds.has(empId)) continue;

      // 社員枠の作成
      if (!byEmployee.has(empId)) {
        let deptCd = '';
        let empName = '';
        let skillPosition = '';

        if (employeeMaster?.employees?.[empId]) {
          const masterEmp = employeeMaster.employees[empId];
          deptCd = masterEmp.dept_cd || '';
          empName = masterEmp.emp_name || '';
          skillPosition = masterEmp.skill_position || '';
        }

        byEmployee.set(empId, {
          部署CD: deptCd,
          社員番号: empId,
          社員名: empName,
          スキルポジション: skillPosition,
          _qualityPts: [],
          _productivityVals: [],
          _progressVals: [],
          _revenueAmounts: [],
          _hasEligible: false,
          details: [],
        });
      }

      const emp = byEmployee.get(empId);

      // 工番ごとのループ
      for (const [workNo, workInfo] of worksMap.entries()) {
        const workNo_str = String(workNo).trim();
        const rec = recordsMap.get(`${empId}|${workNo_str}`);

        // 対象FLG判定：CSV から取得、なければ ALL由来（デフォルト対象）
        let finalIsTarget = true;
        if (rec) {
          finalIsTarget = isEligible(rec);
        }

        // projectOverrides で上書き
        if (projectOverrides && projectOverrides instanceof Map) {
          const empProjects = projectOverrides.get(empId);
          if (empProjects?.projects?.[workNo_str] !== undefined) {
            finalIsTarget = empProjects.projects[workNo_str].isTarget !== false;
          }
        }

        // 対象外工番：表示用値のみ計算
        if (!finalIsTarget) {
          let projectName = workInfo.工番名 || '';
          let progress = null;
          let qTier = { pt: null, label: '—' };
          let prod = null;
          let amount = null;
          let sTier = { pt: null, label: '—' };
          const hours = parseNumber(workInfo.時間) || null;

          // 対象外理由を取得
          let outOfScopeReason = '';
          if (rec) {
            outOfScopeReason = String(rec['対象外理由'] || '').trim();
          }
          // rec がない場合は outOfScopeReasons マップから検索
          if (!outOfScopeReason && outOfScopeReasons instanceof Map) {
            const empReasons = outOfScopeReasons.get(empId);
            if (empReasons instanceof Map) {
              outOfScopeReason = empReasons.get(workNo_str) || '';
            }
          }

          // rec がある場合（CSV登録）は計算値を取得
          if (rec) {
            projectName = String(rec[COL.project]).trim() || projectName;
            const rawProgress = rec[COL.progress];
            progress = parsePercent(rawProgress);
            if (!Number.isFinite(progress) && String(rawProgress == null ? '' : rawProgress).trim() === '') {
              progress = 0;
            }
            qTier = qualityTier(progress, masters.quality);
            prod = parsePercent(rec[COL.productivity]);
            amount = parseNumber(rec[COL.revenue]);
            sTier = scaleTier(amount, masters.scale);
          }

          // 【v5.0.6新規】projectOverrides から対工期を取得（上書き）
          if (projectOverrides && projectOverrides instanceof Map) {
            const empProjects = projectOverrides.get(workNo_str);
            if (empProjects && empProjects[empId]) {
              const projectData = empProjects[empId];
              if (projectData.progress !== undefined && projectData.progress !== null) {
                progress = parseNumber(projectData.progress);
                // 対工期が変更されたため、品質pt も再計算
                qTier = qualityTier(progress, masters.quality);
              }
            }
          }

          emp.details.push({
            案件名: projectName,
            工番: workNo_str,
            対工期: Number.isFinite(progress) ? progress : null,
            品質pt: qTier.pt,
            品質範囲: qTier.label,
            算出対象時間: hours,
            総労働時間: hours,
            収益対応時間: rec ? parseNumber(rec[COL.revenueHours]) || null : null,
            生産性: Number.isFinite(prod) ? prod : null,
            収益金額: Number.isFinite(amount) ? amount : null,
            規模範囲: sTier.label,
            収益力pt: sTier.pt,
            対象FLG: 0,
            対象外理由: outOfScopeReason,
            isIncludedInScoring: false,
            isFromAllData: !rec,  // rec がない = ALL由来のみ
          });
          continue;
        }

        // 対象工番：ポイント計算
        if (!rec) {
          // ALL由来のみで対象FLG=1 の場合：表示用のみ追加（ポイント計算なし）
          // 【v5.0.5修復】ALL由来工番のデフォルトは「対象外」（対象FLG=0）に設定
          // 詳細編集モーダルで「開発作業外の工番を表示」時に表示される工番は、
          // 初期状態では「対象外」チェック OFF の状態で表示される
          emp.details.push({
            案件名: workInfo.工番名 || '',
            工番: workNo_str,
            対工期: null,
            品質pt: null,
            品質範囲: '—',
            算出対象時間: parseNumber(workInfo.時間) || null,
            総労働時間: parseNumber(workInfo.時間) || null,
            収益対応時間: null,
            生産性: null,
            収益金額: null,
            規模範囲: '—',
            収益力pt: null,
            対象FLG: 0,  // ALL由来のデフォルト：対象外
            対象外理由: '開発作業外の工番',
            isIncludedInScoring: false,
            isFromAllData: true,  // ALL由来のみ
          });
          continue;
        }

        emp._hasEligible = true;

        const rawProgress = rec[COL.progress];
        let progress = parsePercent(rawProgress);
        if (!Number.isFinite(progress) && String(rawProgress == null ? '' : rawProgress).trim() === '') {
          progress = 0;
        }

        // 【v5.0.6新規】projectOverrides から対工期を取得（上書き）
        if (projectOverrides && projectOverrides instanceof Map) {
          const empProjects = projectOverrides.get(workNo_str);
          if (empProjects && empProjects[empId]) {
            const projectData = empProjects[empId];
            if (projectData.progress !== undefined && projectData.progress !== null) {
              progress = parseNumber(projectData.progress);
            }
          }
        }

        const qTier = qualityTier(progress, masters.quality);
        if (Number.isFinite(progress)) {
          emp._qualityPts.push(qTier.pt);
          emp._progressVals.push(progress);
        }

        const prod = parsePercent(rec[COL.productivity]);
        if (Number.isFinite(prod)) {
          emp._productivityVals.push(prod);
        }

        const amount = parseNumber(rec[COL.revenue]);
        if (Number.isFinite(amount)) {
          emp._revenueAmounts.push(amount);
        }

        const calcHours = parseNumber(rec[COL.calcHours]);
        const totalHours = parseNumber(rec[COL.totalHours]);
        const revenueHours = parseNumber(rec[COL.revenueHours]);
        const sTier = scaleTier(amount, masters.scale);

        let projectName = String(rec[COL.project]).trim();
        const worksForEmp = allWorks.get(emp.社員番号);
        if (worksForEmp) {
          const workRecord = worksForEmp.find(w => String(w.工番).trim() === workNo_str);
          if (workRecord) {
            projectName = workRecord.工番名;
          }
        }

        emp.details.push({
          案件名: projectName,
          工番: workNo_str,
          対工期: Number.isFinite(progress) ? progress : null,
          品質pt: qTier.pt,
          品質範囲: qTier.label,
          算出対象時間: Number.isFinite(calcHours) ? calcHours : null,
          総労働時間: Number.isFinite(totalHours) ? totalHours : null,
          収益対応時間: Number.isFinite(revenueHours) ? revenueHours : null,
          生産性: Number.isFinite(prod) ? prod : null,
          収益金額: Number.isFinite(amount) ? amount : null,
          規模範囲: sTier.label,
          収益力pt: sTier.pt,
          対象FLG: 1,
          isIncludedInScoring: true,
          isFromAllData: false,  // CSV登録
        });
      }
    }
  } else {
    // === フォールバック：records ベース（後方互換性） ===
    for (const rec of records) {
    const empId = String(rec[COL.empId]).trim();
    if (!empId) continue;

    // 【v5.0.3修復】対象外判定の一元化：employee_master.json のみ参照
    let isExcluded = false;

    // employee_master.json が唯一の真実のソース
    if (employeeMaster && employeeMaster.employees && employeeMaster.employees[empId]) {
      const masterEmp = employeeMaster.employees[empId];
      // target_type === "対象外" の場合のみ除外（その他は対象）
      if (masterEmp.target_type === '対象外') {
        isExcluded = true;
      }
    } else if (excludedIds.has(empId)) {
      // employee_master に未登録の場合のみ excludedIds をチェック（後方互換性）
      isExcluded = true;
    }

    if (isExcluded) continue;

    // 集計.csv の有効社員番号リストが存在する場合、その中に含まれている社員のみを処理対象とする。
    // （集計.csvに記載されていない社員は、他のCSVにあってもシステム全体から完全除外）
    if (validEmployeeIds.size > 0 && !validEmployeeIds.has(empId)) continue;

    // 社員枠を初回出現時に作成（対象FLG=0 のみの社員も行として残すため、
    // 対象判定の前に枠を確保する）。基本情報はその社員の最初の行から採用。
    // 【改修】マスタ優先・フォールバック対応: employeeMaster から社員属性を参照
    if (!byEmployee.has(empId)) {
      // 社員属性情報の初期値（CSV から取得）
      let deptCd = String(rec[COL.dept]).trim();
      let empName = String(rec[COL.empName]).trim();
      let skillPosition = String(rec[COL.position]).trim();

      // employeeMaster から優先的に取得（存在すれば上書き）
      if (employeeMaster?.employees?.[empId]) {
        const masterEmp = employeeMaster.employees[empId];
        if (masterEmp.dept_cd) deptCd = masterEmp.dept_cd;
        if (masterEmp.emp_name) empName = masterEmp.emp_name;
        if (masterEmp.skill_position) skillPosition = masterEmp.skill_position;
      }

      byEmployee.set(empId, {
        部署CD: deptCd,
        社員番号: empId,
        社員名: empName,
        スキルポジション: skillPosition,
        _qualityPts: [],
        _productivityVals: [],
        _progressVals: [],
        _revenueAmounts: [],  // 対象FLG=1 の収益金額をすべて格納（合計算出用）
        _hasEligible: false, // 対象FLG=1 の工番を1件でも持つか
        details: [],
      });
    }
    const emp = byEmployee.get(empId);

    // 【修復v3.0.7】ルール準拠完全一元化：CSV と projectOverrides の統一的処理
    // 判定ルール：finalIsTarget = (projectOverrides に設定が存在する)
    //                           ? projectOverrides.isTarget
    //                           : CSVの対象FLG === '1'
    // 「後から更新された方を絶対優先」の方針を実装

    const workNo = String(rec[COL.workNo]).trim();

    // ステップ1: 最終対象フラグ（finalIsTarget）を決定
    let finalIsTarget = isEligible(rec); // 基本値：CSV の対象FLG

    // projectOverrides に該当工番の設定が存在する場合 → それを優先
    if (projectOverrides && projectOverrides instanceof Map) {
      const empProjects = projectOverrides.get(empId);
      if (empProjects?.projects?.[workNo] !== undefined) {
        // projectOverrides に明示的な設定がある → それを採用（上書き）
        finalIsTarget = empProjects.projects[workNo].isTarget !== false;
      }
    }

    // ステップ2: finalIsTarget === false（対象外工番）の場合は、計算スキップ＋表示用 details に追加
    if (!finalIsTarget) {
      // 【v4.1.0 修復】対象FLG=0 の工番も details に追加（表示用）
      // ポイント計算は実施しない（現在の仕様を維持）
      let projectName = String(rec[COL.project]).trim();
      const worksForEmp = allWorks.get(emp.社員番号);
      if (worksForEmp) {
        const workRecord = worksForEmp.find(w => String(w.工番).trim() === workNo);
        if (workRecord) {
          projectName = workRecord.工番名;
        }
      }

      // 【修復】対象外理由を取得（v3.4.0で自動設定された「20時間未満のため」等）
      const outOfScopeReason = String(rec['対象外理由'] || '').trim();

      emp.details.push({
        案件名: projectName,
        工番: workNo,
        対工期: null,
        品質pt: null,
        品質範囲: '—',
        算出対象時間: parseNumber(rec[COL.calcHours]) || null,
        総労働時間: parseNumber(rec[COL.totalHours]) || null,
        収益対応時間: parseNumber(rec[COL.revenueHours]) || null,
        生産性: null,
        収益金額: null,
        規模範囲: '—',
        収益力pt: null,
        対象FLG: 0,  // 【v4.1.0】対象FLG=0 を明示
        対象外理由: outOfScopeReason,  // 【修復】v3.4.0の自動設定値を含める
      });
      continue;
    }

    // ステップ3: finalIsTarget === true（対象工番）の場合のみ、以下を実行
    emp._hasEligible = true;

    // 品質Pt（対工期 → マスター換算）
    // 対工期（入力）が未入力（空欄）の場合は 0% とみなす（#DIV/0!等の非数値は従来どおり除外）。
    const rawProgress = rec[COL.progress];
    let progress = parsePercent(rawProgress);
    if (!Number.isFinite(progress) && String(rawProgress == null ? '' : rawProgress).trim() === '') {
      progress = 0;
    }
    const qTier = qualityTier(progress, masters.quality);
    if (Number.isFinite(progress)) {
      emp._qualityPts.push(qTier.pt);
      emp._progressVals.push(progress);
    }

    // 生産性（CSVの値をそのまま平均。非数値は除外）
    const prod = parsePercent(rec[COL.productivity]);
    if (Number.isFinite(prod)) {
      emp._productivityVals.push(prod);
    }

    // 収益力（対象FLG=1 の収益金額をすべて集めて、後で合計してから マスター換算）
    const amount = parseNumber(rec[COL.revenue]);
    if (Number.isFinite(amount)) {
      emp._revenueAmounts.push(amount);
    }

    // ステップ4: 集計対象工番を details に追加
    const calcHours = parseNumber(rec[COL.calcHours]);
    const totalHours = parseNumber(rec[COL.totalHours]);
    const revenueHours = parseNumber(rec[COL.revenueHours]);
    const sTier = scaleTier(amount, masters.scale);  // ツールチップ用に1案件ごとのPtも計算

    // 【改修】工番名の参照：allWorks から検索、なければ CSV の工番名
    let projectName = String(rec[COL.project]).trim();
    const worksForEmp = allWorks.get(emp.社員番号);
    if (worksForEmp) {
      const workRecord = worksForEmp.find(w => String(w.工番).trim() === workNo);
      if (workRecord) {
        projectName = workRecord.工番名;
      }
    }

    emp.details.push({
      案件名: projectName,
      工番: workNo,
      対工期: Number.isFinite(progress) ? progress : null,
      品質pt: qTier.pt,
      品質範囲: qTier.label,
      算出対象時間: Number.isFinite(calcHours) ? calcHours : null,
      総労働時間: Number.isFinite(totalHours) ? totalHours : null,
      収益対応時間: Number.isFinite(revenueHours) ? revenueHours : null,
      生産性: Number.isFinite(prod) ? prod : null,
      収益金額: Number.isFinite(amount) ? amount : null,
      規模範囲: sTier.label,
      収益力pt: sTier.pt,
      対象FLG: 1,  // 【v4.1.0】対象FLG=1 を明示
    });
  }
  }

  const ranking = [];
  for (const emp of byEmployee.values()) {
    // 対象FLG=1 の工番を持たない社員＝インセンティブ対象外（不備）。
    // 品質・生産性・収益力はすべて0ptとし、不備理由を添える。
    const 不備 = !emp._hasEligible;

    const 品質 = 不備 ? 0 : round2(mean(emp._qualityPts));
    // 生産性は不備社員を計算対象から除外（0pt）。
    const 生産性 = 不備 ? 0 : round2(mean(emp._productivityVals));

    // 収益力：対象FLGが1の収益金額を合計してから、その合計でマスタを参照してPtを決定
    // ※基準pt.csvの規模マスタを動的に参照して、社員ごとの合計金額に対応するPtを取得
    let 収益力合計 = 0;
    if (!不備 && emp._revenueAmounts.length > 0) {
      const totalRevenue = emp._revenueAmounts.reduce((sum, amount) => sum + amount, 0);
      const revenueTier = scaleTier(totalRevenue, masters.scale);
      収益力合計 = revenueTier.pt;
    }
    const 収益力 = 不備 ? 0 : round2(Math.min(REVENUE_CAP, 収益力合計));
    const 上長加点 = getManagerBonus(emp.社員番号);
    const 合計 = round2(品質 + 生産性 + 収益力 + 上長加点);

    // 品質の平均対工期と、その値が該当するマスタ範囲（ツールチップ文章用）
    const 平均対工期 = !不備 && emp._progressVals.length ? round2(mean(emp._progressVals)) : null;
    const 品質範囲 = qualityTier(平均対工期 == null ? NaN : 平均対工期, masters.quality).label;

    // 【v5.0.2修復】対象外案件配列は廃止（details に統合）
    // all案件が allWorksWithHours ベースで統一管理されるため、個別の対象外案件配列は不要

    ranking.push({
      部署CD: emp.部署CD,
      部署名: masters.departments.get(emp.部署CD) || '',
      社員番号: emp.社員番号,
      社員名: emp.社員名,
      スキルポジション: emp.スキルポジション,
      品質,
      生産性,
      収益力,
      収益力合計,
      収益上限: REVENUE_CAP,
      上長加点,
      合計,
      平均対工期,
      品質範囲,
      不備,
      aiEvaluation: aiRatings.get(emp.社員番号) || '',
      details: emp.details,
    });
  }

  // 合計降順 → 順位付与（同点は同順位）
  ranking.sort((a, b) => b.合計 - a.合計);
  let prevScore = null;
  let prevRank = 0;
  ranking.forEach((row, i) => {
    if (row.合計 === prevScore) {
      row.順位 = prevRank;
    } else {
      row.順位 = i + 1;
      prevRank = i + 1;
      prevScore = row.合計;
    }
    // 確定した順位に応じて賞名を付与（基準pt.csv の賞判定マスターを参照）
    const award = awardForRank(row.順位, masters.awards);
    row.賞 = award.賞;
    row.賞キー = award.賞キー;
  });

  return ranking;
}

function mean(arr) {
  if (!arr.length) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

/**
 * ランキングデータをCSV形式の行配列に変換する（v2.17.0）
 *
 * 出力項目（最小限の列に絞込）:
 *   順位, 部署CD, 部署名, 社員番号, 社員名, スキルポジション,
 *   品質pt, 生産性pt, 収益力pt, 上長加点, 合計pt, 賞名, 支給対象区分
 *
 * 処理ロジック:
 * - 対象者（不備=false）のみを対象に順位を 1 から採番
 * - 対象外者（不備=true）は末尾に「【開発インセンティブ対象外者】」セクションでまとめて出力
 * - CSV出力用のヘッダー行 + データ行を返す
 *
 * @param {Array<Object>} ranking - buildRanking() の出力（順位付き）
 * @returns {Array<Array<string>>} CSV形式の行配列（ヘッダー+データ）
 */
function rankingToCsv(ranking) {
  if (!ranking || !Array.isArray(ranking)) {
    return [];
  }

  const rows = [];

  // ヘッダー行
  rows.push([
    '順位',
    '部署CD',
    '部署名',
    '社員番号',
    '社員名',
    'スキルポジション',
    '品質pt',
    '生産性pt',
    '収益力pt',
    '上長加点',
    '合計pt',
    '賞名',
    '支給対象区分',
  ]);

  // 対象者のみで順位を採番（1から始まる連番）
  const targetEmployees = ranking.filter(r => !r.不備);
  targetEmployees.forEach((emp, idx) => {
    rows.push([
      String(idx + 1),                                    // 順位（連番）
      emp.部署CD || '',
      emp.部署名 || '',
      emp.社員番号 || '',
      emp.社員名 || '',
      emp.スキルポジション || '',
      String(emp.品質 ?? ''),
      String(emp.生産性 ?? ''),
      String(emp.収益力 ?? ''),
      String(emp.上長加点 ?? ''),
      String(emp.合計 ?? ''),
      emp.賞 || '',
      '対象',  // 支給対象区分
    ]);
  });

  // 対象外者を別セクションで出力
  const excludedEmployees = ranking.filter(r => r.不備);
  if (excludedEmployees.length > 0) {
    rows.push([]);  // 空行（区切り）
    rows.push(['【開発インセンティブ対象外者】']);

    excludedEmployees.forEach((emp) => {
      rows.push([
        '',                                                // 順位（なし）
        emp.部署CD || '',
        emp.部署名 || '',
        emp.社員番号 || '',
        emp.社員名 || '',
        emp.スキルポジション || '',
        String(emp.品質 ?? ''),
        String(emp.生産性 ?? ''),
        String(emp.収益力 ?? ''),
        String(emp.上長加点 ?? ''),
        String(emp.合計 ?? ''),
        emp.賞 || '',
        '対象外',  // 支給対象区分
      ]);
    });
  }

  return rows;
}

/**
 * CSV行配列をテキスト形式に変換する（RFC 4180 準拠）
 * @param {Array<Array<string>>} rows CSV行配列
 * @returns {string} CSV テキスト（改行区切り）
 */
function csvRowsToText(rows) {
  return rows.map((row) => {
    return row.map((cell) => {
      // 空文字列と null/undefined は区別しない
      const str = (cell ?? '').toString();
      // ダブルクォート、改行を含む場合はクォートで囲む
      if (str.includes('"') || str.includes(',') || str.includes('\n')) {
        return '"' + str.replace(/"/g, '""') + '"';
      }
      return str;
    }).join(',');
  }).join('\n');
}

module.exports = { buildRanking, awardForRank, rankingToCsv, csvRowsToText, COL, createTargetJudge };
