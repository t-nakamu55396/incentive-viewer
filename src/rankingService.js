'use strict';

const fs = require('fs');
const path = require('path');
const { loadCsvObjects } = require('./data/csvLoader');
const { loadMasters } = require('./data/masters');
const { loadDeficiencyReasons } = require('./data/shuukei');
const { buildRanking } = require('./scoring/aggregate');
const { buildDepartmentSummary } = require('./scoring/departmentSummary');
const { getDisplayConfig } = require('./config');

/**
 * ランキングサービス
 * 起動時にCSVを読み込み・集計し、結果をメモリにキャッシュする（ローカルアプリ前提）。
 */

// CSVは data/ に集約。DATA_DIR は環境変数で上書き可能（Dockerのボリュームマウント先と揃える）。
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const DATA_CSV = path.join(DATA_DIR, '抽出データ.csv');
const MASTER_CSV = path.join(DATA_DIR, '基準pt.csv');
const SHUUKEI_CSV = path.join(DATA_DIR, '集計.csv');

let cache = null;

/** CSVを読み込んで集計し直し、キャッシュを更新する。 */
function reload() {
  const { records } = loadCsvObjects(DATA_CSV);
  const masters = loadMasters(MASTER_CSV);
  // 集計.csv は無くても動作させる（不備理由が空になるだけ）。
  let reasons = new Map();
  if (fs.existsSync(SHUUKEI_CSV)) {
    try {
      reasons = loadDeficiencyReasons(SHUUKEI_CSV);
    } catch (e) {
      console.warn('集計.csv の読み込みに失敗（不備理由なしで継続）:', e.message);
    }
  }
  const ranking = buildRanking(records, masters, reasons);
  const departments = buildDepartmentSummary(ranking, masters);
  const eligibleCount = ranking.reduce((n, r) => n + (r.不備 ? 0 : 1), 0);
  cache = {
    ranking,
    departments,
    // 品質・収益力の判定基準（基準pt.csv 由来）をフロントの常時固定表示用に同梱。
    masters: { quality: masters.quality, scale: masters.scale },
    config: getDisplayConfig(),
    generatedAt: new Date().toISOString(),
    totalEmployees: ranking.length,
    eligibleEmployees: eligibleCount,
  };
  return cache;
}

/** キャッシュを返す（未生成なら生成）。 */
function getRanking() {
  if (!cache) reload();
  return cache;
}

module.exports = { getRanking, reload, DATA_CSV, MASTER_CSV, SHUUKEI_CSV };
