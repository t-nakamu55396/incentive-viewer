'use strict';

const fs = require('fs');
const iconv = require('iconv-lite');
const { parse } = require('csv-parse/sync');

/**
 * CSVパース基盤 (M1)
 * - 文字コード判定 (UTF-8 / Shift-JIS) + BOM除去
 * - クォート内改行を含む結合ヘッダーに対応
 * - 数値・パーセント・エラー値のクレンジング
 */

/**
 * バッファの文字コードを判定してUTF-8文字列にデコードする。
 * UTF-8として正しくデコードできればUTF-8、壊れていればShift-JIS(cp932)とみなす。
 * @param {Buffer} buf
 * @returns {string}
 */
function decodeBuffer(buf) {
  // UTF-8 BOM
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return buf.slice(3).toString('utf8');
  }
  // UTF-8として厳密にデコードを試す。不正バイトがあれば置換文字(U+FFFD)が出る。
  const asUtf8 = buf.toString('utf8');
  if (!asUtf8.includes('�')) {
    return asUtf8;
  }
  // フォールバック: Shift-JIS (cp932)
  return iconv.decode(buf, 'cp932');
}

/**
 * ヘッダー名を正規化する。
 * 結合セル由来の改行・全角/半角スペースを除去して安定したキーにする。
 * @param {string} raw
 * @returns {string}
 */
function normalizeHeader(raw) {
  return String(raw == null ? '' : raw)
    .replace(/[\r\n]+/g, '')
    .replace(/[\s　]+/g, '')
    .trim();
}

/**
 * "5,122,034 " のような桁区切り・前後空白付き文字列を数値に変換する。
 * 数値化できない場合は NaN を返す（呼び出し側で除外判定に使う）。
 * @param {*} value
 * @returns {number}
 */
function parseNumber(value) {
  if (value == null) return NaN;
  const cleaned = String(value).replace(/[,\s　]/g, '');
  if (cleaned === '') return NaN;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : NaN;
}

/**
 * "100.00%" / "93.30" のようなパーセント表現を数値に変換する。
 * "#DIV/0!" 等のエラー値は NaN。
 * @param {*} value
 * @returns {number}
 */
function parsePercent(value) {
  if (value == null) return NaN;
  const cleaned = String(value).replace(/[%\s　,]/g, '');
  if (cleaned === '') return NaN;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : NaN;
}

/**
 * CSVファイルを読み込み、ヘッダー付きのレコード配列を返す。
 * @param {string} filePath
 * @returns {{ headers: string[], records: Array<Object> }}
 */
function loadCsvObjects(filePath) {
  const buf = fs.readFileSync(filePath);
  const text = decodeBuffer(buf);

  // まず生の二次元配列としてパース（クォート内改行を正しく1フィールドに収める）
  const rows = parse(text, {
    bom: true,
    relax_column_count: true,
    skip_empty_lines: false,
    trim: false,
  });

  if (rows.length === 0) {
    return { headers: [], records: [] };
  }

  // 1レコード目をヘッダーとして正規化。空・重複は位置サフィックスで一意化。
  const seen = new Map();
  const headers = rows[0].map((h, i) => {
    let key = normalizeHeader(h);
    if (key === '') key = `__col${i}`;
    if (seen.has(key)) {
      const cnt = seen.get(key) + 1;
      seen.set(key, cnt);
      key = `${key}_${cnt}`;
    } else {
      seen.set(key, 0);
    }
    return key;
  });

  const records = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    // 完全な空行はスキップ
    if (row.every((c) => String(c).trim() === '')) continue;
    const obj = {};
    headers.forEach((key, i) => {
      obj[key] = row[i] != null ? row[i] : '';
    });
    records.push(obj);
  }

  return { headers, records };
}

/**
 * CSVファイルを生の二次元配列として返す（縦積みマスター等の解析用）。
 * @param {string} filePath
 * @returns {string[][]}
 */
function loadCsvRows(filePath) {
  const buf = fs.readFileSync(filePath);
  const text = decodeBuffer(buf);
  return parse(text, {
    bom: true,
    relax_column_count: true,
    skip_empty_lines: false,
    trim: false,
  });
}

module.exports = {
  decodeBuffer,
  normalizeHeader,
  parseNumber,
  parsePercent,
  loadCsvObjects,
  loadCsvRows,
};
