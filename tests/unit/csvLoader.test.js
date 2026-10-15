const fs = require('fs');
const os = require('os');
const path = require('path');
const iconv = require('iconv-lite');
const {
  decodeBuffer,
  normalizeHeader,
  parseNumber,
  parsePercent,
  loadCsvObjects,
  loadCsvRows,
} = require('../../src/data/csvLoader');

// テスト用の一時ディレクトリ（CSVファイルを実際に書き出して読み込みを検証する）
let tmpDir;

beforeAll(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'csvloader-test-'));
});

afterAll(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

/**
 * テスト用CSVファイルを一時ディレクトリに書き出し、そのパスを返す
 * @param {string} name ファイル名
 * @param {string|Buffer} content 書き出す内容
 * @returns {string}
 */
function writeTmp(name, content) {
  const filePath = path.join(tmpDir, name);
  fs.writeFileSync(filePath, content);
  return filePath;
}

describe('csvLoader.js ユニットテスト', () => {

  // ===== 1. decodeBuffer: 文字コード判定・BOM除去 =====
  describe('decodeBuffer()', () => {
    test('UT-01: UTF-8 BOM 付きバッファは BOM を除去して文字列化すること', () => {
      const buf = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('社員番号', 'utf8')]);
      expect(decodeBuffer(buf)).toBe('社員番号');
    });

    test('UT-02: BOM なしの UTF-8 バッファはそのままデコードすること', () => {
      expect(decodeBuffer(Buffer.from('氏名,部署', 'utf8'))).toBe('氏名,部署');
    });

    test('UT-03: UTF-8 として不正なバイト列は Shift-JIS(cp932) としてデコードすること', () => {
      const buf = iconv.encode('社員番号,氏名', 'cp932');
      expect(decodeBuffer(buf)).toBe('社員番号,氏名');
    });

    test('UT-04: 空バッファは空文字を返すこと', () => {
      expect(decodeBuffer(Buffer.alloc(0))).toBe('');
    });

    test('UT-05: BOM のみのバッファは空文字を返すこと', () => {
      expect(decodeBuffer(Buffer.from([0xef, 0xbb, 0xbf]))).toBe('');
    });
  });

  // ===== 2. normalizeHeader: ヘッダー名の正規化 =====
  describe('normalizeHeader()', () => {
    test('UT-06: 結合セル由来の改行（\\n）を除去すること', () => {
      expect(normalizeHeader('社員\n番号')).toBe('社員番号');
    });

    test('UT-07: CRLF の改行を除去すること', () => {
      expect(normalizeHeader('対\r\n工期')).toBe('対工期');
    });

    test('UT-08: 半角スペース・全角スペースを除去すること', () => {
      expect(normalizeHeader(' 氏　名 ')).toBe('氏名');
    });

    test('UT-09: null は空文字に変換されること（未設定セル）', () => {
      expect(normalizeHeader(null)).toBe('');
    });

    test('UT-10: undefined は空文字に変換されること（未定義）', () => {
      expect(normalizeHeader(undefined)).toBe('');
    });

    test('UT-11: 数値はその文字列表現を返すこと', () => {
      expect(normalizeHeader(123)).toBe('123');
    });
  });

  // ===== 3. parseNumber: 数値化（桁区切り・空白対応） =====
  describe('parseNumber()', () => {
    test('UT-12: 桁区切りカンマ・末尾空白を含む文字列を数値に変換すること', () => {
      expect(parseNumber('5,122,034 ')).toBe(5122034);
    });

    test('UT-13: 全角スペースを含む文字列を数値に変換すること', () => {
      expect(parseNumber('1　000')).toBe(1000);
    });

    test('UT-14: 負の数（桁区切りあり）を変換すること', () => {
      expect(parseNumber('-1,234')).toBe(-1234);
    });

    test('UT-15: 小数を変換すること', () => {
      expect(parseNumber('1.5')).toBe(1.5);
    });

    test('UT-16: 数値型の入力はそのまま数値として返すこと', () => {
      expect(parseNumber(42)).toBe(42);
    });

    test('UT-17: null（未設定）は NaN を返すこと', () => {
      expect(parseNumber(null)).toBeNaN();
    });

    test('UT-18: 空文字は NaN を返すこと', () => {
      expect(parseNumber('')).toBeNaN();
    });

    test('UT-19: 空白のみの文字列は NaN を返すこと', () => {
      expect(parseNumber('  ')).toBeNaN();
    });

    test('UT-20: 数値化できない文字列は NaN を返すこと', () => {
      expect(parseNumber('abc')).toBeNaN();
    });

    test('UT-21: 有限でない値（Infinity）は NaN を返すこと', () => {
      expect(parseNumber('Infinity')).toBeNaN();
    });

    test('UT-22: Excel のエラー値（#DIV/0!）は NaN を返すこと', () => {
      expect(parseNumber('#DIV/0!')).toBeNaN();
    });
  });

  // ===== 4. parsePercent: パーセント表現の数値化 =====
  describe('parsePercent()', () => {
    test('UT-23: 末尾に % を含む文字列を数値に変換すること（100.00% → 100）', () => {
      expect(parsePercent('100.00%')).toBe(100);
    });

    test('UT-24: % なしの小数文字列を変換すること（93.30 → 93.3）', () => {
      expect(parsePercent('93.30')).toBe(93.3);
    });

    test('UT-25: 桁区切りカンマ・% を含む文字列を変換すること（1,234.5% → 1234.5）', () => {
      expect(parsePercent('1,234.5%')).toBe(1234.5);
    });

    test('UT-26: Excel のエラー値（#DIV/0!）は NaN を返すこと', () => {
      expect(parsePercent('#DIV/0!')).toBeNaN();
    });

    test('UT-27: null（未設定）は NaN を返すこと', () => {
      expect(parsePercent(null)).toBeNaN();
    });

    test('UT-28: 空文字は NaN を返すこと', () => {
      expect(parsePercent('')).toBeNaN();
    });

    test('UT-29: % のみの文字列は NaN を返すこと（除去後に空になるため）', () => {
      expect(parsePercent('%')).toBeNaN();
    });
  });

  // ===== 5. loadCsvObjects: ヘッダー付きCSVの読み込み =====
  describe('loadCsvObjects()', () => {
    test('UT-30: UTF-8 CSV をヘッダーとレコードの配列に変換すること', () => {
      const filePath = writeTmp('basic.csv', '社員番号,氏名\nE001,山田太郎\nE002,佐藤花子\n');
      const result = loadCsvObjects(filePath);
      expect(result.headers).toEqual(['社員番号', '氏名']);
      expect(result.records).toEqual([
        { 社員番号: 'E001', 氏名: '山田太郎' },
        { 社員番号: 'E002', 氏名: '佐藤花子' },
      ]);
    });

    test('UT-31: ヘッダー内の改行・空白を正規化したキーになること', () => {
      const filePath = writeTmp('header-newline.csv', '"社員\n番号","氏　名"\nE001,山田太郎\n');
      const result = loadCsvObjects(filePath);
      expect(result.headers).toEqual(['社員番号', '氏名']);
      expect(result.records[0]).toEqual({ 社員番号: 'E001', 氏名: '山田太郎' });
    });

    test('UT-32: 空のヘッダーセルは位置サフィックス（__col{i}）のキーになること', () => {
      const filePath = writeTmp('empty-header.csv', '社員番号,,部署\nE001,X,営業\n');
      const result = loadCsvObjects(filePath);
      expect(result.headers).toEqual(['社員番号', '__col1', '部署']);
      expect(result.records[0]).toEqual({ 社員番号: 'E001', __col1: 'X', 部署: '営業' });
    });

    test('UT-33: 重複したヘッダーは _1, _2 のサフィックスで一意化されること', () => {
      const filePath = writeTmp('dup-header.csv', '金額,金額,金額\n1,2,3\n');
      const result = loadCsvObjects(filePath);
      expect(result.headers).toEqual(['金額', '金額_1', '金額_2']);
      expect(result.records[0]).toEqual({ 金額: '1', 金額_1: '2', 金額_2: '3' });
    });

    test('UT-34: 全セルが空白のみの行はレコードから除外されること', () => {
      const filePath = writeTmp('blank-row.csv', '社員番号,氏名\nE001,山田太郎\n , \nE002,佐藤花子\n');
      const result = loadCsvObjects(filePath);
      expect(result.records).toHaveLength(2);
      expect(result.records.map((r) => r.社員番号)).toEqual(['E001', 'E002']);
    });

    test('UT-35: 列数が不足する行は不足分を空文字で補完すること', () => {
      const filePath = writeTmp('short-row.csv', '社員番号,氏名,部署\nE001,山田太郎\n');
      const result = loadCsvObjects(filePath);
      expect(result.records[0]).toEqual({ 社員番号: 'E001', 氏名: '山田太郎', 部署: '' });
    });

    test('UT-36: クォート内の改行を含むフィールドを1フィールドとして保持すること', () => {
      const filePath = writeTmp('quoted-newline.csv', '社員番号,備考\nE001,"1行目\n2行目"\n');
      const result = loadCsvObjects(filePath);
      expect(result.records[0].備考).toBe('1行目\n2行目');
    });

    test('UT-37: 値の前後の空白は除去されず保持されること（trim: false）', () => {
      const filePath = writeTmp('spaces.csv', '社員番号,氏名\nE001, 山田太郎 \n');
      const result = loadCsvObjects(filePath);
      expect(result.records[0].氏名).toBe(' 山田太郎 ');
    });

    test('UT-38: Shift-JIS(cp932) の CSV を正しく読み込むこと', () => {
      const buf = iconv.encode('社員番号,氏名\nE001,山田太郎\n', 'cp932');
      const filePath = writeTmp('sjis.csv', buf);
      const result = loadCsvObjects(filePath);
      expect(result.headers).toEqual(['社員番号', '氏名']);
      expect(result.records[0]).toEqual({ 社員番号: 'E001', 氏名: '山田太郎' });
    });

    test('UT-39: UTF-8 BOM 付き CSV でも先頭ヘッダーが正しく取得できること', () => {
      const buf = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('社員番号,氏名\nE001,山田太郎\n', 'utf8')]);
      const filePath = writeTmp('bom.csv', buf);
      const result = loadCsvObjects(filePath);
      expect(result.headers[0]).toBe('社員番号');
      expect(result.records[0]).toEqual({ 社員番号: 'E001', 氏名: '山田太郎' });
    });

    test('UT-40: 空ファイルは headers・records とも空配列を返すこと', () => {
      const filePath = writeTmp('empty.csv', '');
      expect(loadCsvObjects(filePath)).toEqual({ headers: [], records: [] });
    });

    test('UT-41: ヘッダー行のみのファイルは records が空配列になること', () => {
      const filePath = writeTmp('header-only.csv', '社員番号,氏名\n');
      expect(loadCsvObjects(filePath)).toEqual({ headers: ['社員番号', '氏名'], records: [] });
    });

    test('UT-42: 存在しないファイルを指定した場合は例外を投げること', () => {
      const filePath = path.join(tmpDir, 'not-exist.csv');
      expect(() => loadCsvObjects(filePath)).toThrow();
    });
  });

  // ===== 6. loadCsvRows: 生の二次元配列の読み込み =====
  describe('loadCsvRows()', () => {
    test('UT-43: CSV を行・列の二次元配列で返すこと', () => {
      const filePath = writeTmp('rows.csv', '社員番号,氏名\nE001,山田太郎\n');
      expect(loadCsvRows(filePath)).toEqual([
        ['社員番号', '氏名'],
        ['E001', '山田太郎'],
      ]);
    });

    test('UT-44: 空行もスキップせず空の行として保持すること（skip_empty_lines: false）', () => {
      const filePath = writeTmp('empty-line.csv', 'A,B\n\nC,D\n');
      expect(loadCsvRows(filePath)).toEqual([
        ['A', 'B'],
        [''],
        ['C', 'D'],
      ]);
    });

    test('UT-45: 列数が行ごとに異なっても例外にならず、そのまま返すこと（relax_column_count）', () => {
      const filePath = writeTmp('ragged.csv', 'A,B,C\n1,2\n3,4,5,6\n');
      expect(loadCsvRows(filePath)).toEqual([
        ['A', 'B', 'C'],
        ['1', '2'],
        ['3', '4', '5', '6'],
      ]);
    });

    test('UT-46: Shift-JIS(cp932) の CSV を正しく読み込むこと', () => {
      const buf = iconv.encode('区分,値\n縦積み,100\n', 'cp932');
      const filePath = writeTmp('sjis-rows.csv', buf);
      expect(loadCsvRows(filePath)).toEqual([
        ['区分', '値'],
        ['縦積み', '100'],
      ]);
    });

    test('UT-47: 存在しないファイルを指定した場合は例外を投げること', () => {
      const filePath = path.join(tmpDir, 'not-exist-rows.csv');
      expect(() => loadCsvRows(filePath)).toThrow();
    });
  });
});
