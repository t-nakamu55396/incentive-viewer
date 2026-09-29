'use strict';

const { normalizeHeader, parseNumber } = require('./csvLoader');

/**
 * データ整合性チェック (バリデーション)
 *
 * 【設計方針】
 * 将来 Google Sheets API 等へ切り替えた後も、取得したデータ（二次元配列／
 * オブジェクト配列）をそのまま検査できるよう、**読み込み済みデータ配列を受け取る
 * 独立した純粋関数**として実装している。ファイル読込・HTTP とは一切結合しない。
 *
 * - validateAllExtractLayout(records)  抽出データ(ALL).csv（オブジェクト配列）
 * - recordsFromMatrix(matrix)          二次元配列 → オブジェクト配列
 *
 * いずれも { ok, errors:[], warnings:[] } を返す。
 */

// 抽出データ(ALL).csv に必須の列（対象外案件の判定に使用）
const REQUIRED_EXTRACT_ALL_COLUMNS = ['社員番号', '工番', '工番名'];


/**
 * オブジェクト配列の先頭行から、正規化済みカラム名 → 実キー の対応表を作る。
 * @param {Array<Object>} records
 * @returns {Map<string,string>}
 */
function buildColumnIndex(records) {
  const index = new Map();
  if (!records.length) return index;
  for (const rawKey of Object.keys(records[0])) {
    index.set(normalizeHeader(rawKey), rawKey);
  }
  return index;
}


/**
 * 抽出データ(ALL).csv（オブジェクト配列）のレイアウトチェック。
 * 対象外案件の判定に使う必須列（社員番号・工番・工番名）の存在のみを担保する。
 * 値の型チェックは行わない（工番名は任意のテキストのため）。
 * @param {Array<Object>} records ヘッダーをキーに持つレコード配列
 * @param {{label?:string}} [options] label: エラー文に出すファイル名
 * @returns {{ok:boolean, errors:string[], warnings:string[]}}
 */
function validateAllExtractLayout(records, options = {}) {
  const errors = [];
  const warnings = [];
  const label = options.label || '抽出データ(ALL).csv';

  if (!Array.isArray(records) || records.length === 0) {
    return { ok: false, errors: [`${label}にデータがありません（ヘッダーのみ、または0行）。`], warnings };
  }

  const colIndex = buildColumnIndex(records);
  const missing = REQUIRED_EXTRACT_ALL_COLUMNS.filter(
    (col) => colIndex.get(normalizeHeader(col)) === undefined
  );
  for (const col of missing) {
    errors.push(`${label}に『${col}』列が見つかりません。`);
  }

  return { ok: errors.length === 0, errors, warnings };
}

/**
 * 二次元配列（1行目ヘッダー）をオブジェクト配列に変換する。
 * Google Sheets API 等から取得した values をそのまま渡せる。
 * @param {Array<Array<*>>} matrix
 * @returns {Array<Object>}
 */
function recordsFromMatrix(matrix) {
  if (!Array.isArray(matrix) || matrix.length === 0) return [];
  const headers = matrix[0].map((h) => String(h == null ? '' : h));
  const records = [];
  for (let r = 1; r < matrix.length; r++) {
    const row = matrix[r] || [];
    const obj = {};
    headers.forEach((h, i) => {
      obj[h] = row[i] != null ? row[i] : '';
    });
    records.push(obj);
  }
  return records;
}

module.exports = {
  validateAllExtractLayout,
  recordsFromMatrix,
  REQUIRED_EXTRACT_ALL_COLUMNS,
};
