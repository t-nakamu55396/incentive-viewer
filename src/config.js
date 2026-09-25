'use strict';

const fs = require('fs');
const path = require('path');

/**
 * 画面表示用の設定（メインタイトル・集計期間）
 *
 * 優先順位: 保存ファイル(display-config.json) > 環境変数 > 既定値。
 * 管理画面のフォームから保存された値は data/display-config.json に永続化され、
 * /api/config 経由でフロントが読み込んで描画する。
 * ファイルが無い場合は環境変数（TERM_NO / QUARTER_NO / PERIOD_LABEL）または
 * 下記 DEFAULTS から既定タイトル「{期}期第{四半期}四半期 開発インセンティブ ランキング」を組み立てる。
 */

// CSV等と同じ data/ に保存（Dockerのボリュームマウントで永続化される）。
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const PUBLIC_DATA_DIR = path.join(DATA_DIR, 'public');
const DRAFT_DATA_DIR = path.join(DATA_DIR, 'draft');
const CONFIG_FILE = path.join(DATA_DIR, 'display-config.json'); // レガシー（後方互換性）

// 入力文字列の最大長（極端に長い値の保存を防ぐ）。
const MAX_LEN = 200;

// 集計期間の許容形式: 「YYYY/MM」単体、または「YYYY/MM～YYYY/MM」の範囲。
// 区切りは波ダッシュ各種（～〜~）・ハイフン各種（-–ー）を許容し、前後の空白も可。
const YM = '\\d{4}/(0[1-9]|1[0-2])';
const PERIOD_RE = new RegExp(`^${YM}(\\s*[~〜～\\-–ー]\\s*${YM})?$`);

/** 集計期間文字列が「YYYY/MM」または「YYYY/MM～YYYY/MM」形式か。 */
function isValidPeriod(value) {
  return PERIOD_RE.test(String(value == null ? '' : value).trim());
}

// ▼▼▼ 保存ファイル・環境変数が無いときの既定値 ▼▼▼
const DEFAULTS = {
  termNo: 54,
  quarterNo: 4,
  periodLabel: '2026/01～2026/03',
};
// ▲▲▲ ここまで ▲▲▲

/** 環境変数を数値として読む（未設定・不正なら既定値）。 */
function intEnv(name, fallback) {
  const raw = process.env[name];
  if (raw == null || String(raw).trim() === '') return fallback;
  const n = Number(String(raw).trim());
  return Number.isFinite(n) ? n : fallback;
}

/** 環境変数を文字列として読む（未設定なら既定値）。 */
function strEnv(name, fallback) {
  const raw = process.env[name];
  return raw == null || String(raw).trim() === '' ? fallback : String(raw).trim();
}

/** 環境変数／既定値からベース設定（タイトルは期・四半期から組み立て）を作る。 */
function baseConfig() {
  const termNo = intEnv('TERM_NO', DEFAULTS.termNo);
  const quarterNo = intEnv('QUARTER_NO', DEFAULTS.quarterNo);
  const periodLabel = strEnv('PERIOD_LABEL', DEFAULTS.periodLabel);
  return {
    termNo,
    quarterNo,
    periodLabel,
    title: `${termNo}期第${quarterNo}四半期 開発インセンティブ ランキング`,
  };
}

/** 保存ファイルを読む（無効・不存在なら null）。mode: 'draft'/'public' */
function readSaved(mode = 'public') {
  try {
    // v5.5.0: draft/public で分離管理
    const dir = mode === 'draft' ? DRAFT_DATA_DIR : PUBLIC_DATA_DIR;
    const configFile = path.join(dir, 'display-config.json');

    if (!fs.existsSync(configFile)) return null;
    const obj = JSON.parse(fs.readFileSync(configFile, 'utf8'));
    return obj && typeof obj === 'object' ? obj : null;
  } catch (e) {
    console.warn(`display-config.json の読み込みに失敗（${mode}, 既定値で継続）:`, e.message);
    return null;
  }
}

/** 期・四半期形式（例: "55_Q1"）から periodLabel（例: "55期第1四半期"）に変換。 */
function formatFromTermQuarter(periodKey) {
  const match = periodKey.match(/^(\d+)_Q(\d|UP|DOWN|FULL)$/);
  if (!match) return null;
  const term = match[1];
  const quarter = match[2];
  const quarterMap = {
    '1': '第1四半期',
    '2': '第2四半期',
    '3': '第3四半期',
    '4': '第4四半期',
    'UP': '上期',
    'DOWN': '下期',
    'FULL': '通期',
  };
  return quarterMap[quarter] ? `${term}期${quarterMap[quarter]}` : null;
}

/** 年月形式（例: "202604_202606"）から periodLabel（例: "2026/04～2026/06"）に変換。 */
function formatFromYearMonth(periodKey) {
  const match = periodKey.match(/^(\d{6})_(\d{6})$/);
  if (!match) return null;
  const from = match[1];
  const to = match[2];
  return `${from.slice(0, 4)}/${from.slice(4)}～${to.slice(0, 4)}/${to.slice(4)}`;
}

/** 表示設定を返す（保存ファイルがあれば title / periodLabel を上書き）。mode: 'draft'/'public' */
function getDisplayConfig(mode = 'public') {
  const cfg = baseConfig();
  const saved = readSaved(mode);
  if (saved) {
    if (typeof saved.title === 'string' && saved.title.trim()) {
      cfg.title = saved.title.trim();
      // 【v5.5.2修復】title から termNo と quarterNo も抽出して上書き
      const termMatch = cfg.title.match(/(\d+)期/);
      const quarterMatch = cfg.title.match(/第([1-4])四半期/);
      if (termMatch) cfg.termNo = parseInt(termMatch[1], 10);
      if (quarterMatch) cfg.quarterNo = parseInt(quarterMatch[1], 10);
    }
    if (typeof saved.periodLabel === 'string' && saved.periodLabel.trim()) {
      cfg.periodLabel = saved.periodLabel.trim();
    }
    if (typeof saved.periodKey === 'string' && saved.periodKey.trim()) {
      cfg.periodKey = saved.periodKey.trim();
    }
    // 【v7.0.0】本番公開時のタイムスタンプを返す
    if (typeof saved.updatedAt === 'string') {
      cfg.updatedAt = saved.updatedAt;
    }
  }
  return cfg;
}

/**
 * 表示設定（タイトル・集計期間）を検証して data/{mode}/display-config.json に保存する。
 * @param {{title?:string, periodLabel?:string, periodKey?:string}} input
 * @param {string} mode 'draft' または 'public'（デフォルト: 'public'）
 * @returns {{ok:boolean, errors?:string[], config?:object}}
 */
function saveDisplayConfig(input, mode = 'public') {
  const title = String(input && input.title != null ? input.title : '').trim();
  const periodLabel = String(input && input.periodLabel != null ? input.periodLabel : '').trim();
  const periodKey = String(input && input.periodKey != null ? input.periodKey : '').trim();
  const errors = [];
  if (!title) errors.push('メインタイトルを入力してください。');
  if (!periodLabel) errors.push('集計期間を入力してください。');
  if (title.length > MAX_LEN) errors.push(`メインタイトルは${MAX_LEN}文字以内で入力してください。`);
  if (periodLabel.length > MAX_LEN) errors.push(`集計期間は${MAX_LEN}文字以内で入力してください。`);
  if (errors.length) return { ok: false, errors };

  try {
    // v5.5.0: draft/public で分離管理
    const dir = mode === 'draft' ? DRAFT_DATA_DIR : PUBLIC_DATA_DIR;
    fs.mkdirSync(dir, { recursive: true });
    const configFile = path.join(dir, 'display-config.json');
    fs.writeFileSync(configFile, JSON.stringify({ title, periodLabel, periodKey }, null, 2), 'utf8');
  } catch (e) {
    return { ok: false, errors: [`設定の保存に失敗しました: ${e.message}`] };
  }
  return { ok: true, config: getDisplayConfig(mode) };
}

module.exports = { getDisplayConfig, saveDisplayConfig, isValidPeriod, CONFIG_FILE, formatFromTermQuarter, formatFromYearMonth, PUBLIC_DATA_DIR, DRAFT_DATA_DIR };
