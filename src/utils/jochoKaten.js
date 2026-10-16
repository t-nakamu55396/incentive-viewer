/**
 * 手修正（unified_store.overrides.employees の 1 社員分）から上長加点を取り出す。
 *
 * 保存処理（updateEmployee）は johoKaten で書く。旧形式の jocho_katen / jochoKaten が
 * 残っている場合も読めるように、johoKaten を優先してフォールバックする。
 * 上長加点を読むすべての箇所（集計・ランキング・CSV 出力）はこの関数を経由すること。
 *
 * @param {Object|undefined} override - overrides.employees[社員番号]
 * @returns {number|string|undefined} 保存されている値。未設定の場合は undefined
 */
function getOverrideJochoKaten(override) {
  if (!override) return undefined;
  return override.johoKaten ?? override.jocho_katen ?? override.jochoKaten;
}

module.exports = { getOverrideJochoKaten };
