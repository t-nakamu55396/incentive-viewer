'use strict';

const { loadCsvRows, loadCsvObjects, normalizeHeader } = require('./csvLoader');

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

/**
 * 集計.csv 下部の「【開発インセンティブ対象外者】」セクションに記載された社員番号を抽出する。
 *
 * このマーカー行（いずれかのセルに「対象外者」を含む行）以降に列挙された社員は、
 * 対象FLGに関わらずランキングの一覧表示から完全に除外する（維持メンテ/サポート/常駐者 等）。
 * マーカーが存在しない集計.csv では空Set（除外なし）を返す。
 * @param {string} filePath
 * @returns {Set<string>} 除外対象の社員番号
 */
function loadExcludedEmployees(filePath) {
  const rows = loadCsvRows(filePath);
  const excluded = new Set();
  let inSection = false;
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    if (!inSection) {
      // マーカー検出: いずれかのセルに「対象外者」を含む行
      if (row.some((c) => String(c == null ? '' : c).includes('対象外者'))) {
        inSection = true;
      }
      continue;
    }
    const id = String(row[COL_EMP_ID] == null ? '' : row[COL_EMP_ID]).trim();
    if (isEmployeeId(id)) excluded.add(id);
  }
  return excluded;
}

/**
 * 集計.csv のデータ明細行（ヘッダー行以降、通常13-14行目）から有効な社員番号を抽出する。
 * メインマスタに記載されている社員のみをフィルタリングするため、
 * 抽出データなどに存在しても集計.csvに記載されていない社員は完全に除外する。
 * @param {string} filePath
 * @returns {Set<string>} 有効な社員番号のSet
 */
function loadValidEmployeeIds(filePath) {
  const rows = loadCsvRows(filePath);
  const validIds = new Set();
  let foundHeader = false;

  for (const row of rows) {
    if (!Array.isArray(row)) continue;

    // ヘッダー行の判定：「順位」を含むセルがあれば、その行以降が社員データ
    if (!foundHeader) {
      if (row.some((c) => String(c == null ? '' : c).trim() === '順位')) {
        foundHeader = true;
      }
      continue;
    }

    // ヘッダー以降のデータ行から社員番号を抽出
    // 対象外者セクション開始後は処理を中止
    if (row.some((c) => String(c == null ? '' : c).includes('対象外者'))) {
      break;
    }

    const id = String(row[COL_EMP_ID] == null ? '' : row[COL_EMP_ID]).trim();
    if (isEmployeeId(id)) {
      validIds.add(id);
    }
  }

  return validIds;
}

/**
 * 集計.csv から 社員番号 → AI評価 の Map を構築する。
 * 集計.csv は最初にサマリーセクションがあるため、ヘッダー行（「順位」を含む行）を検出してから
 * AI評価列を抽出する。同一社員番号が複数行ある場合は、AI評価が入っている行を優先する。
 * @param {string} filePath
 * @returns {Map<string,string>}
 */
function loadAiEvaluations(filePath) {
  try {
    const rows = loadCsvRows(filePath);
    const map = new Map();
    let headerRowIdx = -1;
    let aiEvalColIdx = -1;

    // ヘッダー行を検出（「順位」を含む行）
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!Array.isArray(row)) continue;
      if (row.some((c) => String(c == null ? '' : c).trim() === '順位')) {
        headerRowIdx = i;
        // AI評価列のインデックスを検出
        for (let j = 0; j < row.length; j++) {
          if (String(row[j] == null ? '' : row[j]).trim() === 'AI評価') {
            aiEvalColIdx = j;
            break;
          }
        }
        break;
      }
    }

    // ヘッダー行またはAI評価列が見つからない場合は空Mapを返す
    if (headerRowIdx < 0 || aiEvalColIdx < 0) {
      return new Map();
    }

    // ヘッダー行の次行以降を処理
    const empIdColIdx = 3; // 社員番号は4列目（0-indexed で3）
    for (let i = headerRowIdx + 1; i < rows.length; i++) {
      const row = rows[i];
      if (!Array.isArray(row)) continue;
      const empId = String(row[empIdColIdx] == null ? '' : row[empIdColIdx]).trim();
      if (!isEmployeeId(empId)) continue;
      const aiEval = String(row[aiEvalColIdx] == null ? '' : row[aiEvalColIdx]).trim();
      // 既に評価つきで登録済みなら上書きしない
      if (map.has(empId) && map.get(empId)) continue;
      map.set(empId, aiEval);
    }

    return map;
  } catch (e) {
    // エラーが発生した場合は空Mapを返す
    return new Map();
  }
}

/**
 * 集計.csv から 社員番号 → 対象フラグ のMapを構築する。
 * 集計.csv の最後の列「支給対象区分」から「対象」「対象外」を判定する。
 * v2.18.0 以降の新仕様：対象フラグを集計.csv から直接参照する。
 * @param {string} filePath
 * @returns {Map<string,string>} 社員番号 → 対象フラグ（"対象" | "対象外"）
 */
function loadTargetFlags(filePath) {
  try {
    const rows = loadCsvRows(filePath);
    const map = new Map();
    let headerRowIdx = -1;
    let targetFlagColIdx = -1;

    // ヘッダー行を検出（「順位」を含む行）
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!Array.isArray(row)) continue;
      if (row.some((c) => String(c == null ? '' : c).trim() === '順位')) {
        headerRowIdx = i;
        // 支給対象区分列のインデックスを検出（最後の列または「支給対象区分」という名称の列）
        for (let j = 0; j < row.length; j++) {
          const cellText = String(row[j] == null ? '' : row[j]).trim();
          if (cellText === '支給対象区分') {
            targetFlagColIdx = j;
            break;
          }
        }
        // 支給対象区分列が見つからない場合は最後の列を使用
        if (targetFlagColIdx < 0 && row.length > 0) {
          targetFlagColIdx = row.length - 1;
        }
        break;
      }
    }

    // ヘッダー行が見つからない場合は空Mapを返す
    if (headerRowIdx < 0 || targetFlagColIdx < 0) {
      return new Map();
    }

    // ヘッダー行の次行以降を処理
    const empIdColIdx = 3; // 社員番号は4列目（0-indexed で3）
    for (let i = headerRowIdx + 1; i < rows.length; i++) {
      const row = rows[i];
      if (!Array.isArray(row)) continue;
      const empId = String(row[empIdColIdx] == null ? '' : row[empIdColIdx]).trim();
      if (!isEmployeeId(empId)) continue;
      const targetFlag = String(row[targetFlagColIdx] == null ? '' : row[targetFlagColIdx]).trim();
      map.set(empId, targetFlag);
    }

    return map;
  } catch (e) {
    console.warn(`loadTargetFlags エラー:`, e.message);
    return new Map();
  }
}

module.exports = { loadDeficiencyReasons, loadExcludedEmployees, loadValidEmployeeIds, loadAiEvaluations, loadTargetFlags, isEmployeeId, COL_EMP_ID, COL_REASON };
