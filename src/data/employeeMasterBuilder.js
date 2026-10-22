'use strict';

const fs = require('fs');
const path = require('path');
const { loadCsvObjects } = require('./csvLoader');
const { toJstIso } = require('../utils/jst');

/**
 * 社員マスタビルダー
 *
 * 役割: 社員マスタ（employee_master.json）の読み込みと、社員マスタ.csv・スプレッドシートによる更新、
 * 差異レポートの生成を行う。社員マスタは ALL（抽出データ(ALL).csv）からは作らない。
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
 * - 対象/対象外の判定は社員マスタ.csv・スプレッドシート（集計.csv は v7.2.0 で廃止）
 * - 上長加点は社員マスタ.csv で設定する（空欄の場合は既存値を維持）
 */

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
 * @returns {{updateCount: number, deleteCount: number, errors: string[], warnings: string[]}}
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
  const warnings = [];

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

    // 区分が空欄はスキップ（空白=スキップ）。空欄以外の 1・2 以外は不正値として警告し、スキップする
    if (kind !== '1' && kind !== '2') {
      if (kind) {
        const msg = `行 ${rowIndex + 1}: 区分の値が不正です（${kind}）- 処理しません`;
        warnings.push(msg);
        console.warn(msg);
      }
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
      // 対象は 0（対象外）・1（対象）以外を不正値として警告する。対象外として取り込む
      if (target !== '0' && target !== '1') {
        const msg = `行 ${rowIndex + 1}: 対象の値が不正です（${target}）- 対象外として取り込みます`;
        warnings.push(msg);
        console.warn(msg);
      }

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
    } else if (kind === '2') {
      // 削除処理
      if (master.employees[empNo]) {
        delete master.employees[empNo];
        deleteCount++;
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

  if (errors.length > 0) {
    console.warn(`[社員マスタ更新] バリデーションエラー: ${errors.length}件`);
  }

  return { updateCount, deleteCount, errors, warnings };
}

/**
 * 社員マスタと抽出データの不整合レポート（差異ファイル）を生成する
 *
 * チェック項目:
 * 1. 抽出データ(ALL).csv に存在するが、社員マスタに未登録のため計算除外された社員（未登録社員）
 * 2. 抽出データ(ALL).csv と 社員マスタで 部署CD が不一致の社員
 *
 * ファイルは作成しない（サーバに残さず、CSV 内容を返して PC 側でダウンロードさせる）。
 * CSV は UTF-8 BOM 付き（Excel で開いても文字化けしないため）。
 *
 * @param {string} draftDir - data/draft のパス
 * @returns {{ok: boolean, csvText: string|null, filename: string|null, unregisteredCount: number, deptMismatchCount: number}}
 */
function generateMasterDiffReport(draftDir) {
  const extractDataCsvPath = path.join(draftDir, '抽出データ(ALL).csv');
  const masterJsonPath = path.join(draftDir, 'employee_master.json');

  try {
    // 抽出データ(ALL).csv から社員情報を抽出
    if (!fs.existsSync(extractDataCsvPath)) {
      return { ok: false, csvText: null, filename: null, unregisteredCount: 0, deptMismatchCount: 0 };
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
      const deptCd = String(record['部署CD'] || '').trim();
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
      return { ok: true, csvText: null, filename: null, unregisteredCount: 0, deptMismatchCount: 0 };
    }

    // CSV形式でレポートを生成（ファイルは作らず内容を返す）
    // 日時は JST（+09:00）の時刻から作る（YYYYMMDDHHmmss）
    const timestamp = toJstIso(new Date()).slice(0, 19).replace(/[^\d]/g, '');
    const filename = `master_diff_${timestamp}.csv`;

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

    // Excel で文字化けしないよう UTF-8 BOM を付ける
    const csvText = '﻿' + csvLines.join('\n');

    return {
      ok: true,
      csvText,
      filename,
      unregisteredCount,
      deptMismatchCount,
    };
  } catch (err) {
    console.warn(`[差異レポート] 生成に失敗: ${err.message}`);
    return { ok: false, csvText: null, filename: null, unregisteredCount: 0, deptMismatchCount: 0 };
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
 * @returns {Promise<{ok: boolean, updateCount: number, deleteCount: number, errors: string[], warnings: string[], message: string}>}
 */
async function updateEmployeeMasterFromSpreadsheetUrl(spreadsheetUrl, masterJsonPath) {
  try {
    // 1. スプレッドシートIDを抽出（URL形式：https://docs.google.com/spreadsheets/d/[ID]/edit...）
    const idMatch = spreadsheetUrl.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    if (!idMatch || !idMatch[1]) {
      throw new Error('スプレッドシートURLが無効です。https://docs.google.com/spreadsheets/d/[ID]/edit... 形式のURLを使用してください。');
    }
    const spreadsheetId = idMatch[1];

    // 2. CSVエクスポートURLを構築
    const csvExportUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv`;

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

    // 5. updateEmployeeMasterFromCsv() を呼び出し
    try {
      const result = updateEmployeeMasterFromCsv(tempCsvPath, masterJsonPath);

      return {
        ok: true,
        updateCount: result.updateCount,
        deleteCount: result.deleteCount,
        errors: result.errors,
        warnings: result.warnings,
        message: `Googleスプレッドシートから社員マスタを更新しました（更新: ${result.updateCount}件、削除: ${result.deleteCount}件）`,
      };
    } finally {
      // 一時ファイルをクリーンアップ
      if (fs.existsSync(tempCsvPath)) {
        fs.unlinkSync(tempCsvPath);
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
 * @returns {Promise<{ok: boolean, updateCount: number, deleteCount: number, errors: string[], warnings: string[], message: string}>}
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
    const warnings = [];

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

      // 区分が空欄はスキップ（空白=スキップ）。空欄以外の 1・2 以外は不正値として警告し、スキップする
      if (kind !== '1' && kind !== '2') {
        if (kind) {
          const msg = `行 ${rowIndex + 1}: 区分の値が不正です（${kind}）- 処理しません`;
          warnings.push(msg);
          console.warn(msg);
        }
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

        // 上長加点を数値変換・範囲チェック（-30～+30）。空欄の場合は既存値または0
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
        // 対象は 0（対象外）・1（対象）以外を不正値として警告する。対象外として取り込む
        if (target !== '0' && target !== '1') {
          const msg = `行 ${rowIndex + 1}: 対象の値が不正です（${target}）- 対象外として取り込みます`;
          warnings.push(msg);
          console.warn(msg);
        }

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
      } else if (kind === '2') {
        // 削除処理
        if (master.employees[empNo]) {
          delete master.employees[empNo];
          deleteCount++;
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

    if (errors.length > 0) {
      console.warn(`[Sheets更新] バリデーションエラー: ${errors.length}件`);
    }

    return {
      ok: true,
      updateCount,
      deleteCount,
      errors,
      warnings,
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
  loadEmployeeMaster,
  updateEmployeeMasterFromCsv,
  updateEmployeeMasterFromSpreadsheetUrl,
  updateEmployeeMasterFromSheetObjects,
  generateMasterDiffReport,
};
