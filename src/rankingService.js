'use strict';

const fs = require('fs');
const path = require('path');
const { loadCsvObjects } = require('./data/csvLoader');
const { loadMasters } = require('./data/masters');
const { loadDeficiencyReasons, loadExcludedEmployees, loadValidEmployeeIds, loadAiEvaluations } = require('./data/shuukei');
const { loadAllExtract, loadOutOfScopeReasons } = require('./data/extractAll');
const { buildRanking } = require('./scoring/aggregate');
const { buildDepartmentSummary } = require('./scoring/departmentSummary');
const { getDisplayConfig } = require('./config');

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
function getCsvPaths(mode = 'public') {
  const dir = mode === 'public' ? PUBLIC_DATA_DIR : DRAFT_DATA_DIR;
  return {
    data: path.join(dir, '抽出データ.csv'),
    master: path.join(dir, '基準pt.csv'),
    shuukei: path.join(dir, '集計.csv'),
    extractAll: path.join(dir, '抽出データ(ALL).csv'),
  };
}

// 本番公開用・下書き用 CSV パス（公開用は初期化時に）
const DATA_CSV = path.join(PUBLIC_DATA_DIR, '抽出データ.csv');
const MASTER_CSV = path.join(PUBLIC_DATA_DIR, '基準pt.csv');
const SHUUKEI_CSV = path.join(PUBLIC_DATA_DIR, '集計.csv');
const EXTRACT_ALL_CSV = path.join(PUBLIC_DATA_DIR, '抽出データ(ALL).csv');

// draft 用 CSV パス定義
const DRAFT_DATA_CSV = path.join(DRAFT_DATA_DIR, '抽出データ.csv');
const DRAFT_MASTER_CSV = path.join(DRAFT_DATA_DIR, '基準pt.csv');
const DRAFT_SHUUKEI_CSV = path.join(DRAFT_DATA_DIR, '集計.csv');
const DRAFT_EXTRACT_ALL_CSV = path.join(DRAFT_DATA_DIR, '抽出データ(ALL).csv');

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
function applyUserOverrides(ranking) {
  const overridesPath = path.join(DRAFT_DATA_DIR, 'user_overrides.json');

  if (!fs.existsSync(overridesPath)) {
    return ranking; // オーバーライドなし
  }

  try {
    const overrides = JSON.parse(fs.readFileSync(overridesPath, 'utf-8'));
    if (!overrides.employees) return ranking;

    // 各社員に対してオーバーライドを適用
    let result = ranking.map((emp) => {
      const override = overrides.employees[emp['社員番号']];
      if (!override) return emp;

      // 上長加点を適用
      if (override.johoKaten !== undefined) {
        emp['上長加点'] = override.johoKaten;
      }

      return emp;
    });

    // 対象外（isTarget = false）に設定された社員をランキングから除外
    result = result.filter((emp) => {
      const override = overrides.employees[emp['社員番号']];
      if (!override) return true; // オーバーライドなし = ランキングに含める
      return override.isTarget !== false; // isTarget = false = 除外
    });

    // 対象外除外後、順位を連番で再採番
    result = recalculateRanks(result);

    return result;
  } catch (err) {
    console.warn('user_overrides.json の適用に失敗:', err);
    return ranking;
  }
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

    // 再読み込み
    reload('draft');

    console.log('[Phase 2] 下書きランキングを再集計しました');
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
  const csvPaths = getCsvPaths(mode);
  const dataCsvPath = csvPaths.data;
  const masterCsvPath = csvPaths.master;
  const shuukeiCsvPath = csvPaths.shuukei;
  const extractAllCsvPath = csvPaths.extractAll;

  // 本番公開モードで初回読み込みの場合、data/ 直下にファイルが存在しれば public/ へコピー
  if (mode === 'public' && !fs.existsSync(PUBLIC_DATA_DIR)) {
    fs.mkdirSync(PUBLIC_DATA_DIR, { recursive: true });
    const legacyDataCsv = path.join(DATA_DIR, '抽出データ.csv');
    const legacyMasterCsv = path.join(DATA_DIR, '基準pt.csv');
    const legacyShuukeiCsv = path.join(DATA_DIR, '集計.csv');
    const legacyExtractAllCsv = path.join(DATA_DIR, '抽出データ(ALL).csv');
    if (fs.existsSync(legacyDataCsv)) fs.copyFileSync(legacyDataCsv, dataCsvPath);
    if (fs.existsSync(legacyMasterCsv)) fs.copyFileSync(legacyMasterCsv, masterCsvPath);
    if (fs.existsSync(legacyShuukeiCsv)) fs.copyFileSync(legacyShuukeiCsv, shuukeiCsvPath);
    if (fs.existsSync(legacyExtractAllCsv)) fs.copyFileSync(legacyExtractAllCsv, extractAllCsvPath);
  }

  // ディレクトリが無ければ作成・初期化（draft mode）
  // または、必要なファイルが不足していれば public からコピー
  const csvNames = ['抽出データ.csv', '基準pt.csv', '集計.csv', '抽出データ(ALL).csv'];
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

  const { records } = loadCsvObjects(dataCsvPath);
  const masters = loadMasters(masterCsvPath);
  // 集計.csv は無くても動作させる（不備理由・対象外者除外が無効になるだけ）。
  let reasons = new Map();
  let excluded = new Set();
  let validEmployeeIds = new Set(); // 有効な社員番号（集計.csv の社員マスタ）
  if (fs.existsSync(shuukeiCsvPath)) {
    try {
      reasons = loadDeficiencyReasons(shuukeiCsvPath);
      excluded = loadExcludedEmployees(shuukeiCsvPath);
      validEmployeeIds = loadValidEmployeeIds(shuukeiCsvPath);
    } catch (e) {
      console.warn(`${mode} の集計.csv の読み込みに失敗（不備理由・対象外者除外・有効社員フィルタリングなしで継続）:`, e.message);
    }
  }
  // 抽出データ(ALL).csv は無くても動作させる（対象外案件の表示が無効になるだけ）。
  let allWorks = new Map();
  if (fs.existsSync(extractAllCsvPath)) {
    try {
      allWorks = loadAllExtract(extractAllCsvPath);
    } catch (e) {
      console.warn(`${mode} の抽出データ(ALL).csv の読み込みに失敗（対象外案件なしで継続）:`, e.message);
    }
  }
  // 抽出データ.csv から対象外理由を読み込む
  let outOfScopeReasons = new Map();
  if (fs.existsSync(dataCsvPath)) {
    try {
      outOfScopeReasons = loadOutOfScopeReasons(dataCsvPath);
    } catch (e) {
      console.warn(`${mode} の抽出データ.csv の対象外理由読み込みに失敗（対象外理由表示なしで継続）:`, e.message);
    }
  }
  // AI評価は集計.csv から読み込む（AI評価列が無い場合は空Mapが返される）。
  let aiEvaluations = new Map();
  if (fs.existsSync(shuukeiCsvPath)) {
    try {
      aiEvaluations = loadAiEvaluations(shuukeiCsvPath);
    } catch (e) {
      console.warn(`${mode} の集計.csv のAI評価読み込みに失敗（AI評価表示なしで継続）:`, e.message);
    }
  }
  let ranking = buildRanking(records, masters, reasons, excluded, allWorks, aiEvaluations, validEmployeeIds, outOfScopeReasons);

  // 検索画面用：全社員情報（対象外も含む）を保存（applyUserOverrides 前）
  const rankingAllEmployees = ranking;
  const rankingByEmpId = new Map(rankingAllEmployees.map(r => [r['社員番号'], r]));

  // Phase 2: user_overrides.json を適用（対象/対象外の切り替えをランキングに反映）
  // ビューアー用ランキング：対象者のみ
  if (mode === 'draft') {
    ranking = applyUserOverrides(ranking);
  }

  const departments = buildDepartmentSummary(ranking, masters);

  // 検索画面用：全社員情報を構築（対象・対象外問わず）
  // user_overrides.json を読み込んで、対象/対象外の状態を判定
  let userOverrides = { employees: {} };
  const overridesPath = path.join(DRAFT_DATA_DIR, 'user_overrides.json');
  if (mode === 'draft' && fs.existsSync(overridesPath)) {
    try {
      userOverrides = JSON.parse(fs.readFileSync(overridesPath, 'utf-8'));
    } catch (err) {
      console.warn('user_overrides.json の読み込みに失敗:', err);
    }
  }

  const seenEmployees = new Set();
  const allEmployees = records
    .filter(r => {
      // 重複排除：同じ社員番号は1回だけ
      if (seenEmployees.has(r['社員番号'])) return false;
      seenEmployees.add(r['社員番号']);
      return true;
    })
    .map(r => {
      const empId = r['社員番号'];
      const rankingRow = rankingByEmpId.get(empId);
      const isInRankingAll = !!rankingRow; // applyUserOverrides 前の ランキング状態

      // user_overrides.json の isTarget を確認
      const override = userOverrides.employees[empId];
      const isTarget = override !== undefined ? override.isTarget : isInRankingAll;

      // ranking から部署情報を取得（対象外社員は ranking に含まれないため、records から取得）
      const deptCd = rankingRow ? rankingRow['部署CD'] : r['部署CD'] || '';
      const deptName = rankingRow ? rankingRow['部署名'] : masters.departments?.get(r['部署CD']) || '';

      return {
        '社員番号': empId,
        '社員名': r['社員名'],
        '部署CD': deptCd,
        '部署名': deptName,
        'スキルポジション': rankingRow ? rankingRow['スキルポジション'] : (r['スキルポジション'] || ''),
        '上長加点': rankingRow ? rankingRow['上長加点'] : (r['上長加点'] || 0),
        '不備': !isTarget, // isTarget = false = 対象外
        '不備理由': reasons.get(empId) || '',
      };
    });

  const newCache = {
    ranking,
    allEmployees,
    departments,
    // 品質・収益力の判定基準（基準pt.csv 由来）をフロントの常時固定表示用に同梱。
    masters: { quality: masters.quality, scale: masters.scale },
    config: getDisplayConfig(),
    generatedAt: new Date().toISOString(),
    // 一覧表示される全対象者（対象外者を除外後）の人数。
    totalEmployees: ranking.length,
    // インセンティブ対象外者の人数（サマリー表示用）。
    excludedEmployeesCount: excluded.size,
  };

  if (mode === 'public') {
    cachePublic = newCache;
  } else {
    cacheDraft = newCache;
  }

  console.log(`[${new Date().toISOString()}] ${mode} モードのデータを再読み込みしました（対象者: ${ranking.length}名）`);
  return newCache;
}

/** 本番公開用キャッシュを返す（未生成なら生成）。表示設定は毎回最新を反映する。 */
function getRanking() {
  if (!cachePublic) reload('public');
  // 管理画面から保存された表示設定（タイトル・集計期間）を再集計なしで即反映する。
  cachePublic.config = getDisplayConfig();
  return cachePublic;
}

/** 下書き用キャッシュを返す（未生成なら生成）。表示設定は毎回最新を反映する。 */
function getDraftRanking() {
  if (!cacheDraft) reload('draft');
  // 管理画面から保存された表示設定（タイトル・集計期間）を再集計なしで即反映する。
  cacheDraft.config = getDisplayConfig();
  return cacheDraft;
}

/**
 * draft キャッシュと CSV を public へコピーする（公開処理）。
 * 下書きデータ（ファイル＋キャッシュ）を本番公開データへ反映させ、一般ユーザーに見えるようにする。
 */
function publishDraft() {
  if (!cacheDraft) {
    throw new Error('下書きデータが生成されていません');
  }

  // 1) ファイルシステム: draft/ → public/ へ全 CSV をコピー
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

  // 2) メモリ: draft → public へのディープコピー（独立性を保証）
  cachePublic = JSON.parse(JSON.stringify(cacheDraft));
  console.log(`[${new Date().toISOString()}] 本番公開実行: 下書きデータ（ファイル＋キャッシュ）が public へ反映されました`);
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
  DATA_CSV,
  MASTER_CSV,
  SHUUKEI_CSV,
  EXTRACT_ALL_CSV,
  DRAFT_DATA_CSV,
  DRAFT_MASTER_CSV,
  DRAFT_SHUUKEI_CSV,
  DRAFT_EXTRACT_ALL_CSV,
  PUBLIC_DATA_DIR,
  DRAFT_DATA_DIR,
};
