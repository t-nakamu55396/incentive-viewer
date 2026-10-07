/**
 * 開発インセンティブデータ出力ユーティリティ
 * CSVヘッダー・データ出力（No.1～40の40項目）
 */

/**
 * CSV ヘッダーを生成（40項目）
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
    '対象外理由(画面入力)',
    '上長加減点(画面入力)',
    '更新日時(社員)',
    // No.32～36: unified_store.json overrides.projects
    '工番(画面入力)',
    '対象/対象外(画面入力)',
    '対象外理由(画面入力)',
    '対工期(画面入力)',
    '更新日時(工番)',
    // No.37～40: unified_store.json rankings.byEmpNo[empId].details
    '総労働時間(集計)',
    '工番別合計時間(集計)',
    '収益対応時間(集計)',
    '収益金額(集計)',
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
      String(overrideEmp.johoKaten ?? ''), // No.30
      overrideEmp.updatedAt || '', // No.31
    );

    // No.32～36: unified_store.json overrides.projects（社員番号＋工番一致）
    const projectOverride =
      (overridesProjects[workNo] && overridesProjects[workNo][empNo]) || {};
    row.push(
      workNo || '', // No.32 工番(画面入力)
      projectOverride.isTarget !== undefined ? (projectOverride.isTarget ? '対象' : '対象外') : '', // No.33
      projectOverride.reason || '', // No.34
      projectOverride.progress ?? '', // No.35
      projectOverride.updatedAt || '', // No.36
    );

    // No.37～40: unified_store.json rankings.byEmpNo[empId].details（社員番号＋工番一致）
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
    );

    rows.push(row);
  });

  return rows;
}

/**
 * CSV 文字列を生成（BOM付き）
 * 先頭0落ち防止のため、数字のみの文字列に対して常にクォートをつける
 * @param {Array<string>} headers - ヘッダー配列
 * @param {Array<Array<string>>} rows - データ行配列
 * @returns {string} CSV 文字列（BOM付き）
 */
function generateCsvString(headers, rows) {
  // Excel で先頭0が落ちる可能性のあるカラム名
  const leadingZeroColumns = new Set([
    '部署CD', '部署CD(社員マスタ)',
    '社員番号', '社員番号(社員マスタ)', '社員番号(画面入力)',
    '工番', '工番(画面入力)',
    'スキルポジション区分',
    '10扱い',
    'スキルポジション区分',
  ]);

  const escapeCsvField = (field, columnName) => {
    const str = String(field || '');

    // 空文字列の場合はそのまま返す
    if (str === '') return '';

    // 先頭0落ち対象カラムの場合は常にクォート
    if (columnName && leadingZeroColumns.has(columnName) && /^\d+$/.test(str)) {
      return '"' + str + '"';
    }

    // 通常のエスケープ処理
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
  };

  // ヘッダー行を出力
  let csv = headers.map((h) => escapeCsvField(h, null)).join(',') + '\n';

  // データ行を出力
  rows.forEach((row) => {
    const escapedRow = row.map((field, colIndex) => {
      const columnName = headers[colIndex];
      return escapeCsvField(field, columnName);
    });
    csv += escapedRow.join(',') + '\n';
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

module.exports = {
  exportIncentiveDataCsv,
  getCsvHeaders,
  generateCsvRows,
  generateCsvString,
};
