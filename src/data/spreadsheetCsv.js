'use strict';

/**
 * スプレッドシートの 2 次元配列を CSV 文字列に変換する
 *
 * 役割: スプレッドシート取込を CSV 取込と同じ検査・保存経路に載せるため、取得した行を CSV にする。
 * - 全セルが空の行は除外する（CSV のダウンロードと同じく空行を残さない）
 * - Sheets API は末尾の空セルを省略するため、全行をヘッダー行の列数に揃える（CSV と同じ列構成にする）
 * - 値は表示形式の文字列をそのまま使う（Google スプレッドシートの CSV ダウンロードと同じ値）
 *
 * @param {Array<Array<string|number|null>>} rows - 1 行目をヘッダーとする 2 次元配列
 * @returns {string} CSV 文字列（行が無い場合は空文字）
 */
function rowsToCsvText(rows) {
  if (!Array.isArray(rows)) return '';

  const dataRows = rows.filter((row) => Array.isArray(row) && row.some((cell) => String(cell == null ? '' : cell).trim() !== ''));
  if (dataRows.length === 0) return '';

  const width = Math.max(...dataRows.map((row) => row.length));
  const lines = dataRows.map((row) => {
    const cells = [];
    for (let i = 0; i < width; i++) {
      cells.push(escapeCsvCell(row[i]));
    }
    return cells.join(',');
  });

  return `${lines.join('\r\n')}\r\n`;
}

/**
 * CSV の 1 セルを必要に応じて引用符で囲む
 *
 * @param {unknown} value - セルの値（null/undefined は空文字扱い）
 * @returns {string}
 */
function escapeCsvCell(value) {
  const text = value == null ? '' : String(value);
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

module.exports = {
  rowsToCsvText,
  escapeCsvCell,
};
