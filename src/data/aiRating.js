'use strict';

const { loadCsvObjects } = require('./csvLoader');

/**
 * AI評価.csv 読込
 *
 * 社員ごとの「AI評価（講評文）」を縦積みした一覧（UTF-8）。
 * ここでは 社員番号 → AI評価テキスト の対応表（Map）を構築する。
 *
 * ランキング一覧の社員名ホバー時に表示するツールチップ本文として使用する
 * （aggregate.buildRanking が各社員行に aiEvaluation を付与）。
 *
 * ヘッダーの結合セル由来の改行・空白は loadCsvObjects 内の normalizeHeader が
 * 除去して安定キー（社員番号/AI評価）にする。文字コードは UTF-8/Shift-JIS を自動判定。
 */

// 正規化済みカラム名
const COL = {
  empId: '社員番号',
  evaluation: 'AI評価',
};

/**
 * AI評価.csv から 社員番号 → AI評価テキスト のMapを構築する。
 * 同一社員番号が複数行ある場合は最初の1件を採用する。
 * @param {string} filePath
 * @returns {Map<string, string>}
 */
function loadAiRating(filePath) {
  const { records } = loadCsvObjects(filePath);
  const map = new Map();

  for (const rec of records) {
    const empId = String(rec[COL.empId] == null ? '' : rec[COL.empId]).trim();
    if (!empId) continue;
    if (map.has(empId)) continue; // 最初の1件のみ採用

    const evaluation = String(rec[COL.evaluation] == null ? '' : rec[COL.evaluation]).trim();
    map.set(empId, evaluation);
  }

  return map;
}

module.exports = { loadAiRating, COL };
