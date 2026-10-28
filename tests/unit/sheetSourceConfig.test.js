'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

// DATA_DIR はモジュール読み込み時に確定するため、require より前に一時ディレクトリへ向ける（実データ data/secret は触らない）
const TMP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sheet-source-test-'));
process.env.DATA_DIR = TMP_DATA_DIR;

const {
  validateSpreadsheetId,
  validateSheetName,
  createSheetSourceConfig,
} = require('../../src/data/sheetSourceConfig');

const CONFIG_DIR = path.join(TMP_DATA_DIR, 'secret');
const VALID_ID = '1AbC_def-GHI234';
const STORE_OPTIONS = { fileName: 'test_store.json', defaultSheetName: '既定' };

describe('sheetSourceConfig ユニットテスト', () => {
  afterAll(() => {
    fs.rmSync(TMP_DATA_DIR, { recursive: true, force: true });
  });

  beforeEach(() => {
    fs.rmSync(CONFIG_DIR, { recursive: true, force: true });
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

    test('UT-03: 空文字（空白のみを含む）は ok=false で入力を促す文言を返すこと', () => {
      expect(validateSpreadsheetId('   ')).toEqual({
        ok: false,
        value: '',
        message: 'スプレッドシート ID を入力してください',
      });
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

  describe('validateSheetName', () => {
    test('UT-07: 通常のシート名（括弧・日本語を含む）は ok になり、前後の空白を除去すること', () => {
      expect(validateSheetName('  抽出データ(ALL)  ')).toEqual({ ok: true, value: '抽出データ(ALL)', message: '' });
    });

    test('UT-08: 空のシート名（空白のみ・undefined）は ok=false になること', () => {
      expect(validateSheetName('   ').ok).toBe(false);
      expect(validateSheetName(undefined).ok).toBe(false);
    });

    test('UT-09: 長さの境界（100 文字は ok、101 文字は ok=false）が正しく判定されること', () => {
      expect(validateSheetName('a'.repeat(100)).ok).toBe(true);
      expect(validateSheetName('a'.repeat(101)).ok).toBe(false);
    });

    test('UT-10: Google で使えない文字（\\ / ? * [ ] :）を含む場合は ok=false になること', () => {
      ['a/b', 'a?b', 'a*b', 'a[b', 'a]b', 'a:b', 'a\\b'].forEach((name) => {
        expect(validateSheetName(name).ok).toBe(false);
      });
    });

    test('UT-11: 文字列以外（数値）は ok=false になること', () => {
      expect(validateSheetName(123).ok).toBe(false);
    });
  });

  describe('createSheetSourceConfig().load', () => {
    test('UT-12: 設定ファイルが無い場合は既定のシート名で未設定を返すこと', () => {
      const store = createSheetSourceConfig(STORE_OPTIONS);

      expect(store.load()).toEqual({ spreadsheetId: '', sheetName: '既定', updatedAt: null });
    });

    test('UT-13: 保存されているシート名が不正な場合は既定のシート名で読み込み、ID は保持すること', () => {
      const store = createSheetSourceConfig(STORE_OPTIONS);
      fs.mkdirSync(CONFIG_DIR, { recursive: true });
      fs.writeFileSync(store.configFile, JSON.stringify({ spreadsheetId: VALID_ID, sheetName: 'a/b' }), 'utf-8');

      expect(store.load()).toEqual({ spreadsheetId: VALID_ID, sheetName: '既定', updatedAt: null });
    });

    test('UT-14: 保存されている ID が不正な場合は未設定（ID 空・既定のシート名）として扱うこと', () => {
      const store = createSheetSourceConfig(STORE_OPTIONS);
      fs.mkdirSync(CONFIG_DIR, { recursive: true });
      fs.writeFileSync(store.configFile, JSON.stringify({ spreadsheetId: 'a b', sheetName: 'シート' }), 'utf-8');

      expect(store.load()).toEqual({ spreadsheetId: '', sheetName: '既定', updatedAt: null });
    });

    test('UT-15: JSON が壊れている場合は未設定として扱い、警告を出して例外を投げないこと', () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const store = createSheetSourceConfig(STORE_OPTIONS);
      fs.mkdirSync(CONFIG_DIR, { recursive: true });
      fs.writeFileSync(store.configFile, '{ broken json', 'utf-8');

      expect(store.load()).toEqual({ spreadsheetId: '', sheetName: '既定', updatedAt: null });
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('読み込めませんでした'));
    });

    test('UT-16: 保存日時（updatedAt）が無い旧形式のファイルは updatedAt=null で読み込むこと', () => {
      const store = createSheetSourceConfig(STORE_OPTIONS);
      fs.mkdirSync(CONFIG_DIR, { recursive: true });
      fs.writeFileSync(store.configFile, JSON.stringify({ spreadsheetId: VALID_ID, sheetName: 'シート' }), 'utf-8');

      expect(store.load()).toEqual({ spreadsheetId: VALID_ID, sheetName: 'シート', updatedAt: null });
    });
  });

  describe('createSheetSourceConfig().save', () => {
    test('UT-17: ID とシート名を保存し、JST の保存日時を付けて返し、読み直せること', () => {
      const store = createSheetSourceConfig(STORE_OPTIONS);
      const result = store.save(VALID_ID, 'シート1');

      expect(result).toEqual({
        ok: true,
        spreadsheetId: VALID_ID,
        sheetName: 'シート1',
        updatedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?\+09:00$/),
        message: 'スプレッドシート ID を保存しました',
      });
      expect(store.load()).toMatchObject({ spreadsheetId: VALID_ID, sheetName: 'シート1' });
    });

    test('UT-18: シート名を省略した場合は既定のシート名で保存されること', () => {
      const store = createSheetSourceConfig(STORE_OPTIONS);
      const result = store.save(VALID_ID);

      expect(result.ok).toBe(true);
      expect(result.sheetName).toBe('既定');
      expect(store.load().sheetName).toBe('既定');
    });

    test('UT-19: 不正な ID は ok=false を返し、設定ファイルを作成しないこと', () => {
      const store = createSheetSourceConfig(STORE_OPTIONS);
      const result = store.save('https://docs.google.com/spreadsheets/d/abc/edit');

      expect(result).toEqual({
        ok: false,
        spreadsheetId: '',
        sheetName: '',
        updatedAt: null,
        message: expect.stringContaining('ID の部分のみ'),
      });
      expect(fs.existsSync(store.configFile)).toBe(false);
    });

    test('UT-20: 不正なシート名は ok=false を返し、設定ファイルを作成しないこと', () => {
      const store = createSheetSourceConfig(STORE_OPTIONS);
      const result = store.save(VALID_ID, 'a/b');

      expect(result.ok).toBe(false);
      expect(result.message).toContain('使えない文字');
      expect(fs.existsSync(store.configFile)).toBe(false);
    });

    test('UT-21: 保存先ディレクトリが無い場合は作成して保存し、一時ファイル（.tmp）を残さないこと', () => {
      const store = createSheetSourceConfig(STORE_OPTIONS);
      expect(fs.existsSync(CONFIG_DIR)).toBe(false);

      expect(store.save(VALID_ID).ok).toBe(true);
      expect(fs.existsSync(store.configFile)).toBe(true);
      expect(fs.existsSync(`${store.configFile}.tmp`)).toBe(false);
    });

    test('UT-22: 既存の設定は新しい値で上書きされること', () => {
      const store = createSheetSourceConfig(STORE_OPTIONS);
      store.save(VALID_ID, 'シート1');
      store.save('NewSheetId_0001', 'シート2');

      expect(store.load()).toMatchObject({ spreadsheetId: 'NewSheetId_0001', sheetName: 'シート2' });
    });
  });
});
