/**
 * 開発インセンティブデータ出力ユーティリティ
 * CSVヘッダー・データ出力（No.1～42の42項目）
 */

const { getOverrideJochoKaten } = require('./jochoKaten');
const { toJstIso } = require('./jst');

/**
 * 更新日時を JST（+09:00 付き）に揃える。
 * UTC（末尾 Z）で保存された値は JST に変換し、それ以外の値はそのまま返す。
 * @param {string|undefined} value - 保存されている updatedAt
 * @returns {string} JST 表記の更新日時（未設定なら空文字）
 */
function toJstTimestamp(value) {
  if (typeof value !== 'string' || !value.endsWith('Z')) {
    return value || '';
  }
  const date = new Date(value);
  return isNaN(date.getTime()) ? value : toJstIso(date);
}

/**
 * CSV ヘッダーを生成（42項目）
 */
function getCsvHeaders() {
  return [
    // No.1～19: 抽出データ(ALL).csv の標準カラム
    '部署CD',
    '社員番号',
    '社員名',
    'スキルポジション区分',
    'スキルポジション',
    '工番',
    '工番名',
    '工番収支区分',
    '工番収支区分名',
    '10扱い',
    '10扱い区分名',
    '時間',
    '単価',
    '合計金額（単価×時間）',
    '工番別合計時間',
    '工番別合計金額',
    '作業時間比率',
    '合計金額×作業時間比率',
    '売上(進行基準収益含む)',
    // No.20～26: unified_store.json masters.employees
    '社員番号(社員マスタ)',
    '社員名(社員マスタ)',
    '部署CD(社員マスタ)',
    'スキルポジション(社員マスタ)',
    '集計対象(社員マスタ)',
    '対象外理由(社員マスタ)',
    '上長加減点(社員マスタ)',
    // No.27～31: unified_store.json overrides.employees
    '社員番号(画面入力)',
    '集計対象(画面入力)',
    '社員対象外理由(画面入力)',
    '上長加減点(画面入力)',
    '更新日時(社員)',
    // No.32～36: unified_store.json overrides.projects
    '工番(画面入力)',
    '対象/対象外(画面入力)',
    '工番対象外理由(画面入力)',
    '対工期(画面入力)',
    '更新日時(工番)',
    // No.37～42: unified_store.json rankings.byEmpNo[empId].details
    '総労働時間(集計)',
    '工番別合計時間(集計)',
    '収益対応時間(集計)',
    '収益金額(集計)',
    '集計対象工番(集計)',
    '開発外工番(集計)',
  ];
}

/**
 * CSV データ行を生成
 * @param {Array<Object>} csvRecords - 抽出データ(ALL).csv の行データ配列
 * @param {Object} unifiedStore - unified_store.json のオブジェクト
 * @returns {Array<Array<string>>} CSV行データ配列
 */
function generateCsvRows(csvRecords, unifiedStore) {
  const rows = [];

  if (!csvRecords || !Array.isArray(csvRecords)) {
    return rows;
  }

  const masters = unifiedStore.masters || {};
  const employees = masters.employees || {};
  const overrides = unifiedStore.overrides || {};
  const overridesEmployees = overrides.employees || {};
  const overridesProjects = overrides.projects || {};
  const rankings = unifiedStore.rankings || {};
  const rankingsByEmpNo = rankings.byEmpNo || {};

  csvRecords.forEach((record) => {
    const empNo = (record['社員番号'] || '').trim();
    const workNo = (record['工番'] || '').trim();

    // No.1～19: 抽出データ(ALL).csv
    const row = [
      record['部署CD'] || '',
      record['社員番号'] || '',
      record['社員名'] || '',
      record['スキルポジション区分'] || '',
      record['スキルポジション'] || '',
      record['工番'] || '',
      record['工番名'] || '',
      record['工番収支区分'] || '',
      record['工番収支区分名'] || '',
      record['10扱い'] || '',
      record['10扱い区分名'] || '',
      record['時間'] || '',
      record['単価'] || '',
      record['合計金額（単価×時間）'] || '',
      record['工番別合計時間'] || '',
      record['工番別合計金額'] || '',
      record['作業時間比率'] || '',
      record['合計金額×作業時間比率'] || '',
      record['売上(進行基準収益含む)'] || '',
    ];

    // No.20～26: unified_store.json masters.employees（社員番号一致）
    const masterEmp = employees[empNo] || {};
    row.push(
      masterEmp.emp_no || '', // No.20
      masterEmp.emp_name || '', // No.21
      masterEmp.dept_cd || '', // No.22
      masterEmp.skill_position || '', // No.23
      masterEmp.target_type || '', // No.24
      masterEmp.out_of_scope_reason || '', // No.25
      String(masterEmp.jocho_katen ?? ''), // No.26
    );

    // No.27～31: unified_store.json overrides.employees（社員番号一致）
    const overrideEmp = overridesEmployees[empNo] || {};
    row.push(
      empNo ? empNo : '', // No.27 社員番号(画面入力)
      overrideEmp.isTarget !== undefined ? (overrideEmp.isTarget ? '対象' : '対象外') : '', // No.28
      overrideEmp.outOfScopeReason || '', // No.29
      String(getOverrideJochoKaten(overrideEmp) ?? ''), // No.30
      toJstTimestamp(overrideEmp.updatedAt), // No.31
    );

    // No.32～36: unified_store.json overrides.projects（社員番号＋工番一致）
    const projectOverride =
      (overridesProjects[workNo] && overridesProjects[workNo][empNo]) || {};
    row.push(
      workNo || '', // No.32 工番(画面入力)
      projectOverride.isTarget !== undefined ? (projectOverride.isTarget ? '対象' : '対象外') : '', // No.33
      projectOverride.reason || '', // No.34
      projectOverride.progress ?? '', // No.35
      toJstTimestamp(projectOverride.updatedAt), // No.36
    );

    // No.37～42: unified_store.json rankings.byEmpNo[empId].details（社員番号＋工番一致）
    const empRanking = rankingsByEmpNo[empNo] || {};
    const details = empRanking.details || [];
    const matchingDetail = details.find(
      (d) => (d.工番 || '').trim() === workNo
    );

    row.push(
      matchingDetail ? String(matchingDetail.総労働時間 ?? '') : '', // No.37
      matchingDetail ? String(matchingDetail.工番別合計時間 ?? '') : '', // No.38
      matchingDetail ? String(matchingDetail.収益対応時間 ?? '') : '', // No.39
      matchingDetail ? String(matchingDetail.収益金額 ?? '') : '', // No.40
      matchingDetail ? (matchingDetail.isIncludedInScoring ? '対象' : '対象外') : '', // No.41
      matchingDetail ? (matchingDetail.isFromAllData ? 'はい' : 'いいえ') : '', // No.42
    );

    rows.push(row);
  });

  return rows;
}

/**
 * CSV 文字列を生成（BOM付き）
 * 全項目に対してダブルクォートをつけて統一した仕様で出力
 * @param {Array<string>} headers - ヘッダー配列
 * @param {Array<Array<string>>} rows - データ行配列
 * @returns {string} CSV 文字列（BOM付き）
 */
function generateCsvString(headers, rows) {
  const escapeCsvField = (field) => {
    const str = String(field || '');

    // ダブルクォート内のダブルクォートをエスケープ（2つのダブルクォートに置換）
    const escaped = str.replace(/"/g, '""');

    // すべてのフィールドをダブルクォートで囲む
    return '"' + escaped + '"';
  };

  // ヘッダー行を出力
  let csv = headers.map(escapeCsvField).join(',') + '\n';

  // データ行を出力
  rows.forEach((row) => {
    csv += row.map(escapeCsvField).join(',') + '\n';
  });

  // BOM を付与（Excel での文字化け防止）
  return '﻿' + csv;
}

/**
 * 開発インセンティブデータ CSV を生成
 * @param {Array<Object>} csvRecords - 抽出データ(ALL).csv の行データ配列
 * @param {Object} unifiedStore - unified_store.json のオブジェクト
 * @returns {string} CSV 文字列（BOM付き）
 */
function exportIncentiveDataCsv(csvRecords, unifiedStore) {
  const headers = getCsvHeaders();
  const rows = generateCsvRows(csvRecords, unifiedStore);
  return generateCsvString(headers, rows);
}

/**
 * CSV 出力に使う表示データ（統合ストアの一部）を組み立てる。
 *  - 社員マスタ（No.20〜26）: 社員マスタ（employee_master.json）の値を使う（真の情報源）
 *  - 集計結果（No.37〜42）: 画面と同じ下書きの集計結果（allEmployees）を使う。統合ストアへの書き戻しは行わない（D-7）
 *  - 手修正（No.27〜36）: 統合ストアの overrides をそのまま使う
 * 集計結果と社員マスタは、統合ストアに保存されていた形（JSON）に揃えてから使う（出力内容を変えないため）。
 * @param {Object} params
 * @param {Object} params.unifiedStore - 統合ストア（overrides を使う）
 * @param {Array<Object>} params.allEmployees - 下書きの集計結果（社員ごとの行、details を含む）
 * @param {Object} params.employeeMaster - 社員マスタ（employees を持つ）
 * @returns {Object} CSV 出力に渡す統合ストアの形
 */
function buildExportView({ unifiedStore, allEmployees, employeeMaster }) {
  const toStoredForm = (value) => JSON.parse(JSON.stringify(value ?? {}));

  const byEmpNo = {};
  for (const emp of allEmployees || []) {
    byEmpNo[emp['社員番号']] = emp;
  }

  return {
    ...unifiedStore,
    masters: {
      ...(unifiedStore.masters || {}),
      employees: toStoredForm(employeeMaster && employeeMaster.employees),
    },
    rankings: {
      byEmpNo: toStoredForm(byEmpNo),
    },
  };
}

module.exports = {
  exportIncentiveDataCsv,
  getCsvHeaders,
  generateCsvRows,
  generateCsvString,
  buildExportView,
};
