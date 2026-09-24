'use strict';

const { loadCsvObjects } = require('./csvLoader');

/**
 * 抽出データ(ALL).csv 読込 & 抽出データ.csv の対象外理由読込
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
  hours: '時間',
  profitSection: '工番収支区分',  // 【v5.x追加】要件#13用
  hojiAtsukaiDiv: '10扱い',         // 【v6.0.0追加】フィルタリング用（列名修正）
  totalHours: '工番別合計時間',     // 【v5.x追加】要件#13用
  revenue: '売上(進行基準収益含む)',  // 【v5.x追加】要件#13用
};

const COL_EXTRACT = {
  empId: '社員番号',
  workNo: '工番',
  reason: '対象外理由',
};

/**
 * 【v6.0.0】ALL.csv から対象工番のみをフィルタリングしてレコード配列を動的生成
 *
 * フィルタリング条件：
 *   - 工番収支区分: "00"（収支対応工番）または "25"（ソフトウェア仮勘定工番）
 *   - 10扱い: "07"（システム開発）
 *
 * 加えて、20時間以下のレコードには自動的に以下を設定：
 *   - 対象FLG: "0"（対象外）
 *   - 対象外理由: "20時間未満のため"
 *
 * @param {string} filePath
 * @returns {{records: Array<Object>, totalFiltered: number}}
 */
function loadFilteredRecordsFromAll(filePath) {
  const { records: allRecords } = loadCsvObjects(filePath);
  const filtered = [];

  for (const rec of allRecords) {
    const profitSection = String(rec[COL.profitSection] || '').trim();
    const hojiAtsukaiDiv = String(rec[COL.hojiAtsukaiDiv] || '').trim();

    // フィルタリング条件：工番収支区分 = "00" OR "25" かつ 10扱い = "07"
    const isValidProfitSection = profitSection === '00' || profitSection === '25';
    const isSystemDevelopment = hojiAtsukaiDiv === '07';

    if (!isValidProfitSection || !isSystemDevelopment) {
      continue; // フィルタ外のレコードはスキップ
    }

    // 20時間以下のレコードに自動対象外フラグと理由を設定
    const hoursStr = String(rec[COL.hours] || '0').trim();
    const hours = parseFloat(hoursStr.replace(/[,\s　]/g, ''));
    const actualHours = Number.isFinite(hours) ? hours : 0;

    const processedRec = { ...rec };
    if (actualHours <= 20) {
      processedRec['対象FLG'] = '0';
      processedRec['対象外理由'] = '20時間未満のため';
    } else {
      // 対象FLG が明示的に設定されていなければ "1"（対象）に
      if (!processedRec['対象FLG']) {
        processedRec['対象FLG'] = '1';
      }
      if (!processedRec['対象外理由']) {
        processedRec['対象外理由'] = '';
      }
    }

    filtered.push(processedRec);
  }

  console.log(`[loadFilteredRecordsFromAll] ALL.csv から ${filtered.length} 件の対象工番を抽出（工番収支区分: 00/25, 10扱い: 07）`);
  return { records: filtered, totalFiltered: filtered.length };
}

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

/**
 * 抽出データ.csv から 社員番号 → {工番 → 対象外理由} のネストMapを構築する。
 * 社員ごと、工番ごとに異なる理由を管理する（v3.4.0 以降、社員別対象外理由対応）。
 * @param {string} filePath
 * @returns {Map<string, Map<string, string>>} 社員番号 → (工番 → 対象外理由)
 */
function loadOutOfScopeReasons(filePath) {
  const { records } = loadCsvObjects(filePath);
  const map = new Map();

  for (const rec of records) {
    const empId = String(rec[COL_EXTRACT.empId] == null ? '' : rec[COL_EXTRACT.empId]).trim();
    const workNo = String(rec[COL_EXTRACT.workNo] == null ? '' : rec[COL_EXTRACT.workNo]).trim();
    if (!empId || !workNo) continue;

    // 社員番号のMapが無ければ作成
    if (!map.has(empId)) {
      map.set(empId, new Map());
    }

    const empMap = map.get(empId);
    // 既に同じ社員の同じ工番が登録済みならスキップ（最初の1件を採用）
    if (empMap.has(workNo)) continue;

    const reason = String(rec[COL_EXTRACT.reason] == null ? '' : rec[COL_EXTRACT.reason]).trim();
    empMap.set(workNo, reason);
  }

  return map;
}

/**
 * 抽出データ(ALL).csv から 社員番号 → {工番 → {工番名, 時間}} のネストMapを構築する。
 * 社員ごと、工番ごとに異なる時間を管理する（v3.4.0 以降、社員別時間対応）。
 * 結合キー正規化：先頭ゼロ、余分な空白、ハイフン（- / － / ～）を統一
 * @param {string} filePath
 * @returns {Map<string, Map<string, {工番名: string, 時間: number}>>} 社員番号 → (工番 → {工番名, 時間})
 */
function loadAllExtractWithHours(filePath) {
  const { records } = loadCsvObjects(filePath);
  const map = new Map();

  for (const rec of records) {
    const empId = String(rec[COL.empId] == null ? '' : rec[COL.empId]).trim();
    let workNo = String(rec[COL.workNo] == null ? '' : rec[COL.workNo]).trim();
    if (!empId || !workNo) continue;

    // 結合キー正規化：ハイフン（- / － / ～）を統一 → 標準ハイフン（-）に変換
    workNo = workNo.replace(/[－～‐−‑]/g, '-');

    // 社員番号のMapが無ければ作成
    if (!map.has(empId)) {
      map.set(empId, new Map());
    }

    const empMap = map.get(empId);
    // 既に同じ社員の同じ工番が登録済みならスキップ（最初の1件を採用）
    if (empMap.has(workNo)) continue;

    const workName = String(rec[COL.workName] == null ? '' : rec[COL.workName]).trim();
    const hoursStr = String(rec[COL.hours] == null ? '' : rec[COL.hours]).trim();

    // 数値判定の堅牢化：カンマ、空白、ハイフン（マイナス符号含む）を処理
    // 注：マイナス符号は負の数を意味するため、- の前に数字があればそれはマイナス符号
    const hours = parseFloat(hoursStr.replace(/[,\s　]/g, ''));

    empMap.set(workNo, {
      工番名: workName,
      時間: Number.isFinite(hours) ? hours : 0,
    });
  }

  return map;
}

/**
 * 【v5.x追加】ALL.csv から工番ごとの詳細情報を取得（要件#12, #13）
 * 工番 → {工番収支区分, 工番別合計時間, 売上(進行基準収益含む)} のMapを構築
 * @param {string} filePath
 * @returns {Map<string, {profitSection: string, totalHours: number, revenue: number, workName: string}>}
 */
function loadAllExtractWorkDetails(filePath) {
  const { records } = loadCsvObjects(filePath);
  const map = new Map();

  for (const rec of records) {
    let workNo = String(rec[COL.workNo] == null ? '' : rec[COL.workNo]).trim();
    if (!workNo) continue;

    // ハイフン正規化
    workNo = workNo.replace(/[－～‐−‑]/g, '-');

    // 既に工番が登録済みならスキップ（最初の1件を採用）
    if (map.has(workNo)) continue;

    const profitSection = String(rec[COL.profitSection] == null ? '' : rec[COL.profitSection]).trim();
    const totalHoursStr = String(rec[COL.totalHours] == null ? '' : rec[COL.totalHours]).trim();
    const revenueStr = String(rec[COL.revenue] == null ? '' : rec[COL.revenue]).trim();
    const workName = String(rec[COL.workName] == null ? '' : rec[COL.workName]).trim();

    const totalHours = parseFloat(totalHoursStr.replace(/[,\s　]/g, ''));
    const revenue = parseFloat(revenueStr.replace(/[,\s　]/g, ''));

    map.set(workNo, {
      profitSection,
      totalHours: Number.isFinite(totalHours) ? totalHours : 0,
      revenue: Number.isFinite(revenue) ? revenue : 0,
      workName,
    });
  }

  return map;
}

module.exports = { loadAllExtract, loadOutOfScopeReasons, loadAllExtractWithHours, loadAllExtractWorkDetails, loadFilteredRecordsFromAll, COL };
