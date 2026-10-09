const rankingService = require('../../src/rankingService');

// モック化する関数
jest.mock('../../src/rankingService', () => {
  // 元モジュールを保存（getDisplayConfig のモック用に使用）
  const actualModule = jest.requireActual('../../src/rankingService');

  return {
    ...actualModule,
    reload: jest.fn(),
    getDisplayConfig: jest.fn(),
  };
});

jest.mock('../../src/config', () => ({
  getDisplayConfig: jest.fn(),
}));

describe('rankingService.js ユニットテスト', () => {

  // 各テストの前後でキャッシュをリセット
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('【テストケース 1】初回呼び出し時（cachePublic が null）', () => {
    test('1-1. reload("public") が呼ばれること', () => {
      // 準備
      const mockCache = {
        ranking: [
          { '社員番号': '00000001', '社員名': '太郎', '合計': 100 },
        ],
        config: { title: '2026年10月期' },
        generatedAt: '2026-10-09T00:00:00.000Z',
      };

      rankingService.reload.mockReturnValueOnce(mockCache);
      rankingService.getDisplayConfig = jest.fn().mockReturnValueOnce({
        title: '2026年10月期',
      });

      // 実行
      const result = rankingService.getRanking();

      // 検証
      expect(rankingService.reload).toHaveBeenCalledWith('public');
    });

    test('1-2. キャッシュが生成・返却されること', () => {
      const mockCache = {
        ranking: [
          { '社員番号': '00000001', '社員名': '太郎', '合計': 100 },
        ],
        config: { title: '2026年10月期' },
        generatedAt: '2026-10-09T00:00:00.000Z',
      };

      rankingService.reload.mockReturnValueOnce(mockCache);
      rankingService.getDisplayConfig = jest.fn().mockReturnValueOnce(
        mockCache.config
      );

      const result = rankingService.getRanking();

      expect(result).toBeDefined();
      expect(result.ranking).toBeDefined();
    });

    test('1-3. config が最新の設定で更新されること', () => {
      const mockCache = {
        ranking: [],
        config: { title: '旧期' },
        generatedAt: '2026-10-09T00:00:00.000Z',
      };

      const newConfig = { title: '2026年10月期', updated: true };

      rankingService.reload.mockReturnValueOnce(mockCache);
      rankingService.getDisplayConfig = jest.fn().mockReturnValueOnce(newConfig);

      const result = rankingService.getRanking();

      // config が新しい設定に更新されていることを確認
      expect(result.config).toEqual(newConfig);
    });
  });

  describe('【テストケース 2】2回目以降の呼び出し（cachePublic が既存）', () => {
    test('2-1. reload("public") が呼ばれないこと（キャッシュ再利用）', () => {
      // 初回：キャッシュ生成
      const mockCache = {
        ranking: [
          { '社員番号': '00000001', '社員名': '太郎', '合計': 100 },
        ],
        config: { title: '2026年10月期' },
        generatedAt: '2026-10-09T00:00:00.000Z',
      };

      rankingService.reload.mockReturnValueOnce(mockCache);
      rankingService.getDisplayConfig = jest.fn().mockReturnValueOnce(
        mockCache.config
      );

      rankingService.getRanking(); // 1回目

      // 2回目：reload は呼ばれない（回数をリセット）
      rankingService.reload.mockClear();
      rankingService.getDisplayConfig = jest.fn().mockReturnValueOnce(
        mockCache.config
      );

      rankingService.getRanking(); // 2回目

      // reload が呼ばれていないことを確認
      expect(rankingService.reload).not.toHaveBeenCalled();
    });

    test('2-2. 既存のキャッシュが返されること', () => {
      const mockCache = {
        ranking: [
          { '社員番号': '00000001', '社員名': '太郎', '合計': 100 },
        ],
        config: { title: '2026年10月期' },
        generatedAt: '2026-10-09T00:00:00.000Z',
      };

      rankingService.reload.mockReturnValueOnce(mockCache);
      rankingService.getDisplayConfig = jest.fn().mockReturnValueOnce(
        mockCache.config
      );

      const result1 = rankingService.getRanking();

      rankingService.reload.mockClear();
      rankingService.getDisplayConfig = jest.fn().mockReturnValueOnce(
        mockCache.config
      );

      const result2 = rankingService.getRanking();

      // 同じキャッシュオブジェクトが返されていることを確認
      expect(result1.generatedAt).toBe(result2.generatedAt);
    });
  });

  describe('【テストケース 3】config の動的更新', () => {
    test('3-1. getDisplayConfig("public") の戻り値が config に反映されること', () => {
      const mockCache = {
        ranking: [],
        config: { title: '旧期' },
        generatedAt: '2026-10-09T00:00:00.000Z',
      };

      const updatedConfig = {
        title: '2026年10月期',
        period: '202610',
        description: '10月インセンティブ集計',
      };

      rankingService.reload.mockReturnValueOnce(mockCache);
      rankingService.getDisplayConfig = jest.fn().mockReturnValueOnce(updatedConfig);

      const result = rankingService.getRanking();

      // 返されたキャッシュの config が updatedConfig と同じことを確認
      expect(result.config).toEqual(updatedConfig);
      expect(result.config.title).toBe('2026年10月期');
      expect(result.config.period).toBe('202610');
    });

    test('3-2. config が複数回呼び出しで都度更新されること', () => {
      const mockCache = {
        ranking: [],
        config: { title: '初期' },
        generatedAt: '2026-10-09T00:00:00.000Z',
      };

      // 1回目
      rankingService.reload.mockReturnValueOnce(mockCache);
      rankingService.getDisplayConfig = jest.fn()
        .mockReturnValueOnce({ title: '2026年10月期' });

      const result1 = rankingService.getRanking();
      expect(result1.config.title).toBe('2026年10月期');

      // 2回目（キャッシュ再利用されるが config は更新）
      rankingService.reload.mockClear();
      rankingService.getDisplayConfig = jest.fn()
        .mockReturnValueOnce({ title: '2026年11月期' });

      const result2 = rankingService.getRanking();
      expect(result2.config.title).toBe('2026年11月期');
    });
  });

  describe('【テストケース 4】エッジケース', () => {
    test('4-1. cachePublic に config が undefined でも動作すること', () => {
      const mockCache = {
        ranking: [],
        config: undefined,
        generatedAt: '2026-10-09T00:00:00.000Z',
      };

      const newConfig = { title: '2026年10月期' };

      rankingService.reload.mockReturnValueOnce(mockCache);
      rankingService.getDisplayConfig = jest.fn().mockReturnValueOnce(newConfig);

      const result = rankingService.getRanking();

      // config が新しい値で更新されていることを確認
      expect(result.config).toEqual(newConfig);
      expect(result).toBeDefined();
    });

    test('4-2. キャッシュが最小限の構造でも動作すること', () => {
      const mockCache = {
        ranking: [],
        generatedAt: '2026-10-09T00:00:00.000Z',
      };

      const config = { title: '2026年10月期' };

      rankingService.reload.mockReturnValueOnce(mockCache);
      rankingService.getDisplayConfig = jest.fn().mockReturnValueOnce(config);

      const result = rankingService.getRanking();

      expect(result).toBeDefined();
      expect(result.config).toEqual(config);
    });

    test('4-3. getDisplayConfig が null を返す場合も処理されること', () => {
      const mockCache = {
        ranking: [],
        config: { title: '旧期' },
        generatedAt: '2026-10-09T00:00:00.000Z',
      };

      rankingService.reload.mockReturnValueOnce(mockCache);
      rankingService.getDisplayConfig = jest.fn().mockReturnValueOnce(null);

      const result = rankingService.getRanking();

      // config が null に更新されても エラーなく返されること
      expect(result).toBeDefined();
      expect(result.config).toBeNull();
    });
  });

  describe('【テストケース 5】applyUserOverrides()のユニットテスト', () => {
    test('5-1. employee_master に基づいてランキングが正しくフィルタリングされること', () => {
      const ranking = [
        { '社員番号': '00000001', '社員名': '太郎', '合計': 100 },
        { '社員番号': '00000002', '社員名': '花子', '合計': 90 },
        { '社員番号': '00000003', '社員名': '三郎', '合計': 80 },
      ];

      const employeeMaster = {
        employees: {
          '00000001': { target_type: '対象', emp_name: '太郎' },
          '00000002': { target_type: '対象外', emp_name: '花子' },
          '00000003': { target_type: '対象', emp_name: '三郎' },
        },
      };

      const result = rankingService.applyUserOverrides(ranking, employeeMaster, new Map());

      // 対象外（花子）が除外されていることを確認
      expect(result.length).toBe(2);
      expect(result.find(r => r['社員番号'] === '00000002')).toBeUndefined();
    });

    test('5-2. フィルタリング後の順位が連番で正確に採番されること', () => {
      const ranking = [
        { '社員番号': '00000001', '社員名': '太郎', '合計': 100, '順位': 1 },
        { '社員番号': '00000002', '社員名': '花子', '合計': 90, '順位': 2 },
        { '社員番号': '00000003', '社員名': '三郎', '合計': 80, '順位': 3 },
      ];

      const employeeMaster = {
        employees: {
          '00000001': { target_type: '対象', emp_name: '太郎' },
          '00000002': { target_type: '対象外', emp_name: '花子' },
          '00000003': { target_type: '対象', emp_name: '三郎' },
        },
      };

      const result = rankingService.applyUserOverrides(ranking, employeeMaster, new Map());

      // 順位が 1, 2 に正確に採番されていることを確認
      expect(result[0]['順位']).toBe(1);
      expect(result[1]['順位']).toBe(2);
    });

    test('5-3. employee_master が null でも空配列が返ること', () => {
      const ranking = [
        { '社員番号': '00000001', '社員名': '太郎', '合計': 100 },
      ];

      const result = rankingService.applyUserOverrides(ranking, null, new Map());

      // 全員除外されて空配列が返ること
      expect(result).toEqual([]);
    });
  });
});
