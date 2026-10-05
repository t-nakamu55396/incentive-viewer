const { awardForRank, getDepartmentName } = require('../../src/scoring/aggregate');

describe('aggregate.js - awardForRank() の単体網羅テスト', () => {

  // ===== 1. デフォルト（標準）マスターを用いた検証 =====
  describe('デフォルトマスターの判定（第2引数なし）', () => {
    test('1位は「トップ賞 (top)」を返すこと（境界値: 最小値）', () => {
      const result = awardForRank(1);
      expect(result).toEqual({ 賞: 'トップ賞', 賞キー: 'top' });
    });

    test('20位は「金賞 (gold)」を返すこと（境界値: 上限値）', () => {
      const result = awardForRank(20);
      expect(result).toEqual({ 賞: '金賞', 賞キー: 'gold' });
    });

    test('21位は「銀賞 (silver)」を返すこと（境界値: 切り替わり直後）', () => {
      const result = awardForRank(21);
      expect(result).toEqual({ 賞: '銀賞', 賞キー: 'silver' });
    });

    test('50位は「銀賞 (silver)」、51位は「銅賞 (bronze)」を返すこと', () => {
      expect(awardForRank(50)).toEqual({ 賞: '銀賞', 賞キー: 'silver' });
      expect(awardForRank(51)).toEqual({ 賞: '銅賞', 賞キー: 'bronze' });
    });

    test('100位は「銅賞 (bronze)」、101位は「期待賞 (expect)」を返すこと', () => {
      expect(awardForRank(100)).toEqual({ 賞: '銅賞', 賞キー: 'bronze' });
      expect(awardForRank(101)).toEqual({ 賞: '期待賞', 賞キー: 'expect' });
    });

    test('150位は「期待賞 (expect)」、151位は「支給無し (none)」を返すこと', () => {
      expect(awardForRank(150)).toEqual({ 賞: '期待賞', 賞キー: 'expect' });
      expect(awardForRank(151)).toEqual({ 賞: '支給無し', 賞キー: 'none' });
    });

    test('大きな順位（例: 9999位）でも「支給無し (none)」を返すこと', () => {
      expect(awardForRank(9999)).toEqual({ 賞: '支給無し', 賞キー: 'none' });
    });
  });

  // ===== 2. カスタムマスター（基準pt.csv由来など）を用いた検証 =====
  describe('カスタム賞判定マスターの適用（第2引数あり）', () => {
    const customMaster = [
      { maxRank: 3, 賞: '特別賞', 賞キー: 'special' },
      { maxRank: 10, 賞: '入賞', 賞キー: 'prize' },
      { maxRank: Infinity, 賞: '対象外', 賞キー: 'out' },
    ];

    test('カスタムマスターの定義に従って正しく判定されること', () => {
      expect(awardForRank(2, customMaster)).toEqual({ 賞: '特別賞', 賞キー: 'special' });
      expect(awardForRank(3, customMaster)).toEqual({ 賞: '特別賞', 賞キー: 'special' });
      expect(awardForRank(4, customMaster)).toEqual({ 賞: '入賞', 賞キー: 'prize' });
      expect(awardForRank(100, customMaster)).toEqual({ 賞: '対象外', 賞キー: 'out' });
    });
  });

  // ===== 3. 異常系・フォールバック（空配列や不適切な引数）の検証 =====
  describe('異常系およびフォールバック処理', () => {
    test('空配列 `[]` が渡された場合、デフォルトマスターにフォールバックすること', () => {
      const result = awardForRank(1, []);
      expect(result).toEqual({ 賞: 'トップ賞', 賞キー: 'top' });
    });

    test('配列以外の不正な値（nullやオブジェクト等）が渡された場合もデフォルトにフォールバックすること', () => {
      expect(awardForRank(1, null)).toEqual({ 賞: 'トップ賞', 賞キー: 'top' });
      expect(awardForRank(1, "invalid_master")).toEqual({ 賞: 'トップ賞', 賞キー: 'top' });
    });
  });
});

describe('aggregate.js - getDepartmentName() の単体網羅テスト', () => {

  // ===== 1. 正常系：有効な部署マスターが存在 =====
  describe('正常系：departmentMaster.items に該当する deptCd が存在', () => {
    const validMaster = {
      items: [
        { deptCd: 'D001', deptName: '営業部' },
        { deptCd: 'D002', deptName: '企画部' },
        { deptCd: 'D003', deptName: '技術部' },
      ]
    };

    test('UT-01: 有効な deptCd を渡した場合、対応する部署名を返すこと', () => {
      expect(getDepartmentName('D001', validMaster)).toBe('営業部');
      expect(getDepartmentName('D002', validMaster)).toBe('企画部');
      expect(getDepartmentName('D003', validMaster)).toBe('技術部');
    });

    test('UT-02: 最初の項目と最後の項目を正確に取得できること', () => {
      expect(getDepartmentName('D001', validMaster)).toBe('営業部');
      expect(getDepartmentName('D003', validMaster)).toBe('技術部');
    });
  });

  // ===== 2. deptCd が空/null/undefined の場合 =====
  describe('deptCd が不正な値', () => {
    const validMaster = {
      items: [
        { deptCd: 'D001', deptName: '営業部' }
      ]
    };

    test('UT-03: deptCd が空文字列の場合、プレースホルダー「？」を返すこと', () => {
      expect(getDepartmentName('', validMaster)).toBe('？');
    });

    test('UT-04: deptCd が null の場合、プレースホルダー「？」を返すこと', () => {
      expect(getDepartmentName(null, validMaster)).toBe('？');
    });

    test('UT-05: deptCd が undefined の場合、プレースホルダー「？」を返すこと', () => {
      expect(getDepartmentName(undefined, validMaster)).toBe('？');
    });

    test('UT-06: deptCd がスペースのみの場合、「部署マスタ未登録」を返すこと（スペースは有効な文字として扱われるため）', () => {
      expect(getDepartmentName('   ', validMaster)).toBe('部署マスタ未登録');
    });
  });

  // ===== 3. departmentMaster が null/undefined の場合 =====
  describe('departmentMaster が null または undefined', () => {
    test('UT-07: departmentMaster が null の場合、プレースホルダー「部署マスタ未登録」を返すこと', () => {
      expect(getDepartmentName('D001', null)).toBe('部署マスタ未登録');
    });

    test('UT-08: departmentMaster が undefined の場合、プレースホルダー「部署マスタ未登録」を返すこと', () => {
      expect(getDepartmentName('D001', undefined)).toBe('部署マスタ未登録');
    });
  });

  // ===== 4. departmentMaster に items プロパティが存在しない場合 =====
  describe('departmentMaster.items が存在しない', () => {
    test('UT-09: departmentMaster が空オブジェクト {} の場合、プレースホルダー「部署マスタ未登録」を返すこと', () => {
      expect(getDepartmentName('D001', {})).toBe('部署マスタ未登録');
    });

    test('UT-10: departmentMaster.items が undefined の場合、プレースホルダー「部署マスタ未登録」を返すこと', () => {
      expect(getDepartmentName('D001', { items: undefined })).toBe('部署マスタ未登録');
    });

    test('UT-11: departmentMaster.items が null の場合、プレースホルダー「部署マスタ未登録」を返すこと', () => {
      expect(getDepartmentName('D001', { items: null })).toBe('部署マスタ未登録');
    });
  });

  // ===== 5. departmentMaster.items が空配列の場合 =====
  describe('departmentMaster.items が空配列', () => {
    test('UT-12: items が空配列 [] の場合、プレースホルダー「部署マスタ未登録」を返すこと', () => {
      expect(getDepartmentName('D001', { items: [] })).toBe('部署マスタ未登録');
    });
  });

  // ===== 6. 検索対象の deptCd が items に存在しない場合 =====
  describe('deptCd が items に存在しない', () => {
    const validMaster = {
      items: [
        { deptCd: 'D001', deptName: '営業部' },
        { deptCd: 'D002', deptName: '企画部' }
      ]
    };

    test('UT-13: 登録されていない deptCd を検索した場合、プレースホルダー「部署マスタ未登録」を返すこと', () => {
      expect(getDepartmentName('D999', validMaster)).toBe('部署マスタ未登録');
    });

    test('UT-14: 異なるケースの deptCd は区別されること（大文字・小文字の厳密性）', () => {
      expect(getDepartmentName('d001', validMaster)).toBe('部署マスタ未登録');
      expect(getDepartmentName('D001', validMaster)).toBe('営業部');
    });

    test('UT-15: 先頭末尾スペース付きの deptCd は完全一致で検索されること', () => {
      expect(getDepartmentName(' D001 ', validMaster)).toBe('部署マスタ未登録');
      expect(getDepartmentName('D001', validMaster)).toBe('営業部');
    });
  });

  // ===== 7. deptItem.deptName が null/undefined の場合 =====
  describe('マスター内の deptName が不正な値', () => {
    test('UT-16: マスター内で deptName が undefined の場合、プレースホルダー「部署マスタ未登録」を返すこと', () => {
      const malformedMaster = {
        items: [
          { deptCd: 'D001', deptName: undefined },
          { deptCd: 'D002', deptName: '企画部' }
        ]
      };
      expect(getDepartmentName('D001', malformedMaster)).toBe('部署マスタ未登録');
      expect(getDepartmentName('D002', malformedMaster)).toBe('企画部');
    });

    test('UT-17: マスター内で deptName が null の場合、プレースホルダー「部署マスタ未登録」を返すこと', () => {
      const malformedMaster = {
        items: [
          { deptCd: 'D001', deptName: null },
          { deptCd: 'D002', deptName: '企画部' }
        ]
      };
      expect(getDepartmentName('D001', malformedMaster)).toBe('部署マスタ未登録');
    });

    test('UT-18: マスター内で deptName が空文字列の場合、プレースホルダー「部署マスタ未登録」を返すこと', () => {
      const malformedMaster = {
        items: [
          { deptCd: 'D001', deptName: '' },
          { deptCd: 'D002', deptName: '企画部' }
        ]
      };
      expect(getDepartmentName('D001', malformedMaster)).toBe('部署マスタ未登録');
    });
  });

  // ===== 8. 複合的なエッジケース =====
  describe('複合的なエッジケース', () => {
    test('UT-19: 大量の項目を含むマスターでも正確に検索できること', () => {
      const largeMaster = {
        items: Array.from({ length: 100 }, (_, i) => ({
          deptCd: `D${String(i + 1).padStart(3, '0')}`,
          deptName: `部署${i + 1}`
        }))
      };
      expect(getDepartmentName('D001', largeMaster)).toBe('部署1');
      expect(getDepartmentName('D050', largeMaster)).toBe('部署50');
      expect(getDepartmentName('D100', largeMaster)).toBe('部署100');
      expect(getDepartmentName('D101', largeMaster)).toBe('部署マスタ未登録');
    });

    test('UT-21: deptName に特殊文字や日本語を含む場合でも正確に返すこと', () => {
      const masterWithSpecialChars = {
        items: [
          { deptCd: 'D001', deptName: '営業部 東京' },
          { deptCd: 'D002', deptName: 'R&D（研究開発）' },
          { deptCd: 'D003', deptName: '顧客サポート/カスタマーサクセス' }
        ]
      };
      expect(getDepartmentName('D001', masterWithSpecialChars)).toBe('営業部 東京');
      expect(getDepartmentName('D002', masterWithSpecialChars)).toBe('R&D（研究開発）');
      expect(getDepartmentName('D003', masterWithSpecialChars)).toBe('顧客サポート/カスタマーサクセス');
    });
  });

  // ===== 9. コンソール出力の検証（警告とログ） =====
  describe('コンソール出力（警告とログ）', () => {
    beforeEach(() => {
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      jest.spyOn(console, 'info').mockImplementation(() => {});
    });

    afterEach(() => {
      console.warn.mockRestore();
      console.info.mockRestore();
    });

    test('UT-22: deptCd が空の場合、警告ログが出力されること', () => {
      getDepartmentName('', { items: [{ deptCd: 'D001', deptName: '営業部' }] });
      expect(console.warn).toHaveBeenCalledWith('[WARNING] 部署コードが空です');
    });

    test('UT-23: deptCd が未登録の場合、情報ログが出力されること', () => {
      getDepartmentName('D999', { items: [{ deptCd: 'D001', deptName: '営業部' }] });
      expect(console.info).toHaveBeenCalledWith('[INFO] 部署コード D999 が department_master.json に存在しません → "部署マスタ未登録" を使用');
    });

    test('UT-24: 複数回呼び出した場合でも各回ログが出力されること', () => {
      getDepartmentName('D999', { items: [] });
      getDepartmentName('D888', { items: [] });
      expect(console.info).toHaveBeenCalledTimes(2);
    });
  });
});