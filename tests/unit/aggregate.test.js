const { awardForRank, getDepartmentName, getManagerBonus, isEligible, createTargetJudge, buildRanking } = require('../../src/scoring/aggregate');
const { COL } = require('../../src/scoring/aggregate');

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

describe('aggregate.js - getManagerBonus() の単体網羅テスト', () => {

  // ===== 1. 正常系：上長加点の正常取得 =====
  describe('正常系：上長加点を正常に取得', () => {
    test('UT-G01: overrides に上長加点がある場合、overrides から取得すること（優先度1）', () => {
      const empId = 'E001';
      const employeeOverrides = {
        E001: { johoKaten: 10 }
      };
      expect(getManagerBonus(empId, employeeOverrides)).toBe(10);
    });

    test('UT-G02: employee_master に上長加点がある場合（overrides にない）、employee_master から取得すること（優先度2）', () => {
      const empId = 'E002';
      const employeeMaster = {
        employees: {
          E002: { jocho_katen: 15 }
        }
      };
      expect(getManagerBonus(empId, undefined, employeeMaster)).toBe(15);
    });

    test('UT-G03: overrides と employee_master 両方に値がある場合、overrides を優先すること', () => {
      const empId = 'E003';
      const employeeOverrides = {
        E003: { johoKaten: 20 }
      };
      const employeeMaster = {
        employees: {
          E003: { jocho_katen: 5 }
        }
      };
      expect(getManagerBonus(empId, employeeOverrides, employeeMaster)).toBe(20);
    });

    test('UT-G04: 正の上長加点（上限値 30）を返すこと', () => {
      const empId = 'E004';
      const employeeOverrides = {
        E004: { johoKaten: 30 }
      };
      expect(getManagerBonus(empId, employeeOverrides)).toBe(30);
    });

    test('UT-G05: 負の上長加点（下限値 -30）を返すこと', () => {
      const empId = 'E005';
      const employeeOverrides = {
        E005: { johoKaten: -30 }
      };
      expect(getManagerBonus(empId, employeeOverrides)).toBe(-30);
    });

    test('UT-G06: 0を上長加点として返すこと', () => {
      const empId = 'E006';
      const employeeOverrides = {
        E006: { johoKaten: 0 }
      };
      expect(getManagerBonus(empId, employeeOverrides)).toBe(0);
    });
  });

  // ===== 2. empId が不正な値の場合 =====
  describe('empId が不正な値', () => {
    test('UT-G07: empId が空文字列の場合、0を返すこと', () => {
      const employeeOverrides = {
        '': { johoKaten: 10 }
      };
      expect(getManagerBonus('', employeeOverrides)).toBe(0);
    });

    test('UT-G08: empId が null の場合、0を返すこと', () => {
      const employeeOverrides = {
        null: { johoKaten: 10 }
      };
      expect(getManagerBonus(null, employeeOverrides)).toBe(0);
    });

    test('UT-G09: empId が undefined の場合、0を返すこと', () => {
      expect(getManagerBonus(undefined)).toBe(0);
    });
  });

  // ===== 2-2. 保存形式(johoKaten)と旧キー(jocho_katen)の読み取り順 =====
  describe('overrides の上長加点キー', () => {
    test('UT-G12: johoKaten と jocho_katen が両方ある場合、johoKaten を優先すること', () => {
      const employeeOverrides = {
        E010: { johoKaten: 7, jocho_katen: 3 }
      };
      expect(getManagerBonus('E010', employeeOverrides)).toBe(7);
    });

    test('UT-G13: 旧キー jocho_katen のみの overrides から値を取得すること', () => {
      const employeeOverrides = {
        E011: { jocho_katen: -4 }
      };
      expect(getManagerBonus('E011', employeeOverrides)).toBe(-4);
    });
  });

  // ===== 3. 上長加点の値が不正な場合 =====
  describe('上長加点の値が不正な場合', () => {
    test('UT-G10: overrides の johoKaten が NaN の場合、0を返すこと', () => {
      const empId = 'E007';
      const employeeOverrides = {
        E007: { johoKaten: NaN }
      };
      expect(getManagerBonus(empId, employeeOverrides)).toBe(0);
    });

    test('UT-G11: overrides の johoKaten が Infinity の場合、0を返すこと', () => {
      const empId = 'E008';
      const employeeOverrides = {
        E008: { johoKaten: Infinity }
      };
      expect(getManagerBonus(empId, employeeOverrides)).toBe(0);
    });

    test('UT-G12: overrides の johoKaten が -Infinity の場合、0を返すこと', () => {
      const empId = 'E009';
      const employeeOverrides = {
        E009: { johoKaten: -Infinity }
      };
      expect(getManagerBonus(empId, employeeOverrides)).toBe(0);
    });

    test('UT-G13: employee_master の jocho_katen が NaN の場合、0を返すこと', () => {
      const empId = 'E010';
      const employeeMaster = {
        employees: {
          E010: { jocho_katen: NaN }
        }
      };
      expect(getManagerBonus(empId, undefined, employeeMaster)).toBe(0);
    });

    test('UT-G14: overrides の johoKaten が未定義（undefined）の場合、0を返すこと（デフォルト 0 を使用）', () => {
      const empId = 'E011';
      const employeeOverrides = {
        E011: { johoKaten: undefined }
      };
      expect(getManagerBonus(empId, employeeOverrides)).toBe(0);
    });

    test('UT-G15: overrides に johoKaten プロパティが存在しない場合、0を返すこと（デフォルト 0 を使用）', () => {
      const empId = 'E012';
      const employeeOverrides = {
        E012: {}
      };
      expect(getManagerBonus(empId, employeeOverrides)).toBe(0);
    });
  });

  // ===== 4. employeeOverrides が不正な値の場合 =====
  describe('employeeOverrides が不正な値', () => {
    test('UT-G16: employeeOverrides が null の場合、employee_master を参照すること', () => {
      const empId = 'E013';
      const employeeMaster = {
        employees: {
          E013: { jocho_katen: 5 }
        }
      };
      expect(getManagerBonus(empId, null, employeeMaster)).toBe(5);
    });

    test('UT-G17: employeeOverrides が undefined の場合、employee_master を参照すること', () => {
      const empId = 'E014';
      const employeeMaster = {
        employees: {
          E014: { jocho_katen: 8 }
        }
      };
      expect(getManagerBonus(empId, undefined, employeeMaster)).toBe(8);
    });

    test('UT-G18: employeeOverrides が空オブジェクト {} の場合、employee_master を参照すること', () => {
      const empId = 'E015';
      const employeeMaster = {
        employees: {
          E015: { jocho_katen: 12 }
        }
      };
      expect(getManagerBonus(empId, {}, employeeMaster)).toBe(12);
    });

    test('UT-G19: employeeOverrides に該当 empId がない場合、employee_master を参照すること', () => {
      const empId = 'E016';
      const employeeOverrides = {
        E999: { johoKaten: 100 }
      };
      const employeeMaster = {
        employees: {
          E016: { jocho_katen: 3 }
        }
      };
      expect(getManagerBonus(empId, employeeOverrides, employeeMaster)).toBe(3);
    });
  });

  // ===== 5. employeeMaster が不正な値の場合 =====
  describe('employeeMaster が不正な値', () => {
    test('UT-G20: employeeMaster が null の場合、0を返すこと', () => {
      const empId = 'E017';
      expect(getManagerBonus(empId, undefined, null)).toBe(0);
    });

    test('UT-G21: employeeMaster が undefined の場合、0を返すこと', () => {
      const empId = 'E018';
      expect(getManagerBonus(empId, undefined, undefined)).toBe(0);
    });

    test('UT-G22: employeeMaster が空オブジェクト {} の場合、0を返すこと', () => {
      const empId = 'E019';
      expect(getManagerBonus(empId, undefined, {})).toBe(0);
    });

    test('UT-G23: employeeMaster.employees が undefined の場合、0を返すこと', () => {
      const empId = 'E020';
      const employeeMaster = {
        employees: undefined
      };
      expect(getManagerBonus(empId, undefined, employeeMaster)).toBe(0);
    });

    test('UT-G24: employeeMaster.employees が null の場合、0を返すこと', () => {
      const empId = 'E021';
      const employeeMaster = {
        employees: null
      };
      expect(getManagerBonus(empId, undefined, employeeMaster)).toBe(0);
    });

    test('UT-G25: employeeMaster.employees に該当 empId がない場合、0を返すこと', () => {
      const empId = 'E022';
      const employeeMaster = {
        employees: {
          E999: { jocho_katen: 100 }
        }
      };
      expect(getManagerBonus(empId, undefined, employeeMaster)).toBe(0);
    });
  });

  // ===== 6. デフォルト引数の処理 =====
  describe('デフォルト引数の処理', () => {
    test('UT-G26: 引数が empId のみの場合、デフォルト {} で動作し、0を返すこと', () => {
      expect(getManagerBonus('E023')).toBe(0);
    });

    test('UT-G27: 引数が empId と employeeOverrides のみの場合、デフォルト {} で動作すること', () => {
      const empId = 'E024';
      const employeeOverrides = {
        E024: { johoKaten: 7 }
      };
      expect(getManagerBonus(empId, employeeOverrides)).toBe(7);
    });
  });
});

describe('aggregate.js - isEligible() の単体網羅テスト', () => {

  // ===== 1. 正常系：対象FLGが「1」の場合 =====
  describe('正常系：対象FLGが「1」の場合、true を返す', () => {
    test('UT-E01: 対象FLGが「1」の場合、true を返すこと', () => {
      const record = {
        [COL.targetFlg]: '1'
      };
      expect(isEligible(record)).toBe(true);
    });

    test('UT-E02: 対象FLGが先頭スペース付き「 1」の場合、trim() で処理されて true を返すこと', () => {
      const record = {
        [COL.targetFlg]: ' 1'
      };
      expect(isEligible(record)).toBe(true);
    });

    test('UT-E03: 対象FLGが末尾スペース付き「1 」の場合、trim() で処理されて true を返すこと', () => {
      const record = {
        [COL.targetFlg]: '1 '
      };
      expect(isEligible(record)).toBe(true);
    });

    test('UT-E04: 対象FLGが両側スペース付き「 1 」の場合、trim() で処理されて true を返すこと', () => {
      const record = {
        [COL.targetFlg]: '  1  '
      };
      expect(isEligible(record)).toBe(true);
    });

    test('UT-E05: 対象FLGが数値 1 の場合、String() で文字列化されて true を返すこと', () => {
      const record = {
        [COL.targetFlg]: 1
      };
      expect(isEligible(record)).toBe(true);
    });
  });

  // ===== 2. 対象FLGが「0」の場合、false を返す =====
  describe('対象FLGが「0」の場合、false を返す', () => {
    test('UT-E06: 対象FLGが「0」の場合、false を返すこと', () => {
      const record = {
        [COL.targetFlg]: '0'
      };
      expect(isEligible(record)).toBe(false);
    });

    test('UT-E07: 対象FLGが「0 」（スペース付き）の場合、false を返すこと', () => {
      const record = {
        [COL.targetFlg]: '0 '
      };
      expect(isEligible(record)).toBe(false);
    });

    test('UT-E08: 対象FLGが数値 0 の場合、false を返すこと', () => {
      const record = {
        [COL.targetFlg]: 0
      };
      expect(isEligible(record)).toBe(false);
    });
  });

  // ===== 3. 対象FLGが不正な値の場合、false を返す =====
  describe('対象FLGが不正な値の場合、false を返す', () => {
    test('UT-E09: 対象FLGが null の場合、false を返すこと', () => {
      const record = {
        [COL.targetFlg]: null
      };
      expect(isEligible(record)).toBe(false);
    });

    test('UT-E10: 対象FLGが undefined の場合、false を返すこと', () => {
      const record = {
        [COL.targetFlg]: undefined
      };
      expect(isEligible(record)).toBe(false);
    });

    test('UT-E11: 対象FLGが空文字列「」の場合、false を返すこと', () => {
      const record = {
        [COL.targetFlg]: ''
      };
      expect(isEligible(record)).toBe(false);
    });

    test('UT-E12: 対象FLGが「11」の場合、正確に「1」のみという条件に不一致のため false を返すこと', () => {
      const record = {
        [COL.targetFlg]: '11'
      };
      expect(isEligible(record)).toBe(false);
    });

    test('UT-E13: 対象FLGが「1.0」の場合、false を返すこと（正確に「1」のみ）', () => {
      const record = {
        [COL.targetFlg]: '1.0'
      };
      expect(isEligible(record)).toBe(false);
    });

    test('UT-E14: 対象FLGが「 10 」の場合、false を返すこと（正確に「1」のみ）', () => {
      const record = {
        [COL.targetFlg]: ' 10 '
      };
      expect(isEligible(record)).toBe(false);
    });

    test('UT-E15: 対象FLGが「yes」の場合、false を返すこと', () => {
      const record = {
        [COL.targetFlg]: 'yes'
      };
      expect(isEligible(record)).toBe(false);
    });

    test('UT-E16: 対象FLGが「true」の場合、false を返すこと', () => {
      const record = {
        [COL.targetFlg]: 'true'
      };
      expect(isEligible(record)).toBe(false);
    });

    test('UT-E17: 対象FLGが 2 以上の数値の場合、false を返すこと', () => {
      const record = {
        [COL.targetFlg]: 2
      };
      expect(isEligible(record)).toBe(false);
    });
  });

  // ===== 4. record が不正な値の場合 =====
  describe('record が不正な値の場合', () => {
    test('UT-E18: record が null の場合、エラーが発生すること（対象FLG キー参照時）', () => {
      expect(() => isEligible(null)).toThrow();
    });

    test('UT-E19: record が undefined の場合、エラーが発生すること（対象FLG キー参照時）', () => {
      expect(() => isEligible(undefined)).toThrow();
    });

    test('UT-E20: record が空オブジェクト {} で、対象FLG キーが存在しない場合、false を返すこと', () => {
      const record = {};
      expect(isEligible(record)).toBe(false);
    });

    test('UT-E21: record が { 対象FLG: undefined } の場合、false を返すこと', () => {
      const record = {
        [COL.targetFlg]: undefined
      };
      expect(isEligible(record)).toBe(false);
    });
  });

  // ===== 5. COL.targetFlg キー参照の動作 =====
  describe('COL.targetFlg キー参照の動作', () => {
    test('UT-E22: COL.targetFlg キー（「対象FLG」）で正確にアクセスされること', () => {
      const record = {
        '対象FLG': '1'
      };
      expect(isEligible(record)).toBe(true);
    });

    test('UT-E23: 誤ったキー名（例：「対象フラグ」）では認識されない場合、false を返すこと', () => {
      const record = {
        '対象フラグ': '1'
      };
      expect(isEligible(record)).toBe(false);
    });
  });

  // ===== 6. 複合的なエッジケース =====
  describe('複合的なエッジケース', () => {
    test('UT-E24: 対象FLGの値が多くのスペース「   1   」の場合、true を返すこと', () => {
      const record = {
        [COL.targetFlg]: '   1   '
      };
      expect(isEligible(record)).toBe(true);
    });

    test('UT-E25: 対象FLGの値がタブを含む「\\t1\\t」の場合、trim() で処理されて true を返すこと', () => {
      const record = {
        [COL.targetFlg]: '\t1\t'
      };
      expect(isEligible(record)).toBe(true);
    });

    test('UT-E26: 対象FLGの値が改行を含む「\\n1」の場合、trim() で処理されて true を返すこと', () => {
      const record = {
        [COL.targetFlg]: '\n1'
      };
      expect(isEligible(record)).toBe(true);
    });

    test('UT-E27: 複数の工番を持つレコードでも、対象FLG フィールドだけが検査されること', () => {
      const record = {
        '工番': 'W001',
        '社員番号': 'E001',
        [COL.targetFlg]: '1'
      };
      expect(isEligible(record)).toBe(true);
    });
  });
});

describe('aggregate.js - createTargetJudge() の単体網羅テスト', () => {

  // ===== 1. 初期化とエラーハンドリング =====
  describe('初期化とエラーハンドリング', () => {
    test('UT-C01: 正常な unifiedStore で、3つのメソッドを持つオブジェクトが返されること', () => {
      const unifiedStore = {
        masters: {
          targetFlags: {}
        },
        overrides: {
          projects: {}
        }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(typeof judge.isEmployeeTarget).toBe('function');
      expect(typeof judge.isWorkTarget).toBe('function');
      expect(typeof judge.getManagerBonus).toBe('function');
    });

    test('UT-C02: unifiedStore が null の場合、エラーが発生すること', () => {
      expect(() => createTargetJudge(null)).toThrow('createTargetJudge: unifiedStore structure is invalid');
    });

    test('UT-C03: unifiedStore が undefined の場合、エラーが発生すること', () => {
      expect(() => createTargetJudge(undefined)).toThrow('createTargetJudge: unifiedStore structure is invalid');
    });

    test('UT-C04: unifiedStore.masters が undefined の場合、エラーが発生すること', () => {
      const unifiedStore = {
        masters: undefined,
        overrides: { projects: {} }
      };
      expect(() => createTargetJudge(unifiedStore)).toThrow('createTargetJudge: unifiedStore structure is invalid');
    });

    test('UT-C05: unifiedStore.overrides が undefined の場合、エラーが発生すること', () => {
      const unifiedStore = {
        masters: { targetFlags: {} },
        overrides: undefined
      };
      expect(() => createTargetJudge(unifiedStore)).toThrow('createTargetJudge: unifiedStore structure is invalid');
    });

    test('UT-C06: unifiedStore.masters.targetFlags が undefined の場合、空オブジェクトで初期化されること', () => {
      const unifiedStore = {
        masters: {
          targetFlags: undefined
        },
        overrides: {
          projects: {}
        }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.isEmployeeTarget('E001')).toBe(true);  // デフォルト: 対象
    });

    test('UT-C07: unifiedStore.overrides.projects が undefined の場合、空オブジェクトで初期化されること', () => {
      const unifiedStore = {
        masters: {
          targetFlags: {}
        },
        overrides: {
          projects: undefined
        }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.isWorkTarget('E001', 'W001', '1')).toBe(true);  // CSV値で判定
    });

    test('UT-C08: unifiedStore.masters が空オブジェクト {} の場合、エラーが発生すること', () => {
      const unifiedStore = {
        masters: {},
        overrides: { projects: {} }
      };
      expect(() => createTargetJudge(unifiedStore)).not.toThrow();  // masters 自体は存在するので OK
    });
  });

  // ===== 2. isEmployeeTarget() メソッドのテスト =====
  describe('isEmployeeTarget() メソッド', () => {
    test('UT-E01: targetFlags に該当社員が存在し、isTarget が true の場合、true を返すこと', () => {
      const unifiedStore = {
        masters: {
          targetFlags: {
            E001: { isTarget: true }
          }
        },
        overrides: { projects: {} }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.isEmployeeTarget('E001')).toBe(true);
    });

    test('UT-E02: targetFlags に該当社員が存在し、isTarget が false の場合、false を返すこと', () => {
      const unifiedStore = {
        masters: {
          targetFlags: {
            E002: { isTarget: false }
          }
        },
        overrides: { projects: {} }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.isEmployeeTarget('E002')).toBe(false);
    });

    test('UT-E03: targetFlags に該当社員が存在しない場合、デフォルト true を返すこと', () => {
      const unifiedStore = {
        masters: {
          targetFlags: {
            E001: { isTarget: false }
          }
        },
        overrides: { projects: {} }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.isEmployeeTarget('E999')).toBe(true);  // 存在しない社員
    });

    test('UT-E04: targetFlags が空オブジェクト {} の場合、デフォルト true を返すこと', () => {
      const unifiedStore = {
        masters: {
          targetFlags: {}
        },
        overrides: { projects: {} }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.isEmployeeTarget('E001')).toBe(true);
    });

    test('UT-E05: targetFlags に社員がありますが、isTarget が undefined の場合、true を返すこと（!== false）', () => {
      const unifiedStore = {
        masters: {
          targetFlags: {
            E005: { isTarget: undefined }
          }
        },
        overrides: { projects: {} }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.isEmployeeTarget('E005')).toBe(true);
    });

    test('UT-E06: targetFlags に社員がありますが、isTarget が null の場合、true を返すこと（!== false）', () => {
      const unifiedStore = {
        masters: {
          targetFlags: {
            E006: { isTarget: null }
          }
        },
        overrides: { projects: {} }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.isEmployeeTarget('E006')).toBe(true);
    });

    test('UT-E07: targetFlags に社員がありますが、isTarget が 0 の場合、true を返すこと（0 !== false）', () => {
      const unifiedStore = {
        masters: {
          targetFlags: {
            E007: { isTarget: 0 }
          }
        },
        overrides: { projects: {} }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.isEmployeeTarget('E007')).toBe(true);
    });

    test('UT-E08: 複数の社員が targetFlags に登録されている場合、各々を正確に判定できること', () => {
      const unifiedStore = {
        masters: {
          targetFlags: {
            E001: { isTarget: true },
            E002: { isTarget: false },
            E003: { isTarget: true }
          }
        },
        overrides: { projects: {} }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.isEmployeeTarget('E001')).toBe(true);
      expect(judge.isEmployeeTarget('E002')).toBe(false);
      expect(judge.isEmployeeTarget('E003')).toBe(true);
      expect(judge.isEmployeeTarget('E999')).toBe(true);
    });
  });

  // ===== 3. isWorkTarget() メソッドのテスト =====
  describe('isWorkTarget() メソッド', () => {
    test('UT-W01: projectOverrides に設定があり、isTarget が true の場合、true を返すこと', () => {
      const unifiedStore = {
        masters: { targetFlags: {} },
        overrides: {
          projects: {
            E001: {  // 社員をキーにした構造
              projects: {
                W001: {
                  isTarget: true
                }
              }
            }
          }
        }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.isWorkTarget('E001', 'W001', '0')).toBe(true);  // overrides が優先
    });

    test('UT-W02: projectOverrides に設定があり、isTarget が false の場合、false を返すこと', () => {
      const unifiedStore = {
        masters: { targetFlags: {} },
        overrides: {
          projects: {
            E002: {
              projects: {
                W001: {
                  isTarget: false
                }
              }
            }
          }
        }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.isWorkTarget('E002', 'W001', '1')).toBe(false);  // overrides が優先
    });

    test('UT-W03: projectOverrides に設定がなく、csvIsEligible が "1" の場合、true を返すこと', () => {
      const unifiedStore = {
        masters: { targetFlags: {} },
        overrides: { projects: {} }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.isWorkTarget('E001', 'W001', '1')).toBe(true);
    });

    test('UT-W04: projectOverrides に設定がなく、csvIsEligible が "0" の場合、false を返すこと', () => {
      const unifiedStore = {
        masters: { targetFlags: {} },
        overrides: { projects: {} }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.isWorkTarget('E001', 'W001', '0')).toBe(false);
    });

    test('UT-W05: projectOverrides に該当社員がなく、csvIsEligible が "1" の場合、true を返すこと', () => {
      const unifiedStore = {
        masters: { targetFlags: {} },
        overrides: {
          projects: {
            E999: {
              projects: {
                W001: { isTarget: false }
              }
            }
          }
        }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.isWorkTarget('E001', 'W001', '1')).toBe(true);  // CSV値で判定
    });

    test('UT-W06: projectOverrides の projects に該当工番がない場合、CSV値で判定すること', () => {
      const unifiedStore = {
        masters: { targetFlags: {} },
        overrides: {
          projects: {
            E001: {
              projects: {
                W002: { isTarget: false }
              }
            }
          }
        }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.isWorkTarget('E001', 'W001', '1')).toBe(true);  // 異なる工番なので CSV値
    });

    test('UT-W07: projectOverrides が空の場合、CSV値で判定すること', () => {
      const unifiedStore = {
        masters: { targetFlags: {} },
        overrides: { projects: {} }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.isWorkTarget('E001', 'W001', '1')).toBe(true);
      expect(judge.isWorkTarget('E001', 'W001', '0')).toBe(false);
    });

    test('UT-W08: csvIsEligible が null の場合、false を返すこと', () => {
      const unifiedStore = {
        masters: { targetFlags: {} },
        overrides: { projects: {} }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.isWorkTarget('E001', 'W001', null)).toBe(false);
    });

    test('UT-W09: csvIsEligible が undefined の場合、false を返すこと', () => {
      const unifiedStore = {
        masters: { targetFlags: {} },
        overrides: { projects: {} }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.isWorkTarget('E001', 'W001', undefined)).toBe(false);
    });

    test('UT-W10: projectOverrides の isTarget が undefined の場合、true を返すこと（!== false）', () => {
      const unifiedStore = {
        masters: { targetFlags: {} },
        overrides: {
          projects: {
            E001: {
              projects: {
                W001: {
                  isTarget: undefined
                }
              }
            }
          }
        }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.isWorkTarget('E001', 'W001', '0')).toBe(true);  // overrides が優先、undefined !== false
    });

    test('UT-W11: projectOverrides の isTarget が null の場合、true を返すこと（!== false）', () => {
      const unifiedStore = {
        masters: { targetFlags: {} },
        overrides: {
          projects: {
            E001: {
              projects: {
                W001: {
                  isTarget: null
                }
              }
            }
          }
        }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.isWorkTarget('E001', 'W001', '0')).toBe(true);  // overrides が優先、null !== false
    });

    test('UT-W12: projectOverrides の projects プロパティがない場合、CSV値で判定すること', () => {
      const unifiedStore = {
        masters: { targetFlags: {} },
        overrides: {
          projects: {
            E001: {}  // projects プロパティなし
          }
        }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.isWorkTarget('E001', 'W001', '1')).toBe(true);  // CSV値で判定
    });

    test('UT-W13: csvIsEligible が "1" 以外（"2", "yes" など）の場合、false を返すこと', () => {
      const unifiedStore = {
        masters: { targetFlags: {} },
        overrides: { projects: {} }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.isWorkTarget('E001', 'W001', '2')).toBe(false);
      expect(judge.isWorkTarget('E001', 'W001', 'yes')).toBe(false);
      expect(judge.isWorkTarget('E001', 'W001', '')).toBe(false);
    });
  });

  // ===== 4. getManagerBonus() メソッドのテスト =====
  describe('getManagerBonus() メソッド（createTargetJudge 内のメソッド）', () => {
    test('UT-MB01: targetFlags に該当社員がいて、johoKaten が設定されている場合、その値を返すこと', () => {
      const unifiedStore = {
        masters: {
          targetFlags: {
            E001: { johoKaten: 10 }
          }
        },
        overrides: { projects: {} }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.getManagerBonus('E001')).toBe(10);
    });

    test('UT-MB02: targetFlags に該当社員がいるが、johoKaten が未設定の場合、0 を返すこと', () => {
      const unifiedStore = {
        masters: {
          targetFlags: {
            E002: { isTarget: true }
          }
        },
        overrides: { projects: {} }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.getManagerBonus('E002')).toBe(0);
    });

    test('UT-MB03: targetFlags に該当社員がいない場合、0 を返すこと', () => {
      const unifiedStore = {
        masters: {
          targetFlags: {
            E001: { johoKaten: 5 }
          }
        },
        overrides: { projects: {} }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.getManagerBonus('E999')).toBe(0);
    });

    test('UT-MB04: targetFlags が空の場合、0 を返すこと', () => {
      const unifiedStore = {
        masters: { targetFlags: {} },
        overrides: { projects: {} }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.getManagerBonus('E001')).toBe(0);
    });

    test('UT-MB05: targetFlags の社員データが null の場合、0 を返すこと', () => {
      const unifiedStore = {
        masters: {
          targetFlags: {
            E005: null
          }
        },
        overrides: { projects: {} }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.getManagerBonus('E005')).toBe(0);
    });

    test('UT-MB06: johoKaten が 0 の場合、0 を返すこと（truthy チェックで 0 は false と判定）', () => {
      const unifiedStore = {
        masters: {
          targetFlags: {
            E006: { johoKaten: 0 }
          }
        },
        overrides: { projects: {} }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.getManagerBonus('E006')).toBe(0);
    });

    test('UT-MB07: johoKaten が負の値の場合、その値を返すこと', () => {
      const unifiedStore = {
        masters: {
          targetFlags: {
            E007: { johoKaten: -15 }
          }
        },
        overrides: { projects: {} }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.getManagerBonus('E007')).toBe(-15);
    });

    test('UT-MB08: johoKaten が空文字列の場合、0 を返すこと（truthy チェック）', () => {
      const unifiedStore = {
        masters: {
          targetFlags: {
            E008: { johoKaten: '' }
          }
        },
        overrides: { projects: {} }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.getManagerBonus('E008')).toBe(0);
    });

    test('UT-MB09: 複数の社員の上長加点を各々取得できること', () => {
      const unifiedStore = {
        masters: {
          targetFlags: {
            E001: { johoKaten: 10 },
            E002: { johoKaten: 20 },
            E003: { isTarget: true }  // johoKaten なし
          }
        },
        overrides: { projects: {} }
      };
      const judge = createTargetJudge(unifiedStore);
      expect(judge.getManagerBonus('E001')).toBe(10);
      expect(judge.getManagerBonus('E002')).toBe(20);
      expect(judge.getManagerBonus('E003')).toBe(0);
    });
  });

  // ===== 5. クロスファンクショナルテスト =====
  describe('クロスファンクショナルテスト：複数メソッドの組み合わせ', () => {
    test('UT-CF01: createTargetJudge で生成された judge オブジェクトの各メソッドが独立して動作すること', () => {
      const unifiedStore = {
        masters: {
          targetFlags: {
            E001: { isTarget: true, johoKaten: 5 }
          }
        },
        overrides: {
          projects: {
            E001: {
              projects: {
                W001: { isTarget: false }
              }
            }
          }
        }
      };
      const judge = createTargetJudge(unifiedStore);

      // isEmployeeTarget では対象
      expect(judge.isEmployeeTarget('E001')).toBe(true);

      // isWorkTarget では projectOverrides が優先されて対象外
      expect(judge.isWorkTarget('E001', 'W001', '1')).toBe(false);

      // getManagerBonus では上長加点を取得
      expect(judge.getManagerBonus('E001')).toBe(5);
    });

    test('UT-CF02: 異なる unifiedStore で複数の judge インスタンスを生成しても、相互に干渉しないこと', () => {
      const store1 = {
        masters: {
          targetFlags: {
            E001: { isTarget: true }
          }
        },
        overrides: { projects: {} }
      };

      const store2 = {
        masters: {
          targetFlags: {
            E001: { isTarget: false }
          }
        },
        overrides: { projects: {} }
      };

      const judge1 = createTargetJudge(store1);
      const judge2 = createTargetJudge(store2);

      expect(judge1.isEmployeeTarget('E001')).toBe(true);
      expect(judge2.isEmployeeTarget('E001')).toBe(false);
    });
  });
});

describe('aggregate.js - buildRanking() の単体網羅テスト', () => {

  // 共通のマスターデータ定義
  const createMasters = () => ({
    quality: [
      { minProgress: 0, maxProgress: 50, pt: 5 },
      { minProgress: 50, maxProgress: 75, pt: 10 },
      { minProgress: 75, maxProgress: 100, pt: 15 }
    ],
    scale: [
      { minAmount: 0, maxAmount: 100000, pt: 5 },
      { minAmount: 100000, maxAmount: 200000, pt: 10 },
      { minAmount: 200000, maxAmount: Infinity, pt: 15 }
    ],
    awards: [
      { maxRank: 1, 賞: 'トップ賞', 賞キー: 'top' },
      { maxRank: 20, 賞: '金賞', 賞キー: 'gold' },
      { maxRank: 50, 賞: '銀賞', 賞キー: 'silver' },
      { maxRank: 100, 賞: '銅賞', 賞キー: 'bronze' },
      { maxRank: 150, 賞: '期待賞', 賞キー: 'expect' },
      { maxRank: Infinity, 賞: '支給無し', 賞キー: 'none' }
    ],
    departments: new Map([
      ['D001', '営業部'],
      ['D002', '企画部'],
      ['D003', '技術部']
    ])
  });

  const createEmployeeMaster = () => ({
    employees: {
      'E001': { emp_name: '太郎', dept_cd: 'D001', skill_position: 'PM', target_type: '対象', jocho_katen: 0 },
      'E002': { emp_name: '花子', dept_cd: 'D002', skill_position: 'SE', target_type: '対象', jocho_katen: 0 },
      'E003': { emp_name: '次郎', dept_cd: 'D003', skill_position: 'PL', target_type: '対象外', jocho_katen: 0 }
    }
  });

  describe('buildRanking', () => {
    // ===== 正常系 =====
    describe('正常系', () => {
      test('UT-BR-01: 対象工番のみの社員1名でランキング計算 - 対象工番のみの場合、ランキングが正確に計算される', () => {
      const records = [
        {
          [COL.empId]: 'E001',
          [COL.empName]: '太郎',
          [COL.dept]: 'D001',
          [COL.workNo]: 'W001',
          [COL.project]: '案件A',
          [COL.targetFlg]: '1',
          [COL.progress]: '80',
          [COL.totalHours]: '100',
          [COL.calcHours]: '100'
        }
      ];

      const masters = createMasters();
      const employeeMaster = createEmployeeMaster();
      const departmentMaster = { items: [{ deptCd: 'D001', deptName: '営業部' }] };

      // 新形式で呼び出し（unifiedStore）
      const unifiedStore = {
        masters: {},
        overrides: { employees: {}, projects: {}, outOfScopeReasons: new Map() },
        allWorksWithHours: new Map([
          ['E001', new Map([['W001', { 工番名: '案件A', 時間: '100' }]])]
        ])
      };
      const ranking = buildRanking(records, masters, unifiedStore, employeeMaster, departmentMaster);

      expect(ranking.length).toBe(1);
      expect(ranking[0].社員番号).toBe('E001');
      expect(ranking[0].社員名).toBe('太郎');
      expect(ranking[0].順位).toBe(1);
      expect(ranking[0].不備).toBe(false);
      expect(ranking[0].品質).toBeGreaterThan(0);
      expect(ranking[0].生産性).toBe(100);
      });

      test('UT-BR-02: 対象外工番のみの社員でランキング計算 - 対象外工番のみの場合、不備フラグが立つ', () => {
      const records = [
        {
          [COL.empId]: 'E002',
          [COL.empName]: '花子',
          [COL.dept]: 'D002',
          [COL.workNo]: 'W002',
          [COL.project]: '案件B',
          [COL.targetFlg]: '0',
          [COL.progress]: '50',
          [COL.totalHours]: '50'
        }
      ];

      const masters = createMasters();
      const employeeMaster = createEmployeeMaster();
      const departmentMaster = { items: [{ deptCd: 'D002', deptName: '企画部' }] };

      const ranking = buildRanking(
        records,
        masters,
        {
        masters: {},
        overrides: { employees: {}, projects: {}, outOfScopeReasons: new Map() },
        allWorksWithHours: new Map([
          ['E002', new Map([['W002', { 工番名: '案件B', 時間: '50' }]])]
        ])
      },
        employeeMaster,
        departmentMaster
      );

      expect(ranking.length).toBe(1);
      expect(ranking[0].社員番号).toBe('E002');
      expect(ranking[0].不備).toBe(true);
      expect(ranking[0].品質).toBe(0);
      expect(ranking[0].生産性).toBe(0);
      expect(ranking[0].収益力).toBe(0);
      });

      test('UT-BR-03: 対象工番と対象外工番の混在 - 混在する場合、生産性が (対象時間 / 全時間) で計算される', () => {
      const records = [
        {
          [COL.empId]: 'E001',
          [COL.empName]: '太郎',
          [COL.dept]: 'D001',
          [COL.workNo]: 'W001',
          [COL.project]: '案件A',
          [COL.targetFlg]: '1',
          [COL.progress]: '80',
          [COL.totalHours]: '100'
        },
        {
          [COL.empId]: 'E001',
          [COL.empName]: '太郎',
          [COL.dept]: 'D001',
          [COL.workNo]: 'W002',
          [COL.project]: '案件B',
          [COL.targetFlg]: '0',
          [COL.progress]: '50',
          [COL.totalHours]: '50'
        }
      ];

      const masters = createMasters();
      const employeeMaster = createEmployeeMaster();
      const departmentMaster = { items: [{ deptCd: 'D001', deptName: '営業部' }] };

      const ranking = buildRanking(
        records,
        masters,
        {
        masters: {},
        overrides: { employees: {}, projects: {}, outOfScopeReasons: new Map() },
        allWorksWithHours: new Map([
          ['E001', new Map([['W001', { 工番名: '案件A', 時間: '100' }], ['W002', { 工番名: '案件B', 時間: '50' }]])]
        ])
      },
        employeeMaster,
        departmentMaster
      );

      expect(ranking.length).toBe(1);
      expect(ranking[0].不備).toBe(false);
      // 生産性 = (100 / 150) * 100 = 66.67
      expect(ranking[0].生産性).toBeCloseTo(66.67, 1);
      expect(ranking[0].totalEmployeeHours).toBe(150);
      });

      test('UT-BR-04: 複数社員のランキング計算＋同点処理 - 同点の場合、両者が同じ順位を持つ', () => {
      const records = [
        {
          [COL.empId]: 'E001',
          [COL.empName]: '太郎',
          [COL.dept]: 'D001',
          [COL.workNo]: 'W001',
          [COL.project]: '案件A',
          [COL.targetFlg]: '1',
          [COL.progress]: '50',
          [COL.totalHours]: '100'
        },
        {
          [COL.empId]: 'E002',
          [COL.empName]: '花子',
          [COL.dept]: 'D002',
          [COL.workNo]: 'W002',
          [COL.project]: '案件B',
          [COL.targetFlg]: '1',
          [COL.progress]: '50',
          [COL.totalHours]: '100'
        }
      ];

      const masters = createMasters();
      const employeeMaster = createEmployeeMaster();
      const departmentMaster = { items: [{ deptCd: 'D001', deptName: '営業部' }, { deptCd: 'D002', deptName: '企画部' }] };

      const ranking = buildRanking(
        records,
        masters,
        {
        masters: {},
        overrides: { employees: {}, projects: {}, outOfScopeReasons: new Map() },
        allWorksWithHours: new Map([
          ['E001', new Map([['W001', { 工番名: '案件A', 時間: '100' }]])],
          ['E002', new Map([['W002', { 工番名: '案件B', 時間: '100' }]])]
        ])
      },
        employeeMaster,
        departmentMaster
      );

      expect(ranking.length).toBe(2);
      expect(ranking[0].順位).toBe(ranking[1].順位);
      expect(ranking[0].合計).toBe(ranking[1].合計);
      });

      test('UT-BR-05: 上長加点の加算 - 上長加点が合計に加算される', () => {
      const records = [
        {
          [COL.empId]: 'E001',
          [COL.empName]: '太郎',
          [COL.dept]: 'D001',
          [COL.workNo]: 'W001',
          [COL.project]: '案件A',
          [COL.targetFlg]: '1',
          [COL.progress]: '50',
          [COL.totalHours]: '100'
        }
      ];

      const masters = createMasters();
      const employeeMaster = createEmployeeMaster();
      const departmentMaster = { items: [{ deptCd: 'D001', deptName: '営業部' }] };

      const ranking = buildRanking(
        records,
        masters,
        {
        masters: {},
        overrides: {
          employees: { E001: { jocho_katen: 10 } },
          projects: {},
          outOfScopeReasons: new Map()
        },
        allWorksWithHours: new Map([
          ['E001', new Map([['W001', { 工番名: '案件A', 時間: '100' }]])]
        ])
      },
        employeeMaster,
        departmentMaster
      );

      // 上長加点を考慮した計算
      expect(ranking.length).toBe(1);
      expect(ranking[0].上長加点).toBe(10);
      expect(ranking[0].合計).toBeGreaterThan(0);
      });

      test('UT-BR-06: 賞判定の付与 - 順位に応じた賞が付与される', () => {
      const records = [
        {
          [COL.empId]: 'E001',
          [COL.empName]: '太郎',
          [COL.dept]: 'D001',
          [COL.workNo]: 'W001',
          [COL.project]: '案件A',
          [COL.targetFlg]: '1',
          [COL.progress]: '50',
          [COL.totalHours]: '100'
        }
      ];

      const masters = createMasters();
      const employeeMaster = createEmployeeMaster();
      const departmentMaster = { items: [{ deptCd: 'D001', deptName: '営業部' }] };

      const ranking = buildRanking(
        records,
        masters,
        {
        masters: {},
        overrides: { employees: {}, projects: {}, outOfScopeReasons: new Map() },
        allWorksWithHours: new Map([
          ['E001', new Map([['W001', { 工番名: '案件A', 時間: '100' }]])]
        ])
      },
        employeeMaster,
        departmentMaster
      );

      expect(ranking[0]).toHaveProperty('賞');
      expect(ranking[0]).toHaveProperty('賞キー');
      expect(['top', 'gold', 'silver', 'bronze', 'expect', 'none']).toContain(ranking[0].賞キー);
      });
    });

    // ===== エッジケース =====
    describe('エッジケース', () => {
      test('UT-BR-07: 空のレコード配列 - レコードが空の場合、空の配列が返される', () => {
      const records = [];
      const masters = createMasters();
      const employeeMaster = createEmployeeMaster();
      const departmentMaster = { items: [] };

      const ranking = buildRanking(
        records,
        masters,
        {
        masters: {},
        overrides: { employees: {}, projects: {}, outOfScopeReasons: new Map() },
        allWorksWithHours: new Map([])
      },
        employeeMaster,
        departmentMaster
      );

      expect(ranking).toEqual([]);
      expect(Array.isArray(ranking)).toBe(true);
      });

      test('UT-BR-09: 対工期が空欄・非数値 - 対工期が空欄の場合、0% として計算される', () => {
      const records = [
        {
          [COL.empId]: 'E001',
          [COL.empName]: '太郎',
          [COL.dept]: 'D001',
          [COL.workNo]: 'W001',
          [COL.project]: '案件A',
          [COL.targetFlg]: '1',
          [COL.progress]: '',
          [COL.totalHours]: '100'
        }
      ];

      const masters = createMasters();
      const employeeMaster = createEmployeeMaster();
      const departmentMaster = { items: [{ deptCd: 'D001', deptName: '営業部' }] };

      const ranking = buildRanking(
        records,
        masters,
        {
        masters: {},
        overrides: { employees: {}, projects: {}, outOfScopeReasons: new Map() },
        allWorksWithHours: new Map([
          ['E001', new Map([['W001', { 工番名: '案件A', 時間: '100' }]])]
        ])
      },
        employeeMaster,
        departmentMaster
      );

      expect(ranking.length).toBe(1);
      expect(ranking[0].不備).toBe(false);
      expect(ranking[0].平均対工期).toBe(0);
      });

      test('UT-BR-10: 生産性計算（対象時間/全時間） - 生産性が (対象時間 / 全時間) × 100 で正確に計算される', () => {
      const records = [
        {
          [COL.empId]: 'E001',
          [COL.empName]: '太郎',
          [COL.dept]: 'D001',
          [COL.workNo]: 'W001',
          [COL.project]: '案件A',
          [COL.targetFlg]: '1',
          [COL.progress]: '50',
          [COL.totalHours]: '100'
        },
        {
          [COL.empId]: 'E001',
          [COL.empName]: '太郎',
          [COL.dept]: 'D001',
          [COL.workNo]: 'W002',
          [COL.project]: '案件B',
          [COL.targetFlg]: '0',
          [COL.progress]: '50',
          [COL.totalHours]: '50'
        }
      ];

      const masters = createMasters();
      const employeeMaster = createEmployeeMaster();
      const departmentMaster = { items: [{ deptCd: 'D001', deptName: '営業部' }] };

      const ranking = buildRanking(
        records,
        masters,
        {
        masters: {},
        overrides: { employees: {}, projects: {}, outOfScopeReasons: new Map() },
        allWorksWithHours: new Map([
          ['E001', new Map([['W001', { 工番名: '案件A', 時間: '100' }], ['W002', { 工番名: '案件B', 時間: '50' }]])]
        ])
      },
        employeeMaster,
        departmentMaster
      );

      // 生産性 = (100 / 150) × 100 = 66.67
      expect(ranking[0].生産性).toBeCloseTo(66.67, 1);
      });

      test('UT-BR-20: 小数2桁丸め（round2）の正確性 - ポイント値が小数2桁に正確に丸められる', () => {
      const records = [
        {
          [COL.empId]: 'E001',
          [COL.empName]: '太郎',
          [COL.dept]: 'D001',
          [COL.workNo]: 'W001',
          [COL.project]: '案件A',
          [COL.targetFlg]: '1',
          [COL.progress]: '66.667',
          [COL.totalHours]: '83.334'
        }
      ];

      const masters = createMasters();
      const employeeMaster = createEmployeeMaster();
      const departmentMaster = { items: [{ deptCd: 'D001', deptName: '営業部' }] };

      const ranking = buildRanking(
        records,
        masters,
        {
        masters: {},
        overrides: { employees: {}, projects: {}, outOfScopeReasons: new Map() },
        allWorksWithHours: new Map([
          ['E001', new Map([['W001', { 工番名: '案件A', 時間: '83.334' }]])]
        ])
      },
        employeeMaster,
        departmentMaster
      );

      expect(ranking[0].平均対工期).toBe(66.67);
      // 合計値も小数2桁に丸められていることを確認
      expect(String(ranking[0].合計).split('.')[1]?.length || 0).toBeLessThanOrEqual(2);
      });
    });
  });
});

describe('aggregate.js - buildRanking() 旧形式（13引数）の互換性テスト', () => {
  // 本番（src/rankingService.js）が使っている呼び出し形式。引数の並びは旧形式の定義どおり
  const legacyMasters = () => ({
    quality: [
      { minProgress: 0, maxProgress: 50, pt: 5 },
      { minProgress: 50, maxProgress: 75, pt: 10 },
      { minProgress: 75, maxProgress: 100, pt: 15 }
    ],
    scale: [
      { minAmount: 0, maxAmount: 100000, pt: 5 },
      { minAmount: 100000, maxAmount: 200000, pt: 10 },
      { minAmount: 200000, maxAmount: Infinity, pt: 15 }
    ],
    awards: [
      { maxRank: 1, 賞: 'トップ賞', 賞キー: 'top' },
      { maxRank: Infinity, 賞: '支給無し', 賞キー: 'none' }
    ],
    departments: new Map()
  });

  const legacyRecord = (empId, workNo, targetFlg, progress, totalHours) => ({
    [COL.empId]: empId,
    [COL.empName]: '社員',
    [COL.dept]: 'D001',
    [COL.workNo]: workNo,
    [COL.project]: '案件',
    [COL.targetFlg]: targetFlg,
    [COL.progress]: progress,
    [COL.totalHours]: totalHours,
    [COL.calcHours]: totalHours
  });

  // E001: 対象工番 W001（100h）と対象外工番 W002（50h）。社員マスタの上長加点は 3
  const legacyRecords = () => [
    legacyRecord('E001', 'W001', '1', '80', '100'),
    legacyRecord('E001', 'W002', '0', '60', '50')
  ];
  const legacyHours = () => new Map([
    ['E001', new Map([['W001', { 工番名: '案件A', 時間: '100' }], ['W002', { 工番名: '案件B', 時間: '50' }]])]
  ]);
  const legacyEmployeeMaster = () => ({
    employees: { E001: { emp_name: '太郎', dept_cd: 'D001', target_type: '対象', jocho_katen: 3 } }
  });

  /** 旧形式の 13 引数で呼び出す（既定値を指定して、必要な引数だけ差し替える） */
  const callLegacy = (over = {}) => {
    const a = {
      records: legacyRecords(),
      masters: legacyMasters(),
      excluded: new Set(),
      allWorks: new Map(),
      aiRatings: new Map(),
      validEmployeeIds: new Set(),
      outOfScopeReasons: new Map(),
      employeeMaster: legacyEmployeeMaster(),
      projectOverrides: new Map(),
      allWorksWithHours: legacyHours(),
      employeeOverrides: {},
      departmentMaster: null,
      workDetails: new Map(),
      ...over
    };
    return buildRanking(
      a.records, a.masters, a.excluded, a.allWorks, a.aiRatings, a.validEmployeeIds,
      a.outOfScopeReasons, a.employeeMaster, a.projectOverrides, a.allWorksWithHours,
      a.employeeOverrides, a.departmentMaster, a.workDetails
    );
  };

  test('UT-BR-21: 13 引数で呼び出すと配列を返し、社員の基本項目（社員番号・社員名・順位・不備・生産性）が出力される', () => {
    const ranking = callLegacy();
    expect(ranking.length).toBe(1);
    expect(ranking[0].社員番号).toBe('E001');
    expect(ranking[0].社員名).toBe('太郎');
    expect(ranking[0].順位).toBe(1);
    expect(ranking[0].不備).toBe(false);
    expect(ranking[0].生産性).toBe(66.67);
  });

  test('UT-BR-22: projectOverrides（9 番目）で対象外工番を対象に上書きできる（生産性が 100 になる）', () => {
    const projectOverrides = new Map([['W002', { E001: { isTarget: true } }]]);
    const ranking = callLegacy({ projectOverrides });
    expect(ranking[0].生産性).toBe(100);
  });

  test('UT-BR-23: allWorksWithHours（10 番目）の時間が生産性の分母に使われる（対象外工番の時間を 0 にすると 100%）', () => {
    const allWorksWithHours = new Map([
      ['E001', new Map([['W001', { 工番名: '案件A', 時間: '100' }], ['W002', { 工番名: '案件B', 時間: '0' }]])]
    ]);
    const ranking = callLegacy({ allWorksWithHours });
    expect(ranking[0].生産性).toBe(100);
  });

  test('UT-BR-24: 社員マスタ（8 番目）の上長加点が合計に加算される', () => {
    const ranking = callLegacy();
    expect(ranking[0].上長加点).toBe(3);
    // 合計 = 品質 + 生産性 + 収益力 + 上長加点（15 + 66.67 + 15 + 3）
    expect(ranking[0].合計).toBeCloseTo(99.67, 2);
  });

  test('UT-BR-25: 上長加点は、社員の手修正（employeeOverrides の jocho_katen、11 番目）が社員マスタより優先される', () => {
    const ranking = callLegacy({ employeeOverrides: { E001: { jocho_katen: 10 } } });
    expect(ranking[0].上長加点).toBe(10);
  });

  test('UT-BR-26: 手修正の別名 johoKaten でも、上長加点が反映される', () => {
    const ranking = callLegacy({ employeeOverrides: { E001: { johoKaten: 10 } } });
    expect(ranking[0].上長加点).toBe(10);
  });

  test('UT-BR-27: outOfScopeReasons（7 番目）の理由が、対象外工番の理由として出力される', () => {
    const outOfScopeReasons = new Map([['E001', new Map([['W002', '休職']])]]);
    const ranking = callLegacy({ outOfScopeReasons });
    expect(ranking[0].targetDetails.outOfScopeItems[0].reason).toBe('休職');
  });

  test('UT-BR-28: workDetails（13 番目）の工番別合計時間が、工番ごとの詳細に出力される', () => {
    const workDetails = new Map([
      ['W001', { profitSection: '00', totalHours: 300, revenue: 0, workName: '案件A' }]
    ]);
    const ranking = callLegacy({ workDetails });
    const w001 = ranking[0].details.find(d => d.工番 === 'W001');
    expect(w001.工番別合計時間).toBe(300);
  });

  test('UT-BR-29: aiRatings（5 番目）の値が aiEvaluation に出力される', () => {
    const ranking = callLegacy({ aiRatings: new Map([['E001', 'A']]) });
    expect(ranking[0].aiEvaluation).toBe('A');
  });

  test('UT-BR-30: validEmployeeIds（6 番目）が空でなければ、含まれない社員は除外される', () => {
    const records = [...legacyRecords(), legacyRecord('E002', 'W003', '1', '70', '10')];
    const employeeMaster = {
      employees: {
        E001: { emp_name: '太郎', dept_cd: 'D001', target_type: '対象', jocho_katen: 3 },
        E002: { emp_name: '花子', dept_cd: 'D001', target_type: '対象', jocho_katen: 0 }
      }
    };
    const ranking = callLegacy({ records, employeeMaster, validEmployeeIds: new Set(['E001']) });
    expect(ranking.map(r => r.社員番号)).toEqual(['E001']);
  });

  test('UT-BR-31: validEmployeeIds（6 番目）が空なら絞り込みを行わず、両方の社員が出力される', () => {
    const records = [...legacyRecords(), legacyRecord('E002', 'W003', '1', '70', '10')];
    const employeeMaster = {
      employees: {
        E001: { emp_name: '太郎', dept_cd: 'D001', target_type: '対象', jocho_katen: 3 },
        E002: { emp_name: '花子', dept_cd: 'D001', target_type: '対象', jocho_katen: 0 }
      }
    };
    const allWorksWithHours = legacyHours();
    allWorksWithHours.set('E002', new Map([['W003', { 工番名: '案件C', 時間: '10' }]]));
    const ranking = callLegacy({ records, employeeMaster, allWorksWithHours, validEmployeeIds: new Set() });
    expect(ranking.map(r => r.社員番号).sort()).toEqual(['E001', 'E002']);
  });

  test('UT-BR-32: excluded（3 番目）は使われておらず、結果に影響しないこと（仕様確認）', () => {
    const base = callLegacy();
    const withExcluded = callLegacy({ excluded: new Set(['E001']) });
    expect(withExcluded).toEqual(base);
  });

  test('UT-BR-33: allWorks（4 番目）は使われておらず、結果に影響しないこと（仕様確認）', () => {
    const base = callLegacy();
    const withAllWorks = callLegacy({ allWorks: new Map([['E001', [{ 工番: 'X', 工番名: 'ダミー' }]]]) });
    expect(withAllWorks).toEqual(base);
  });

  test('UT-BR-34: 部署名は masters.departments（部署マスタ）から引く（画面の部署名と同じ参照元）', () => {
    const masters = legacyMasters();
    masters.departments = new Map([['D001', '営業部']]);
    const ranking = callLegacy({ masters });
    expect(ranking[0].部署名).toBe('営業部');
  });

  test('UT-BR-38: 画面の部署名は masters.departments で決まり、12 番目の departmentMaster は影響しない（仕様確認）', () => {
    const departmentMaster = { items: [{ deptCd: 'D001', deptName: '12番目の部署名' }] };
    const ranking = callLegacy({ departmentMaster });
    expect(ranking[0].部署名).toBe('');
  });

  test('UT-BR-35: 後ろの引数を省略（9 個まで）しても例外にならず、配列を返すこと', () => {
    const args = [legacyRecords(), legacyMasters(), new Set(), new Map(), new Map(), new Set(), new Map(), legacyEmployeeMaster(), new Map()];
    expect(() => buildRanking(...args)).not.toThrow();
    expect(Array.isArray(buildRanking(...args))).toBe(true);
  });

  test('UT-BR-36: 3 番目の引数が統合ストア形式（overrides を持つ）の場合は新形式として扱い、旧形式の 9 番目以降は読まないこと', () => {
    const unifiedStore = { masters: {}, overrides: { employees: {}, projects: {} } };
    const projectOverrides = new Map([['W002', { E001: { isTarget: true } }]]);
    const ranking = buildRanking(
      legacyRecords(), legacyMasters(), unifiedStore, new Map(), new Map(), new Set(),
      new Map(), legacyEmployeeMaster(), projectOverrides, legacyHours(), {}, null, new Map()
    );
    // 新形式では統合ストアの allWorksWithHours を読むため、旧形式で渡した時間は使われず、結果は空になる
    expect(ranking).toEqual([]);
  });

  test('UT-BR-37: 旧形式でも、レコードと社員マスタが空なら空配列を返すこと', () => {
    expect(callLegacy({ records: [], employeeMaster: { employees: {} }, allWorksWithHours: new Map() })).toEqual([]);
  });
});
