'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

// DATA_DIR は モジュール読み込み時に確定するため、require より前に一時ディレクトリへ向ける（実データ data/secret は触らない）
const TMP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sheet-config-test-'));
process.env.DATA_DIR = TMP_DATA_DIR;

const {
  validateSpreadsheetId,
  loadEmployeeMasterSheetConfig,
  saveEmployeeMasterSheetConfig,
  CONFIG_FILE,
} = require('../../src/data/employeeMasterSheetConfig');

const CONFIG_DIR = path.dirname(CONFIG_FILE);
const VALID_ID = '1AbC_def-GHI234';

function removeConfigDir() {
  fs.rmSync(CONFIG_DIR, { recursive: true, force: true });
}

describe('employeeMasterSheetConfig ユニットテスト', () => {
  afterAll(() => {
    fs.rmSync(TMP_DATA_DIR, { recursive: true, force: true });
  });

  beforeEach(() => {
    removeConfigDir();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('validateSpreadsheetId', () => {
    test('UT-01: 英数字・ハイフン・アンダースコアの ID は ok=true になること', () => {
      expect(validateSpreadsheetId(VALID_ID)).toEqual({ ok: true, value: VALID_ID, message: '' });
    });

    test('UT-02: 前後の空白は除去した値で判定・返却されること', () => {
      expect(validateSpreadsheetId('  abc_DEF-123  ')).toEqual({ ok: true, value: 'abc_DEF-123', message: '' });
    });

    test('UT-03: 空文字（空白のみ含む）は ok=false で入力を促す文言を返すこと', () => {
      const result = validateSpreadsheetId('   ');
      expect(result.ok).toBe(false);
      expect(result.value).toBe('');
      expect(result.message).toBe('スプレッドシート ID を入力してください');
    });

    test('UT-04: 文字列以外（null・数値）は ok=false になること', () => {
      expect(validateSpreadsheetId(null).ok).toBe(false);
      expect(validateSpreadsheetId(12345).ok).toBe(false);
    });

    test('UT-05: URL 形式の入力は ok=false になり、ID のみ入力するよう案内すること', () => {
      const result = validateSpreadsheetId('https://docs.google.com/spreadsheets/d/abc/edit');
      expect(result.ok).toBe(false);
      expect(result.message).toContain('ID の部分のみ');
    });

    test('UT-06: 長さの境界（100 文字は ok、101 文字は ok=false）が正しく判定されること', () => {
      expect(validateSpreadsheetId('a'.repeat(100)).ok).toBe(true);
      expect(validateSpreadsheetId('a'.repeat(101)).ok).toBe(false);
    });
  });

  describe('loadEmployeeMasterSheetConfig', () => {
    test('UT-07: 設定ファイルが無い場合は未設定（空文字・updatedAt=null）を返すこと', () => {
      expect(loadEmployeeMasterSheetConfig()).toEqual({ spreadsheetId: '', sheetName: '社員マスタ', updatedAt: null });
    });

    test('UT-08: 保存済みの ID と保存日時を読み込めること', () => {
      fs.mkdirSync(CONFIG_DIR, { recursive: true });
      fs.writeFileSync(CONFIG_FILE, JSON.stringify({ spreadsheetId: VALID_ID, updatedAt: '2026-10-27T19:32:00+09:00' }), 'utf-8');

      expect(loadEmployeeMasterSheetConfig()).toEqual({
        spreadsheetId: VALID_ID,
        sheetName: '社員マスタ',
        updatedAt: '2026-10-27T19:32:00+09:00',
      });
    });

    test('UT-09: JSON が壊れている場合は未設定として扱い、警告を出力すること（例外は投げない）', () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      fs.mkdirSync(CONFIG_DIR, { recursive: true });
      fs.writeFileSync(CONFIG_FILE, '{ broken json', 'utf-8');

      expect(loadEmployeeMasterSheetConfig()).toEqual({ spreadsheetId: '', sheetName: '社員マスタ', updatedAt: null });
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('読み込めませんでした'));
    });

    test('UT-10: 保存されている ID が不正形式の場合は未設定として扱うこと', () => {
      fs.mkdirSync(CONFIG_DIR, { recursive: true });
      fs.writeFileSync(CONFIG_FILE, JSON.stringify({ spreadsheetId: 'https://example.com/a b' }), 'utf-8');

      expect(loadEmployeeMasterSheetConfig()).toEqual({ spreadsheetId: '', sheetName: '社員マスタ', updatedAt: null });
    });

    test('UT-11: 保存日時（updatedAt）が無い旧形式のファイルは updatedAt=null で読み込むこと', () => {
      fs.mkdirSync(CONFIG_DIR, { recursive: true });
      fs.writeFileSync(CONFIG_FILE, JSON.stringify({ spreadsheetId: VALID_ID }), 'utf-8');

      expect(loadEmployeeMasterSheetConfig()).toEqual({ spreadsheetId: VALID_ID, sheetName: '社員マスタ', updatedAt: null });
    });
  });

  describe('saveEmployeeMasterSheetConfig', () => {
    test('UT-12: 正常な ID を保存し、JST（+09:00）の保存日時を付けて返すこと', () => {
      const result = saveEmployeeMasterSheetConfig(`  ${VALID_ID}  `);

      expect(result.ok).toBe(true);
      expect(result.spreadsheetId).toBe(VALID_ID);
      expect(result.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?\+09:00$/);
      expect(result.message).toBe('スプレッドシート ID を保存しました');
      expect(loadEmployeeMasterSheetConfig().spreadsheetId).toBe(VALID_ID);
    });

    test('UT-13: 不正な ID は ok=false を返し、設定ファイルを作成しないこと', () => {
      const result = saveEmployeeMasterSheetConfig('https://docs.google.com/spreadsheets/d/abc/edit');

      expect(result).toEqual({
        ok: false,
        spreadsheetId: '',
        sheetName: '',
        updatedAt: null,
        message: expect.stringContaining('ID の部分のみ'),
      });
      expect(fs.existsSync(CONFIG_FILE)).toBe(false);
    });

    test('UT-14: 保存後に一時ファイル（.tmp）が残らないこと', () => {
      saveEmployeeMasterSheetConfig(VALID_ID);

      expect(fs.existsSync(`${CONFIG_FILE}.tmp`)).toBe(false);
      expect(fs.existsSync(CONFIG_FILE)).toBe(true);
    });

    test('UT-15: 保存先ディレクトリ（data/secret）が無い場合でも作成して保存できること', () => {
      expect(fs.existsSync(CONFIG_DIR)).toBe(false);

      expect(saveEmployeeMasterSheetConfig(VALID_ID).ok).toBe(true);
      expect(fs.existsSync(CONFIG_FILE)).toBe(true);
    });

    test('UT-16: 既存の ID は新しい値で上書きされること', () => {
      saveEmployeeMasterSheetConfig(VALID_ID);
      saveEmployeeMasterSheetConfig('NewSheetId_0001');

      expect(loadEmployeeMasterSheetConfig().spreadsheetId).toBe('NewSheetId_0001');
    });
  });
});
