'use strict';

const { loadCsvRows, normalizeHeader } = require('./csvLoader');

/**
 * 集計.csv 読込
 *
 * 集計.csv は社員ごとの明細が縦積みされており、その
 *   12項目目（インデックス11 / 列名なし。「常駐者」「維持メンテ」等が入る列）
 * に、対象FLG=0（インセンティブ対象外）社員の「不備理由」が記載されている。
 *
 * ここでは 社員番号 → 不備理由 の対応表（Map）を構築する。
 * 社員番号は3列目（インデックス3）に入る 6〜8桁の数字で判定する。
 */

// 社員番号・不備理由が入る列インデックス
const COL_EMP_ID = 3; // 社員番号
const COL_REASON = 11; // 不備理由（列名なし）

/** 6〜8桁の社員番号らしき文字列か。 */
function isEmployeeId(value) {
  return /^\d{6,8}$/.test(String(value == null ? '' : value).trim());
}

/**
 * 集計.csv から 社員番号 → 不備理由 のMapを構築する。
 * 同一社員番号が複数回現れた場合は、不備理由（非空）が入っている行を優先する。
 * @param {string} filePath
 * @returns {Map<string,string>}
 */
function loadDeficiencyReasons(filePath) {
  const rows = loadCsvRows(filePath);
  const map = new Map();
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const id = String(row[COL_EMP_ID] == null ? '' : row[COL_EMP_ID]).trim();
    if (!isEmployeeId(id)) continue;
    const reason = String(row[COL_REASON] == null ? '' : row[COL_REASON]).trim();
    // 既に理由つきで登録済みなら上書きしない（空行で潰さない）
    if (map.has(id) && map.get(id)) continue;
    map.set(id, reason);
  }
  return map;
}

module.exports = { loadDeficiencyReasons, isEmployeeId, COL_EMP_ID, COL_REASON };
