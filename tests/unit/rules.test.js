const { loadSystemConfig } = require('../../src/data/systemConfigLoader');
const {
  REVENUE_CAP,
  getREVENUE_CAP,
  qualityPt,
  scalePt,
  lookupPt,
  lookupTier,
  qualityTier,
  scaleTier,
} = require('../../src/scoring/rules');

// 設定読み込みは外部ファイル（system_config.json）に依存するためモックする
jest.mock('../../src/data/systemConfigLoader', () => ({
  loadSystemConfig: jest.fn(),
}));

// 降順ソート済みのマスタ（上位区分 → 下位区分）
const master = [
  { lowerBound: 100, pt: 10, label: 'A' },
  { lowerBound: 50, pt: 5, label: 'B' },
  { lowerBound: 0, pt: 0, label: 'C' },
];

beforeEach(() => {
  jest.clearAllMocks();
});

describe('rules.js ユニットテスト', () => {

  // ===== 1. 定数・システム設定からの上限値取得 =====
  describe('REVENUE_CAP / getREVENUE_CAP()', () => {
    test('UT-01: レガシー互換の定数 REVENUE_CAP は 70 であること', () => {
      expect(REVENUE_CAP).toBe(70);
    });

    test('UT-02: getREVENUE_CAP は公開設定（public）を読み込み、maxPoints.revenue を返すこと', () => {
      loadSystemConfig.mockReturnValue({ maxPoints: { revenue: 80 } });
      expect(getREVENUE_CAP()).toBe(80);
      expect(loadSystemConfig).toHaveBeenCalledWith('public');
    });

    test('UT-03: 設定の revenue 上限を変更すると getREVENUE_CAP はその値を返し、定数 REVENUE_CAP は変わらないこと', () => {
      loadSystemConfig.mockReturnValue({ maxPoints: { revenue: 50 } });
      expect(getREVENUE_CAP()).toBe(50);
      expect(REVENUE_CAP).toBe(70);
    });
  });

  // ===== 2. lookupTier: 区分判定（該当区分の pt と label を返す） =====
  describe('lookupTier()', () => {
    test('UT-04: 値を満たす最初の区分（上位側から判定）を返すこと', () => {
      expect(lookupTier(master, 75)).toEqual({ pt: 5, label: 'B' });
    });

    test('UT-05: 値が lowerBound と一致する場合、その区分に該当すること（境界値）', () => {
      expect(lookupTier(master, 50)).toEqual({ pt: 5, label: 'B' });
    });

    test('UT-06: 最上位の lowerBound を超える値は先頭区分に該当すること', () => {
      expect(lookupTier(master, 150)).toEqual({ pt: 10, label: 'A' });
    });

    test('UT-07: どの区分にも該当しない値（最下位より小さい）は末尾区分にフォールバックすること', () => {
      expect(lookupTier(master, -10)).toEqual({ pt: 0, label: 'C' });
    });

    test('UT-08: NaN は非数値として末尾区分にフォールバックすること', () => {
      expect(lookupTier(master, NaN)).toEqual({ pt: 0, label: 'C' });
    });

    test('UT-09: Infinity は有限数ではないため末尾区分にフォールバックすること', () => {
      expect(lookupTier(master, Infinity)).toEqual({ pt: 0, label: 'C' });
    });

    test('UT-10: null や数値文字列（"75"）は有限数として扱わず末尾区分にフォールバックすること', () => {
      expect(lookupTier(master, null)).toEqual({ pt: 0, label: 'C' });
      expect(lookupTier(master, '75')).toEqual({ pt: 0, label: 'C' });
    });

    test('UT-11: 区分に label が未設定の場合、label は空文字になること', () => {
      const noLabel = [{ lowerBound: 10, pt: 3 }];
      expect(lookupTier(noLabel, 20)).toEqual({ pt: 3, label: '' });
    });

    test('UT-12: 末尾区分の label が未設定でフォールバックした場合も、label は空文字になること', () => {
      const noLabel = [{ lowerBound: 10, pt: 3 }, { lowerBound: 0, pt: 1 }];
      expect(lookupTier(noLabel, -5)).toEqual({ pt: 1, label: '' });
    });

    test('UT-13: マスタが空配列の場合は pt 0・label 空文字を返すこと', () => {
      expect(lookupTier([], 50)).toEqual({ pt: 0, label: '' });
    });

    test('UT-14: 値 0 と lowerBound 0 の区分が一致すること（ゼロ境界）', () => {
      const zeroBound = [{ lowerBound: 1, pt: 5, label: 'X' }, { lowerBound: 0, pt: 2, label: 'Y' }];
      expect(lookupTier(zeroBound, 0)).toEqual({ pt: 2, label: 'Y' });
    });

    test('UT-15: マスタが降順でない場合は配列の先頭から判定するため、結果が配列順に依存すること（呼び出し側で降順を保証する前提）', () => {
      const ascending = [{ lowerBound: 0, pt: 1, label: 'low' }, { lowerBound: 50, pt: 5, label: 'high' }];
      expect(lookupTier(ascending, 60)).toEqual({ pt: 1, label: 'low' });
    });
  });

  // ===== 3. lookupPt: 区分判定（pt のみを返す） =====
  describe('lookupPt()', () => {
    test('UT-16: 該当区分の pt を返すこと', () => {
      expect(lookupPt(master, 60)).toBe(5);
    });

    test('UT-17: マスタが空配列の場合は 0 を返すこと', () => {
      expect(lookupPt([], 60)).toBe(0);
    });

    test('UT-18: 該当区分がない場合は末尾区分の pt を返すこと', () => {
      expect(lookupPt(master, -1)).toBe(0);
      const nonZeroTail = [{ lowerBound: 10, pt: 4 }, { lowerBound: 5, pt: 2 }];
      expect(lookupPt(nonZeroTail, 1)).toBe(2);
    });
  });

  // ===== 4. qualityTier / scaleTier: 品質・規模の区分（pt と label） =====
  describe('qualityTier() / scaleTier()', () => {
    test('UT-19: qualityTier は対工期進捗率に対応する {pt, label} を返すこと', () => {
      expect(qualityTier(120, master)).toEqual({ pt: 10, label: 'A' });
    });

    test('UT-20: scaleTier は収益金額に対応する {pt, label} を返し、金額が大きいほど上位区分になること', () => {
      const scaleMaster = [
        { lowerBound: 1000000, pt: 20, label: '大' },
        { lowerBound: 100000, pt: 10, label: '中' },
        { lowerBound: 0, pt: 1, label: '小' },
      ];
      expect(scaleTier(2000000, scaleMaster)).toEqual({ pt: 20, label: '大' });
      expect(scaleTier(500000, scaleMaster)).toEqual({ pt: 10, label: '中' });
      expect(scaleTier(50000, scaleMaster)).toEqual({ pt: 1, label: '小' });
    });
  });

  // ===== 5. qualityPt / scalePt: 品質・規模のポイント（pt のみ） =====
  describe('qualityPt() / scalePt()', () => {
    test('UT-21: qualityPt は対工期進捗率に対応する pt のみを返すこと', () => {
      expect(qualityPt(75, master)).toBe(5);
    });

    test('UT-22: scalePt は収益金額に対応する pt のみを返すこと（該当なしは末尾 pt）', () => {
      const scaleMaster = [{ lowerBound: 100, pt: 8, label: '大' }, { lowerBound: 0, pt: 2, label: '小' }];
      expect(scalePt(150, scaleMaster)).toBe(8);
      expect(scalePt(-1, scaleMaster)).toBe(2);
    });

    test('UT-23: 対工期進捗率が NaN（工期データなし）の場合は末尾区分の pt を返すこと', () => {
      expect(qualityPt(NaN, master)).toBe(0);
    });
  });
});

// ===== 区分に一致しない値の警告（UT-24〜25） =====
describe('lookupTier() の警告（一致しない値）', () => {
  // 最小の下限値が 0 より大きいマスタ（0 未満の値は一致する区分が無い）
  const master = () => [
    { lowerBound: 50, pt: 10, label: '50以上' },
    { lowerBound: 20, pt: 5, label: '20以上' },
  ];
  let warnSpy;
  beforeEach(() => { warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {}); });
  afterEach(() => { warnSpy.mockRestore(); });

  test('UT-24: どの区分にも一致しない値は最下位の区分を返し、警告を一度だけ出すこと', () => {
    const m = master();
    expect(lookupTier(m, 5).pt).toBe(5);
    expect(lookupTier(m, 3).pt).toBe(5);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0][0]).toContain('区分に一致しない値があります');
  });

  test('UT-25: 区分に一致する値では警告を出さないこと', () => {
    expect(lookupTier(master(), 60).pt).toBe(10);
    expect(lookupTier(master(), 25).pt).toBe(5);
    expect(warnSpy).not.toHaveBeenCalled();
  });
});
