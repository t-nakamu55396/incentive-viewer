'use strict';

/**
 * 画面表示用の設定（タイトル・集計期間）
 *
 * 運用で頻繁に変わる「期」「四半期」「集計期間」をここに集約する。
 * 値は下記の既定値を編集するか、環境変数（.env / docker-compose の environment）で
 * 上書きできる。フロントは /api/config から取得して描画するため、
 * ここを変えるだけでタイトルと集計期間表示が切り替わる。
 *
 *   TERM_NO       … 期（例: 54）
 *   QUARTER_NO    … 四半期（例: 4 → 「第4四半期」）
 *   PERIOD_LABEL  … 集計期間の表示（例: 2026/01～2026/03）
 */

// ▼▼▼ 運用時はこの既定値を編集（環境変数があれば環境変数を優先） ▼▼▼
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

/** 表示設定を返す（タイトル文字列も組み立てて返す）。 */
function getDisplayConfig() {
  const termNo = intEnv('TERM_NO', DEFAULTS.termNo);
  const quarterNo = intEnv('QUARTER_NO', DEFAULTS.quarterNo);
  const periodLabel = strEnv('PERIOD_LABEL', DEFAULTS.periodLabel);
  return {
    termNo,
    quarterNo,
    periodLabel,
    // 例: 「54期第4四半期 開発インセンティブ ランキング」
    title: `${termNo}期第${quarterNo}四半期 開発インセンティブ ランキング`,
  };
}

module.exports = { getDisplayConfig };
