'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { loadCsvObjects } = require('./csvLoader');
const { loadMasters } = require('./masters');
const { loadExcludedEmployees, loadDeficiencyReasons, loadValidEmployeeIds } = require('./shuukei');

/**
 * 社員マスタビルダー
 *
 * 役割: 抽出データ.csv + 集計.csv から、全社員（対象・対象外）を統合した
 * employee_master.json を生成する。
 *
 * 生成物（employee_master.json の構造）：
 * {
 *   "generatedAt": "2026-08-26T12:34:56.789Z",
 *   "sourceVersion": {
 *     "extractDataCsv": "hash値",
 *     "shuukeiCsv": "hash値"
 *   },
 *   "employees": {
 *     "00056437": {
 *       "emp_no": "00056437",
 *       "emp_name": "田中太郎",
 *       "dept_cd": "GB20",
 *       "skill_position": "PL",
 *       "target_type": "対象",
 *       "out_of_scope_reason": "",
 *       "jocho_katen": 0
 *     },
 *     "00052852": {
 *       "emp_no": "00052852",
 *       "emp_name": "山田花子",
 *       "dept_cd": "HC10",
 *       "skill_position": "PM",
 *       "target_type": "対象外",
 *       "out_of_scope_reason": "常駐者",
 *       "jocho_katen": 0
 *     }
 *   }
 * }
 *
 * 重要な設計原則：
 * - dept_name は保持しない（基準pt.csv の部署マスターを参照）
 * - 対象/対象外の判定は集計.csv 由来
 * - 上長加点は初期値 0（user_overrides.json で後から変更可能）
 */

// 抽出データ.csv の正規化済みカラム名
const COL_EXTRACT = {
  empId: '社員番号',
  empName: '社員名',
  deptCd: '部署コード',
  position: 'スキルポジション',
};

/**
 * ファイルのハッシュ値を計算する（変更検知用）
 * @param {string} filePath
 * @returns {string} SHA256ハッシュ（16進数）
 */
function computeFileHash(filePath) {
  if (!fs.existsSync(filePath)) return '';
  const content = fs.readFileSync(filePath, 'utf-8');
  return crypto.createHash('sha256').update(content).digest('hex').substring(0, 8);
}

/**
 * 既存の employee_master.json を読み込む
 * @param {string} filePath
 * @returns {Object|null}
 */
function loadExistingMaster(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  } catch (err) {
    console.warn(`既存マスタの読み込み失敗（再生成します）: ${filePath}`, err.message);
    return null;
  }
}

/**
 * ソース CSV が変更されたか判定（ハッシュ値で比較）
 * @param {Object} existingMaster 既存マスタ
 * @param {string} extractDataCsvHash 現在の抽出データ.csv ハッシュ
 * @param {string} shuukeiCsvHash 現在の集計.csv ハッシュ
 * @returns {boolean} true = 変更あり（再生成必要）
 */
function sourceHasChanged(existingMaster, extractDataCsvHash, shuukeiCsvHash) {
  if (!existingMaster || !existingMaster.sourceVersion) return true;
  const { sourceVersion } = existingMaster;
  return sourceVersion.extractDataCsv !== extractDataCsvHash ||
         sourceVersion.shuukeiCsv !== shuukeiCsvHash;
}

/**
 * 抽出データ.csv から全社員の基本情報を抽出する
 * @param {string} extractDataCsvPath
 * @returns {Map<emp_no, {emp_no, emp_name, dept_cd, skill_position}>}
 */
function extractEmployeesFromData(extractDataCsvPath) {
  const { records } = loadCsvObjects(extractDataCsvPath);
  const employees = new Map();

  for (const rec of records) {
    const empId = String(rec[COL_EXTRACT.empId] == null ? '' : rec[COL_EXTRACT.empId]).trim();
    if (!empId || employees.has(empId)) continue; // 重複は最初の1件のみ

    employees.set(empId, {
      emp_no: empId,
      emp_name: String(rec[COL_EXTRACT.empName] == null ? '' : rec[COL_EXTRACT.empName]).trim(),
      dept_cd: String(rec[COL_EXTRACT.deptCd] == null ? '' : rec[COL_EXTRACT.deptCd]).trim(),
      skill_position: String(rec[COL_EXTRACT.position] == null ? '' : rec[COL_EXTRACT.position]).trim(),
    });
  }

  return employees;
}

/**
 * 【v6.0.0】フィルタ済みレコード配列から社員情報を抽出（新シグネチャ）
 *
 * @param {Array<Object>} filteredRecords - loadFilteredRecordsFromAll() の結果
 * @returns {Map<emp_no, {emp_no, emp_name, dept_cd, skill_position}>}
 */
function extractEmployeesFromRecords(filteredRecords) {
  const employees = new Map();

  for (const rec of filteredRecords) {
    const empId = String(rec[COL_EXTRACT.empId] == null ? '' : rec[COL_EXTRACT.empId]).trim();
    if (!empId || employees.has(empId)) continue; // 重複は最初の1件のみ

    employees.set(empId, {
      emp_no: empId,
      emp_name: String(rec[COL_EXTRACT.empName] == null ? '' : rec[COL_EXTRACT.empName]).trim(),
      dept_cd: String(rec[COL_EXTRACT.deptCd] == null ? '' : rec[COL_EXTRACT.deptCd]).trim(),
      skill_position: String(rec[COL_EXTRACT.position] == null ? '' : rec[COL_EXTRACT.position]).trim(),
    });
  }

  return employees;
}

/**
 * 社員マスタを生成する（メイン処理）
 *
 * 処理フロー:
 * 1. 抽出データ.csv から全社員の基本情報を抽出
 * 2. 集計.csv から対象外者リストと不備理由を読み込む
 * 3. 各社員に対して target_type と out_of_scope_reason を決定
 * 4. employee_master.json を生成してファイルに保存
 *
 * @param {string|Array<Object>} extractDataCsvPathOrRecords - 抽出データ.csv のパス または レコード配列（v6.0.0対応）
 * @param {string} shuukeiCsvPath - 集計.csv のパス
 * @param {string} masterCsvPath - 基準pt.csv のパス
 * @param {string} outputPath - 出力ファイルパス
 * @returns {{status: 'generated'|'skipped', filePath: string, count: number}}
 */
function buildEmployeeMaster(extractDataCsvPathOrRecords, shuukeiCsvPath, masterCsvPath, outputPath) {
  // 【v6.0.0】レコード配列または CSV パスの両方に対応
  let extractHash = '';
  let employees;

  if (Array.isArray(extractDataCsvPathOrRecords)) {
    // レコード配列の場合（v6.0.0）
    employees = extractEmployeesFromRecords(extractDataCsvPathOrRecords);
    extractHash = ''; // ハッシュは不要（レコード配列は動的生成）
  } else {
    // CSV パスの場合（レガシー互換性）
    const extractDataCsvPath = extractDataCsvPathOrRecords;
    extractHash = computeFileHash(extractDataCsvPath);
    employees = extractEmployeesFromData(extractDataCsvPath);
  }

  const shuukeiHash = computeFileHash(shuukeiCsvPath);

  // 2. 既存マスタ確認（変更なければスキップ）
  const existingMaster = loadExistingMaster(outputPath);
  if (!sourceHasChanged(existingMaster, extractHash, shuukeiHash)) {
    console.log(`[${new Date().toISOString()}] employee_master.json は最新です（変更なし）`);
    return {
      status: 'skipped',
      filePath: outputPath,
      count: Object.keys(existingMaster.employees).length,
    };
  }

  // 4. 集計.csv から対象外者と不備理由を読み込む
  const excludedEmployees = fs.existsSync(shuukeiCsvPath) ? loadExcludedEmployees(shuukeiCsvPath) : new Set();
  const deficiencyReasons = fs.existsSync(shuukeiCsvPath) ? loadDeficiencyReasons(shuukeiCsvPath) : new Map();

  // 5. 各社員に対して target_type を決定
  const masterData = {};
  for (const [empId, empInfo] of employees) {
    const isExcluded = excludedEmployees.has(empId);
    const reason = deficiencyReasons.get(empId) || '';

    masterData[empId] = {
      emp_no: empId,
      emp_name: empInfo.emp_name,
      dept_cd: empInfo.dept_cd,
      skill_position: empInfo.skill_position,
      target_type: isExcluded ? '対象外' : '対象',
      out_of_scope_reason: isExcluded ? reason : '',
      jocho_katen: 0, // 初期値 0（user_overrides.json で後から変更可能）
    };
  }

  // 6. employee_master.json を構築して保存
  const masterJson = {
    generatedAt: new Date().toISOString(),
    sourceVersion: {
      extractDataCsv: extractHash,
      shuukeiCsv: shuukeiHash,
    },
    employees: masterData,
  };

  // 出力ディレクトリを確保
  const outputDir = path.dirname(outputPath);
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  // ファイルに書き込み
  fs.writeFileSync(outputPath, JSON.stringify(masterJson, null, 2), 'utf-8');

  console.log(`[${new Date().toISOString()}] employee_master.json を生成しました（${Object.keys(masterData).length}名）`);
  return {
    status: 'generated',
    filePath: outputPath,
    count: Object.keys(masterData).length,
  };
}

/**
 * 社員マスタを読み込む
 * @param {string} filePath
 * @returns {Object} {employees: {emp_no: {...}}}
 */
function loadEmployeeMaster(filePath) {
  if (!fs.existsSync(filePath)) {
    return { employees: {} };
  }

  try {
    const content = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return content;
  } catch (err) {
    console.error(`employee_master.json の読み込みに失敗: ${filePath}`, err.message);
    return { employees: {} };
  }
}

/**
 * 社員マスタ.csv から employee_master.json を更新する（管理者がCSVをアップロードした場合）
 *
 * CSVフォーマット（固定8列）:
 * [0] 区分: 1=更新/追加, 2=削除, 空白=スキップ
 * [1] 社員番号: 従業員ID（必須）
 * [2] 社員名: 従業員名（必須）
 * [3] 部署CD: 部署コード（必須）
 * [4] スキルポジション: 職位（必須）
 * [5] 対象: 1=対象, 0=対象外（必須）
 * [6] 対象外理由: 対象外の場合の理由（対象=1の場合は自動クリア）
 * [7] 上長加点: マネージャー追加ポイント（オプション、空欄は既存値維持または0）
 *
 * バリデーション:
 * - 各行の要素数が8未満の場合はエラー
 * - 必須項目（区分, 社員番号, 社員名, 部署CD, スキルポジション, 対象）が空欄の場合はエラー
 * - 対象=0（対象外）で対象外理由が空欄の場合は警告ログを出して "(理由未設定)" を自動設定
 *
 * 更新ロジック:
 * - 区分=1の場合、既存社員でCSV側で空欄になっている項目は既存値を維持（据え置き）
 *
 * @param {string} csvPath - 社員マスタ.csv のパス
 * @param {string} masterJsonPath - employee_master.json のパス
 * @returns {{updateCount: number, deleteCount: number, errors: string[]}}
 */
function updateEmployeeMasterFromCsv(csvPath, masterJsonPath) {
  if (!fs.existsSync(csvPath)) {
    throw new Error(`社員マスタ.csv が見つかりません: ${csvPath}`);
  }

  // 既存の employee_master.json を読み込む、または新規作成
  let master = {
    generatedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    sourceVersion: {},
    employees: {},
  };

  if (fs.existsSync(masterJsonPath)) {
    try {
      const existing = JSON.parse(fs.readFileSync(masterJsonPath, 'utf-8'));
      master.employees = existing.employees || {};
    } catch (err) {
      console.warn(`既存 employee_master.json の読み込み失敗、新規作成します:`, err.message);
    }
  }

  // CSV を読み込み
  const { records } = loadCsvObjects(csvPath);
  let updateCount = 0;
  let deleteCount = 0;
  const errors = [];

  for (let rowIndex = 0; rowIndex < records.length; rowIndex++) {
    const record = records[rowIndex];

    // 8列目まで存在を確認（厳密な検査）
    const recordValues = Object.values(record);
    if (recordValues.length < 8) {
      const msg = `行 ${rowIndex + 1}: カラム数が不足しています（${recordValues.length}列、要8列以上）`;
      errors.push(msg);
      console.warn(msg);
      continue;
    }

    // 列インデックスで取得（カラム名の順序に依存しない）
    const columns = Object.values(record);
    const kind = String(columns[0] || '').trim();
    const empNo = String(columns[1] || '').trim();
    const empName = String(columns[2] || '').trim();
    const deptCd = String(columns[3] || '').trim();
    const skillPos = String(columns[4] || '').trim();
    const target = String(columns[5] || '').trim();
    const reason = String(columns[6] || '').trim();
    const jochoKatenStr = String(columns[7] || '').trim();

    // 区分が空欄またはその他の値はスキップ
    if (kind !== '1' && kind !== '2') {
      continue;
    }

    // 必須項目のバリデーション（区分=1の場合）
    if (kind === '1') {
      const missingFields = [];
      if (!empNo) missingFields.push('社員番号');
      if (!empName) missingFields.push('社員名');
      if (!deptCd) missingFields.push('部署CD');
      if (!skillPos) missingFields.push('スキルポジション');
      if (!target) missingFields.push('対象');

      if (missingFields.length > 0) {
        const msg = `行 ${rowIndex + 1}: 必須項目が空欄です（${missingFields.join(', ')}）- スキップします`;
        errors.push(msg);
        console.warn(msg);
        continue;
      }
    }

    if (kind === '1') {
      // 更新/追加処理
      const targetType = target === '1' ? '対象' : '対象外';

      // 既存社員か確認
      const isExisting = master.employees.hasOwnProperty(empNo);
      const existingEmployee = isExisting ? master.employees[empNo] : null;

      // 対象外の場合、理由が空欄なら警告と自動設定
      let outOfScopeReason = '';
      if (target === '0') {
        if (!reason) {
          console.warn(`[社員マスタ更新] ${empNo}: 対象外で理由が空欄のため、デフォルト "(理由未設定)" を設定します`);
          outOfScopeReason = '(理由未設定)';
        } else {
          outOfScopeReason = reason;
        }
      }

      // 上長加点を数値変換・範囲チェック（-30～+30）
      let jochoKaten = 0;
      if (jochoKatenStr) {
        const parsed = parseInt(jochoKatenStr, 10);
        if (Number.isNaN(parsed)) {
          const msg = `行 ${rowIndex + 1}: 上長加点が数値ではありません（${jochoKatenStr}）- スキップします`;
          errors.push(msg);
          console.warn(msg);
          continue;
        } else if (parsed < -30 || parsed > 30) {
          const msg = `行 ${rowIndex + 1}: 上長加点の値が範囲外です（${parsed}、-30～+30の範囲で指定）- スキップします`;
          errors.push(msg);
          console.warn(msg);
          continue;
        }
        jochoKaten = parsed;
      } else if (isExisting && existingEmployee.jocho_katen !== undefined) {
        jochoKaten = existingEmployee.jocho_katen;
      }

      // マージ処理（既存値を維持する項目がある場合）
      master.employees[empNo] = {
        emp_no: empNo,
        emp_name: empName || (existingEmployee?.emp_name || ''),
        dept_cd: deptCd || (existingEmployee?.dept_cd || ''),
        skill_position: skillPos || (existingEmployee?.skill_position || ''),
        target_type: targetType,
        out_of_scope_reason: outOfScopeReason,
        jocho_katen: jochoKaten,
      };

      updateCount++;
      console.log(`[社員マスタ更新] ${empNo}: ${targetType}`);
    } else if (kind === '2') {
      // 削除処理
      if (master.employees[empNo]) {
        delete master.employees[empNo];
        deleteCount++;
        console.log(`[社員マスタ削除] ${empNo}`);
      }
    }
  }

  // 一時ファイルに書き込み（原子性を確保）
  const masterDir = path.dirname(masterJsonPath);
  if (!fs.existsSync(masterDir)) {
    fs.mkdirSync(masterDir, { recursive: true });
  }

  const tempPath = `${masterJsonPath}.tmp`;
  master.generatedAt = new Date().toISOString();
  master.updatedAt = new Date().toISOString();

  try {
    fs.writeFileSync(tempPath, JSON.stringify(master, null, 2), 'utf-8');
    // 原子的に置換
    if (fs.existsSync(masterJsonPath)) {
      fs.unlinkSync(masterJsonPath);
    }
    fs.renameSync(tempPath, masterJsonPath);
  } catch (err) {
    if (fs.existsSync(tempPath)) {
      fs.unlinkSync(tempPath);
    }
    throw new Error(`employee_master.json の保存に失敗: ${err.message}`);
  }

  console.log(`[社員マスタ更新完了] 更新: ${updateCount}件、削除: ${deleteCount}件`);
  if (errors.length > 0) {
    console.warn(`[社員マスタ更新] バリデーションエラー: ${errors.length}件`);
  }

  return { updateCount, deleteCount, errors };
}

/**
 * 社員マスタと抽出データの不整合レポート（差異ファイル）を生成する
 *
 * チェック項目:
 * 1. 抽出データ.csv に存在するが、社員マスタに未登録のため計算除外された社員（未登録社員）
 * 2. 抽出データ.csv と 社員マスタで 部署CD が不一致の社員
 *
 * 出力先: data/draft/reports/master_diff_YYYYMMDD_HHMMSS.csv
 *
 * @param {string} draftDir - data/draft のパス
 * @returns {{ok: boolean, diffReportPath: string|null, unregisteredCount: number, deptMismatchCount: number}}
 */
function generateMasterDiffReport(draftDir) {
  const extractDataCsvPath = path.join(draftDir, '抽出データ.csv');
  const masterJsonPath = path.join(draftDir, 'employee_master.json');
  const reportsDir = path.join(draftDir, 'reports');

  // ディレクトリが無ければ作成
  if (!fs.existsSync(reportsDir)) {
    fs.mkdirSync(reportsDir, { recursive: true });
  }

  try {
    // 抽出データ.csv から社員情報を抽出
    if (!fs.existsSync(extractDataCsvPath)) {
      console.log(`[差異レポート] 抽出データ.csv が見つかりません: ${extractDataCsvPath}`);
      return { ok: false, diffReportPath: null, unregisteredCount: 0, deptMismatchCount: 0 };
    }

    const { records: extractRecords } = loadCsvObjects(extractDataCsvPath);
    const employeeMaster = loadEmployeeMaster(masterJsonPath);
    const masterEmployees = employeeMaster.employees || {};

    const diffItems = [];
    let unregisteredCount = 0;
    let deptMismatchCount = 0;

    // 抽出データの各社員をチェック
    const seenEmpNos = new Set();
    for (const record of extractRecords) {
      const empNo = String(record['社員番号'] || '').trim();
      const deptCd = String(record['部署コード'] || '').trim();
      const empName = String(record['社員名'] || '').trim();

      if (!empNo || seenEmpNos.has(empNo)) continue;
      seenEmpNos.add(empNo);

      // チェック1: マスタに未登録
      if (!masterEmployees[empNo]) {
        unregisteredCount++;
        diffItems.push({
          種別: '未登録',
          社員番号: empNo,
          社員名: empName,
          部署CD: deptCd,
          マスタ部署CD: '',
          不一致内容: 'マスタに未登録',
        });
        continue;
      }

      // チェック2: 部署CDが不一致
      const masterEmp = masterEmployees[empNo];
      if (masterEmp.dept_cd !== deptCd) {
        deptMismatchCount++;
        diffItems.push({
          種別: '部署不一致',
          社員番号: empNo,
          社員名: empName,
          部署CD: deptCd,
          マスタ部署CD: masterEmp.dept_cd,
          不一致内容: `抽出データ: ${deptCd} vs マスタ: ${masterEmp.dept_cd}`,
        });
      }
    }

    // 差異がない場合は空のレポートを生成（ファイルは作成しない）
    if (diffItems.length === 0) {
      console.log('[差異レポート] 不整合なし（レポートファイルは生成しません）');
      return { ok: true, diffReportPath: null, unregisteredCount: 0, deptMismatchCount: 0 };
    }

    // CSV形式でレポートを生成
    const timestamp = new Date().toISOString().replace(/[^\d]/g, '').substring(0, 14);
    const reportPath = path.join(reportsDir, `master_diff_${timestamp}.csv`);

    const headers = ['種別', '社員番号', '社員名', '部署CD', 'マスタ部署CD', '不一致内容'];
    const csvLines = [
      headers.map(h => `"${h}"`).join(','),
      ...diffItems.map(item =>
        [
          item.種別,
          item.社員番号,
          item.社員名,
          item.部署CD,
          item.マスタ部署CD,
          item.不一致内容,
        ].map(v => `"${v}"`).join(',')
      ),
    ];

    fs.writeFileSync(reportPath, csvLines.join('\n'), 'utf-8');
    console.log(`[差異レポート] 生成完了: ${reportPath} (未登録: ${unregisteredCount}件, 部署不一致: ${deptMismatchCount}件)`);

    return {
      ok: true,
      diffReportPath: reportPath,
      unregisteredCount,
      deptMismatchCount,
    };
  } catch (err) {
    console.warn(`[差異レポート] 生成に失敗: ${err.message}`);
    return { ok: false, diffReportPath: null, unregisteredCount: 0, deptMismatchCount: 0 };
  }
}

/**
 * Googleスプレッドシートから社員マスタを取得・更新する
 *
 * 処理フロー:
 * 1. スプレッドシートURLからIDを抽出
 * 2. CSVエクスポートURLを構築
 * 3. fetch でCSVテキストを取得
 * 4. 一時ファイルに保存
 * 5. updateEmployeeMasterFromCsv() を呼び出し
 *
 * @param {string} spreadsheetUrl - スプレッドシート共有URL（例：https://docs.google.com/spreadsheets/d/1abc...xyz/edit）
 * @param {string} masterJsonPath - employee_master.json の出力パス
 * @returns {Promise<{ok: boolean, updateCount: number, deleteCount: number, errors: string[], message: string}>}
 */
async function updateEmployeeMasterFromSpreadsheetUrl(spreadsheetUrl, masterJsonPath) {
  try {
    // 1. スプレッドシートIDを抽出（URL形式：https://docs.google.com/spreadsheets/d/[ID]/edit...）
    const idMatch = spreadsheetUrl.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    if (!idMatch || !idMatch[1]) {
      throw new Error('スプレッドシートURLが無効です。https://docs.google.com/spreadsheets/d/[ID]/edit... 形式のURLを使用してください。');
    }
    const spreadsheetId = idMatch[1];
    console.log(`[Sheets連携] スプレッドシートID: ${spreadsheetId}`);

    // 2. CSVエクスポートURLを構築
    const csvExportUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv`;
    console.log(`[Sheets連携] CSVエクスポートURL: ${csvExportUrl}`);

    // 3. fetch でCSVテキストを取得
    let response;
    try {
      response = await fetch(csvExportUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Node.js)' },
        timeout: 10000,
      });
    } catch (err) {
      // Node.js v17以前で fetch が未対応の場合
      if (typeof fetch === 'undefined') {
        throw new Error('Node.js のバージョンが古い可能性があります（fetch 非対応）。Node.js v18以上を使用してください。');
      }
      throw err;
    }

    if (!response.ok) {
      throw new Error(`スプレッドシート取得失敗（HTTP ${response.status}）。URLが正しく、共有設定で「リンクを知っている全員」が有効か確認してください。`);
    }

    const csvText = await response.text();
    if (!csvText || csvText.trim().length === 0) {
      throw new Error('スプレッドシートが空です。データを入力してからもう一度実行してください。');
    }

    // 4. 一時ファイルに保存
    const tempDir = path.dirname(masterJsonPath);
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    const tempCsvPath = path.join(tempDir, `.employee_master_temp_${Date.now()}.csv`);
    fs.writeFileSync(tempCsvPath, csvText, 'utf-8');
    console.log(`[Sheets連携] 一時CSVを保存: ${tempCsvPath}`);

    // 5. updateEmployeeMasterFromCsv() を呼び出し
    try {
      const result = updateEmployeeMasterFromCsv(tempCsvPath, masterJsonPath);
      console.log(`[Sheets連携] 完了: 更新 ${result.updateCount}件、削除 ${result.deleteCount}件`);

      return {
        ok: true,
        updateCount: result.updateCount,
        deleteCount: result.deleteCount,
        errors: result.errors,
        message: `Googleスプレッドシートから社員マスタを更新しました（更新: ${result.updateCount}件、削除: ${result.deleteCount}件）`,
      };
    } finally {
      // 一時ファイルをクリーンアップ
      if (fs.existsSync(tempCsvPath)) {
        fs.unlinkSync(tempCsvPath);
        console.log(`[Sheets連携] 一時ファイルを削除: ${tempCsvPath}`);
      }
    }
  } catch (err) {
    console.error('[Sheets連携] エラー:', err.message);
    return {
      ok: false,
      updateCount: 0,
      deleteCount: 0,
      errors: [err.message],
      message: `エラー: ${err.message}`,
    };
  }
}

/**
 * Google Sheets から取得したオブジェクト配列を使用して、社員マスタを更新する
 *
 * CSV アップロード処理と同じロジックを使用するため、
 * レコード配列を CSV 形式の仮想オブジェクト配列として処理する。
 *
 * 入力フォーマット（Sheets から取得したオブジェクト配列）:
 * [
 *   { "区分": "1", "社員番号": "00056437", "社員名": "田中太郎", ... },
 *   { "区分": "1", "社員番号": "00052852", "社員名": "山田花子", ... }
 * ]
 *
 * @param {Array<Object>} records - スプレッドシートから取得したレコード配列
 * @param {string} masterJsonPath - employee_master.json の出力パス
 * @returns {Promise<{ok: boolean, updateCount: number, deleteCount: number, errors: string[], message: string}>}
 */
async function updateEmployeeMasterFromSheetObjects(records, masterJsonPath) {
  try {
    // バリデーション
    if (!Array.isArray(records) || records.length === 0) {
      throw new Error('レコード配列が空です');
    }

    // 必須列のチェック
    const requiredColumns = ['社員番号', '対象'];
    const firstRecord = records[0];
    const missingColumns = requiredColumns.filter((col) => !(col in firstRecord));

    if (missingColumns.length > 0) {
      throw new Error(`必須列がありません: ${missingColumns.join(', ')}`);
    }

    // 既存の employee_master.json を読み込む、または新規作成
    let master = {
      generatedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      sourceVersion: {},
      employees: {},
    };

    if (fs.existsSync(masterJsonPath)) {
      try {
        const existing = JSON.parse(fs.readFileSync(masterJsonPath, 'utf-8'));
        master.employees = existing.employees || {};
      } catch (err) {
        console.warn(`既存 employee_master.json の読み込み失敗、新規作成します:`, err.message);
      }
    }

    let updateCount = 0;
    let deleteCount = 0;
    const errors = [];

    // Sheets レコードを CSV フォーマットと同じ方法で処理
    for (let rowIndex = 0; rowIndex < records.length; rowIndex++) {
      const record = records[rowIndex];

      const kind = String(record['区分'] || '').trim();
      const empNo = String(record['社員番号'] || '').trim();
      const empName = String(record['社員名'] || '').trim();
      const deptCd = String(record['部署CD'] || String(record['部署コード'] || '')).trim(); // 両形式対応
      const skillPos = String(record['スキルポジション'] || '').trim();
      const target = String(record['対象'] || '').trim();
      const reason = String(record['対象外理由'] || '').trim();
      const jochoKatenStr = String(record['上長加点'] || '').trim();

      // 区分が空欄またはその他の値はスキップ
      if (kind !== '1' && kind !== '2') {
        continue;
      }

      // 必須項目のバリデーション（区分=1の場合）
      if (kind === '1') {
        const missingFields = [];
        if (!empNo) missingFields.push('社員番号');
        if (!empName) missingFields.push('社員名');
        if (!deptCd) missingFields.push('部署CD');
        if (!skillPos) missingFields.push('スキルポジション');
        if (!target) missingFields.push('対象');

        if (missingFields.length > 0) {
          const msg = `行 ${rowIndex + 1}: 必須項目が空欄です（${missingFields.join(', ')}）- スキップします`;
          errors.push(msg);
          console.warn(msg);
          continue;
        }
      }

      if (kind === '1') {
        // 更新/追加処理
        const targetType = target === '1' ? '対象' : '対象外';

        // 既存社員か確認
        const isExisting = master.employees.hasOwnProperty(empNo);
        const existingEmployee = isExisting ? master.employees[empNo] : null;

        // 対象外の場合、理由が空欄なら警告と自動設定
        let outOfScopeReason = '';
        if (target === '0') {
          if (!reason) {
            console.warn(`[Sheets更新] ${empNo}: 対象外で理由が空欄のため、デフォルト "(理由未設定)" を設定します`);
            outOfScopeReason = '(理由未設定)';
          } else {
            outOfScopeReason = reason;
          }
        }

        // 上長加点を数値変換（空欄の場合は既存値または0）
        let jochoKaten = 0;
        if (jochoKatenStr) {
          const parsed = parseInt(jochoKatenStr, 10);
          jochoKaten = Number.isNaN(parsed) ? 0 : parsed;
        } else if (isExisting && existingEmployee.jocho_katen !== undefined) {
          jochoKaten = existingEmployee.jocho_katen;
        }

        // マージ処理（既存値を維持する項目がある場合）
        master.employees[empNo] = {
          emp_no: empNo,
          emp_name: empName || (existingEmployee?.emp_name || ''),
          dept_cd: deptCd || (existingEmployee?.dept_cd || ''),
          skill_position: skillPos || (existingEmployee?.skill_position || ''),
          target_type: targetType,
          out_of_scope_reason: outOfScopeReason,
          jocho_katen: jochoKaten,
        };

        updateCount++;
        console.log(`[Sheets更新] ${empNo}: ${targetType}`);
      } else if (kind === '2') {
        // 削除処理
        if (master.employees[empNo]) {
          delete master.employees[empNo];
          deleteCount++;
          console.log(`[Sheets削除] ${empNo}`);
        }
      }
    }

    // ファイルシステムに保存（原子性を確保）
    const masterDir = path.dirname(masterJsonPath);
    if (!fs.existsSync(masterDir)) {
      fs.mkdirSync(masterDir, { recursive: true });
    }

    const tempPath = `${masterJsonPath}.tmp`;
    master.generatedAt = new Date().toISOString();
    master.updatedAt = new Date().toISOString();

    try {
      fs.writeFileSync(tempPath, JSON.stringify(master, null, 2), 'utf-8');
      // 原子的に置換
      if (fs.existsSync(masterJsonPath)) {
        fs.unlinkSync(masterJsonPath);
      }
      fs.renameSync(tempPath, masterJsonPath);
    } catch (err) {
      if (fs.existsSync(tempPath)) {
        fs.unlinkSync(tempPath);
      }
      throw new Error(`employee_master.json の保存に失敗: ${err.message}`);
    }

    console.log(`[Sheets更新完了] 更新: ${updateCount}件、削除: ${deleteCount}件`);
    if (errors.length > 0) {
      console.warn(`[Sheets更新] バリデーションエラー: ${errors.length}件`);
    }

    return {
      ok: true,
      updateCount,
      deleteCount,
      errors,
      message: `スプレッドシートから社員マスタを更新しました（更新: ${updateCount}件、削除: ${deleteCount}件）`,
    };
  } catch (err) {
    console.error('[Sheets更新] エラー:', err.message);
    return {
      ok: false,
      updateCount: 0,
      deleteCount: 0,
      errors: [err.message],
      message: `エラー: ${err.message}`,
    };
  }
}

module.exports = {
  buildEmployeeMaster,
  loadEmployeeMaster,
  updateEmployeeMasterFromCsv,
  updateEmployeeMasterFromSpreadsheetUrl,
  updateEmployeeMasterFromSheetObjects,
  generateMasterDiffReport,
  computeFileHash,
  sourceHasChanged,
};
