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
const REQUIRED_MASTER_TOKENS = ['品質（対工期進捗率）', '規模', 'Pt', '部署ＣＤ', '部署名', '賞判定', '賞キー'];

// 抽出データ(ALL).csv に必須の列（対象外案件の判定に使用）
const REQUIRED_EXTRACT_ALL_COLUMNS = ['社員番号', '工番', '工番名'];

// AI評価.csv に必須の列（社員名ホバー時のAI講評表示に使用）
const REQUIRED_AI_RATING_COLUMNS = ['社員番号', 'AI評価'];

// 集計.csv で社員番号が入る列・不備理由が入る列のインデックス
const SHUUKEI_EMP_ID_COL = 3;
const SHUUKEI_REASON_COL = 11;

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
 * @param {{kind?:string, label?:string}} [options] label: エラー文に出すファイル名
 * @returns {{ok:boolean, errors:string[], warnings:string[]}}
 */
function validateIncentiveData(records, options = {}) {
  const errors = [];
  const warnings = [];
  const label = options.label || '抽出データ.csv';

  if (!Array.isArray(records) || records.length === 0) {
    return { ok: false, errors: [`${label}にデータがありません（ヘッダーのみ、または0行）。`], warnings };
  }

  // --- 列チェック（必須列の存在） ---
  // 不足列は「どの列名が足りないか」を1件ずつ明示する（例: 抽出データ.csvに『対象FLG』列が見つかりません）。
  const colIndex = buildColumnIndex(records);
  const missing = [];
  const resolved = {}; // 表示名 → 実キー
  for (const col of REQUIRED_EXTRACT_COLUMNS) {
    const key = colIndex.get(normalizeHeader(col));
    if (key === undefined) missing.push(col);
    else resolved[col] = key;
  }
  if (missing.length) {
    for (const col of missing) {
      errors.push(`${label}に『${col}』列が見つかりません。`);
    }
    // 列が無い場合、その列の値チェックは行えないので早期に返す
    return { ok: false, errors, warnings };
  }

  // --- 行データチェック ---
  // 各行を精査し、不正値には「行番号」と「社員名（あれば）」を添えて
  //   例: 3行目: 山田 太郎 さんの『合計』が数値ではありません（"-"）
  // のような、原因と場所がひと目で分かる詳細メッセージを作る。
  const flgKey = resolved['対象FLG'];
  const nameKey = resolved['社員名'];
  const rowErrors = [];

  records.forEach((rec, i) => {
    const rowNo = i + 2; // 1行目ヘッダー + 0始まりインデックスの補正
    const name = nameKey ? String(rec[nameKey] == null ? '' : rec[nameKey]).trim() : '';
    const who = name ? `${rowNo}行目: ${name} さんの` : `${rowNo}行目: `;

    // 対象FLG（数値フラグ。先頭が数字なら妥当。「0（対象外）」等の注記付きも許容。空欄は対象外として許容）
    const flg = rec[flgKey];
    if (!isBlank(flg) && !/^\s*\d/.test(String(flg))) {
      rowErrors.push(`${who}『対象FLG』が数値ではありません（"${String(flg).trim()}"）`);
    }

    // ポイント列（空欄は 0 とみなすため許容。文字など計算不能な値はエラー）
    for (const col of NUMERIC_EXTRACT_COLUMNS) {
      const v = rec[resolved[col]];
      if (isBlank(v)) continue;
      if (!isNumericish(v)) {
        rowErrors.push(`${who}『${col}』が数値ではありません（"${String(v).trim()}"）`);
      }
    }
  });

  // アラートの肥大化を防ぐため表示は上限まで。超過分は件数で要約。
  if (rowErrors.length) {
    errors.push(...rowErrors.slice(0, MAX_DETAIL));
    if (rowErrors.length > MAX_DETAIL) {
      errors.push(`…ほか ${rowErrors.length - MAX_DETAIL} 件のデータ不備が見つかりました。`);
    }
  }

  return { ok: errors.length === 0, errors, warnings };
}

/**
 * 基準pt.csv（縦積み二次元配列）のレイアウトチェック。
 * 必須の見出しトークンがすべて出現するかを検査する。
 * @param {string[][]} rows 生の二次元配列
 * @param {{label?:string}} [options] label: エラー文に出すファイル名
 * @returns {{ok:boolean, errors:string[], warnings:string[]}}
 */
function validateMasterLayout(rows, options = {}) {
  const errors = [];
  const warnings = [];
  const label = options.label || '基準pt.csv';

  if (!Array.isArray(rows) || rows.length === 0) {
    return { ok: false, errors: [`${label}にデータがありません。`], warnings };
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
  for (const t of missing) {
    errors.push(`${label}に必須の項目『${t}』が見つかりません。`);
  }

  // 部署マスタ行が最低1件あるか（部署ＣＤ見出しの後段に GBxx/HCxx/KBxx 形式が出るか）
  const hasDeptRow = rows.some((row) =>
    Array.isArray(row) && row.some((c) => /^[A-Za-z]{2}\d{2}$/.test(normalizeHeader(c)))
  );
  if (!hasDeptRow) {
    warnings.push('部署マスタの明細行（例: GB20, KB30）が見つかりませんでした。');
  }

  // 賞判定マスタ行が最低1件あるか（賞キー: top/gold/silver/bronze/expect/none が出るか）
  const AWARD_KEY_RE = /^(top|gold|silver|bronze|expect|none)$/i;
  const hasAwardRow = rows.some((row) =>
    Array.isArray(row) && row.some((c) => AWARD_KEY_RE.test(normalizeHeader(c)))
  );
  if (!hasAwardRow) {
    warnings.push('賞判定マスタの明細行（賞キー: top/gold/silver/bronze/expect/none）が見つかりませんでした。');
  }

  return { ok: errors.length === 0, errors, warnings };
}

/**
 * 集計.csv（縦積み二次元配列）のレイアウトチェック。
 * - 社員番号が入る列（インデックス3）に 6〜8桁の社員番号行が最低1件あるか
 * - 不備理由が入る列（インデックス11）が存在しうる列数を持つ行があるか
 * 集計.csv は明細列が多く運用で増減し得るため、必須項目は最小限に留め
 * 「社員番号 → 不備理由」を取り出せる構造かどうかだけを担保する。
 * @param {string[][]} rows 生の二次元配列
 * @param {{label?:string}} [options] label: エラー文に出すファイル名
 * @returns {{ok:boolean, errors:string[], warnings:string[]}}
 */
function validateShuukeiLayout(rows, options = {}) {
  const errors = [];
  const warnings = [];
  const label = options.label || '集計.csv';

  if (!Array.isArray(rows) || rows.length === 0) {
    return { ok: false, errors: [`${label}にデータがありません。`], warnings };
  }

  let empRows = 0;
  let reasonRows = 0;
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const id = String(row[SHUUKEI_EMP_ID_COL] == null ? '' : row[SHUUKEI_EMP_ID_COL]).trim();
    if (/^\d{6,8}$/.test(id)) {
      empRows += 1;
      const reason = String(row[SHUUKEI_REASON_COL] == null ? '' : row[SHUUKEI_REASON_COL]).trim();
      if (reason) reasonRows += 1;
    }
  }

  if (empRows === 0) {
    errors.push(`${label}に社員番号（${SHUUKEI_EMP_ID_COL + 1}列目に6〜8桁の数字）が1件も見つかりません。レイアウトを確認してください。`);
  }
  if (empRows > 0 && reasonRows === 0) {
    warnings.push(`${label}の不備理由列（${SHUUKEI_REASON_COL + 1}列目）に値が見つかりませんでした。対象外社員のホバー表示が空になる可能性があります。`);
  }

  return { ok: errors.length === 0, errors, warnings };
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
 * AI評価.csv（オブジェクト配列）のレイアウトチェック。
 * 必須列（社員番号 / AI評価）がすべて存在するかを確認する。
 * @param {Array<Object>} records ヘッダーをキーに持つレコード配列
 * @param {{label?:string}} [options] label: エラー文に出すファイル名
 * @returns {{ok:boolean, errors:string[], warnings:string[]}}
 */
function validateAiRating(records, options = {}) {
  const errors = [];
  const warnings = [];
  const label = options.label || 'AI評価.csv';

  if (!Array.isArray(records) || records.length === 0) {
    return { ok: false, errors: [`${label}にデータがありません（ヘッダーのみ、または0行）。`], warnings };
  }

  const colIndex = buildColumnIndex(records);
  const missing = REQUIRED_AI_RATING_COLUMNS.filter(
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
  validateIncentiveData,
  validateMasterLayout,
  validateShuukeiLayout,
  validateAllExtractLayout,
  validateAiRating,
  recordsFromMatrix,
  REQUIRED_EXTRACT_COLUMNS,
  NUMERIC_EXTRACT_COLUMNS,
  REQUIRED_MASTER_TOKENS,
  REQUIRED_EXTRACT_ALL_COLUMNS,
  REQUIRED_AI_RATING_COLUMNS,
};
