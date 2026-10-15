const {
  validateAllExtractLayout,
  recordsFromMatrix,
  REQUIRED_EXTRACT_ALL_COLUMNS,
} = require('../../src/data/validation');

describe('validation.js ユニットテスト', () => {

  // ===== 1. validateAllExtractLayout: 抽出データ(ALL).csv のレイアウトチェック =====
  describe('validateAllExtractLayout()', () => {
    test('UT-01: 必須3列（社員番号・工番・工番名）が揃っている場合は ok になること', () => {
      const records = [{ 社員番号: 'E001', 工番: 'K-001', 工番名: '案件A' }];
      expect(validateAllExtractLayout(records)).toEqual({ ok: true, errors: [], warnings: [] });
    });

    test('UT-02: 社員番号列がない場合はエラーになり、列名を含むメッセージを返すこと', () => {
      const records = [{ 工番: 'K-001', 工番名: '案件A' }];
      const result = validateAllExtractLayout(records);
      expect(result.ok).toBe(false);
      expect(result.errors).toEqual(['抽出データ(ALL).csvに『社員番号』列が見つかりません。']);
    });

    test('UT-03: 複数の必須列が欠けている場合は欠落分すべてをエラーとして返すこと', () => {
      const records = [{ 社員番号: 'E001' }];
      const result = validateAllExtractLayout(records);
      expect(result.ok).toBe(false);
      expect(result.errors).toEqual([
        '抽出データ(ALL).csvに『工番』列が見つかりません。',
        '抽出データ(ALL).csvに『工番名』列が見つかりません。',
      ]);
    });

    test('UT-04: ヘッダーに改行・空白が含まれていても正規化して必須列を認識すること', () => {
      const records = [{ '社員\n番号': 'E001', '工　番': 'K-001', ' 工番名 ': '案件A' }];
      expect(validateAllExtractLayout(records).ok).toBe(true);
    });

    test('UT-05: 必須列以外の追加列があっても ok になること', () => {
      const records = [{ 社員番号: 'E001', 工番: 'K-001', 工番名: '案件A', 金額: '1000', 備考: '' }];
      expect(validateAllExtractLayout(records).ok).toBe(true);
    });

    test('UT-06: 空配列（ヘッダーのみ・0行）はエラーになること', () => {
      const result = validateAllExtractLayout([]);
      expect(result.ok).toBe(false);
      expect(result.errors).toEqual(['抽出データ(ALL).csvにデータがありません（ヘッダーのみ、または0行）。']);
    });

    test('UT-07: 配列でない入力（null）はデータなしとしてエラーになること', () => {
      const result = validateAllExtractLayout(null);
      expect(result.ok).toBe(false);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toMatch(/にデータがありません/);
    });

    test('UT-08: options.label を指定するとエラー文のファイル名に反映されること', () => {
      const result = validateAllExtractLayout([{ 工番: 'K-001' }], { label: '社員マスタ.csv' });
      expect(result.errors[0]).toBe('社員マスタ.csvに『社員番号』列が見つかりません。');
    });

    test('UT-09: options.label を省略した場合は既定のファイル名「抽出データ(ALL).csv」を使うこと', () => {
      const result = validateAllExtractLayout([{ 工番: 'K-001' }]);
      expect(result.errors[0]).toContain('抽出データ(ALL).csv');
    });

    test('UT-10: 空配列のエラーも options.label を反映すること', () => {
      const result = validateAllExtractLayout([], { label: 'テスト.csv' });
      expect(result.errors[0]).toBe('テスト.csvにデータがありません（ヘッダーのみ、または0行）。');
    });

    test('UT-11: 成功時の warnings は常に空配列であること', () => {
      const result = validateAllExtractLayout([{ 社員番号: 'E001', 工番: 'K-001', 工番名: '案件A' }]);
      expect(result.warnings).toEqual([]);
    });

    test('UT-12: 値の型は検査せず、列の存在のみを判定すること（工番名が空文字でも ok）', () => {
      const records = [{ 社員番号: '', 工番: '', 工番名: '' }];
      expect(validateAllExtractLayout(records).ok).toBe(true);
    });
  });

  // ===== 2. recordsFromMatrix: 二次元配列 → オブジェクト配列 =====
  describe('recordsFromMatrix()', () => {
    test('UT-13: 1行目をヘッダーとして、以降の行をオブジェクト配列に変換すること', () => {
      const matrix = [
        ['社員番号', '氏名'],
        ['E001', '山田太郎'],
        ['E002', '佐藤花子'],
      ];
      expect(recordsFromMatrix(matrix)).toEqual([
        { 社員番号: 'E001', 氏名: '山田太郎' },
        { 社員番号: 'E002', 氏名: '佐藤花子' },
      ]);
    });

    test('UT-14: ヘッダー行のみの場合は空配列を返すこと', () => {
      expect(recordsFromMatrix([['社員番号', '氏名']])).toEqual([]);
    });

    test('UT-15: 空配列の入力は空配列を返すこと', () => {
      expect(recordsFromMatrix([])).toEqual([]);
    });

    test('UT-16: 配列でない入力（null）は空配列を返すこと', () => {
      expect(recordsFromMatrix(null)).toEqual([]);
    });

    test('UT-17: データ行が列数に満たない場合は不足分を空文字で補完すること', () => {
      const matrix = [['社員番号', '氏名', '部署'], ['E001']];
      expect(recordsFromMatrix(matrix)).toEqual([{ 社員番号: 'E001', 氏名: '', 部署: '' }]);
    });

    test('UT-18: データ行が null・undefined の場合はすべて空文字で埋めること', () => {
      const matrix = [['社員番号', '氏名'], null, undefined];
      expect(recordsFromMatrix(matrix)).toEqual([
        { 社員番号: '', 氏名: '' },
        { 社員番号: '', 氏名: '' },
      ]);
    });

    test('UT-19: セル値が null の場合は空文字に変換されること', () => {
      const matrix = [['社員番号', '氏名'], [null, '山田太郎']];
      expect(recordsFromMatrix(matrix)).toEqual([{ 社員番号: '', 氏名: '山田太郎' }]);
    });

    test('UT-20: ヘッダーセルが null の場合は空文字のキーになること', () => {
      const matrix = [[null, '氏名'], ['E001', '山田太郎']];
      expect(recordsFromMatrix(matrix)).toEqual([{ '': 'E001', 氏名: '山田太郎' }]);
    });

    test('UT-21: 数値のセル値はそのまま保持されること（文字列化しない）', () => {
      const matrix = [['金額'], [1000]];
      expect(recordsFromMatrix(matrix)).toEqual([{ 金額: 1000 }]);
    });

    test('UT-22: ヘッダー数より多い列は無視されること', () => {
      const matrix = [['社員番号'], ['E001', '余分な値']];
      expect(recordsFromMatrix(matrix)).toEqual([{ 社員番号: 'E001' }]);
    });

    test('UT-23: ヘッダーの空白・改行は正規化されず、元のキーのまま保持されること', () => {
      const matrix = [[' 社員番号 '], ['E001']];
      expect(recordsFromMatrix(matrix)).toEqual([{ ' 社員番号 ': 'E001' }]);
    });
  });

  // ===== 3. 定数・連携 =====
  describe('REQUIRED_EXTRACT_ALL_COLUMNS と連携動作', () => {
    test('UT-24: 必須列の定義が「社員番号・工番・工番名」であること', () => {
      expect(REQUIRED_EXTRACT_ALL_COLUMNS).toEqual(['社員番号', '工番', '工番名']);
    });

    test('UT-25: 二次元配列（Google Sheets 等の取得結果）を変換してそのままレイアウト検証できること', () => {
      const matrix = [
        ['社員番号', '工番', '工番名'],
        ['E001', 'K-001', '案件A'],
      ];
      expect(validateAllExtractLayout(recordsFromMatrix(matrix)).ok).toBe(true);
    });

    test('UT-26: 二次元配列に必須列が欠けている場合は検証で検出されること', () => {
      const matrix = [['社員番号', '工番'], ['E001', 'K-001']];
      const result = validateAllExtractLayout(recordsFromMatrix(matrix));
      expect(result.ok).toBe(false);
      expect(result.errors).toEqual(['抽出データ(ALL).csvに『工番名』列が見つかりません。']);
    });

    test('UT-27: 二次元配列がヘッダーのみの場合は「データなし」として検出されること', () => {
      const result = validateAllExtractLayout(recordsFromMatrix([['社員番号', '工番', '工番名']]));
      expect(result.ok).toBe(false);
      expect(result.errors[0]).toMatch(/にデータがありません/);
    });
  });
});
