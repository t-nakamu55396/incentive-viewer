const {
  exportIncentiveDataCsv,
  getCsvHeaders,
  generateCsvRows,
  generateCsvString,
} = require('../../src/utils/exportIncentiveCsv');

const BOM = '﻿';

/** 項目番号（No.n）で出力行のセルを取得する（No.1 は index 0） */
const cell = (row, no) => row[no - 1];

/** 抽出データ(ALL).csv の 1 レコード（No.1～19 の入力） */
const makeRecord = (overrides = {}) => ({
  '部署CD': 'GB20',
  '社員番号': 'E001',
  '社員名': '山田太郎',
  'スキルポジション区分': 'SP1',
  'スキルポジション': '主任',
  '工番': 'K-001',
  '工番名': '案件A',
  '工番収支区分': '1',
  '工番収支区分名': '収益',
  '10扱い': '0',
  '10扱い区分名': '通常',
  '時間': '8',
  '単価': '3600',
  '合計金額（単価×時間）': '28800',
  '工番別合計時間': '30',
  '工番別合計金額': '108000',
  '作業時間比率': '0.27',
  '合計金額×作業時間比率': '7776',
  '売上(進行基準収益含む)': '120000',
  ...overrides,
});

/** 社員マスタ・画面入力・集計結果がすべて揃った unified_store の例 */
const makeStore = () => ({
  masters: {
    employees: {
      E001: {
        emp_no: 'E001',
        emp_name: '山田太郎（マスタ）',
        dept_cd: 'GB20',
        skill_position: 'SP1',
        target_type: '対象',
        out_of_scope_reason: '',
        jocho_katen: 2,
      },
    },
  },
  overrides: {
    employees: {
      E001: { isTarget: false, outOfScopeReason: '休職', jocho_katen: -1, updatedAt: '2026-01-10 09:00' },
    },
    projects: {
      'K-001': {
        E001: { isTarget: true, reason: '対象工番', progress: 103.5, updatedAt: '2026-01-11 10:00' },
      },
    },
  },
  rankings: {
    byEmpNo: {
      E001: {
        details: [
          {
            工番: 'K-001',
            総労働時間: 40,
            工番別合計時間: 30,
            収益対応時間: 20,
            収益金額: 100000,
            isIncludedInScoring: true,
            isFromAllData: false,
          },
          { 工番: 'K-999', 総労働時間: 5, isIncludedInScoring: false, isFromAllData: true },
        ],
      },
    },
  },
});

describe('exportIncentiveCsv.js ユニットテスト', () => {

  // ===== 1. getCsvHeaders: ヘッダー定義 =====
  describe('getCsvHeaders()', () => {
    test('UT-01: ヘッダーは設計書と同じ 42 項目であること', () => {
      expect(getCsvHeaders()).toHaveLength(42);
    });

    test('UT-02: No.1～19 は抽出データ(ALL).csv の標準カラムを先頭から順に並べること', () => {
      const headers = getCsvHeaders();
      expect(headers.slice(0, 3)).toEqual(['部署CD', '社員番号', '社員名']);
      expect(headers[18]).toBe('売上(進行基準収益含む)');
    });

    test('UT-03: No.20～42 は社員マスタ・画面入力・集計結果の順に並ぶこと', () => {
      const headers = getCsvHeaders();
      expect(cell(headers, 20)).toBe('社員番号(社員マスタ)');
      expect(cell(headers, 26)).toBe('上長加減点(社員マスタ)');
      expect(cell(headers, 27)).toBe('社員番号(画面入力)');
      expect(cell(headers, 32)).toBe('工番(画面入力)');
      expect(cell(headers, 37)).toBe('総労働時間(集計)');
      expect(cell(headers, 42)).toBe('開発外工番(集計)');
    });

    test('UT-04: 画面入力の対象外理由は社員用（No.29）と工番用（No.34）で列名が区別され、ヘッダーに重複がないこと', () => {
      const headers = getCsvHeaders();
      expect(cell(headers, 29)).toBe('社員対象外理由(画面入力)');
      expect(cell(headers, 34)).toBe('工番対象外理由(画面入力)');
      expect(new Set(headers).size).toBe(headers.length);
    });
  });

  // ===== 2. generateCsvRows: 1 レコードを 42 列の行に変換 =====
  describe('generateCsvRows()', () => {
    test('UT-05: csvRecords が null・配列でない場合は空配列を返すこと', () => {
      expect(generateCsvRows(null, makeStore())).toEqual([]);
      expect(generateCsvRows({ 社員番号: 'E001' }, makeStore())).toEqual([]);
    });

    test('UT-06: 空配列のレコードは行を生成しないこと', () => {
      expect(generateCsvRows([], makeStore())).toEqual([]);
    });

    test('UT-07: 1 レコードは 42 列の 1 行になること', () => {
      const rows = generateCsvRows([makeRecord()], makeStore());
      expect(rows).toHaveLength(1);
      expect(rows[0]).toHaveLength(42);
    });

    test('UT-08: No.1～19 は抽出データ(ALL).csv の値をそのまま出力すること', () => {
      const [row] = generateCsvRows([makeRecord()], makeStore());
      expect(cell(row, 1)).toBe('GB20');
      expect(cell(row, 6)).toBe('K-001');
      expect(cell(row, 19)).toBe('120000');
    });

    test('UT-09: 社員番号・工番の前後空白を除いて照合すること（No.2 は元の値、No.27・No.32 は空白除去後の値）', () => {
      const [row] = generateCsvRows([makeRecord({ '社員番号': ' E001 ', '工番': ' K-001 ' })], makeStore());
      expect(cell(row, 21)).toBe('山田太郎（マスタ）'); // 社員マスタの社員名で照合できている
      expect(cell(row, 28)).toBe('対象外'); // 画面入力の集計対象で照合できている
      expect(cell(row, 32)).toBe('K-001');
      expect(cell(row, 2)).toBe(' E001 '); // No.2 は元の値
      expect(cell(row, 27)).toBe('E001'); // No.27 は空白除去後
    });

    test('UT-10: 社員マスタ（No.20～26）を社員番号で引き、jocho_katen 0 は "0" と出力されること', () => {
      const store = makeStore();
      store.masters.employees.E001.jocho_katen = 0;
      const [row] = generateCsvRows([makeRecord()], store);
      expect(cell(row, 20)).toBe('E001');
      expect(cell(row, 21)).toBe('山田太郎（マスタ）');
      expect(cell(row, 22)).toBe('GB20');
      expect(cell(row, 23)).toBe('SP1');
      expect(cell(row, 24)).toBe('対象');
      expect(cell(row, 25)).toBe('');
      expect(cell(row, 26)).toBe('0');
    });

    test('UT-11: 社員マスタに該当がない社員は No.20～26 が空になること', () => {
      const [row] = generateCsvRows([makeRecord({ '社員番号': 'E999' })], makeStore());
      for (let no = 20; no <= 26; no++) {
        expect(cell(row, no)).toBe('');
      }
    });

    test('UT-12: 画面入力の社員設定（No.27～31）を isTarget の真偽で「対象」「対象外」に変換すること', () => {
      const store = makeStore();
      const [outRow] = generateCsvRows([makeRecord()], store);
      expect(cell(outRow, 27)).toBe('E001');
      expect(cell(outRow, 28)).toBe('対象外');
      expect(cell(outRow, 29)).toBe('休職');
      expect(cell(outRow, 30)).toBe('-1');
      expect(cell(outRow, 31)).toBe('2026-01-10 09:00');

      store.overrides.employees.E001.isTarget = true;
      const [inRow] = generateCsvRows([makeRecord()], store);
      expect(cell(inRow, 28)).toBe('対象');
    });

    test('UT-13: 画面入力の isTarget が未設定なら No.28 は空になること', () => {
      const store = makeStore();
      delete store.overrides.employees.E001.isTarget;
      const [row] = generateCsvRows([makeRecord()], store);
      expect(cell(row, 28)).toBe('');
    });

    test('UT-14: 工番別の画面入力（No.32～36）は社員番号と工番の両方で一致したものを使うこと', () => {
      const [row] = generateCsvRows([makeRecord()], makeStore());
      expect(cell(row, 32)).toBe('K-001');
      expect(cell(row, 33)).toBe('対象');
      expect(cell(row, 34)).toBe('対象工番');
      expect(cell(row, 35)).toBe(103.5);
      expect(cell(row, 36)).toBe('2026-01-11 10:00');
    });

    test('UT-15: 工番の画面入力が存在しない場合、No.33～36 は空になり No.32 の工番だけが出力されること', () => {
      const [row] = generateCsvRows([makeRecord({ '工番': 'K-XXX' })], makeStore());
      expect(cell(row, 32)).toBe('K-XXX');
      expect(cell(row, 33)).toBe('');
      expect(cell(row, 34)).toBe('');
      expect(cell(row, 35)).toBe('');
      expect(cell(row, 36)).toBe('');
    });

    test('UT-16: 集計結果（No.37～42）は工番が一致する details を使い、真偽値を「対象」「はい」等に変換すること', () => {
      const [row] = generateCsvRows([makeRecord()], makeStore());
      expect(cell(row, 37)).toBe('40');
      expect(cell(row, 38)).toBe('30');
      expect(cell(row, 39)).toBe('20');
      expect(cell(row, 40)).toBe('100000');
      expect(cell(row, 41)).toBe('対象');
      expect(cell(row, 42)).toBe('いいえ');
    });

    test('UT-17: 集計結果に一致する工番がない場合、No.37～42 はすべて空になること', () => {
      const [row] = generateCsvRows([makeRecord({ '工番': 'K-XXX' })], makeStore());
      for (let no = 37; no <= 42; no++) {
        expect(cell(row, no)).toBe('');
      }
    });

    test('UT-18: 集計結果の数値 0 は "0" と出力され、未設定（undefined）の項目は空になること', () => {
      const store = makeStore();
      store.rankings.byEmpNo.E001.details[0].収益金額 = 0;
      delete store.rankings.byEmpNo.E001.details[0].工番別合計時間;
      store.rankings.byEmpNo.E001.details[0].isFromAllData = true;
      const [row] = generateCsvRows([makeRecord()], store);
      expect(cell(row, 40)).toBe('0');
      expect(cell(row, 38)).toBe('');
      expect(cell(row, 42)).toBe('はい');
    });

    test('UT-19: 抽出データの値が数値の 0 の場合、|| による空文字化で空になること（現行仕様）', () => {
      const [row] = generateCsvRows([makeRecord({ '時間': 0 })], makeStore());
      expect(cell(row, 12)).toBe('');
    });

    test('UT-20: unified_store が空オブジェクトでも例外にならず、抽出データ部分と空の列を出力すること', () => {
      const [row] = generateCsvRows([makeRecord()], {});
      expect(row).toHaveLength(42);
      expect(cell(row, 1)).toBe('GB20');
      expect(cell(row, 20)).toBe('');
      expect(cell(row, 27)).toBe('E001');
      expect(cell(row, 37)).toBe('');
    });

    test('UT-21: 社員番号が空の場合は社員マスタ・画面入力を引かず、No.27 も空になること', () => {
      const [row] = generateCsvRows([makeRecord({ '社員番号': '' })], makeStore());
      expect(cell(row, 20)).toBe('');
      expect(cell(row, 27)).toBe('');
      expect(cell(row, 28)).toBe('');
    });
  });

  // ===== 3. generateCsvString: CSV 文字列の組み立て =====
  describe('generateCsvString()', () => {
    test('UT-22: 先頭に BOM（U+FEFF）を付与すること', () => {
      expect(generateCsvString(['A'], []).startsWith(BOM)).toBe(true);
    });

    test('UT-23: 全フィールドをダブルクォートで囲み、行末を改行で区切ること', () => {
      const csv = generateCsvString(['A', 'B'], [['1', '2']]);
      expect(csv).toBe(`${BOM}"A","B"\n"1","2"\n`);
    });

    test('UT-24: フィールド内のダブルクォートは "" にエスケープすること', () => {
      const csv = generateCsvString(['h'], [['say "hi"']]);
      expect(csv).toBe(`${BOM}"h"\n"say ""hi"""\n`);
    });

    test('UT-25: null・undefined のフィールドは空の引用符 "" になること', () => {
      const csv = generateCsvString(['h'], [[null], [undefined]]);
      expect(csv).toBe(`${BOM}"h"\n""\n""\n`);
    });

    test('UT-26: フィールド内の改行（クォート内改行）はそのまま保持されること', () => {
      const csv = generateCsvString(['h'], [['1行目\n2行目']]);
      expect(csv).toBe(`${BOM}"h"\n"1行目\n2行目"\n`);
    });

    test('UT-27: データ行が 0 件の場合はヘッダー行のみを出力すること', () => {
      expect(generateCsvString(['A', 'B'], [])).toBe(`${BOM}"A","B"\n`);
    });

    test('UT-28: 数値の 0 は || の影響で空の引用符 "" になること（現行仕様）', () => {
      expect(generateCsvString(['h'], [[0]])).toBe(`${BOM}"h"\n""\n`);
    });
  });

  // ===== 4. exportIncentiveDataCsv: 統合（ヘッダー＋データ行） =====
  describe('exportIncentiveDataCsv()', () => {
    test('UT-29: ヘッダー行とデータ行を BOM 付き CSV 文字列として返すこと', () => {
      const csv = exportIncentiveDataCsv([makeRecord()], makeStore());
      const lines = csv.slice(BOM.length).split('\n');
      expect(csv.startsWith(BOM)).toBe(true);
      expect(lines[0]).toBe(getCsvHeaders().map((h) => `"${h}"`).join(','));
      expect(lines[1].startsWith('"GB20","E001","山田太郎"')).toBe(true);
      expect(lines[2]).toBe('');
      expect(lines).toHaveLength(3);
    });

    test('UT-30: レコードが null の場合はヘッダー行のみを出力すること', () => {
      const csv = exportIncentiveDataCsv(null, makeStore());
      expect(csv).toBe(generateCsvString(getCsvHeaders(), []));
    });

    test('UT-31: 複数レコードは入力順に 1 行ずつ出力されること', () => {
      const csv = exportIncentiveDataCsv(
        [makeRecord({ '社員番号': 'E001' }), makeRecord({ '社員番号': 'E002', '社員名': '佐藤花子' })],
        makeStore()
      );
      const lines = csv.slice(BOM.length).split('\n').filter((l) => l !== '');
      expect(lines).toHaveLength(3); // ヘッダー + 2 行
      expect(lines[2].startsWith('"GB20","E002","佐藤花子"')).toBe(true);
    });
  });

  // ===== 5. 上長加減点(画面入力)（第30項目）の読み取り =====
  describe('上長加減点(画面入力)（No.30）', () => {
    const OV_COL = getCsvHeaders().indexOf('上長加減点(画面入力)');
    const rowWithOverride = (employeeOverride) => {
      const store = makeStore();
      store.overrides.employees.E001 = employeeOverride;
      return generateCsvRows([makeRecord()], store)[0][OV_COL];
    };

    test('UT-32: 保存形式 johoKaten の値が出力されること', () => {
      expect(rowWithOverride({ isTarget: true, johoKaten: 5 })).toBe('5');
    });

    test('UT-33: johoKaten が 0 の場合も "0" として出力されること', () => {
      expect(rowWithOverride({ isTarget: true, johoKaten: 0 })).toBe('0');
    });

    test('UT-34: 旧キー jocho_katen のみの場合も値が出力されること', () => {
      expect(rowWithOverride({ isTarget: true, jocho_katen: -10 })).toBe('-10');
    });

    test('UT-35: 手修正の上長加点が無い場合は空欄になること', () => {
      expect(rowWithOverride({ isTarget: true })).toBe('');
    });
  });
});

// ===== 6. buildExportView（CSV 用の表示データ、D-7）=====
describe('buildExportView()（CSV 用の表示データ）', () => {
  const { buildExportView } = require('../../src/utils/exportIncentiveCsv');

  test('UT-36: 社員マスタ（No.20〜26）は、統合ストアの写しではなく社員マスタの値を使うこと', () => {
    const unifiedStore = makeStore(); // 写しの E001 は jocho_katen: 2、emp_name は「山田太郎（マスタ）」
    const employeeMaster = { employees: { E001: { emp_no: 'E001', emp_name: '新しい名前', dept_cd: 'GB20', skill_position: 'SP1', target_type: '対象', out_of_scope_reason: '', jocho_katen: 9 } } };
    const view = buildExportView({ unifiedStore, allEmployees: [], employeeMaster });
    const rows = generateCsvRows([makeRecord()], view);
    expect(cell(rows[0], 21)).toBe('新しい名前');
    expect(cell(rows[0], 26)).toBe('9');
  });

  test('UT-37: 集計結果（No.37〜42）は、与えられた集計結果（社員ごとの details）から作られること', () => {
    const unifiedStore = makeStore();
    const allEmployees = [{
      '社員番号': 'E001',
      details: [{ 工番: 'K-001', 総労働時間: 77, 工番別合計時間: 30, 収益対応時間: 20, 収益金額: 1234, isIncludedInScoring: true, isFromAllData: false }],
    }];
    const employeeMaster = { employees: {} };
    const view = buildExportView({ unifiedStore, allEmployees, employeeMaster });
    const rows = generateCsvRows([makeRecord()], view);
    const headers = getCsvHeaders();
    expect(rows[0][headers.indexOf('総労働時間(集計)')]).toBe('77');
    expect(rows[0][headers.indexOf('集計対象工番(集計)')]).toBe('対象');
  });
});
