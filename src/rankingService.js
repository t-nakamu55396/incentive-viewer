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

// 本番公開用CSVパス（既存互換性: data/ 直下をpublicとして使用）
const DATA_CSV = path.join(DATA_DIR, '抽出データ.csv');
const MASTER_CSV = path.join(DATA_DIR, '基準pt.csv');
const SHUUKEI_CSV = path.join(DATA_DIR, '集計.csv');
const EXTRACT_ALL_CSV = path.join(DATA_DIR, '抽出データ(ALL).csv');

// draft/public のキャッシュ
let cachePublic = null;
let cacheDraft = null;

/**
 * CSVを読み込んで集計し直し、キャッシュを更新する。
 * @param {string} mode 'draft'（下書き）または 'public'（本番公開）
 */
function reload(mode = 'draft') {
  const csvPath = mode === 'public' ? DATA_CSV : DATA_CSV;
  const { records } = loadCsvObjects(csvPath);
  const masters = loadMasters(MASTER_CSV);
  // 集計.csv は無くても動作させる（不備理由・対象外者除外が無効になるだけ）。
  let reasons = new Map();
  let excluded = new Set();
  let validEmployeeIds = new Set(); // 有効な社員番号（集計.csv の社員マスタ）
  if (fs.existsSync(SHUUKEI_CSV)) {
    try {
      reasons = loadDeficiencyReasons(SHUUKEI_CSV);
      excluded = loadExcludedEmployees(SHUUKEI_CSV);
      validEmployeeIds = loadValidEmployeeIds(SHUUKEI_CSV);
    } catch (e) {
      console.warn('集計.csv の読み込みに失敗（不備理由・対象外者除外・有効社員フィルタリングなしで継続）:', e.message);
    }
  }
  // 抽出データ(ALL).csv は無くても動作させる（対象外案件の表示が無効になるだけ）。
  let allWorks = new Map();
  if (fs.existsSync(EXTRACT_ALL_CSV)) {
    try {
      allWorks = loadAllExtract(EXTRACT_ALL_CSV);
    } catch (e) {
      console.warn('抽出データ(ALL).csv の読み込みに失敗（対象外案件なしで継続）:', e.message);
    }
  }
  // 抽出データ.csv から対象外理由を読み込む
  let outOfScopeReasons = new Map();
  if (fs.existsSync(DATA_CSV)) {
    try {
      outOfScopeReasons = loadOutOfScopeReasons(DATA_CSV);
    } catch (e) {
      console.warn('抽出データ.csv の対象外理由読み込みに失敗（対象外理由表示なしで継続）:', e.message);
    }
  }
  // AI評価は集計.csv から読み込む（AI評価列が無い場合は空Mapが返される）。
  let aiEvaluations = new Map();
  if (fs.existsSync(SHUUKEI_CSV)) {
    try {
      aiEvaluations = loadAiEvaluations(SHUUKEI_CSV);
    } catch (e) {
      console.warn('集計.csv のAI評価読み込みに失敗（AI評価表示なしで継続）:', e.message);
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
 * draft キャッシュを public へコピーする（公開処理）。
 * 下書きデータを本番公開データへ反映させ、一般ユーザーに見えるようにする。
 */
function publishDraft() {
  if (!cacheDraft) {
    throw new Error('下書きデータが生成されていません');
  }
  // draft から public へのディープコピー（独立性を保証）
  cachePublic = JSON.parse(JSON.stringify(cacheDraft));
  console.log(`[${new Date().toISOString()}] 本番公開実行: 下書きデータが public へ反映されました`);
  return cachePublic;
}

/**
 * サーバー起動時の初期化
 * 本番公開データのキャッシュを初期化し、一般ユーザーにはこのデータが表示される
 */
function initializeCache() {
  // public キャッシュの初期化（最初の一度のみ）
  if (!cachePublic) {
    reload('public');
    console.log(`[${new Date().toISOString()}] サーバー起動: 本番公開データ（public）を初期化しました`);
  }
}

module.exports = {
  getRanking,
  getDraftRanking,
  publishDraft,
  reload,
  initializeCache,
  DATA_CSV,
  MASTER_CSV,
  SHUUKEI_CSV,
  EXTRACT_ALL_CSV
};
