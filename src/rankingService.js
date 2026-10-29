'use strict';

const fs = require('fs');
const path = require('path');
const { loadCsvObjects } = require('./data/csvLoader');
const { loadMastersAuto, loadMastersFromJson, validateMastersJson } = require('./data/masters');
const { validateUnifiedStore } = require('./data/unifiedStoreLoader');
// 【v5.0.4修復】loadDeficiencyReasons 削除（不備理由廃止）
// 【v7.2.0】集計.csv 完全廃止に伴い、shuukei.js のインポート削除
const { loadAllExtract, loadAllExtractWithHours, loadAllExtractWorkDetails, loadFilteredRecordsFromAll } = require('./data/extractAll');
const { buildRanking, rankingToCsv, csvRowsToText } = require('./scoring/aggregate');
const { buildDepartmentSummary } = require('./scoring/departmentSummary');
const { getDisplayConfig } = require('./config');
const { getOverrideJochoKaten } = require('./utils/jochoKaten');
const { isEmployeeTargetEffective } = require('./scoring/employeeTarget');
const { loadEmployeeMaster } = require('./data/employeeMasterBuilder');
const { getNowJst } = require('./utils/jst');

/**
 * ランキングサービス
 * 起動時にCSVを読み込み・集計し、結果をメモリにキャッシュする（ローカルアプリ前提）。
 * draft/public の2つのデータセットを独立管理し、管理者が公開を制御できる。
 */

// CSVは data/ に集約。DATA_DIR は環境変数で上書き可能（Dockerのボリュームマウント先と揃える）。
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const PUBLIC_DATA_DIR = path.join(DATA_DIR, 'public');
const DRAFT_DATA_DIR = path.join(DATA_DIR, 'draft');
// 本番公開前の公開データ退避先（data/backup/publish/<公開時刻>/）。ルール用の backup 直下とは分けて置く
const PUBLISH_BACKUP_DIR = path.join(DATA_DIR, 'backup', 'publish');
const PUBLISH_BACKUP_KEEP = 30; // 保持する世代数（古いものから削除）

// 本番公開用・下書き用 CSV パスの取得関数
function getCsvPaths(mode = 'public') {
  const dir = mode === 'public' ? PUBLIC_DATA_DIR : DRAFT_DATA_DIR;
  return {
    master: path.join(dir, '基準pt.csv'),
    extractAll: path.join(dir, '抽出データ(ALL).csv'),
  };
}

// 本番公開用・下書き用 CSV パス
const MASTER_CSV = path.join(PUBLIC_DATA_DIR, '基準pt.csv');
const EXTRACT_ALL_CSV = path.join(PUBLIC_DATA_DIR, '抽出データ(ALL).csv');

// draft 用 CSV パス定義
const DRAFT_MASTER_CSV = path.join(DRAFT_DATA_DIR, '基準pt.csv');
const DRAFT_EXTRACT_ALL_CSV = path.join(DRAFT_DATA_DIR, '抽出データ(ALL).csv');

// 部署マスタファイルのパス定義
function getDepartmentMasterPath(mode = 'public') {
  const dir = mode === 'public' ? PUBLIC_DATA_DIR : DRAFT_DATA_DIR;
  return path.join(dir, 'master', 'department_master.json');
}

// draft/public のキャッシュ
let cachePublic = null;
let cacheDraft = null;

/**
/**
 * 社員の掲載判定（手修正 overrides → employee_master の順）を適用してランキングをフィルタリングする。
 *
 * 処理フロー:
 * 1. CSV データから buildRanking() で初期ランキング生成（全社員）
 * 2. unified_store.json の overrides.employees（employeeOverrides）を参照して掲載判定
 *    （無ければ employee_master.json の target_type を参照）
 * 3. 対象外の社員をランキングから除外（filter）
 * 4. recalculateRanks() で対象外除外後に1から連番で順位を採番
 * 5. 対象者のみのランキングが確定
 *
 * 注意：
 * - この関数は draft キャッシュ生成時のみ実行（public には適用されない）
 * - CSV ファイルを変更せず、メモリ上のランキング配列のみ変更
 * - isTarget の変更は社員の対象/対象外判定を完全に置き換える
 *
 * @param {Array} ranking - CSV 由来の初期ランキング配列（全社員）
 * @param {Object} employeeMaster - employee_master.json のデータ
 * @param {Map<string,string>} targetFlags - 集計.csv から読み込んだ 社員番号 → 対象フラグ（参考用、レガシー互換性）
 * @param {Object} employeeOverrides - unified_store.overrides.employees
 * @returns {Array} 対象外を除外し、1～連番採番したランキング
 */
function applyUserOverrides(ranking, employeeMaster = null, targetFlags = new Map(), employeeOverrides = {}) {
  if (!ranking || ranking.length === 0) return ranking;

  // 掲載判定：画面入力（overrides）を優先し、無ければ社員マスタ。社員マスタに無い（削除された）社員は除外
  let result = ranking.filter((emp) => isEmployeeTargetEffective(emp['社員番号'], employeeOverrides, employeeMaster));

  // 対象外除外後、順位を連番で再採番
  result = recalculateRanks(result);

  return result;
}

/**
 * 対象外除外後のランキング順位を1から連番で正確に再採番する。
 *
 * 重要な実装:
 * - applyUserOverrides() で isTarget === false の社員をフィルタで除外した後、
 *   残存社員のみで 1, 2, 3... と連番を採番
 * - i は既に除外済み配列のインデックス（0から）なので、i + 1 で正しい順位になる
 * - 同点の社員は同じ順位を割り当てる（例：1位が2名なら次は3位）
 * - 新しい順位に応じて賞名（トップ賞/金賞/銀賞/銅賞/期待賞/支給無し）を再計算
 *
 * 注意：
 * - この関数は applyUserOverrides() から必ず呼ばれる
 * - アップロード後の再集計時にも recalculateDraft() → reload('draft') 経由で実行
 * - cacheDraft.masters.awards（基準pt.csv の賞判定）を参照して賞を決定
 *
 * @param {Array} ranking - 対象外除外済みの、合計降順でソート済みのランキング配列
 * @returns {Array} 順位と賞名が正確に付与されたランキング
 */
function recalculateRanks(ranking) {
  const { awardForRank } = require('./scoring/aggregate');

  let prevTotal = null;
  let prevRank = 0;

  ranking.forEach((row, i) => {
    if (row.合計 !== prevTotal) {
      row.順位 = i + 1;
      prevRank = i + 1;
      prevTotal = row.合計;
    } else {
      row.順位 = prevRank;
    }

    // 新しい順位に応じて賞を再計算
    if (cacheDraft && cacheDraft.masters) {
      const award = awardForRank(row.順位, cacheDraft.masters.awards);
      row.賞 = award.賞;
      row.賞キー = award.賞キー;
    }
  });

  return ranking;
}

/**
 * 下書きランキングを再集計する。
 *
 * 用途: 社員情報を手修正（対象/対象外切り替え、上長加点変更）した後、
 *      ランキングに即座に反映させるために管理画面から呼び出される。
 *
 * 処理フロー（recalculateDraft → reload('draft') の内部処理 v7.2.0 以降）:
 * 1. cacheDraft = null でクリア
 * 2. reload('draft') を実行：
 *    - CSV ファイル群（抽出データ(ALL).csv、社員マスタ.csv）を読み込む
 *    - JSON マスタ（quality/scale/department/award_master.json）を読み込む
 *    - employee_master.json を確認（対象/対象外判定の最優先）
 *    - buildRanking() で初期ランキング生成
 *    - applyUserOverrides() で unified_store.json の overrides を適用
 *    - 対象外社員を除外、1 から連番で順位を採番
 *    - 新しい cacheDraft を生成
 * 3. 一般ユーザーに見える public キャッシュは変更されない
 *    （管理者が「本番公開」ボタンを押すまで）
 *
 * 注意:
 * - rebuild() は非同期ではなく同期処理（即座に完了）
 * - エラー発生時は throw される（呼び出し元で キャッチ必須）
 * - CSV ファイル操作はなし（unified_store.json の overrides は更新済み）
 */
function recalculateDraft() {
  try {
    // 既存の下書きキャッシュをクリア
    cacheDraft = null;

    // 再読み込み（employee_master.json の再生成を含む）
    reload('draft');
  } catch (err) {
    console.error('下書きランキングの再集計に失敗:', err);
    throw err;
  }
}

/**
 * CSV ファイルを読み込んで集計し直し、キャッシュを更新する（重要な核関数）。
 *
 * 処理フロー（マスター分離方式の実装 v7.2.0 以降）:
 * 1. CSV ファイル読み込み（data/public or data/draft）
 *    - 抽出データ(ALL).csv → buildRanking() 入力（【廃止】v7.2.0 以降、抽出データ.csv はアップロード対象外）
 *    - 社員マスタ.csv → employee_master.json 補足用（オプション）
 *    - 集計.csv → 自動生成キャッシュ化（【廃止】v7.2.0 以降、手動アップロード禁止）
 *    - JSON マスタ → quality/scale/department/award_master.json から読み込み
 *
 * 2. buildRanking() で初期ランキング生成
 *    - すべての社員でランキング作成（品質・生産性・収益力計算）
 *    - 対象判定優先度: employee_master.json > unified_store.overrides > CSV値
 *    - 対象外者は別途リスト化（unified_store.json の overrides で管理）
 *
 * 3. unified_store.json の overrides の適用
 *    - applyUserOverrides() で掲載判定（isTarget）を適用
 *    - isTarget = false の社員をランキングから除外
 *    - 上長加点を上書き
 *    - recalculateRanks() で対象外除外後に 1 から連番で採番
 *
 * 4. 検索画面用に全社員（対象・対象外両方）を allEmployees に構築
 *    - unified_store.json の overrides.employees の isTarget 状態を反映
 *    - 社員の「対象」「対象外」判定を確定
 *
 * 5. キャッシュ更新（cachePublic or cacheDraft）
 *
 * @param {string} mode 'draft'（下書き）または 'public'（本番公開）
 * @returns {{ranking: Array, allEmployees: Array, departments: Object, generatedAt: string}}
 */
function reload(mode = 'draft') {
  const dir = mode === 'public' ? PUBLIC_DATA_DIR : DRAFT_DATA_DIR;
  const csvPaths = getCsvPaths(mode);
  const masterCsvPath = csvPaths.master;
  const extractAllCsvPath = csvPaths.extractAll;

  // 本番公開モードで初回読み込みの場合、data/ 直下にファイルが存在しれば public/ へコピー
  if (mode === 'public' && !fs.existsSync(PUBLIC_DATA_DIR)) {
    fs.mkdirSync(PUBLIC_DATA_DIR, { recursive: true });
    const legacyMasterCsv = path.join(DATA_DIR, '基準pt.csv');
    const legacyExtractAllCsv = path.join(DATA_DIR, '抽出データ(ALL).csv');
    if (fs.existsSync(legacyMasterCsv)) fs.copyFileSync(legacyMasterCsv, masterCsvPath);
    if (fs.existsSync(legacyExtractAllCsv)) fs.copyFileSync(legacyExtractAllCsv, extractAllCsvPath);
  }

  // 【v7.0.0修復】ディレクトリが無い初回起動時のみ作成・初期化
  // draft フォルダが既に存在する場合は、一部ファイルが存在しなくても public からのコピーを行わない
  // 理由：既存の下書きデータ（手修正、unified_store.json など）を保全するため
  const csvNames = ['基準pt.csv', '集計.csv', '抽出データ(ALL).csv'];  // 抽出データ.csv 削除
  const needsInitialization = mode === 'draft' && !fs.existsSync(DRAFT_DATA_DIR);

  if (needsInitialization) {
    if (!fs.existsSync(DRAFT_DATA_DIR)) {
      fs.mkdirSync(DRAFT_DATA_DIR, { recursive: true });
    }

    // public フォルダからマスタファイルをコピー（初期化）
    for (const csvName of csvNames) {
      const publicPath = path.join(PUBLIC_DATA_DIR, csvName);
      const draftPath = path.join(DRAFT_DATA_DIR, csvName);
      if (fs.existsSync(publicPath)) {
        fs.copyFileSync(publicPath, draftPath);
      } else {
        console.warn(`[${getNowJst()}] ${csvName} が public に見つかりません: ${publicPath}`);
      }
    }
  }

  // employee_master.json（社員マスタ）は「社員マスタ.csv」の取込（routes/api.js の employee-master 処理）
  // またはスプレッドシート同期でのみ作成・更新する。ALL（抽出データ(ALL).csv）からは作らない。
  // 理由: ALL から作ると、対象案件の社員が全員「対象」で登録され、名簿に無い社員が集計に入るため。
  // マスタが無い場合は順位表・社員情報が空になるので、警告を出して社員マスタ.csv の取込を促す。
  const masterJsonPath = path.join(dir, 'employee_master.json');
  if (!fs.existsSync(masterJsonPath)) {
    console.warn(`[${mode}] employee_master.json がありません。社員マスタ.csv を取り込んでください（取込まで順位表・社員情報は空になります）`);
  }

  // 【v6.0.0】抽出データ.csv 廃止：extractAll から動的抽出に統一
  // 【v7.2.8】CSV ファイル不在時の警告処理
  let records = [];
  if (!fs.existsSync(extractAllCsvPath)) {
    console.warn(`⚠️ [${mode}] 抽出データ(ALL).csv が見つかりません。ランキングなしの状態で表示します。`);
    console.warn(`新期のランキングを表示するには、抽出データ(ALL).csv をアップロードしてください。`);
  } else {
    const result = loadFilteredRecordsFromAll(extractAllCsvPath);
    records = result.records || [];
    console.log(`[${mode}] 抽出データ(ALL).csv 読み込み: ${records.length} 件`);
  }
  const masterJsonDir = path.join(dir, 'master');
  const masters = loadMastersAuto(masterJsonDir, masterCsvPath);

  // 【v3.1.0】マスタの完全性を検証
  const masterValidation = validateMastersJson(masters);
  if (!masterValidation.ok) {
    console.warn(`⚠️ [${mode}] マスタの検証に警告があります:`);
    masterValidation.errors.forEach(err => console.warn(`  ${err}`));
    // ⚠️ 警告のみ（エラーではなく継続）
  }

  // 【v7.2.0】集計.csv 完全廃止 - 対象外者除外・有効社員フィルタリングは employee_master.json ベースで管理
  let excluded = new Set();
  let validEmployeeIds = new Set();
  // 抽出データ(ALL).csv は無くても動作させる（対象外案件の表示が無効になるだけ）。
  let allWorks = new Map();
  // v3.4.0: 抽出データ.csv のデフォルト値設定用に、工番→時間情報も読み込む
  let allWorksWithHours = new Map();
  // 【v5.x追加】要件#12, #13用：工番ごとの詳細情報を読み込む
  let workDetails = new Map();
  if (fs.existsSync(extractAllCsvPath)) {
    try {
      allWorks = loadAllExtract(extractAllCsvPath);
      allWorksWithHours = loadAllExtractWithHours(extractAllCsvPath);
      workDetails = loadAllExtractWorkDetails(extractAllCsvPath);
    } catch (e) {
      console.warn(`${mode} の抽出データ(ALL).csv の読み込みに失敗（対象外案件なしで継続）:`, e.message);
    }
  }

  // 対象外理由は employee_master.json の out_of_scope_reason から取得
  let outOfScopeReasons = new Map();  // 空Mapで初期化（後方互換性のため保持）
  // employee_master.json を読み込む（マスタ駆動型計算用）
  // ファイルパスを正確に指定（ディレクトリではなくファイルパスを渡す）
  const employeeMasterPath = fs.existsSync(path.join(masterJsonPath, 'employee_master.json'))
    ? path.join(masterJsonPath, 'employee_master.json')
    : masterJsonPath;
  const employeeMaster = loadEmployeeMaster(employeeMasterPath);

  // 【v3.0】department_master.json を読み込む（社員属性の部署名参照用）
  const departmentMasterPath = getDepartmentMasterPath(mode);
  let departmentMaster = null;
  if (fs.existsSync(departmentMasterPath)) {
    try {
      const raw = fs.readFileSync(departmentMasterPath, 'utf8');
      departmentMaster = JSON.parse(raw);
    } catch (err) {
      console.warn(`[${mode}] department_master.json の読み込みに失敗（プレースホルダーテキストで対応）: ${err.message}`);
      departmentMaster = { items: [] };  // 空の配列で継続
    }
  } else {
    console.warn(`[${mode}] department_master.json が見つかりません（${departmentMasterPath}）。プレースホルダーテキストで対応します`);
    departmentMaster = { items: [] };
  }

  // validEmployeeIds（対象者の一覧）は、画面入力の読み込み後に作成する（掲載判定と同じ判定を使うため）

  // Step 2: 【抜本修復】unified_store.json から overrides を読み込む（一本化）
  // unified_store は唯一の真実のソース（Single Source of Truth）
  // employee_master.json の手修正参照や旧 user_overrides.json への依存は廃止済み
  let projectOverrides = new Map();
  let employeeOverrides = {};

  // 【抜本修復・v7.2.8修復】unified_store.json から overrides を同期的に読み込む（優先）
  // 【修正】mode パラメータに応じて、public/draft の対応する unified_store.json を読み込む
  // 従来は `if (mode === 'draft')` で draft のみ読み込んでいたが、これが原因で
  // reload('public') 実行時に overrides が読み込まれず、サーバー再起動後に
  // 本番公開画面のポイント計算結果が下書きと食い違う問題が発生していた
  const { loadUnifiedStoreSync } = require('./data/unifiedStoreLoader');
  try {
    const unifiedStore = loadUnifiedStoreSync(mode);  // 【修正】mode に応じた unified_store.json を読み込む
    if (unifiedStore && unifiedStore.overrides) {
      // overrides.employees を読み込み（社員対象/上長加点/対象外理由）
      if (unifiedStore.overrides.employees) {
        employeeOverrides = unifiedStore.overrides.employees;
      }

      // 【Phase 1】overrides.projects を読み込み（工番別対象/理由、工番キーの Map に変換）
      if (unifiedStore.overrides.projects) {
        for (const [workNo, empDict] of Object.entries(unifiedStore.overrides.projects)) {
          // 構造: projectOverrides[workNo] = {empId: {isTarget, reason, progress}}
          // buildRanking() では projectOverridesMap.get(workNo_str)[empId] で参照
          projectOverrides.set(workNo, empDict);
        }
      }
    }
  } catch (err) {
    console.error(`[${mode}] 【抜本修復】unified_store.json の読み込みに失敗しました: ${err.message}`);
    console.error('    unified_store.json が存在しないか、形式が不正です。');
    console.error('    >> 対応: node scripts/v5-migration/initializeUnifiedStore.js ' + mode + ' を実行してください');
    // エラーで継続（overrides 無しで動作）
  }

  // 対象者の一覧（集計対象）: 画面入力を優先する共通判定で作成
  if (employeeMaster && employeeMaster.employees) {
    for (const empNo of Object.keys(employeeMaster.employees)) {
      if (isEmployeeTargetEffective(empNo, employeeOverrides, employeeMaster)) {
        validEmployeeIds.add(empNo);
      }
    }
  }

  // 【v6.0.0削減】v3.4.0: 抽出データ.csv の対象FLGをデフォルト値で設定（ALL ベース）
  // 要件: 抽出データ.csv と抽出データ(ALL).csv の両方に存在するレコードが対象
  // ALL の「時間」が20未満の場合は、CSV の対象FLG=0に変更。
  // ALL の「時間」が20未満の場合は、対象外理由に「20時間未満のため」を設定
  // 【修復】社員ごとに異なる時間を考慮（同じ工番でも社員により異なる理由を設定）
  if (allWorksWithHours.size > 0) {
    const COL_DATA_CSV = {
      empId: '社員番号',
      workNo: '工番',
      targetFlg: '対象FLG',
      reason: '対象外理由',
    };

    for (const rec of records) {
      const empId = String(rec[COL_DATA_CSV.empId] || '').trim();
      let workNo = String(rec[COL_DATA_CSV.workNo] || '').trim();
      if (!empId || !workNo) continue;

      // 結合キー正規化：ハイフン（- / － / ～）を統一 → 標準ハイフン（-）に変換
      workNo = workNo.replace(/[－～‐−‑]/g, '-');

      // allWorksWithHours から社員の工番情報を検索
      if (!allWorksWithHours.has(empId)) continue;
      const empWorksMap = allWorksWithHours.get(empId);
      if (!empWorksMap.has(workNo)) continue;

      const allInfo = empWorksMap.get(workNo);
      const hours = Number.isFinite(allInfo.時間) ? allInfo.時間 : 0;

      // 時間が20未満の場合、対象FLGを0に設定（20時間はセーフ）
      if (hours < 20) {
        rec[COL_DATA_CSV.targetFlg] = '0';
        rec[COL_DATA_CSV.reason] = '20時間未満のため';

        // outOfScopeReasons にも反映（ツールチップの対象外案件表示用）
        // 社員ごとに管理するため、社員番号のMapから取得または作成
        if (!outOfScopeReasons.has(empId)) {
          outOfScopeReasons.set(empId, new Map());
        }
        outOfScopeReasons.get(empId).set(workNo, '20時間未満のため');
      }
    }
  }

  // 【Phase 1 v6.0.0】buildRanking() の旧形式呼び出し（後方互換性維持）
  // 新形式: buildRanking(records, masters, unifiedStore, employeeMaster, departmentMaster)
  // 旧形式: buildRanking(records, masters, excluded, allWorks, aiEvaluations, validEmployeeIds, outOfScopeReasons, employeeMaster, projectOverrides, allWorksWithHours, employeeOverrides, departmentMaster, workDetails)
  // → buildRanking() 内で arguments.length と型判別により自動選択
  // 【重要】projectOverrides は workNo キーの Map（unified_store.overrides.projects 由来）
  // 【v3.0】departmentMaster（12番目）を追加：社員属性の部署名参照用
  // 【v5.x】workDetails（13番目）を追加：要件#12, #13 用（工番収支区分・売上額計算）
  let ranking = buildRanking(records, masters, excluded, allWorks, new Map(), validEmployeeIds, outOfScopeReasons, employeeMaster, projectOverrides, allWorksWithHours, employeeOverrides, departmentMaster, workDetails);

  // 検索画面用：全社員情報（対象外も含む）を保存（applyUserOverrides 前）
  const rankingAllEmployees = ranking;
  const rankingByEmpId = new Map(rankingAllEmployees.map(r => [r['社員番号'], r]));

  // Phase 2: employee_master.json の対象フラグを適用（v2.18.1 以降）
  // ビューアー用ランキング：対象者のみ（対象外を除外）
  // 優先度: employee_master.json ベースで判定
  ranking = applyUserOverrides(ranking, employeeMaster, new Map(), employeeOverrides);

  const departments = buildDepartmentSummary(ranking, masters);

  // 検索画面用：全社員情報を構築（対象・対象外問わず）
  // employee_master.json から全社員の部署情報を取得（対象外社員対応）
  // v2.19.1: 削除済み社員の完全非表示化
  // allEmployees は employee_master.json に登録されている社員のみをベースに構築
  // 社員マスタから削除された社員は検索結果から完全に除外される
  const employeeMasterMap = new Map();
  if (employeeMaster && employeeMaster.employees) {
    for (const [empNo, emp] of Object.entries(employeeMaster.employees)) {
      employeeMasterMap.set(empNo, emp);
    }
  }

  // 抽出データ.csv から社員情報を取得するためのマップを構築
  const extractDataMap = new Map();
  for (const record of records) {
    const empId = String(record['社員番号'] || '').trim();
    if (empId && !extractDataMap.has(empId)) {
      extractDataMap.set(empId, record);
    }
  }

  // v2.19.1: allEmployees を employee_master.json をベースに構築
  // employee_master.json に存在しない社員は検索結果から完全に除外
  const allEmployees = Array.from(employeeMasterMap.entries())
    .map(([empNo, masterEmp]) => {
      const rankingRow = rankingByEmpId.get(empNo);
      const extractRecord = extractDataMap.get(empNo);

      // 【緊急修復】ポイント値のNaN処理ガード付きセット
      const getNumericValue = (val) => {
        if (val === null || val === undefined) return 0;
        const num = Number(val);
        return Number.isNaN(num) ? 0 : num;
      };

      // 【抜本修復】社員番号キーの正規化（ゼロ埋め8桁対応）
      // unified_store.json では "00055396"（8桁）で保存されているため、正規化が必須
      const normEmpNo = String(empNo).padStart(8, '0');
      const empOverride = employeeOverrides[normEmpNo] || employeeOverrides[empNo] || {};

      // 【抜本修復】対象フラグ判定：優先度 = overrides > employee_master
      // overrides は unified_store.json の overrides.employees から直接読み込み（管理画面編集済み）
      // employee_master は旧形式（レガシー）、最終的に廃止予定
      const isTarget = isEmployeeTargetEffective(empNo, employeeOverrides, employeeMaster);

      // 部署情報取得（優先順位: ranking > employee_master）
      let deptCd = '';
      let deptName = '';

      if (rankingRow) {
        // 対象者：ranking から取得
        deptCd = rankingRow['部署CD'];
        deptName = rankingRow['部署名'];
      } else {
        // 対象外社員：employee_master から取得
        deptCd = masterEmp.dept_cd || '';
        deptName = masters.departments?.get(masterEmp.dept_cd) || '';
      }

      // 【修復】上長加点：優先度 = overrides > ranking > employee_master
      // overrides（unified_store）が最優先、管理画面編集が最終決定権を持つ
      const jochoKatenFromOverride = getOverrideJochoKaten(empOverride);
      const hasKatenOverride = jochoKatenFromOverride !== undefined;
      const jochoKaten = hasKatenOverride
        ? Number(jochoKatenFromOverride ?? 0)
        : Number(rankingRow ? (rankingRow['上長加点'] || 0) : (masterEmp.jocho_katen || 0));

      // 【修復】対象外理由：優先度 = overrides > employee_master
      // !isTarget（対象外）の場合のみ、理由を取得
      // overrides.outOfScopeReason が管理画面編集済みの理由であり、最優先
      const deficiencyReason = !isTarget
        ? (empOverride.outOfScopeReason || masterEmp.out_of_scope_reason || '')
        : '';

      // 【修復】ポイント値計算（NaNガード付き）
      const kinsitsu = rankingRow ? getNumericValue(rankingRow['品質']) : 0;
      const seisansei = rankingRow ? getNumericValue(rankingRow['生産性']) : 0;
      const shuekiryoku = rankingRow ? getNumericValue(rankingRow['収益力']) : 0;

      // 【修復】評価合計（合計）のリアルタイム再計算ロジック
      // 品質 ＋ 生産性 ＋ 収益力 ＋ 上長加点（手修正値）を正確に計算
      // jochoKaten が overrides（手修正値）の場合、ここで反映される
      const rawTotal = Number(kinsitsu) + Number(seisansei) + Number(shuekiryoku) + Number(jochoKaten);
      const recalculatedTotal = Number(rawTotal.toFixed(2));

      const result = {
        '社員番号': empNo,
        '社員名': masterEmp.emp_name,
        '部署CD': deptCd,
        '部署名': deptName,
        'スキルポジション': rankingRow ? rankingRow['スキルポジション'] : (masterEmp.skill_position || ''),
        '品質': kinsitsu,
        '生産性': seisansei,
        '収益力': shuekiryoku,
        '上長加点': jochoKaten,             // 手修正された加点（例: 10）
        '合計': recalculatedTotal,         // 再計算された合計（例: 142.87）
        '評価合計': recalculatedTotal,     // 画面表示用の評価合計（例: 142.87）
        '対象区分': isTarget ? '対象' : '対象外',
        '不備': !isTarget,
        // 【v5.0.4修復】out_of_scope_reason を allEmployees に含める（詳細編集モーダル表示用）
        'out_of_scope_reason': deficiencyReason,
        // 上長加減点コメント（モーダル入力値。overrides から取得、未入力は空文字）
        '上長加減点コメント': empOverride.jochoKatenComment || '',
      };

      // Step 2: 工番明細を含める（モーダル表示用）
      if (rankingRow) {
        result.details = rankingRow.details || [];
        result.対象外案件 = rankingRow.対象外案件 || [];
      }

      // 【v6.0.0】工番別オーバーライド（projectStatuses）を追加
      // フロントエンドの openEditModal() で工番の理由を表示するために必須
      const projectStatuses = [];
      if (projectOverrides && projectOverrides.size > 0) {
        for (const [workNo, empDict] of projectOverrides.entries()) {
          if (empDict && empDict[normEmpNo]) {
            const projectData = empDict[normEmpNo];
            projectStatuses.push({
              workNo: workNo,
              isTarget: projectData.isTarget,
              reason: projectData.reason || '',
              progress: projectData.progress,
            });
          }
        }
      }
      if (projectStatuses.length > 0) {
        result.projectStatuses = projectStatuses;
      }

      return result;
    });


  const newCache = {
    ranking,
    allEmployees,
    departments,
    // 品質・収益力・賞判定の判定基準（基準pt.csv 由来）をフロントの常時固定表示用に同梱。
    // 【修復】awards を追加: recalculateRanks() で正しい賞判定マスタを参照させるため必須
    masters: { quality: masters.quality, scale: masters.scale, awards: masters.awards },
    config: getDisplayConfig(mode), // v5.5.0: draft/public で分離
    generatedAt: getNowJst(),
    // 一覧表示される全対象者（対象外者を除外後）の人数。
    totalEmployees: ranking.length,
    // インセンティブ対象外者の人数（サマリー表示用）。
    excludedEmployeesCount: excluded.size,
    // 社員マスタ（全社員の統合管理）
    employeeMaster,
  };

  if (mode === 'public') {
    cachePublic = newCache;
  } else {
    cacheDraft = newCache;
  }

  // 集計結果は統合ストアへ書き戻さない（D-7）。CSV 出力は下書きの集計結果（キャッシュ）から作る。
  // 統合ストアに同じ内容を複製すると、2 か所の情報が食い違う恐れがあるため。

  // 【v7.1.0】集計.csv 自動生成処理の完全停止
  // 理由：サーバー起動時に集計.csv を上書きすると、手修正データ（unified_store.json や overrides）と矛盾が生じる
  // ユーザーが CSV を手動取り込みするまで、既存の下書き集計.csv を保全する
  // 集計.csv は下書きのポイント計算に影響しないため（buildRanking() 時点で集計済み）、自動生成不要

  // データ読み込み・初期化完了ログ
  const targetCount = newCache.ranking ? newCache.ranking.length : 0;
  const awardees = newCache.ranking ? newCache.ranking.filter(r => r.賞キー && r.賞キー !== 'none').length : 0;
  console.log(`[${mode}] データ初期化完了: 対象者 ${targetCount} 人, 受賞者 ${awardees} 人`);

  return newCache;
}

/** 本番公開用キャッシュを返す（未生成なら生成）。表示設定は毎回最新を反映する。 */
function getRanking() {
  if (!cachePublic) reload('public');
  // 管理画面から保存された表示設定（タイトル・集計期間）を再集計なしで即反映する。
  cachePublic.config = getDisplayConfig('public'); // v5.5.0: public の設定を使用
  return cachePublic;
}

/** 下書き用キャッシュを返す（未生成なら生成）。表示設定は毎回最新を反映する。 */
function getDraftRanking() {
  if (!cacheDraft) reload('draft');
  // 管理画面から保存された表示設定（タイトル・集計期間）を再集計なしで即反映する。
  cacheDraft.config = getDisplayConfig('draft'); // v5.5.0: draft の設定を使用
  return cacheDraft;
}

/**
 * draft キャッシュと CSV を public へコピーする（公開処理）。
 * 下書きデータ（ファイル＋キャッシュ）を本番公開データへ反映させ、一般ユーザーに見えるようにする。
 * employee_master.json も一緒にコピー（マスタの同期）。
 */
/**
 * 本番公開（下書き → 公開）。
 *  1. 公開対象を検証する（下書きの統合ストア・マスタ・JSON の形式）。不正なら公開側は変更せず中止する。
 *  2. 現在の公開データを data/backup/publish/ に退避する。失敗したら公開を中止する（公開側は未変更）。
 *  3. 一時ファイルに書き出す（ここで失敗しても公開側は変わらない）。
 *  4. 公開側に置き換える（既存ファイルは .prev に退避）。
 *  5. 公開キャッシュを再読込する。失敗したら公開前の状態に戻す（下書きの内容は公開側に使わない）。
 * 戻り値: 公開側のキャッシュ（backupDir: 退避先のフォルダ）
 */
function publishDraft() {
  if (!cacheDraft) {
    throw new Error('下書きデータが生成されていません');
  }

  const publishedAt = getNowJst();
  const plan = buildPublishPlan(publishedAt); // 検証込み。失敗時は例外（公開側は未変更）

  // 0) 現在の公開データを退避する（失敗時は公開側に触れずに中止）
  let backupDir;
  try {
    backupDir = backupPublishedData(plan, publishedAt);
  } catch (err) {
    throw new Error(`公開を中止しました（公開前のバックアップに失敗。公開側は変更していません）: ${err.message}`);
  }

  // 1) 一時ファイルに書き出す
  try {
    for (const item of plan) {
      ensureDirectoryExists(path.dirname(item.dst));
      item.tmp = `${item.dst}.staged-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      if (item.content !== undefined) {
        fs.writeFileSync(item.tmp, item.content, 'utf8');
      } else {
        fs.copyFileSync(item.src, item.tmp);
      }
    }
  } catch (err) {
    removePublishTempFiles(plan);
    throw new Error(`公開を中止しました（公開側は変更していません）: ${err.message}`);
  }

  // 2) 公開側に置き換える
  try {
    for (const item of plan) {
      if (fs.existsSync(item.dst)) {
        item.prev = `${item.dst}.prev`;
        fs.renameSync(item.dst, item.prev);
      }
      fs.renameSync(item.tmp, item.dst);
      item.committed = true;
    }
  } catch (err) {
    rollbackPublish(plan);
    throw new Error(`公開に失敗しました（公開前の状態に戻しました）: ${err.message}`);
  }

  // 3) 公開キャッシュを再読込する（失敗時は公開前の状態に戻す。下書きの内容は使わない）
  try {
    reload('public');
  } catch (err) {
    rollbackPublish(plan);
    throw new Error(`公開キャッシュの更新に失敗しました（公開前の状態に戻しました）: ${err.message}`);
  }

  // 4) 退避した旧ファイルを削除する
  for (const item of plan) {
    if (item.prev && fs.existsSync(item.prev)) {
      fs.unlinkSync(item.prev);
    }
  }

  // 5) 古い退避データを整理する（公開は成功済みのため、失敗しても公開結果は変えない）
  pruneOldPublishBackups();

  return { ...cachePublic, backupDir };
}

/**
 * 公開対象のうち、公開側に現存するファイルを退避フォルダへコピーする。
 * フォルダ名は公開時刻（yyyyMMddHHmmssSSS）。構成は公開側と同じ（master/ 配下も維持）。
 * 公開側に無いファイル（初回公開など）はコピーせず、マニフェストにも含めない。
 * 途中で失敗したら退避フォルダを削除して例外を投げる。
 * @param {Array<{dst: string}>} plan - buildPublishPlan() の結果
 * @param {string} publishedAt - 公開日時（ISO 文字列）
 * @param {string} [backupRoot=PUBLISH_BACKUP_DIR] - 退避先の親フォルダ
 * @returns {string} 作成した退避フォルダの絶対パス
 */
function backupPublishedData(plan, publishedAt, backupRoot = PUBLISH_BACKUP_DIR) {
  const folderName = publishedAt.replace(/\D/g, '').slice(0, 17);
  const backupDir = path.join(backupRoot, folderName);
  const copiedFiles = [];

  try {
    ensureDirectoryExists(backupDir);
    for (const item of plan) {
      if (!fs.existsSync(item.dst)) continue;
      const relative = path.relative(PUBLIC_DATA_DIR, item.dst);
      const target = path.join(backupDir, relative);
      ensureDirectoryExists(path.dirname(target));
      fs.copyFileSync(item.dst, target);
      copiedFiles.push(relative.split(path.sep).join('/')); // manifest は OS によらず / 区切り
    }
    const manifest = {
      publishedAt,
      publishedFrom: 'draft',
      backedUpAt: getNowJst(),
      files: copiedFiles,
    };
    fs.writeFileSync(path.join(backupDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  } catch (err) {
    fs.rmSync(backupDir, { recursive: true, force: true });
    throw err;
  }

  return backupDir;
}

/**
 * 退避フォルダを新しい順に PUBLISH_BACKUP_KEEP 世代まで残し、古いものを削除する。
 * @param {string} [backupRoot=PUBLISH_BACKUP_DIR] - 退避先の親フォルダ
 */
function pruneOldPublishBackups(backupRoot = PUBLISH_BACKUP_DIR) {
  try {
    if (!fs.existsSync(backupRoot)) return;
    const folders = fs.readdirSync(backupRoot)
      .filter(name => /^\d{17}$/.test(name) && fs.statSync(path.join(backupRoot, name)).isDirectory())
      .sort()
      .reverse();
    for (const name of folders.slice(PUBLISH_BACKUP_KEEP)) {
      fs.rmSync(path.join(backupRoot, name), { recursive: true, force: true });
    }
  } catch (err) {
    console.warn(`[Publish Backup] 古い退避データの整理に失敗: ${err.message}`);
  }
}

/**
 * 公開対象（コピー元・コピー先・内容）を組み立て、形式を検証する。
 * 公開側には一切書き込まない。
 * @param {string} publishedAt - 公開日時（ISO 文字列）
 * @returns {Array<{src?: string, dst: string, content?: string}>}
 */
function buildPublishPlan(publishedAt) {
  const plan = [];

  const draftPaths = getCsvPaths('draft');
  const publicPaths = getCsvPaths('public');
  // CSV（抽出データ(ALL).csv）。集計.csv は v7.2.0 で廃止
  for (const [src, dst] of [[draftPaths.master, publicPaths.master], [draftPaths.extractAll, publicPaths.extractAll]]) {
    if (fs.existsSync(src)) plan.push({ src, dst });
  }

  // 統合ストア（必須）。公開日時と公開元を記録する（旧 copyBetweenModes と同じ内容）
  const draftStorePath = path.join(DRAFT_DATA_DIR, 'unified_store.json');
  if (!fs.existsSync(draftStorePath)) {
    throw new Error('公開を中止しました: 下書きの unified_store.json がありません');
  }
  let draftStore;
  try {
    draftStore = JSON.parse(fs.readFileSync(draftStorePath, 'utf8'));
    validateUnifiedStore(draftStore);
  } catch (err) {
    throw new Error(`公開を中止しました: 下書きの unified_store.json が不正です（${err.message}）`);
  }
  const publishedStore = {
    ...draftStore,
    metadata: { ...draftStore.metadata, publishedAt, publishedFrom: 'draft' },
  };
  plan.push({
    dst: path.join(PUBLIC_DATA_DIR, 'unified_store.json'),
    content: JSON.stringify(publishedStore, null, 2),
  });

  // 社員マスタ（JSON の形式を確認）
  const draftEmpMaster = path.join(DRAFT_DATA_DIR, 'employee_master.json');
  if (fs.existsSync(draftEmpMaster)) {
    try {
      JSON.parse(fs.readFileSync(draftEmpMaster, 'utf8'));
    } catch (err) {
      throw new Error(`公開を中止しました: 下書きの employee_master.json が不正です（${err.message}）`);
    }
    plan.push({ src: draftEmpMaster, dst: path.join(PUBLIC_DATA_DIR, 'employee_master.json') });
  }

  // マスタ JSON（部署・品質・規模・賞・受賞者情報・ルール）。品質・規模・賞・部署は完全性も確認する
  const draftMasterDir = path.join(DRAFT_DATA_DIR, 'master');
  const publicMasterDir = path.join(PUBLIC_DATA_DIR, 'master');
  if (fs.existsSync(draftMasterDir)) {
    const masters = loadMastersFromJson(draftMasterDir);
    const check = validateMastersJson(masters);
    if (!check.ok) {
      throw new Error(`公開を中止しました: 下書きのマスタが不完全です（${check.errors.join(' ')}）`);
    }
    const masterFiles = [
      'department_master.json',
      'quality_point_master.json',
      'scale_point_master.json',
      'award_master.json',
      'awardee_info.json', // v4.1.0: 受賞者情報
      'rules.json', // v7.2.10: ルール設定の draft/public 分離
    ];
    for (const masterFile of masterFiles) {
      const src = path.join(draftMasterDir, masterFile);
      if (!fs.existsSync(src)) continue;
      try {
        JSON.parse(fs.readFileSync(src, 'utf8'));
      } catch (err) {
        throw new Error(`公開を中止しました: 下書きの ${masterFile} が不正です（${err.message}）`);
      }
      plan.push({ src, dst: path.join(publicMasterDir, masterFile) });
    }
  }

  // 表示設定（公開日時を記録する）
  const draftConfigFile = path.join(DRAFT_DATA_DIR, 'display-config.json');
  if (fs.existsSync(draftConfigFile)) {
    let config;
    try {
      config = JSON.parse(fs.readFileSync(draftConfigFile, 'utf8'));
    } catch (err) {
      throw new Error(`公開を中止しました: 下書きの display-config.json が不正です（${err.message}）`);
    }
    config.updatedAt = publishedAt;
    plan.push({
      dst: path.join(PUBLIC_DATA_DIR, 'display-config.json'),
      content: JSON.stringify(config, null, 2),
    });
  }

  return plan;
}

/** 一時ファイルを削除する（残っているものだけ） */
function removePublishTempFiles(plan) {
  for (const item of plan) {
    if (item.tmp && fs.existsSync(item.tmp)) {
      try { fs.unlinkSync(item.tmp); } catch (_) { /* 掃除の失敗は無視 */ }
    }
  }
}

/**
 * 公開前の状態に戻す。
 * 退避した旧ファイルは元に戻し、新しく置いたファイルは削除する。
 */
function rollbackPublish(plan) {
  for (const item of plan) {
    try {
      if (item.committed && fs.existsSync(item.dst)) {
        fs.unlinkSync(item.dst);
      }
      if (item.prev && fs.existsSync(item.prev)) {
        fs.renameSync(item.prev, item.dst);
      }
    } catch (err) {
      console.error(`公開の巻き戻しに失敗: ${item.dst}: ${err.message}`);
    }
  }
  removePublishTempFiles(plan);
}

/**
 * ディレクトリが存在しなければ作成する。
 */
function ensureDirectoryExists(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

/**
 * サーバー起動時の初期化
 * 本番公開データのキャッシュを初期化し、一般ユーザーにはこのデータが表示される
 */
function initializeCache() {
  // public キャッシュを先に初期化（draft がここからコピーすることになるため）
  if (!cachePublic) {
    reload('public');
  }

  // draft キャッシュの初期化（管理画面の最初のロード用）
  // この時点で public は既に初期化済みなので、コピーが成功する
  if (!cacheDraft) {
    reload('draft');
  }
}

module.exports = {
  getRanking,
  getDraftRanking,
  publishDraft,
  backupPublishedData,
  pruneOldPublishBackups,
  PUBLISH_BACKUP_DIR,
  reload,
  recalculateDraft,
  applyUserOverrides,
  initializeCache,
  getCsvPaths,
  MASTER_CSV,
  EXTRACT_ALL_CSV,
  DRAFT_MASTER_CSV,
  DRAFT_EXTRACT_ALL_CSV,
  PUBLIC_DATA_DIR,
  DRAFT_DATA_DIR,
};
