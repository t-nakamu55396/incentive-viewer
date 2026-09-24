'use strict';

const fs = require('fs');
const path = require('path');
const { loadCsvObjects } = require('./data/csvLoader');
const { loadMastersAuto, validateMastersJson } = require('./data/masters');
// 【v5.0.4修復】loadDeficiencyReasons 削除（不備理由廃止）
const { loadExcludedEmployees, loadValidEmployeeIds, loadAiEvaluations, loadTargetFlags } = require('./data/shuukei');
const { loadAllExtract, loadOutOfScopeReasons, loadAllExtractWithHours, loadAllExtractWorkDetails, loadFilteredRecordsFromAll } = require('./data/extractAll');
const { buildRanking, rankingToCsv, csvRowsToText } = require('./scoring/aggregate');
const { buildDepartmentSummary } = require('./scoring/departmentSummary');
const { getDisplayConfig } = require('./config');
const { buildEmployeeMaster, loadEmployeeMaster } = require('./data/employeeMasterBuilder');

/**
 * ランキングサービス
 * 起動時にCSVを読み込み・集計し、結果をメモリにキャッシュする（ローカルアプリ前提）。
 * draft/public の2つのデータセットを独立管理し、管理者が公開を制御できる。
 */

// CSVは data/ に集約。DATA_DIR は環境変数で上書き可能（Dockerのボリュームマウント先と揃える）。
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const PUBLIC_DATA_DIR = path.join(DATA_DIR, 'public');
const DRAFT_DATA_DIR = path.join(DATA_DIR, 'draft');

// 本番公開用・下書き用 CSV パスの取得関数
// 【v6.0.0】data フィールド削除：抽出データ.csv は廃止、extractAll（抽出データ(ALL).csv）から動的抽出に一本化
function getCsvPaths(mode = 'public') {
  const dir = mode === 'public' ? PUBLIC_DATA_DIR : DRAFT_DATA_DIR;
  return {
    // data: path.join(dir, '抽出データ.csv'),  // 【v6.0.0廃止】extractAll から動的抽出に統一
    master: path.join(dir, '基準pt.csv'),
    shuukei: path.join(dir, '集計.csv'),
    extractAll: path.join(dir, '抽出データ(ALL).csv'),
  };
}

// 本番公開用・下書き用 CSV パス（公開用は初期化時に）
// 【v6.0.0廃止】DATA_CSV, DRAFT_DATA_CSV は extractAll から動的抽出に統一
// const DATA_CSV = path.join(PUBLIC_DATA_DIR, '抽出データ.csv');  // 【v6.0.0廃止】
const MASTER_CSV = path.join(PUBLIC_DATA_DIR, '基準pt.csv');
const SHUUKEI_CSV = path.join(PUBLIC_DATA_DIR, '集計.csv');
const EXTRACT_ALL_CSV = path.join(PUBLIC_DATA_DIR, '抽出データ(ALL).csv');

// draft 用 CSV パス定義
// const DRAFT_DATA_CSV = path.join(DRAFT_DATA_DIR, '抽出データ.csv');  // 【v6.0.0廃止】
const DRAFT_MASTER_CSV = path.join(DRAFT_DATA_DIR, '基準pt.csv');
const DRAFT_SHUUKEI_CSV = path.join(DRAFT_DATA_DIR, '集計.csv');
const DRAFT_EXTRACT_ALL_CSV = path.join(DRAFT_DATA_DIR, '抽出データ(ALL).csv');

// 【v3.0】部署マスタファイルのパス定義
function getDepartmentMasterPath(mode = 'public') {
  const dir = mode === 'public' ? PUBLIC_DATA_DIR : DRAFT_DATA_DIR;
  return path.join(dir, 'master', 'department_master.json');
}

// draft/public のキャッシュ
let cachePublic = null;
let cacheDraft = null;

/**
 * ユーザーオーバーライド（手修正データ）を適用する重要な処理。
 *
 * 処理フロー:
 * 1. CSV データから buildRanking() で初期ランキング生成（全社員）
 * 2. user_overrides.json を読み込む
 * 3. 各社員に対して上長加点（johoKaten）を適用・上書き
 * 4. isTarget が false の社員をランキングから除外（filter）
 * 5. recalculateRanks() で対象外除外後に1から連番で順位を採番
 * 6. 対象者のみのランキングが確定
 *
 * 注意：
 * - この関数は draft キャッシュ生成時のみ実行（public には適用されない）
 * - CSV ファイルを変更せず、メモリ上のランキング配列のみ変更
 * - isTarget の変更は社員の対象/対象外判定を完全に置き換える
 *
 * @param {Array} ranking - CSV 由来の初期ランキング配列（全社員）
 * @returns {Array} オーバーライド適用済みランキング（対象外は除外済み、1～連番採番）
 */
/**
 * employee_master.json の対象フラグを適用してランキングをフィルタリング（v2.18.1 以降の新仕様）
 * ランキングから対象外に設定された社員を除外する。対象と判定された社員は0ptでも掲載される。
 * @param {Array} ranking - ランキング配列
 * @param {Object} employeeMaster - employee_master.json のデータ
 * @param {Map<string,string>} targetFlags - 集計.csv から読み込んだ 社員番号 → 対象フラグ（参考用、レガシー互換性）
 * @returns {Array} 対象外を除外したランキング
 */
function applyUserOverrides(ranking, employeeMaster = null, targetFlags = new Map()) {
  if (!ranking || ranking.length === 0) return ranking;

  // employee_master.json から対象/対象外を判定（優先度: employee_master > targetFlags）
  const employeeMasterMap = new Map();
  if (employeeMaster && employeeMaster.employees) {
    for (const [empNo, emp] of Object.entries(employeeMaster.employees)) {
      employeeMasterMap.set(empNo, emp);
    }
  }

  let result = ranking.filter((emp) => {
    const empNo = emp['社員番号'];

    // 優先度: employee_master > targetFlags > 削除判定
    if (employeeMasterMap.has(empNo)) {
      const masterEmp = employeeMasterMap.get(empNo);
      if (masterEmp.target_type === '対象外') {
        console.log(`[applyUserOverrides] 対象外を除外: ${empNo}（${emp['社員名']}）`);
        return false;
      }
      return true; // employee_master で対象なら含める
    }

    // v2.18.2: employee_master.json に存在しない（削除された）社員を除外
    // employee_master.json が真実のソースなので、ここに記載なし = 削除対象
    console.log(`[applyUserOverrides] 削除済み社員を除外: ${empNo}（${emp['社員名']}）`);
    return false;
  });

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
 * 処理フロー（recalculateDraft → reload('draft') の内部処理）:
 * 1. cacheDraft = null でクリア
 * 2. reload('draft') を実行：
 *    - CSV ファイル群（抽出データ.csv 等）を読み込む
 *    - buildEmployeeMaster() で employee_master.json を再生成（CSV 変更検知）
 *    - buildRanking() で初期ランキング生成
 *    - applyUserOverrides() で user_overrides.json を適用
 *    - 対象外社員を除外、1 から連番で順位を採番
 *    - 新しい cacheDraft を生成
 * 3. 一般ユーザーに見える public キャッシュは変更されない
 *    （管理者が「本番公開」ボタンを押すまで）
 *
 * 注意:
 * - rebuild() は非同期ではなく同期処理（即座に完了）
 * - エラー発生時は throw される（呼び出し元で キャッチ必須）
 * - CSV ファイル操作はなし（user_overrides.json のみ更新済み）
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
 * 処理フロー（マスター分離方式の実装）:
 * 1. CSV ファイル読み込み（data/public or data/draft）
 *    - 抽出データ.csv → buildRanking() 入力
 *    - 基準pt.csv → マスターデータ（賞判定等）
 *    - 集計.csv → 不備理由、有効社員フィルタ、AI評価
 *    - 抽出データ(ALL).csv → 対象外案件判定
 *
 * 2. buildRanking() で初期ランキング生成
 *    - すべての社員でランキング作成（品質・生産性・収益力計算）
 *    - 対象FLG=0 の社員も「不備」としてランキングに含める
 *    - 対象外者（集計.csv の対象外リスト）は除外
 *
 * 3. user_overrides.json の適用（draft モードのみ）
 *    - mode === 'draft' のみ applyUserOverrides() を実行
 *    - mode === 'public' には適用しない（本番データ保全）
 *    - isTarget = false の社員をランキングから除外
 *    - 上長加点を上書き
 *    - recalculateRanks() で対象外除外後に 1 から連番で採番
 *
 * 4. 検索画面用に全社員（対象・対象外両方）を allEmployees に構築
 *    - user_overrides.json の isTarget 状態を反映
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
  // 【v6.0.0廃止】const dataCsvPath = csvPaths.data;  // extractAll から動的抽出に統一
  const masterCsvPath = csvPaths.master;
  const shuukeiCsvPath = csvPaths.shuukei;
  const extractAllCsvPath = csvPaths.extractAll;

  // 本番公開モードで初回読み込みの場合、data/ 直下にファイルが存在しれば public/ へコピー
  // 【v6.0.0廃止】抽出データ.csv は不要（extractAll から動的抽出に統一）
  if (mode === 'public' && !fs.existsSync(PUBLIC_DATA_DIR)) {
    fs.mkdirSync(PUBLIC_DATA_DIR, { recursive: true });
    // const legacyDataCsv = path.join(DATA_DIR, '抽出データ.csv');  // 【v6.0.0廃止】
    const legacyMasterCsv = path.join(DATA_DIR, '基準pt.csv');
    const legacyShuukeiCsv = path.join(DATA_DIR, '集計.csv');
    const legacyExtractAllCsv = path.join(DATA_DIR, '抽出データ(ALL).csv');
    // if (fs.existsSync(legacyDataCsv)) fs.copyFileSync(legacyDataCsv, dataCsvPath);  // 【v6.0.0廃止】
    if (fs.existsSync(legacyMasterCsv)) fs.copyFileSync(legacyMasterCsv, masterCsvPath);
    if (fs.existsSync(legacyShuukeiCsv)) fs.copyFileSync(legacyShuukeiCsv, shuukeiCsvPath);
    if (fs.existsSync(legacyExtractAllCsv)) fs.copyFileSync(legacyExtractAllCsv, extractAllCsvPath);
  }

  // ディレクトリが無ければ作成・初期化（draft mode）
  // または、必要なファイルが不足していれば public からコピー
  // 【v6.0.0廃止】抽出データ.csv は不要（extractAll から動的抽出に統一）
  const csvNames = ['基準pt.csv', '集計.csv', '抽出データ(ALL).csv'];  // 抽出データ.csv 削除
  const masterFiles = ['基準pt.csv', '集計.csv', '抽出データ(ALL).csv'];
  const needsInitialization = mode === 'draft' &&
    (!fs.existsSync(DRAFT_DATA_DIR) ||
     masterFiles.some(f => !fs.existsSync(path.join(DRAFT_DATA_DIR, f))));

  if (needsInitialization) {
    if (!fs.existsSync(DRAFT_DATA_DIR)) {
      fs.mkdirSync(DRAFT_DATA_DIR, { recursive: true });
      console.log(`[${new Date().toISOString()}] draft フォルダを作成しました: ${DRAFT_DATA_DIR}`);
    }

    // public フォルダからマスタファイルをコピー（初期化）
    for (const csvName of csvNames) {
      const publicPath = path.join(PUBLIC_DATA_DIR, csvName);
      const draftPath = path.join(DRAFT_DATA_DIR, csvName);
      if (fs.existsSync(publicPath)) {
        fs.copyFileSync(publicPath, draftPath);
        console.log(`[${new Date().toISOString()}] ${csvName} を public → draft へコピーしました`);
      } else {
        console.warn(`[${new Date().toISOString()}] ${csvName} が public に見つかりません: ${publicPath}`);
      }
    }
  }

  // 【v2.19.0】employee_master.json の生成・更新ロジック
  // 初回起動時のみ buildEmployeeMaster() を実行。一度ファイルが物理的に存在したら、
  // その後は他のCSV（抽出データ.csv、集計.csv等）をアップロード・再集計しても
  // employee_master.json を絶対に上書き・変更しない。
  // 社員マスタの修正は「社員マスタ.csv」アップロード（routes/api.js の employee-master 処理）でのみ行う。
  // 【v6.0.0修正】extractAll.csv からフィルタリングしたレコード配列を使用
  const masterJsonPath = path.join(dir, 'employee_master.json');
  if (!fs.existsSync(masterJsonPath)) {
    if (fs.existsSync(extractAllCsvPath) && fs.existsSync(shuukeiCsvPath)) {
      try {
        // extractAll.csv からフィルタリング済みレコードを取得
        const { records: filteredRecords } = loadFilteredRecordsFromAll(extractAllCsvPath);
        buildEmployeeMaster(filteredRecords, shuukeiCsvPath, masterCsvPath, masterJsonPath);
        console.log(`[${new Date().toISOString()}] [${mode}] 初回起動: employee_master.json を生成しました（${filteredRecords.length}件）`);
      } catch (err) {
        console.warn(`[${mode}] employee_master.json の生成に失敗（スキップします）:`, err.message);
      }
    }
  } else {
    // employee_master.json が既に存在する場合は、再生成を行わない
    console.log(`[${new Date().toISOString()}] [${mode}] employee_master.json は既に存在するため、上書きしません（手修正は社員マスタ.csvアップロード機能を使用してください）`);
  }

  // 【v6.0.0】抽出データ.csv 廃止：extractAll から動的抽出に統一
  const { records } = loadFilteredRecordsFromAll(extractAllCsvPath);
  const masterJsonDir = path.join(dir, 'master');
  const masters = loadMastersAuto(masterJsonDir, masterCsvPath);

  // 【v3.1.0】マスタの完全性を検証
  const masterValidation = validateMastersJson(masters);
  if (!masterValidation.ok) {
    console.warn(`⚠️ [${mode}] マスタの検証に警告があります:`);
    masterValidation.errors.forEach(err => console.warn(`  ${err}`));
    // ⚠️ 警告のみ（エラーではなく継続）
  }

  // 集計.csv は無くても動作させる（対象外者除外・有効社員フィルタリングが無効になるだけ）。
  // 【v5.0.4修復】不備理由は廃止（employee_master.json の out_of_scope_reason を使用）
  let excluded = new Set();
  let validEmployeeIds = new Set(); // 有効な社員番号（集計.csv の社員マスタ）
  if (fs.existsSync(shuukeiCsvPath)) {
    try {
      excluded = loadExcludedEmployees(shuukeiCsvPath);
      validEmployeeIds = loadValidEmployeeIds(shuukeiCsvPath);
    } catch (e) {
      console.warn(`${mode} の集計.csv の読み込みに失敗（対象外者除外・有効社員フィルタリングなしで継続）:`, e.message);
    }
  }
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
  // 【v6.0.0廃止】抽出データ.csv から対象外理由を読み込む処理は削除
  // 対象外理由は employee_master.json の out_of_scope_reason から取得
  let outOfScopeReasons = new Map();  // 空Mapで初期化（後方互換性のため保持）
  // AI評価は集計.csv から読み込む（AI評価列が無い場合は空Mapが返される）。
  let aiEvaluations = new Map();
  if (fs.existsSync(shuukeiCsvPath)) {
    try {
      aiEvaluations = loadAiEvaluations(shuukeiCsvPath);
    } catch (e) {
      console.warn(`${mode} の集計.csv のAI評価読み込みに失敗（AI評価表示なしで継続）:`, e.message);
    }
  }
  // 対象フラグを集計.csv から読み込む（v2.18.0 以降）
  // 集計.csv の「支給対象区分」列から 社員番号 → "対象"/"対象外" のMapを構築
  let targetFlags = new Map();
  if (fs.existsSync(shuukeiCsvPath)) {
    try {
      targetFlags = loadTargetFlags(shuukeiCsvPath);
      console.log(`${mode} モード: 集計.csv から ${targetFlags.size} 件の対象フラグを読み込みました`);
    } catch (e) {
      console.warn(`${mode} の集計.csv の対象フラグ読み込みに失敗（フィルタリングなしで継続）:`, e.message);
    }
  }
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
      console.log(`[${mode}] department_master.json を読み込みました: ${departmentMaster.items?.length || 0} 件の部署`);
    } catch (err) {
      console.warn(`[${mode}] department_master.json の読み込みに失敗（プレースホルダーテキストで対応）: ${err.message}`);
      departmentMaster = { items: [] };  // 空の配列で継続
    }
  } else {
    console.warn(`[${mode}] department_master.json が見つかりません（${departmentMasterPath}）。プレースホルダーテキストで対応します`);
    departmentMaster = { items: [] };
  }

  // v2.18.1: employee_master.json の全対象者を validEmployeeIds に追加
  // これにより、集計.csv に記載されていない対象者も集計対象に含める
  if (employeeMaster && employeeMaster.employees) {
    for (const [empNo, emp] of Object.entries(employeeMaster.employees)) {
      if (emp.target_type === '対象') {
        validEmployeeIds.add(empNo);
      }
    }
    const targetCount = Array.from(validEmployeeIds).length;
    console.log(`${mode} モード: employee_master.json から対象者を追加しました。集計対象: ${targetCount} 人`);
  }

  // Step 2: 【抜本修復】unified_store.json から overrides を読み込む（一本化）
  // unified_store は唯一の真実のソース（Single Source of Truth）
  // employee_master.json や user_overrides.json への個別依存を完全廃止
  let projectOverrides = new Map();
  let employeeOverrides = {};

  // 【抜本修復】unified_store.json から overrides を同期的に読み込む（優先）
  const { loadUnifiedStoreSync } = require('./data/unifiedStoreLoader');
  if (mode === 'draft') {
    try {
      const unifiedStore = loadUnifiedStoreSync('draft');
      if (unifiedStore && unifiedStore.overrides) {
        // overrides.employees を読み込み（社員対象/上長加点/対象外理由）
        if (unifiedStore.overrides.employees) {
          employeeOverrides = unifiedStore.overrides.employees;
          console.log(`[${mode}] 【抜本修復】unified_store.json から ${Object.keys(employeeOverrides).length} 件の社員 overrides を読み込みました`);
        }

        // 【Phase 1】overrides.projects を読み込み（工番別対象/理由、工番キーの Map に変換）
        if (unifiedStore.overrides.projects) {
          for (const [workNo, empDict] of Object.entries(unifiedStore.overrides.projects)) {
            // 構造: projectOverrides[workNo] = {empId: {isTarget, reason, progress}}
            // buildRanking() では projectOverridesMap.get(workNo_str)[empId] で参照
            projectOverrides.set(workNo, empDict);
          }
          if (projectOverrides.size > 0) {
            console.log(`[${mode}] 【Phase 1】unified_store.json から ${projectOverrides.size} 件の工番 overrides を読み込みました`);
          }
        }
      }
    } catch (err) {
      console.error(`[${mode}] 【抜本修復】unified_store.json の読み込みに失敗しました: ${err.message}`);
      console.error('    unified_store.json が存在しないか、形式が不正です。');
      console.error('    >> 対応: node scripts/v5-migration/initializeUnifiedStore.js draft を実行してください');
      // エラーで継続（overrides 無しで動作）
    }
  }

  // 【v6.0.0削減】v3.4.0: 抽出データ.csv の対象FLGをデフォルト値で設定（ALL ベース）
  // 要件: 抽出データ.csv と抽出データ(ALL).csv の両方に存在するレコードが対象
  // ALL の「時間」が20以下の場合は、CSV の対象FLG=0に変更。
  // ALL の「時間」が20未満の場合は、対象外理由に「20時間未満のため」を設定
  // 【修復】社員ごとに異なる時間を考慮（同じ工番でも社員により異なる理由を設定）
  if (allWorksWithHours.size > 0) {
    const COL_DATA_CSV = {
      empId: '社員番号',
      workNo: '工番',
      targetFlg: '対象FLG',
      reason: '対象外理由',
    };

    console.log(`[${mode}] 【v6.0.0】抽出データ(ALL).csv から読み込んだ社員数: ${allWorksWithHours.size}`);

    let debugModifiedRecords = [];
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

      // 時間が20以下の場合、対象FLGを0に設定
      if (hours <= 20) {
        const beforeFlg = String(rec[COL_DATA_CSV.targetFlg] || '').trim();
        rec[COL_DATA_CSV.targetFlg] = '0';

        // ログ用の詳細情報を記録
        const modRecord = {
          empId,
          workNo,
          hours,
          before: beforeFlg || '未設定',
          after: '0',
          reasonSet: false,
        };

        // 時間が20未満の場合、対象外理由を設定
        if (hours < 20) {
          rec[COL_DATA_CSV.reason] = '20時間未満のため';
          modRecord.reasonSet = true;
          // outOfScopeReasons にも反映（ツールチップの対象外案件表示用）
          // 社員ごとに管理するため、社員番号のMapから取得または作成
          if (!outOfScopeReasons.has(empId)) {
            outOfScopeReasons.set(empId, new Map());
          }
          outOfScopeReasons.get(empId).set(workNo, '20時間未満のため');
        }

        debugModifiedRecords.push(modRecord);
      }
    }

  } else {
    console.log(`[${mode}] 【v6.0.0】allWorksWithHours が空です（抽出データ(ALL).csv の読み込み失敗？）`);
  }

  // 【Phase 1 v6.0.0】buildRanking() の旧形式呼び出し（後方互換性維持）
  // 新形式: buildRanking(records, masters, unifiedStore, employeeMaster, departmentMaster)
  // 旧形式: buildRanking(records, masters, excluded, allWorks, aiEvaluations, validEmployeeIds, outOfScopeReasons, employeeMaster, projectOverrides, allWorksWithHours, employeeOverrides, departmentMaster, workDetails)
  // → buildRanking() 内で arguments.length と型判別により自動選択
  // 【重要】projectOverrides は workNo キーの Map（unified_store.overrides.projects 由来）
  // 【v3.0】departmentMaster（12番目）を追加：社員属性の部署名参照用
  // 【v5.x】workDetails（13番目）を追加：要件#12, #13 用（工番収支区分・売上額計算）
  let ranking = buildRanking(records, masters, excluded, allWorks, aiEvaluations, validEmployeeIds, outOfScopeReasons, employeeMaster, projectOverrides, allWorksWithHours, employeeOverrides, departmentMaster, workDetails);

  // 【デバッグ】buildRanking() の出力を確認
  const debugEmp = ranking.find(r => r.社員番号 === '00055396');

  // 検索画面用：全社員情報（対象外も含む）を保存（applyUserOverrides 前）
  const rankingAllEmployees = ranking;
  const rankingByEmpId = new Map(rankingAllEmployees.map(r => [r['社員番号'], r]));

  // Phase 2: employee_master.json の対象フラグを適用（v2.18.1 以降）
  // ビューアー用ランキング：対象者のみ（対象外を除外）
  // 優先度: employee_master > targetFlags（集計.csv）
  ranking = applyUserOverrides(ranking, employeeMaster, targetFlags);

  const departments = buildDepartmentSummary(ranking, masters);

  // 検索画面用：全社員情報を構築（対象・対象外問わず）
  // Step 2: 既に projectOverrides で user_overrides.json を読み込んでいるため、
  // ここでは別途読み込みを行わず、projectOverrides をそのまま使用
  let userOverrides = {};
  if (projectOverrides && projectOverrides.size > 0) {
    // projectOverrides を userOverrides 互換形式に変換（後続コード互換性のため）
    for (const [empNo, empData] of projectOverrides.entries()) {
      userOverrides[empNo] = empData;
    }
  }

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
      const hasTargetOverride = empOverride.hasOwnProperty('isTarget');
      const isTarget = hasTargetOverride
        ? Boolean(empOverride.isTarget)
        : (masterEmp.target_type === '対象');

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
      const hasKatenOverride = empOverride.hasOwnProperty('johoKaten') || empOverride.hasOwnProperty('jochoKaten');
      const jochoKatenFromOverride = empOverride.johoKaten ?? empOverride.jochoKaten;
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
    // 品質・収益力の判定基準（基準pt.csv 由来）をフロントの常時固定表示用に同梱。
    masters: { quality: masters.quality, scale: masters.scale },
    config: getDisplayConfig(mode), // v5.5.0: draft/public で分離
    generatedAt: new Date().toISOString(),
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

  // 【緊急修復】unified_store.json の rankings.byEmpNo を非同期で更新（バックグラウンド）
  if (mode === 'draft') {
    // 非同期処理：バックグラウンドで実行
    (async () => {
      try {
        const { loadUnifiedStore, saveUnifiedStore } = require('./data/unifiedStoreLoader');
        const unifiedStore = await loadUnifiedStore('draft');

        // allEmployees を rankings.byEmpNo 形式に変換
        unifiedStore.rankings = {
          byEmpNo: {}
        };

        for (const emp of allEmployees) {
          const empNo = emp['社員番号'];
          unifiedStore.rankings.byEmpNo[empNo] = emp;
        }

        // masters.employees にも employee_master のデータをセット（非空化）
        if (employeeMaster && employeeMaster.employees) {
          unifiedStore.masters.employees = employeeMaster.employees;
        }

        unifiedStore.lastModifiedAt = new Date().toISOString();

        // 保存
        await saveUnifiedStore('draft', unifiedStore);
      } catch (err) {
        console.warn(`unified_store.json の更新に失敗（スキップ）: ${err.message}`);
      }
    })();
  }

  // 【v2.17.0】集計.csv を自動生成するステップ
  // draft モードのみ（public は手動で管理）
  // buildRanking() の結果（rankingAllEmployees）を含む全ランキング（対象外含む）から集計.csv を生成
  if (mode === 'draft') {
    try {
      // 全ランキング（対象・対象外両方）を CSV 形式に変換
      // rankingAllEmployees は applyUserOverrides 前の全社員ランキング（不備フラグ付き）
      const csvRows = rankingToCsv(rankingAllEmployees);
      const csvText = csvRowsToText(csvRows);

      // 下書き用集計.csv に書き込み
      fs.writeFileSync(shuukeiCsvPath, csvText, 'utf-8');
      console.log(`[${new Date().toISOString()}] 集計.csv を自動生成しました: ${shuukeiCsvPath}`);
    } catch (err) {
      console.warn(`[${new Date().toISOString()}] 集計.csv の自動生成に失敗（スキップします）:`, err.message);
      // エラーが発生してもシステム継続（ユーザーには影響しない）
    }
  }

  console.log(`[${new Date().toISOString()}] ${mode} モードのデータを再読み込みしました（対象者: ${ranking.length}名）`);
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
function publishDraft() {
  if (!cacheDraft) {
    throw new Error('下書きデータが生成されていません');
  }

  // 1) ファイルシステム: draft/ → public/ へ全 CSV + JSON ファイルをコピー
  ensureDirectoryExists(PUBLIC_DATA_DIR);
  const draftPaths = getCsvPaths('draft');
  const publicPaths = getCsvPaths('public');

  const csvFiles = [
    { draft: draftPaths.data, public: publicPaths.data },
    { draft: draftPaths.master, public: publicPaths.master },
    { draft: draftPaths.shuukei, public: publicPaths.shuukei },
    { draft: draftPaths.extractAll, public: publicPaths.extractAll },
  ];

  for (const files of csvFiles) {
    if (fs.existsSync(files.draft)) {
      fs.copyFileSync(files.draft, files.public);
    }
  }

  // employee_master.json もコピー
  const draftMasterJson = path.join(DRAFT_DATA_DIR, 'employee_master.json');
  const publicMasterJson = path.join(PUBLIC_DATA_DIR, 'employee_master.json');
  if (fs.existsSync(draftMasterJson)) {
    fs.copyFileSync(draftMasterJson, publicMasterJson);
  }

  // unified_store.json もコピー（v5.0.0 - 対象外理由の統一化）
  const draftStoreJson = path.join(DRAFT_DATA_DIR, 'unified_store.json');
  const publicStoreJson = path.join(PUBLIC_DATA_DIR, 'unified_store.json');
  if (fs.existsSync(draftStoreJson)) {
    fs.copyFileSync(draftStoreJson, publicStoreJson);
  }

  // マスタJSONファイル群（draft/master/ → public/master/）をコピー
  const draftMasterDir = path.join(DRAFT_DATA_DIR, 'master');
  const publicMasterDir = path.join(PUBLIC_DATA_DIR, 'master');
  if (fs.existsSync(draftMasterDir)) {
    ensureDirectoryExists(publicMasterDir);
    const masterFiles = [
      'department_master.json',
      'quality_point_master.json',
      'scale_point_master.json',
      'award_master.json',
      'awardee_info.json', // v4.1.0: 受賞者情報
    ];
    for (const masterFile of masterFiles) {
      const draftMasterPath = path.join(draftMasterDir, masterFile);
      const publicMasterPath = path.join(publicMasterDir, masterFile);
      if (fs.existsSync(draftMasterPath)) {
        fs.copyFileSync(draftMasterPath, publicMasterPath);
      }
    }
  }

  // 【v5.5.0】表示設定（display-config.json）をコピー
  const draftConfigFile = path.join(DRAFT_DATA_DIR, 'display-config.json');
  const publicConfigFile = path.join(PUBLIC_DATA_DIR, 'display-config.json');
  if (fs.existsSync(draftConfigFile)) {
    fs.copyFileSync(draftConfigFile, publicConfigFile);
  }

  // 2) メモリ: draft → public へのディープコピー（独立性を保証）
  cachePublic = JSON.parse(JSON.stringify(cacheDraft));
  console.log(`[${new Date().toISOString()}] 本番公開実行: 下書きデータ（CSV + JSON マスタ + キャッシュ）が public へ反映されました`);
  return cachePublic;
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
    console.log(`[${new Date().toISOString()}] サーバー起動: 本番公開データ（public）を初期化しました`);
  }

  // draft キャッシュの初期化（管理画面の最初のロード用）
  // この時点で public は既に初期化済みなので、コピーが成功する
  if (!cacheDraft) {
    reload('draft');
    console.log(`[${new Date().toISOString()}] サーバー起動: 下書きデータ（draft）を初期化しました`);
  }
}

module.exports = {
  getRanking,
  getDraftRanking,
  publishDraft,
  reload,
  recalculateDraft,
  applyUserOverrides,
  initializeCache,
  getCsvPaths,
  // 【v6.0.0廃止】DATA_CSV, DRAFT_DATA_CSV は削除（extractAll から動的抽出に統一）
  MASTER_CSV,
  SHUUKEI_CSV,
  EXTRACT_ALL_CSV,
  DRAFT_MASTER_CSV,
  DRAFT_SHUUKEI_CSV,
  DRAFT_EXTRACT_ALL_CSV,
  PUBLIC_DATA_DIR,
  DRAFT_DATA_DIR,
};
