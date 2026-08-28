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
 * 社員マスタを生成する（メイン処理）
 *
 * 処理フロー:
 * 1. 抽出データ.csv から全社員の基本情報を抽出
 * 2. 集計.csv から対象外者リストと不備理由を読み込む
 * 3. 各社員に対して target_type と out_of_scope_reason を決定
 * 4. employee_master.json を生成してファイルに保存
 *
 * @param {string} extractDataCsvPath - 抽出データ.csv のパス
 * @param {string} shuukeiCsvPath - 集計.csv のパス
 * @param {string} masterCsvPath - 基準pt.csv のパス
 * @param {string} outputPath - 出力ファイルパス
 * @returns {{status: 'generated'|'skipped', filePath: string, count: number}}
 */
function buildEmployeeMaster(extractDataCsvPath, shuukeiCsvPath, masterCsvPath, outputPath) {
  // 1. ソースハッシュを計算
  const extractHash = computeFileHash(extractDataCsvPath);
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

  // 3. 抽出データ.csv から全社員を抽出
  const employees = extractEmployeesFromData(extractDataCsvPath);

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
 * CSVフォーマット:
 * - 区分: 1=更新/追加, 2=削除, 空白=スキップ
 * - 社員番号: 従業員ID（必須）
 * - 社員名: 従業員名
 * - スキルポジション: 職位
 * - 部署CD: 部署コード
 * - 対象: 1=対象, 0=対象外
 * - 対象外理由: 対象外の場合の理由
 * - 上長加点: マネージャー追加ポイント（オプション）
 *
 * @param {string} csvPath - 社員マスタ.csv のパス
 * @param {string} masterJsonPath - employee_master.json のパス
 * @returns {{updateCount: number, deleteCount: number}}
 */
function updateEmployeeMasterFromCsv(csvPath, masterJsonPath) {
  if (!fs.existsSync(csvPath)) {
    throw new Error(`社員マスタ.csv が見つかりません: ${csvPath}`);
  }

  // 既存の employee_master.json を読み込む、または新規作成
  let master = {
    generatedAt: new Date().toISOString(),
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

  for (const record of records) {
    const kind = String(record.区分 || '').trim();
    const empNo = String(record.社員番号 || '').trim();
    const empName = String(record.社員名 || '').trim();
    const skillPos = String(record.スキルポジション || '').trim();
    const deptCd = String(record.部署CD || '').trim();
    const target = String(record.対象 || '').trim();
    const reason = String(record.対象外理由 || '').trim();
    const jochoKaten = parseInt(record.上長加点 || '0', 10) || 0;

    // 区分が空欄またはその他の値はスキップ
    if (kind !== '1' && kind !== '2') {
      continue;
    }

    // 社員番号が空欄はスキップ
    if (!empNo) {
      console.warn(`社員番号が空欄のため、スキップします（区分: ${kind}）`);
      continue;
    }

    if (kind === '1') {
      // 更新/追加処理
      const targetType = target === '1' ? '対象' : '対象外';
      const outOfScopeReason = target === '1' ? '' : reason;

      master.employees[empNo] = {
        emp_no: empNo,
        emp_name: empName,
        dept_cd: deptCd,
        skill_position: skillPos,
        target_type: targetType,
        out_of_scope_reason: outOfScopeReason,
        jocho_katen: jochoKaten,
      };

      updateCount++;
      console.log(`[社員マスタ更新] ${empNo}（${empName}）: ${targetType}`);
    } else if (kind === '2') {
      // 削除処理
      if (master.employees[empNo]) {
        delete master.employees[empNo];
        deleteCount++;
        console.log(`[社員マスタ削除] ${empNo}（${empName}）`);
      }
    }
  }

  // employee_master.json を保存
  master.generatedAt = new Date().toISOString();
  fs.writeFileSync(masterJsonPath, JSON.stringify(master, null, 2), 'utf-8');

  console.log(`[社員マスタ更新完了] 更新: ${updateCount}件、削除: ${deleteCount}件`);
  return { updateCount, deleteCount };
}

module.exports = {
  buildEmployeeMaster,
  loadEmployeeMaster,
  updateEmployeeMasterFromCsv,
  computeFileHash,
  sourceHasChanged,
};
