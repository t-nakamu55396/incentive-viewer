'use strict';

const path = require('path');
const { loadCsvObjects } = require('./data/csvLoader');
const { loadMasters } = require('./data/masters');
const { buildRanking } = require('./scoring/aggregate');
const { buildDepartmentSummary } = require('./scoring/departmentSummary');

/**
 * ランキングサービス
 * 起動時にCSVを読み込み・集計し、結果をメモリにキャッシュする（ローカルアプリ前提）。
 */

// CSVは data/ に集約。DATA_DIR は環境変数で上書き可能（Dockerのボリュームマウント先と揃える）。
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const DATA_CSV = path.join(DATA_DIR, '抽出データ.csv');
const MASTER_CSV = path.join(DATA_DIR, '基準pt.csv');

let cache = null;

/** CSVを読み込んで集計し直し、キャッシュを更新する。 */
function reload() {
  const { records } = loadCsvObjects(DATA_CSV);
  const masters = loadMasters(MASTER_CSV);
  const ranking = buildRanking(records, masters);
  const departments = buildDepartmentSummary(ranking, masters);
  cache = {
    ranking,
    departments,
    generatedAt: new Date().toISOString(),
    totalEmployees: ranking.length,
  };
  return cache;
}

/** キャッシュを返す（未生成なら生成）。 */
function getRanking() {
  if (!cache) reload();
  return cache;
}

module.exports = { getRanking, reload, DATA_CSV, MASTER_CSV };
