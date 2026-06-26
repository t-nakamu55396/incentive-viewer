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
 *  - validateIncentiveData(records, {kind:'extract'})  抽出データ（オブジェクト配列）
 *  - validateMasterLayout(rows)                        基準pt（縦積み二次元配列）
 *  - recordsFromMatrix(matrix)                         二次元配列 → オブジェクト配列
 *
 * いずれも { ok, errors:[], warnings:[] } を返す。
 */

// 抽出データ.csv に必須の列（正規化前の表示名。比較時に normalizeHeader で吸収する）
const REQUIRED_EXTRACT_COLUMNS = [
  '部署コード',
  '社員番号',
  '社員名',
  '対象FLG',
  '品質',
  '対工期（入力）',
  '生産性(%)',
  '収益力',
  '合計',
];

// 数値として計算可能でなければならない列（空欄は 0 とみなすため許容）
const NUMERIC_EXTRACT_COLUMNS = ['品質', '生産性(%)', '収益力', '合計'];

// 基準pt.csv に必須の見出しトークン（縦積みレイアウトのマーカー）
const REQUIRED_MASTER_TOKENS = ['品質（対工期進捗率）', '規模', 'Pt', '部署ＣＤ', '部署名'];

// 1チェックあたりのエラー表示上限（アラートの肥大化を防ぐ）
const MAX_DETAIL = 15;

/** 値が空（null/空白のみ）か。 */
function isBlank(value) {
  return String(value == null ? '' : value).trim() === '';
}

/**
 * "173.30" / "5,122,034 " / "100.00%" のような表現が数値として計算可能か。
 * 空欄は呼び出し側で別途扱うため、ここでは false（=数値ではない）を返す。
 * @param {*} value
 * @returns {boolean}
 */
function isNumericish(value) {
  const cleaned = String(value == null ? '' : value).replace(/[%\s　,]/g, '');
  if (cleaned === '') return false;
  return Number.isFinite(Number(cleaned));
}

/** エラー配列を上限付きで結合する（「…他N件」を付与）。 */
function summarize(prefix, items) {
  if (items.length === 0) return null;
  const shown = items.slice(0, MAX_DETAIL).join('、');
  const rest = items.length > MAX_DETAIL ? ` …他${items.length - MAX_DETAIL}件` : '';
  return `${prefix}: ${shown}${rest}`;
}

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
 * 抽出データ（オブジェクト配列）の整合性チェック。
 * - レイアウトチェック: 必須列がすべて存在するか
 * - データ型チェック: 対象FLG が数値（フラグ）か、ポイント列が計算可能か
 *
 * Google Sheets から取得した二次元配列も recordsFromMatrix() で
 * オブジェクト配列に変換すれば、そのまま本関数で検査できる。
 *
 * @param {Array<Object>} records ヘッダーをキーに持つレコード配列
 * @param {{kind?:string}} [options]
 * @returns {{ok:boolean, errors:string[], warnings:string[]}}
 */
function validateIncentiveData(records, options = {}) {
  const errors = [];
  const warnings = [];

  if (!Array.isArray(records) || records.length === 0) {
    return { ok: false, errors: ['データが空です（ヘッダーのみ、または0行）。'], warnings };
  }

  // --- レイアウトチェック（必須列の存在） ---
  const colIndex = buildColumnIndex(records);
  const missing = [];
  const resolved = {}; // 表示名 → 実キー
  for (const col of REQUIRED_EXTRACT_COLUMNS) {
    const key = colIndex.get(normalizeHeader(col));
    if (key === undefined) missing.push(col);
    else resolved[col] = key;
  }
  if (missing.length) {
    errors.push(`必須の列が見つかりません（レイアウト不一致）: ${missing.join('、')}`);
    // 列が無い場合、その列の値チェックは行えないので早期に返す
    return { ok: false, errors, warnings };
  }

  // --- データ型チェック: 対象FLG（数値フラグ。「0（対象外）」等の注記付きは許容） ---
  const flgKey = resolved['対象FLG'];
  const badFlg = [];
  records.forEach((rec, i) => {
    const v = rec[flgKey];
    if (isBlank(v)) return; // 空欄は許容（対象外として扱われる）
    // 先頭が数字であればフラグとして妥当（例: "1" / "0（対象外）"）
    if (!/^\s*\d/.test(String(v))) badFlg.push(`${i + 2}行目="${String(v).trim()}"`);
  });
  const flgMsg = summarize('「対象FLG」に数値以外の不正な値があります', badFlg);
  if (flgMsg) errors.push(flgMsg);

  // --- データ型チェック: ポイント列が数値として計算可能か ---
  for (const col of NUMERIC_EXTRACT_COLUMNS) {
    const key = resolved[col];
    const bad = [];
    records.forEach((rec, i) => {
      const v = rec[key];
      if (isBlank(v)) return; // 空欄は 0 とみなされるため許容
      if (!isNumericish(v)) bad.push(`${i + 2}行目="${String(v).trim()}"`);
    });
    const msg = summarize(`「${col}」に数値として計算できない値があります`, bad);
    if (msg) errors.push(msg);
  }

  return { ok: errors.length === 0, errors, warnings };
}

/**
 * 基準pt.csv（縦積み二次元配列）のレイアウトチェック。
 * 必須の見出しトークンがすべて出現するかを検査する。
 * @param {string[][]} rows 生の二次元配列
 * @returns {{ok:boolean, errors:string[], warnings:string[]}}
 */
function validateMasterLayout(rows) {
  const errors = [];
  const warnings = [];

  if (!Array.isArray(rows) || rows.length === 0) {
    return { ok: false, errors: ['基準ptデータが空です。'], warnings };
  }

  // 全セルを正規化して集合化し、必須トークンの有無を判定
  const cells = new Set();
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    for (const cell of row) {
      const n = normalizeHeader(cell);
      if (n) cells.add(n);
    }
  }
  const missing = REQUIRED_MASTER_TOKENS.filter((t) => !cells.has(normalizeHeader(t)));
  if (missing.length) {
    errors.push(`基準ptに必須の項目が見つかりません（レイアウト不一致）: ${missing.join('、')}`);
  }

  // 部署マスタ行が最低1件あるか（部署ＣＤ見出しの後段に GBxx/HCxx/KBxx 形式が出るか）
  const hasDeptRow = rows.some((row) =>
    Array.isArray(row) && row.some((c) => /^[A-Za-z]{2}\d{2}$/.test(normalizeHeader(c)))
  );
  if (!hasDeptRow) {
    warnings.push('部署マスタの明細行（例: GB20, KB30）が見つかりませんでした。');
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
  validateIncentiveData,
  validateMasterLayout,
  recordsFromMatrix,
  REQUIRED_EXTRACT_COLUMNS,
  NUMERIC_EXTRACT_COLUMNS,
  REQUIRED_MASTER_TOKENS,
};
