'use strict';

const { createSheetSourceConfig, validateSpreadsheetId } = require('./sheetSourceConfig');

/**
 * 社員マスタの取得元スプレッドシート（ID・シート名）の保存・読み込み
 *
 * 保存ファイル: data/secret/employee_master_sheet.json
 * 既定のシート名: 社員マスタ
 */

const employeeMasterSheetConfig = createSheetSourceConfig({
  fileName: 'employee_master_sheet.json',
  defaultSheetName: '社員マスタ',
});

module.exports = {
  validateSpreadsheetId,
  loadEmployeeMasterSheetConfig: employeeMasterSheetConfig.load,
  saveEmployeeMasterSheetConfig: employeeMasterSheetConfig.save,
  CONFIG_FILE: employeeMasterSheetConfig.configFile,
};
