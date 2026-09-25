'use strict';

// 【v7.2.0】集計.csv の全廃止に伴い、スタブのみ提供

const COL_EMP_ID = 3;
const COL_REASON = 11;

function isEmployeeId(value) {
  return /^\d{6,8}$/.test(String(value == null ? '' : value).trim());
}

function loadDeficiencyReasons(filePath) {
  console.warn('【廃止】loadDeficiencyReasons() は v7.2.0 で廃止されました。employee_master.json の out_of_scope_reason を使用してください');
  return new Map();
}

function loadExcludedEmployees(filePath) {
  console.warn('【廃止】loadExcludedEmployees() は v7.2.0 で廃止されました。employee_master.json を使用してください');
  return new Set();
}

function loadValidEmployeeIds(filePath) {
  console.warn('【廃止】loadValidEmployeeIds() は v7.2.0 で廃止されました。employee_master.json を使用してください');
  return new Set();
}

function loadAiEvaluations(filePath) {
  console.warn('【廃止】loadAiEvaluations() は v7.2.0 で廃止されました');
  return new Map();
}

function loadTargetFlags(filePath) {
  console.warn('【廃止】loadTargetFlags() は v7.2.0 で廃止されました。employee_master.json を使用してください');
  return new Map();
}

module.exports = { loadDeficiencyReasons, loadExcludedEmployees, loadValidEmployeeIds, loadAiEvaluations, loadTargetFlags, isEmployeeId, COL_EMP_ID, COL_REASON };
