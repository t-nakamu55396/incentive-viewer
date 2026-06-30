'use strict';

const { loadCsvObjects } = require('./csvLoader');

/**
 * 抽出データ(ALL).csv 読込
 *
 * 全社員の「すべての工番（案件）」が縦積みされた一覧（UTF-8）。
 * ここでは 社員番号 → その社員の全工番リスト の対応表（Map）を構築する。
 *
 * 「対象外案件」判定（aggregate.buildRanking）に使用する:
 *   ALL.csv に載るが、抽出データ.csv で対象FLG=1 になっていない工番を対象外案件とする。
 *
 * ヘッダーには結合セル由来の改行（"部署\nコード" 等）が含まれるが、
 * loadCsvObjects 内の normalizeHeader が改行・空白を除去して安定キー（社員番号/工番/工番名）にする。
 * 文字コードは loadCsvObjects が UTF-8/Shift-JIS を自動判定する。
 */

// 正規化済みカラム名
const COL = {
  empId: '社員番号',
  workNo: '工番',
  workName: '工番名',
};

/**
 * ALL.csv から 社員番号 → [{工番, 工番名}] のMapを構築する。
 * 同一社員内で工番が重複する場合は最初の1件のみ採用する（工番で重複除去）。
 * @param {string} filePath
 * @returns {Map<string, Array<{工番: string, 工番名: string}>>}
 */
function loadAllExtract(filePath) {
  const { records } = loadCsvObjects(filePath);
  const map = new Map();
  const seen = new Map(); // 社員番号 → Set<工番>（重複除去用）

  for (const rec of records) {
    const empId = String(rec[COL.empId] == null ? '' : rec[COL.empId]).trim();
    const workNo = String(rec[COL.workNo] == null ? '' : rec[COL.workNo]).trim();
    if (!empId || !workNo) continue;

    if (!map.has(empId)) {
      map.set(empId, []);
      seen.set(empId, new Set());
    }
    const seenNos = seen.get(empId);
    if (seenNos.has(workNo)) continue;
    seenNos.add(workNo);

    map.get(empId).push({
      工番: workNo,
      工番名: String(rec[COL.workName] == null ? '' : rec[COL.workName]).trim(),
    });
  }

  return map;
}

module.exports = { loadAllExtract, COL };
