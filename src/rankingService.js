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
 * CSVを読み込んで集計し直し、キャッシュを更新する。
 * @param {string} mode 'draft'（下書き）または 'public'（本番公開）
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
  const ranking = buildRanking(records, masters, reasons, excluded, allWorks, aiEvaluations, validEmployeeIds, outOfScopeReasons);
  const departments = buildDepartmentSummary(ranking, masters);
  const newCache = {
    ranking,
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
