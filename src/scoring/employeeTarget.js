'use strict';

/**
 * 社員の対象判定（掲載・表示で共通に使う）
 *
 * 優先順位（業務確定 2026-10-19）:
 *   1. 社員マスタに無い社員（削除された社員）は対象外（掲載しない・表示しない）
 *   2. 画面入力（overrides.employees[社員].isTarget）があれば、その値を使う
 *   3. 無ければ社員マスタの対象区分（target_type === '対象'）を使う
 */

/**
 * 社員番号のキーを、8 桁ゼロ埋めと素の番号の両方で探す
 * @param {Object} map - 社員番号をキーとするオブジェクト
 * @param {string|number} empNo - 社員番号
 * @returns {string|undefined} 見つかったキー
 */
function findEmployeeKey(map, empNo) {
  if (!map) return undefined;
  const plain = String(empNo).trim();
  const padded = plain.padStart(8, '0');
  if (Object.prototype.hasOwnProperty.call(map, plain)) return plain;
  if (Object.prototype.hasOwnProperty.call(map, padded)) return padded;
  return undefined;
}

/**
 * 社員が対象かどうかを返す（掲載・表示の共通判定）
 * @param {string|number} empNo - 社員番号
 * @param {Object} employeeOverrides - unified_store.overrides.employees
 * @param {Object} employeeMaster - employee_master.json（employees を持つ）
 * @returns {boolean} 対象なら true
 */
function isEmployeeTargetEffective(empNo, employeeOverrides = {}, employeeMaster = {}) {
  const masterMap = employeeMaster && employeeMaster.employees;
  const masterKey = findEmployeeKey(masterMap, empNo);
  if (masterKey === undefined) return false; // 削除された社員

  const overrideKey = findEmployeeKey(employeeOverrides, empNo);
  const override = overrideKey !== undefined ? employeeOverrides[overrideKey] : undefined;
  if (override && Object.prototype.hasOwnProperty.call(override, 'isTarget')) {
    return Boolean(override.isTarget);
  }

  return masterMap[masterKey].target_type === '対象';
}

module.exports = { isEmployeeTargetEffective };
