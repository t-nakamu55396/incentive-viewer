'use strict';

const { parseNumber, parsePercent } = require('../data/csvLoader');
const { REVENUE_CAP, qualityTier, scaleTier } = require('./rules');
const { loadSystemConfig } = require('../data/systemConfigLoader');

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
 * 【v5.0.x】プレースホルダーテキスト定義（部署マスタ未登録のみ使用）
 * employee_master.json に存在しない社員はランキング対象外（v2.18.1 以降）のため、
 * 部署マスタ未登録の場合のみプレースホルダーを使用
 */
const PLACEHOLDER = {
  DEPARTMENT_NOT_REGISTERED: '部署マスタ未登録',
  UNKNOWN_DEPT_CD: '？'
};

/**
 * 【v5.0.x】社員属性を参照（employee_master.json から）
 * v2.18.1 以降、employee_master に存在しない社員はランキング対象外のため、
 * 呼び出し時点では empId は常に存在する。念のため未登録チェック付き。
 *
 * @param {string} empId - 社員番号
 * @param {string} attrName - 属性名 ('emp_name' | 'dept_cd' | 'skill_position')
 * @param {Object} employeeMaster - employee_master.json
 * @returns {string} 属性値（存在しない場合は空文字列）
 */
function getEmployeeAttribute(empId, attrName, employeeMaster) {
  if (!employeeMaster?.employees?.[empId]) {
    // 社員マスタに存在しない場合は空文字列を返す
    // （v2.18.1 以降、この処理は実行されないはずだが念のため保持）
    return '';
  }

  const masterEmp = employeeMaster.employees[empId];
  const fieldMap = {
    'emp_name': 'emp_name',
    'dept_cd': 'dept_cd',
    'skill_position': 'skill_position'
  };

  const val = masterEmp[fieldMap[attrName]];
  return String(val || '').trim();
}

/**
 * 【v3.0】部署コードから部署名を参照（department_master.json から逆参照）
 * マスタに存在しない場合はプレースホルダーテキストを返す
 *
 * @param {string} deptCd - 部署コード
 * @param {Object} departmentMaster - department_master.json
 * @returns {string} 部署名（未登録の場合はプレースホルダーテキスト）
 */
function getDepartmentName(deptCd, departmentMaster) {
  if (!deptCd) {
    console.warn(`[WARNING] 部署コードが空です`);
    return PLACEHOLDER.UNKNOWN_DEPT_CD;
  }

  if (!departmentMaster?.items) {
    return PLACEHOLDER.DEPARTMENT_NOT_REGISTERED;
  }

  // items 配列から deptCd で検索
  const deptItem = departmentMaster.items.find(d => d.deptCd === deptCd);
  if (deptItem?.deptName) {
    return deptItem.deptName;
  }

  // マスタに存在しない場合はプレースホルダーを返す
  console.info(`[INFO] 部署コード ${deptCd} が department_master.json に存在しません → "${PLACEHOLDER.DEPARTMENT_NOT_REGISTERED}" を使用`);
  return PLACEHOLDER.DEPARTMENT_NOT_REGISTERED;
}

/**
 * 上長加点を取得（優先度: overrides > employee_master）
 * @param {string} empId - 社員番号
 * @param {Object} employeeOverrides - unified_store.overrides.employees
 * @param {Object} employeeMaster - employee_master.json
 * @returns {number} 上長加点（-30～+30、未設定は 0）
 */
function getManagerBonus(empId, employeeOverrides = {}, employeeMaster = {}) {
  if (!empId) return 0;

  // 優先度1: overrides（unified_store）から取得
  if (employeeOverrides && employeeOverrides[empId]) {
    const bonus = employeeOverrides[empId].johoKaten ?? 0;
    if (Number.isFinite(bonus)) return bonus;
  }

  // 優先度2: employee_master から取得
  if (employeeMaster?.employees?.[empId]) {
    const bonus = employeeMaster.employees[empId].jocho_katen ?? 0;
    if (Number.isFinite(bonus)) return bonus;
  }

  return 0;
}

/**
 * 賞判定の既定区分（基準pt.csv に賞判定セクションが無い旧レイアウト用のフォールバック）。
 * 通常は「賞判定」マスター（masters.awards）を参照する。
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

/** 対象FLGが「1」なら集計対象。 */
function isEligible(record) {
  return /^1$/.test(String(record[COL.targetFlg]).trim());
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
 * 【Phase 1 改修 v6.0.0】ハイブリッドデータモデルに基づくシグネチャ統一:
 * - buildRanking(records, masters, unifiedStore, employeeMaster, departmentMaster)
 * - ベースデータ（CSV、社員マスタ、部署マスタ）と差分データ（unified_store）を分離
 * - projectOverrides 参照を workNo キー統一（工番→社員の階層固定）
 * - 【v3.0】社員・部署マスタ未登録時もプレースホルダーテキストで表示
 *
 * @param {Array<Object>} records 抽出データのレコード配列
 * @param {{quality:Array, scale:Array, departments:Map}} masters マスタデータ（品質、規模）
 * @param {Object|null} [unifiedStore] 統合ストア（overrides セクション含む、nullの場合オーバーライドなし）
 * @param {Object|null} [employeeMaster] employee_master.json（{employees: {emp_no: {target_type, ...}}}）
 * @param {Object|null} [departmentMaster] department_master.json（{items: [{deptCd, deptName}]}）
 * @returns {Array<Object>} 合計降順・順位付きのランキング
 *
 * 【後方互換性】古い呼び出し形式も一部対応（詳細は実装部参照）
 */
function buildRanking(records, masters, unifiedStore = null, employeeMaster = null, departmentMaster = null) {
  // 【Phase 1】古い呼び出し形式の互換性処理（transitional）
  // 新形式: buildRanking(records, masters, unifiedStore, employeeMaster)
  // 旧形式: buildRanking(records, masters, excludedIds, allWorks, ..., employeeMaster, projectOverrides, allWorksWithHours, employeeOverrides)
  // → 引数の型と個数で判別
  let unifiedStoreObj = unifiedStore;
  let employeeMasterObj = employeeMaster;
  let projectOverridesMap = new Map();
  let outOfScopeReasonsMap = new Map();
  let validEmployeeIdsSet = new Set();
  let allWorksWithHoursMap = new Map();
  let allWorks = new Map();
  let employeeOverridesObj = {};
  let aiRatingsMap = new Map();
  let departmentMasterObj = departmentMaster;
  let workDetailsMap = new Map();
  const sysCfg = loadSystemConfig('public');
  if (arguments.length > 4) {
    const excludedIds = arguments[2];
    allWorks = arguments[3];
    const aiRatings = arguments[4];
    const validEmployeeIds = arguments[5];
    const outOfScopeReasons = arguments[6];
    employeeMasterObj = arguments[7];
    const projectOverrides = arguments[8];
    const allWorksWithHours = arguments[9];
    employeeOverridesObj = arguments[10] || {};  // getManagerBonus で使用
    departmentMasterObj = arguments[11] || null;  // 【v3.0】departmentMaster（旧形式の12番目）
    const workDetails = arguments[12] || new Map();  // 【v5.x】workDetails（旧形式の13番目）

    if (aiRatings instanceof Map) {
      aiRatingsMap = aiRatings;
    }

    // 互換性：projectOverrides（Map）から unifiedStore 風にマップを構築
    if (projectOverrides instanceof Map) {
      projectOverridesMap = projectOverrides;
    }
    if (outOfScopeReasons instanceof Map) {
      outOfScopeReasonsMap = outOfScopeReasons;
    }
    if (validEmployeeIds instanceof Set) {
      validEmployeeIdsSet = validEmployeeIds;
    }
    if (allWorksWithHours instanceof Map) {
      allWorksWithHoursMap = allWorksWithHours;
    }
    if (workDetails instanceof Map) {
      workDetailsMap = workDetails;
    }
  } else if (unifiedStoreObj && typeof unifiedStoreObj === 'object') {
    // 新形式の場合、unifiedStore から各種データを抽出
    if (unifiedStoreObj.overrides && unifiedStoreObj.overrides.projects) {
      // projectOverrides: workNo をキーとした Map に変換
      for (const [workNo, empDict] of Object.entries(unifiedStoreObj.overrides.projects)) {
        projectOverridesMap.set(workNo, empDict);
      }
    }
  }
  // 【v5.0.3修復】社員マスタが真実のソース
  const byEmployee = new Map();

  // 【Phase 1】records を recordsMap に変換（対象FLG・計算値参照用）
  const recordsMap = new Map();
  for (const rec of records) {
    const empId = String(rec[COL.empId]).trim();
    const workNo = String(rec[COL.workNo]).trim();
    if (empId && workNo) {
      const key = `${empId}|${workNo}`;
      recordsMap.set(key, rec);
    }
  }

  // 【v5.0.13修復】工番別合計時間を workDetails（抽出データ(ALL).csv）から取得
  // workDetails は Map<workNo, {profitSection, totalHours, revenue, workName}>
  const workTotalHoursMap = new Map();  // Map<workNo, 工番別合計時間>
  if (workDetailsMap && workDetailsMap instanceof Map && workDetailsMap.size > 0) {
    for (const [workNo, workDetail] of workDetailsMap.entries()) {
      const workNo_str = String(workNo).trim();
      const totalHours = parseNumber(workDetail.totalHours) || 0;
      workTotalHoursMap.set(workNo_str, totalHours);
    }
  }

  // allWorksWithHours が存在する場合：ALL.csv ベースでループ
  if (allWorksWithHoursMap && allWorksWithHoursMap instanceof Map && allWorksWithHoursMap.size > 0) {
    for (const [empId, worksMap] of allWorksWithHoursMap.entries()) {
      if (!empId || !worksMap || !(worksMap instanceof Map)) continue;

      // 【Phase 1】社員対象判定の一元化：employee_master.json のみ参照
      let isExcluded = false;

      // employee_master.json が唯一の真実のソース
      if (employeeMasterObj && employeeMasterObj.employees && employeeMasterObj.employees[empId]) {
        const masterEmp = employeeMasterObj.employees[empId];
        // target_type === "対象外" の場合のみ除外（その他は対象）
        if (masterEmp.target_type === '対象外') {
          isExcluded = true;
        }
      }

      if (isExcluded) continue;

      // 有効社員リスト確認（古い形式の互換性）
      if (validEmployeeIdsSet.size > 0 && !validEmployeeIdsSet.has(empId)) continue;

      // 【v3.0】社員枠の作成：getEmployeeAttribute() + getDepartmentName() で参照
      if (!byEmployee.has(empId)) {
        const empName = getEmployeeAttribute(empId, 'emp_name', employeeMasterObj);
        const deptCd = getEmployeeAttribute(empId, 'dept_cd', employeeMasterObj);
        const skillPosition = getEmployeeAttribute(empId, 'skill_position', employeeMasterObj);

        // 部署マスタから部署名を参照
        const deptName = getDepartmentName(deptCd, departmentMaster);

        byEmployee.set(empId, {
          部署CD: deptCd,
          部署名: deptName,  // ← 新規追加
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

        // 【Phase 1】projectOverrides で上書き（工番キーで統一参照）
        if (projectOverridesMap && projectOverridesMap instanceof Map) {
          const empDict = projectOverridesMap.get(workNo_str);
          if (empDict && empDict[empId]) {
            finalIsTarget = empDict[empId].isTarget !== false;
          }
        }

        // 対象外工番：表示用値のみ計算
        if (!finalIsTarget) {
          // 【v6.0.0削減】工番名をALL のみに統一（フォールバック廃止）
          const projectName = String(workInfo.工番名 || '').trim();
          let progress = null;
          let qTier = { pt: null, label: '—' };
          let sTier = { pt: null, label: '—' };
          // 【v6.0.0削減】総労働時間をALL のみに統一
          const hours = parseNumber(workInfo.時間) || null;

          // 対象外理由を取得
          let outOfScopeReason = '';
          if (rec) {
            outOfScopeReason = String(rec['対象外理由'] || '').trim();
          }
          // rec がない場合は outOfScopeReasons マップから検索（互換性）
          if (!outOfScopeReason && outOfScopeReasonsMap instanceof Map) {
            const empReasons = outOfScopeReasonsMap.get(empId);
            if (empReasons instanceof Map) {
              outOfScopeReason = empReasons.get(workNo_str) || '';
            }
          }

          // rec がある場合（CSV登録）は対工期を取得
          if (rec) {
            const rawProgress = rec[COL.progress];
            progress = parsePercent(rawProgress);
            if (!Number.isFinite(progress) && String(rawProgress == null ? '' : rawProgress).trim() === '') {
              progress = 0;
            }
            qTier = qualityTier(progress, masters.quality);
          }

          // 【Phase 1】projectOverrides から対工期を取得（上書き、工番キーで統一参照）
          if (projectOverridesMap && projectOverridesMap instanceof Map) {
            const empDict = projectOverridesMap.get(workNo_str);
            if (empDict && empDict[empId]) {
              const projectData = empDict[empId];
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
            算出対象時間: 0,  // 【v5.x修正】対象外工番は 0（要件#10）
            総労働時間: hours,
            工番別合計時間: workTotalHoursMap.get(workNo_str) || 0,  // 【v5.0.13修復】この工番に関わる全社員の作業時間の合計
            収益対応時間: null,  // 【v6.0.0削減】対象外工番は常に null
            生産性: null,  // 【v6.0.0修復】社員レベルで計算（details では未使用）
            収益金額: null,  // 【v6.0.0削減】対象外工番は常に null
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
            算出対象時間: 0,  // 【v5.x修正】対象外工番は 0（要件#10）
            総労働時間: parseNumber(workInfo.時間) || null,
            工番別合計時間: workTotalHoursMap.get(workNo_str) || 0,  // 【v5.0.13修復】この工番に関わる全社員の作業時間の合計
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

        // 【Phase 1】projectOverrides から対工期を取得（上書き、工番キーで統一参照）
        if (projectOverridesMap && projectOverridesMap instanceof Map) {
          const empDict = projectOverridesMap.get(workNo_str);
          if (empDict && empDict[empId]) {
            const projectData = empDict[empId];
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

        // 【v6.0.0削減】要件#12, #13：ALL（workDetail）から直接参照
        const workDetail = workDetailsMap.get(workNo_str);

        // 【v6.0.0修復】時間系データをALL のみに統一（フォールバック廃止）
        const totalHours = parseNumber(workInfo.時間) || 0;

        // 【v6.0.0修復】生産性の収益対応時間 = 対象工番の「時間」（対象外は 0）
        const revenueHoursCalc = finalIsTarget ? totalHours : 0;

        // 要件#13: 収益金額 → 工番収支区分が "25" の場合、工番別合計時間×unitPrice。それ以外は売上
        let amountCalc = 0;
        if (workDetail) {
          if (workDetail.profitSection === '25') {
            amountCalc = (workDetail.totalHours || 0) * sysCfg.investment.unitPrice / sysCfg.investment.profitMargin;
          } else {
            amountCalc = workDetail.revenue || 0;
          }
        }

        // ポイント集計用の配列に追加
        if (Number.isFinite(amountCalc)) {
          emp._revenueAmounts.push(amountCalc);
        }

        const calcHours = revenueHoursCalc;


        const sTier = scaleTier(amountCalc, masters.scale);

        // 【v6.0.0削減】工番名をALL のみに統一（フォールバック廃止）
        const projectName = String(workInfo.工番名 || '').trim();

        emp.details.push({
          案件名: projectName,
          工番: workNo_str,
          対工期: Number.isFinite(progress) ? progress : null,
          品質pt: qTier.pt,
          品質範囲: qTier.label,
          算出対象時間: Number.isFinite(calcHours) ? calcHours : null,
          総労働時間: Number.isFinite(totalHours) ? totalHours : null,
          工番別合計時間: workTotalHoursMap.get(workNo_str) || 0,  // 【v5.0.13修復】この工番に関わる全社員の作業時間の合計
          収益対応時間: Number.isFinite(revenueHoursCalc) ? revenueHoursCalc : null,
          生産性: null,  // 【v6.0.0修復】社員レベルで計算（details では未使用）
          収益金額: Number.isFinite(amountCalc) ? amountCalc : null,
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

    // 【Phase 1】対象外判定の一元化：employee_master.json のみ参照
    let isExcluded = false;

    // employee_master.json が唯一の真実のソース
    if (employeeMasterObj && employeeMasterObj.employees && employeeMasterObj.employees[empId]) {
      const masterEmp = employeeMasterObj.employees[empId];
      // target_type === "対象外" の場合のみ除外（その他は対象）
      if (masterEmp.target_type === '対象外') {
        isExcluded = true;
      }
    }

    if (isExcluded) continue;

    // 集計.csv の有効社員番号リストが存在する場合、その中に含まれている社員のみを処理対象とする。
    // （集計.csvに記載されていない社員は、他のCSVにあってもシステム全体から完全除外）
    if (validEmployeeIdsSet.size > 0 && !validEmployeeIdsSet.has(empId)) continue;

    // 社員枠を初回出現時に作成（対象FLG=0 のみの社員も行として残すため、
    // 【v3.0】社員枠の作成：getEmployeeAttribute() + getDepartmentName() で参照
    // マスタにない社員はプレースホルダーテキストで表示
    if (!byEmployee.has(empId)) {
      const empName = getEmployeeAttribute(empId, 'emp_name', employeeMasterObj);
      const deptCd = getEmployeeAttribute(empId, 'dept_cd', employeeMasterObj);
      const skillPosition = getEmployeeAttribute(empId, 'skill_position', employeeMasterObj);

      // 部署マスタから部署名を参照
      const deptName = getDepartmentName(deptCd, departmentMaster);

      byEmployee.set(empId, {
        部署CD: deptCd,
        部署名: deptName,  // ← 新規追加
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

    // 【Phase 1】ルール準拠完全一元化：CSV と projectOverrides の統一的処理
    // 判定ルール：finalIsTarget = (projectOverridesMap に設定が存在する)
    //                           ? projectOverridesMap.isTarget
    //                           : CSVの対象FLG === '1'
    // 「後から更新された方を絶対優先」の方針を実装

    const workNo = String(rec[COL.workNo]).trim();

    // ステップ1: 最終対象フラグ（finalIsTarget）を決定
    let finalIsTarget = isEligible(rec); // 基本値：CSV の対象FLG

    // projectOverridesMap に該当工番の設定が存在する場合 → それを優先
    if (projectOverridesMap && projectOverridesMap instanceof Map) {
      const empDict = projectOverridesMap.get(workNo);
      if (empDict && empDict[empId] !== undefined) {
        // projectOverridesMap に明示的な設定がある → それを採用（上書き）
        finalIsTarget = empDict[empId].isTarget !== false;
      }
    }

    // ステップ2: finalIsTarget === false（対象外工番）の場合は、計算スキップ＋表示用 details に追加
    if (!finalIsTarget) {
      // 【v6.0.0削減】工番名をCSV に統一（ALL には頼らない）
      const projectName = String(rec[COL.project]).trim();

      // 【修復】対象外理由を取得（v3.4.0で自動設定された「20時間未満のため」等）
      const outOfScopeReason = String(rec['対象外理由'] || '').trim();

      // 【v5.0.9修復】対象外工番も総労働時間を保持し、社員レベルのグランド合計計算に含める
      const totalHoursOutOfScope = parseNumber(rec[COL.totalHours]) || 0;

      emp.details.push({
        案件名: projectName,
        工番: workNo,
        対工期: null,
        品質pt: null,
        品質範囲: '—',
        算出対象時間: 0,  // 【v6.0.0削減】対象外工番は常に 0
        総労働時間: Number.isFinite(totalHoursOutOfScope) ? totalHoursOutOfScope : null,  // 【v5.0.9修復】ALL由来の時間を保持（グランド合計用）
        収益対応時間: null,  // 【v6.0.0削減】対象外工番は常に null（収益計算対象外）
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

    // 【Phase 1】projectOverrides から対工期を取得（上書き）
    if (projectOverridesMap && projectOverridesMap instanceof Map) {
      const empDict = projectOverridesMap.get(workNo);
      if (empDict && empDict[empId]) {
        const projectData = empDict[empId];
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

    // 【v6.0.0削減】要件#12, #13：ALL（workDetail）から直接参照
    const workDetail = workDetailsMap.get(workNo);

    // 【v6.0.0削減】時間系データをALL のみに統一（フォールバック廃止）
    const totalHours = parseNumber(rec[COL.totalHours]) || 0;

    // 【v6.0.0修復】生産性の収益対応時間 = 対象工番の「時間」（対象外は 0）
    const revenueHoursCalc = finalIsTarget ? totalHours : 0;

    // 要件#13: 収益金額 → 工番収支区分が "25" の場合、工番別合計時間×unitPrice。それ以外は売上
    let amountCalc = 0;
    if (workDetail) {
      if (workDetail.profitSection === '25') {
        amountCalc = (workDetail.totalHours || 0) * sysCfg.investment.unitPrice / sysCfg.investment.profitMargin;
      } else {
        amountCalc = workDetail.revenue || 0;
      }
    }

    // ポイント集計用の配列に追加
    if (Number.isFinite(amountCalc)) {
      emp._revenueAmounts.push(amountCalc);
    }


    // ステップ4: 集計対象工番を details に追加
    // 【v5.0.10修復】時間データの正確な定義と分離
    // - 算出対象時間 = 対象工番の実績時間（ポイント計算対象）
    // - 総労働時間 = 工番単体の実績時間（社員全体のグランド合計計算用）
    // - 収益対応時間 = 対象工番の実績時間（生産性分母計算用、対象外は 0）
    const projectHours = totalHours;  // 工番単体の実績時間
    const calcHours = projectHours;   // 対象工番の算出対象時間 = projectHours
    const sTier = scaleTier(amountCalc, masters.scale);  // ツールチップ用に1案件ごとのPtも計算

    // 工番名の参照（CSV）
    const projectName = String(rec[COL.project]).trim();

    emp.details.push({
      案件名: projectName,
      工番: workNo,
      対工期: Number.isFinite(progress) ? progress : null,
      品質pt: qTier.pt,
      品質範囲: qTier.label,
      算出対象時間: Number.isFinite(calcHours) ? calcHours : null,           // 対象工番の実績時間（ポイント計算対象）
      総労働時間: Number.isFinite(projectHours) ? projectHours : null,       // 工番単体の実績時間（グランド合計用）
      収益対応時間: Number.isFinite(projectHours) ? projectHours : null,     // 対象工番の実績時間（生産性計算用）
      生産性: null,  // 【v6.0.0修復】社員レベルで計算（details では未使用）
      収益金額: Number.isFinite(amountCalc) ? amountCalc : null,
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

    // 【v5.0.9修復】生産性は社員レベルで計算: (対象工番の時間合計 ÷ 全工番の時間グランド合計) × 100
    // 分母の「全工番」は対象FLG問わず、その社員が持つすべての工番（対象＋作業外）の実績時間の合計
    let 生産性 = 0;
    if (!不備) {
      const targetEmployeeHours = emp.details
        .filter(d => d.対象FLG === 1)
        .reduce((sum, d) => sum + (Number.isFinite(d.総労働時間) ? d.総労働時間 : 0), 0);
      const allEmployeeHours = emp.details
        .reduce((sum, d) => sum + (Number.isFinite(d.総労働時間) ? d.総労働時間 : 0), 0);
      生産性 = round2(allEmployeeHours > 0
        ? (targetEmployeeHours / allEmployeeHours) * 100
        : 0);
    }

    // 収益力：対象FLGが1の収益金額を合計してから、その合計でマスタを参照してPtを決定
    // ※基準pt.csvの規模マスタを動的に参照して、社員ごとの合計金額に対応するPtを取得
    let 収益力合計 = 0;
    if (!不備 && emp._revenueAmounts.length > 0) {
      const totalRevenue = emp._revenueAmounts.reduce((sum, amount) => sum + amount, 0);
      const revenueTier = scaleTier(totalRevenue, masters.scale);
      収益力合計 = revenueTier.pt;
    }
    const 収益力 = 不備 ? 0 : round2(Math.min(sysCfg.maxPoints.revenue, 収益力合計));
    const 上長加点 = getManagerBonus(emp.社員番号, employeeOverridesObj, employeeMasterObj);
    const 合計 = round2(品質 + 生産性 + 収益力 + 上長加点);

    // 品質の平均対工期と、その値が該当するマスタ範囲（ツールチップ文章用）
    const 平均対工期 = !不備 && emp._progressVals.length ? round2(mean(emp._progressVals)) : null;
    const 品質範囲 = qualityTier(平均対工期 == null ? NaN : 平均対工期, masters.quality).label;

    // 【v5.0.2修復】対象外案件配列は廃止（details に統合）
    // all案件が allWorksWithHours ベースで統一管理されるため、個別の対象外案件配列は不要

    // 【v5.0.9修復】社員レベルの総労働時間グランド合計を計算（対象＋作業外すべての工番）
    const empTotalHours = emp.details
      .reduce((sum, d) => sum + (Number.isFinite(d.総労働時間) ? d.総労働時間 : 0), 0);

    // 【v5.0.12新規】ツールチップ表示用の詳細統計値を計算（API レスポンスに含める）
    // フロントエンドで再計算を廃止し、API から取得した値をそのまま表示するため
    const targetDetails = emp.details.filter(d => d.対象FLG === 1);
    const outOfScopeDetails = emp.details.filter(d => d.対象FLG === 0);

    // 対象工番の統計値
    const targetDetailStats = {
      // 品質ポイント関連
      avgProgress: !不備 && emp._progressVals.length ? round2(mean(emp._progressVals)) : null,
      qualityPoints: targetDetails.length > 0
        ? targetDetails.map(d => d.品質pt).filter(p => p != null)
        : [],

      // 生産性関連
      targetHours: targetDetails.reduce((sum, d) => sum + (Number.isFinite(d.総労働時間) ? d.総労働時間 : 0), 0),
      allHours: empTotalHours,

      // 収益力関連
      totalRevenueAmount: 不備 ? 0 : 収益力合計,  // 規模Pt（ポイント値）
      totalRevenueAmountValue: !不備 ? targetDetails.reduce((sum, d) => sum + (Number.isFinite(d.収益金額) ? d.収益金額 : 0), 0) : 0,  // 【v5.0.13修復】対象工番の収益金額合計（金額値）
      revenueDetails: targetDetails.map(d => ({
        workNo: d.工番,
        projectName: d.案件名,
        amount: d.収益金額
      })),

      // 対象案件の詳細
      items: targetDetails.map(d => ({
        workNo: d.工番,
        projectName: d.案件名,
        progress: d.対工期,
        qualityPt: d.品質pt,
        calcHours: d.算出対象時間,
        revenue: d.収益金額
      })),

      // 対象外案件の詳細
      outOfScopeItems: outOfScopeDetails.map(d => ({
        workNo: d.工番,
        projectName: d.案件名,
        totalHours: d.総労働時間,
        reason: d.対象外理由
      }))
    };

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
      収益上限: sysCfg.maxPoints.revenue,
      上長加点,
      合計,
      平均対工期,
      品質範囲,
      不備,
      aiEvaluation: aiRatingsMap.get(emp.社員番号) || '',
      totalEmployeeHours: empTotalHours,  // 【v5.0.9追加】社員の総労働時間グランド合計（対象＋作業外）
      targetDetails: targetDetailStats,   // 【v5.0.12追加】ツールチップ用の詳細統計値（API で返す）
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
 * 【v7.2.0 以降 未使用】
 * 集計.csv が廃止（自動生成キャッシュから削除）されたため、
 * 現在このコードの呼び出し箇所がない。
 * 将来、CSV エクスポート機能が実装される場合の復活を想定して保持。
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
 *
 * 【v7.2.0 以降 未使用】
 * rankingToCsv() と同様に、集計.csv 廃止に伴い呼び出し箇所がない。
 * CSV エクスポート機能の復活時に使用想定。
 *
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

module.exports = { buildRanking, awardForRank, rankingToCsv, csvRowsToText, COL, createTargetJudge, isEligible, getEmployeeAttribute, getDepartmentName, getManagerBonus };
