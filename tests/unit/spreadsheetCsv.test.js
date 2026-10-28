'use strict';

const { rowsToCsvText, escapeCsvCell } = require('../../src/data/spreadsheetCsv');
const { loadCsvObjects } = require('../../src/data/csvLoader');
const fs = require('fs');
const os = require('os');
const path = require('path');

describe('spreadsheetCsv ユニットテスト', () => {
  describe('escapeCsvCell', () => {
    test('UT-01: カンマ・改行・引用符を含むセルは引用符で囲み、引用符を二重にすること', () => {
      expect(escapeCsvCell('a,b')).toBe('"a,b"');
      expect(escapeCsvCell('1\n2')).toBe('"1\n2"');
      expect(escapeCsvCell('say "hi"')).toBe('"say ""hi"""');
    });

    test('UT-02: 改行コード CR（\\r）だけを含むセルも引用符で囲むこと', () => {
      expect(escapeCsvCell('a\rb')).toBe('"a\rb"');
    });

    test('UT-03: 通常の値は引用符なしでそのまま返し、数値は文字列にすること', () => {
      expect(escapeCsvCell('山田 太郎')).toBe('山田 太郎');
      expect(escapeCsvCell(123)).toBe('123');
    });

    test('UT-04: null・undefined は空文字になること', () => {
      expect(escapeCsvCell(null)).toBe('');
      expect(escapeCsvCell(undefined)).toBe('');
    });
  });

  describe('rowsToCsvText', () => {
    test('UT-05: 行が無い・配列でない場合は空文字を返すこと', () => {
      expect(rowsToCsvText([])).toBe('');
      expect(rowsToCsvText(undefined)).toBe('');
      expect(rowsToCsvText('abc')).toBe('');
    });

    test('UT-06: 全セルが空白の行は除外し、CRLF で改行すること', () => {
      const text = rowsToCsvText([['社員番号', '社員名'], ['', '  '], ['E001', '山田']]);
      expect(text).toBe('社員番号,社員名\r\nE001,山田\r\n');
    });

    test('UT-07: 末尾の空セルが省略された行をヘッダー行の列数に揃えること', () => {
      const text = rowsToCsvText([['A', 'B', 'C'], ['1'], ['1', '2', '3']]);
      expect(text).toBe('A,B,C\r\n1,,\r\n1,2,3\r\n');
    });

    test('UT-08: データ行の null セルは空文字として出力されること', () => {
      expect(rowsToCsvText([['A', 'B'], ['1', null]])).toBe('A,B\r\n1,\r\n');
    });

    test('UT-09: 配列でない行（null）は無視されること', () => {
      expect(rowsToCsvText([['A'], null, ['1']])).toBe('A\r\n1\r\n');
    });

    test('UT-10: カンマ・引用符を含む値を CSV 取込の読込でも元どおり戻せること（往復検証）', () => {
      const rows = [
        ['社員番号', '社員名', '金額'],
        ['00050811', '中尾,喜一', '7,408,800'],
        ['00050812', '"鈴木"', '0.116'],
      ];
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sheet-csv-test-'));
      const tmpFile = path.join(tmpDir, 'roundtrip.csv');
      try {
        fs.writeFileSync(tmpFile, rowsToCsvText(rows), 'utf-8');
        const { records } = loadCsvObjects(tmpFile);

        expect(records).toHaveLength(2);
        expect(records[0]['社員名']).toBe('中尾,喜一');
        expect(records[0]['金額']).toBe('7,408,800');
        expect(records[1]['社員名']).toBe('"鈴木"');
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });
  });
});
