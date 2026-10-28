'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

// DATA_DIR はモジュール読み込み時に確定するため、require より前に一時ディレクトリへ向ける（実データ data/secret は触らない）
const TMP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'extract-all-sheet-test-'));
process.env.DATA_DIR = TMP_DATA_DIR;

const {
  loadExtractAllSheetConfig,
  saveExtractAllSheetConfig,
  CONFIG_FILE,
} = require('../../src/data/extractAllSheetConfig');
const {
  loadEmployeeMasterSheetConfig,
  saveEmployeeMasterSheetConfig,
} = require('../../src/data/employeeMasterSheetConfig');

const CONFIG_DIR = path.dirname(CONFIG_FILE);
const VALID_ID = '1AbC_def-GHI234';

describe('extractAllSheetConfig ユニットテスト', () => {
  afterAll(() => {
    fs.rmSync(TMP_DATA_DIR, { recursive: true, force: true });
  });

  beforeEach(() => {
    fs.rmSync(CONFIG_DIR, { recursive: true, force: true });
  });

  describe('loadExtractAllSheetConfig', () => {
    test('UT-01: 未設定時は既定のシート名「抽出データ(ALL)」で未設定を返すこと', () => {
      expect(loadExtractAllSheetConfig()).toEqual({ spreadsheetId: '', sheetName: '抽出データ(ALL)', updatedAt: null });
    });
  });

  describe('saveExtractAllSheetConfig', () => {
    test('UT-02: ID とシート名を保存し、そのまま読み込めること', () => {
      const result = saveExtractAllSheetConfig(VALID_ID, '抽出データ2026');

      expect(result.ok).toBe(true);
      expect(loadExtractAllSheetConfig()).toMatchObject({ spreadsheetId: VALID_ID, sheetName: '抽出データ2026' });
    });
  });

  describe('設定ファイルの分離', () => {
    test('UT-03: 抽出データ(ALL) の設定は社員マスタの設定とは別ファイル（extract_all_sheet.json）に保存され、互いに影響しないこと', () => {
      saveExtractAllSheetConfig(VALID_ID, '抽出データ(ALL)');
      saveEmployeeMasterSheetConfig('OtherSheetId_0001', '社員マスタ');

      expect(path.basename(CONFIG_FILE)).toBe('extract_all_sheet.json');
      expect(loadExtractAllSheetConfig().spreadsheetId).toBe(VALID_ID);
      expect(loadEmployeeMasterSheetConfig().spreadsheetId).toBe('OtherSheetId_0001');
    });
  });
});
