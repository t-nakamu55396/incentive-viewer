'use strict';

const { createSheetSourceConfig } = require('./sheetSourceConfig');

/**
 * 抽出データ(ALL) の取得元スプレッドシート（ID・シート名）の保存・読み込み
 *
 * 保存ファイル: data/secret/extract_all_sheet.json
 * 既定のシート名: 抽出データ(ALL)
 */

const extractAllSheetConfig = createSheetSourceConfig({
  fileName: 'extract_all_sheet.json',
  defaultSheetName: '抽出データ(ALL)',
});

module.exports = {
  loadExtractAllSheetConfig: extractAllSheetConfig.load,
  saveExtractAllSheetConfig: extractAllSheetConfig.save,
  CONFIG_FILE: extractAllSheetConfig.configFile,
};
