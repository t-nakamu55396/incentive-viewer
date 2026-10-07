/**
 * 日本時間（JST）タイムスタンプユーティリティ
 * すべてのタイムスタンプを JST（UTC+09:00）で統一管理
 */

/**
 * 現在時刻を JST ISO フォーマットで取得
 * @returns {string} JST ISO 8601 形式（+09:00 タイムゾーン付き）
 * 例: "2026-10-07T14:35:00.000+09:00"
 */
function getNowJst() {
  const now = new Date();
  const jstTime = new Date(now.getTime() + 9 * 3600000);
  // ISO 8601 形式で Z を +09:00 に置き換え（JST 表記）
  return jstTime.toISOString().replace('Z', '+09:00');
}

/**
 * Date オブジェクトを JST ISO フォーマットに変換
 * @param {Date} date - 変換対象の Date オブジェクト
 * @returns {string} JST ISO 8601 形式（+09:00 タイムゾーン付き）
 */
function toJstIso(date) {
  if (!(date instanceof Date)) {
    throw new Error('toJstIso: Date オブジェクトが必要です');
  }
  const jstTime = new Date(date.getTime() + 9 * 3600000);
  return jstTime.toISOString().replace('Z', '+09:00');
}

module.exports = {
  getNowJst,
  toJstIso,
};
