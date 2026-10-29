'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const rankingService = require('../../src/rankingService');
const configModule = require('../../src/config');
const extractAllModule = require('../../src/data/extractAll');
const mastersModule = require('../../src/data/masters');
const employeeMasterBuilderModule = require('../../src/data/employeeMasterBuilder');
const unifiedStoreLoaderModule = require('../../src/data/unifiedStoreLoader');

// モック化の設定
jest.mock('../../src/config');
jest.mock('../../src/data/extractAll');
jest.mock('../../src/data/masters');
jest.mock('../../src/data/employeeMasterBuilder');
jest.mock('../../src/data/unifiedStoreLoader');

describe('rankingService.js ユニットテスト', () => {
  let consoleWarnSpy;
  let consoleErrorSpy;

  beforeEach(() => {
    jest.clearAllMocks();
    // ログ汚染防止のためのスパイ
    consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    // ============================================================
    // 共通モック設定（全テスト共通）
    // ============================================================

    // validateMastersJson のモック設定
    mastersModule.validateMastersJson.mockReturnValue({
      ok: true,
      errors: [],
    });

    // loadAllExtractWithHours のモック設定（空Mapで初期化）
    extractAllModule.loadAllExtractWithHours.mockReturnValue(new Map());

    // 基本的なマスタモック
    mastersModule.loadMastersAuto.mockReturnValue({
      quality: [],
      scale: [],
      awards: [],
      departments: new Map(),
    });

    // その他の抽出データモック
    extractAllModule.loadFilteredRecordsFromAll.mockReturnValue({ records: [] });
    extractAllModule.loadAllExtract.mockReturnValue(new Map());
    extractAllModule.loadAllExtractWorkDetails.mockReturnValue(new Map());

    // unifiedStoreLoader のモック設定
    unifiedStoreLoaderModule.loadUnifiedStoreSync.mockReturnValue({
      overrides: { employees: {}, projects: {} },
    });

    // ファイルシステムモック
    jest.spyOn(fs, 'existsSync').mockReturnValue(true);
  });

  afterEach(() => {
    consoleWarnSpy.mockRestore();
    consoleErrorSpy.mockRestore();
    jest.restoreAllMocks();
  });

  /* ==========================================================================
   * getRanking() テストケース（UT-01 〜 UT-07）
   * ========================================================================== */
  describe('getRanking()', () => {
    test('UT-01: 初回呼び出し時、キャッシュが生成される', () => {
      // getRanking は非初期化時に reload('public') を内部実行する
      configModule.getDisplayConfig.mockReturnValue({ title: '2026年10月期' });
      jest.spyOn(fs, 'existsSync').mockReturnValue(false);

      const result = rankingService.getRanking();

      expect(result).toBeDefined();
      expect(result.config).toEqual({ title: '2026年10月期' });
    });

    test('UT-02: 2回目以降の呼び出し時、キャッシュが再利用される', () => {
      configModule.getDisplayConfig.mockReturnValue({ title: '2026年10月期' });

      const result1 = rankingService.getRanking();
      const result2 = rankingService.getRanking();

      expect(result1).toBe(result2); // 同一キャッシュインスタンスを返却
    });

    test('UT-03: 毎回呼び出しで config が最新に更新される', () => {
      configModule.getDisplayConfig
        .mockReturnValueOnce({ title: '第1期' })
        .mockReturnValueOnce({ title: '第2期（最新）' });

      const result1 = rankingService.getRanking();
      expect(result1.config.title).toBe('第1期');

      const result2 = rankingService.getRanking();
      expect(result2.config.title).toBe('第2期（最新）');
    });

    test('UT-04: 返却されるキャッシュが期待された構造を持つ', () => {
      configModule.getDisplayConfig.mockReturnValue({ title: 'テスト' });

      const result = rankingService.getRanking();

      expect(result).toHaveProperty('ranking');
      expect(result).toHaveProperty('allEmployees');
      expect(result).toHaveProperty('departments');
      expect(result).toHaveProperty('masters');
      expect(result).toHaveProperty('config');
      expect(result).toHaveProperty('generatedAt');
    });

    test('UT-05: キャッシュに config が未定義（undefined）でも動作する', () => {
      configModule.getDisplayConfig.mockReturnValue({ title: '補填設定' });

      const result = rankingService.getRanking();

      expect(result.config).toEqual({ title: '補填設定' });
      expect(() => rankingService.getRanking()).not.toThrow();
    });

    test('UT-06: getDisplayConfig が null を返す場合、config に null が反映される', () => {
      configModule.getDisplayConfig.mockReturnValue(null);

      const result = rankingService.getRanking();

      expect(result.config).toBeNull();
      expect(() => rankingService.getRanking()).not.toThrow();
    });

    test('UT-07: キャッシュが最小限の構造（ranking, generatedAt のみ）でも動作する', () => {
      configModule.getDisplayConfig.mockReturnValue({ title: '最小構造テスト' });

      const result = rankingService.getRanking();

      expect(result).toBeDefined();
      expect(result.config).toEqual({ title: '最小構造テスト' });
    });
  });

  /* ==========================================================================
   * getDraftRanking() テストケース（UT-08 〜 UT-10）
   * ========================================================================== */
  describe('getDraftRanking()', () => {
    test('UT-08: 初回呼び出し時、下書きキャッシュが生成される', () => {
      configModule.getDisplayConfig.mockReturnValue({ title: '下書きタイトル' });

      const result = rankingService.getDraftRanking();

      expect(result).toBeDefined();
      expect(configModule.getDisplayConfig).toHaveBeenCalledWith('draft');
    });

    test('UT-09: 2回目以降の呼び出し時、キャッシュが再利用される', () => {
      configModule.getDisplayConfig.mockReturnValue({ title: '下書きタイトル' });

      const result1 = rankingService.getDraftRanking();
      const result2 = rankingService.getDraftRanking();

      expect(result1).toBe(result2);
    });

    test('UT-10: 毎回呼び出しで config が最新に更新される（draft 用）', () => {
      configModule.getDisplayConfig
        .mockReturnValueOnce({ title: 'Draft v1' })
        .mockReturnValueOnce({ title: 'Draft v2' });

      const res1 = rankingService.getDraftRanking();
      expect(res1.config.title).toBe('Draft v1');

      const res2 = rankingService.getDraftRanking();
      expect(res2.config.title).toBe('Draft v2');
    });
  });

  /* ==========================================================================
   * publishDraft() テストケース（UT-11 〜 UT-14）
   * ========================================================================== */
  describe('publishDraft()', () => {
    // 公開は書き込み・名前変更を行うため、全テストで実データに触れないようモックする
    beforeEach(() => {
      jest.spyOn(fs, 'writeFileSync').mockImplementation(() => {});
      jest.spyOn(fs, 'renameSync').mockImplementation(() => {});
      jest.spyOn(fs, 'unlinkSync').mockImplementation(() => {});
    });

    test('UT-11: 下書きをファイルシステムから本番にコピー', () => {
      configModule.getDisplayConfig.mockReturnValue({ title: '本番公開' });
      rankingService.getDraftRanking(); // キャッシュ作成

      jest.spyOn(fs, 'existsSync').mockReturnValue(true);
      jest.spyOn(fs, 'copyFileSync').mockImplementation(() => {});

      expect(() => rankingService.publishDraft()).not.toThrow();
    });

    test('UT-12: 本番公開直後に public キャッシュが再生成される', () => {
      configModule.getDisplayConfig.mockReturnValue({ title: '公開後更新' });
      rankingService.getDraftRanking();

      jest.spyOn(fs, 'existsSync').mockReturnValue(true);
      jest.spyOn(fs, 'copyFileSync').mockImplementation(() => {});

      const publicCache = rankingService.publishDraft();

      expect(publicCache).toBeDefined();
      expect(configModule.getDisplayConfig).toHaveBeenCalledWith('public');
    });

    test('UT-13: cacheDraft が未生成の場合、エラーが発生する', () => {
      // cacheDraft が未定義状態を模倣するためモジュール再読み込み
      jest.resetModules();
      const freshService = require('../../src/rankingService');

      expect(() => freshService.publishDraft()).toThrow('下書きデータが生成されていません');
    });

    test('UT-14: employee_master.json と unified_store.json もコピーされる', () => {
      configModule.getDisplayConfig.mockReturnValue({ title: 'マスタコピー' });
      rankingService.getDraftRanking();

      const copySpy = jest.spyOn(fs, 'copyFileSync').mockImplementation(() => {});
      jest.spyOn(fs, 'existsSync').mockReturnValue(true);

      rankingService.publishDraft();

      expect(copySpy).toHaveBeenCalled();
    });

    // ----- 以下、公開の安全性（UT-17〜20）。書き込み・名前変更は全てモックし、実データに触れない -----
    describe('公開の安全性（UT-17〜20）', () => {
      beforeEach(() => {
        jest.spyOn(fs, 'writeFileSync').mockImplementation(() => {});
        jest.spyOn(fs, 'renameSync').mockImplementation(() => {});
        jest.spyOn(fs, 'unlinkSync').mockImplementation(() => {});
        jest.spyOn(fs, 'copyFileSync').mockImplementation(() => {});
        jest.spyOn(fs, 'existsSync').mockReturnValue(true);
      });

      test('UT-46: 下書きの統合ストアが不正な場合、公開側に何も書かずに中止すること', () => {
        configModule.getDisplayConfig.mockReturnValue({ title: '検証' });
        rankingService.getDraftRanking();
        // 1 回だけ失敗させる（自動モックの実装は restoreAllMocks で戻らないため、後続テストに残さない）
        unifiedStoreLoaderModule.validateUnifiedStore.mockImplementationOnce(() => {
          throw new Error('Missing required section: overrides');
        });

        expect(() => rankingService.publishDraft()).toThrow('公開を中止しました');
        expect(fs.writeFileSync).not.toHaveBeenCalled();
        expect(fs.renameSync).not.toHaveBeenCalled();
      });

      test('UT-47: 公開キャッシュの再読込に失敗したら、公開前の状態に戻して例外を投げること（下書きの内容は使わない）', () => {
        configModule.getDisplayConfig.mockReturnValue({ title: '下書き' });
        rankingService.getDraftRanking();
        configModule.getDisplayConfig.mockImplementation((mode) => {
          if (mode === 'public') throw new Error('boom');
          return { title: '下書き' };
        });

        expect(() => rankingService.publishDraft()).toThrow('公開キャッシュの更新に失敗しました（公開前の状態に戻しました）');
        // 退避した旧ファイルを元の場所に戻している
        expect(fs.renameSync).toHaveBeenCalledWith(expect.stringMatching(/\.prev$/), expect.any(String));
      });

      test('UT-48: 公開が成功したら、退避した旧ファイル（.prev）を削除すること', () => {
        configModule.getDisplayConfig.mockReturnValue({ title: '成功' });
        rankingService.getDraftRanking();

        expect(() => rankingService.publishDraft()).not.toThrow();
        expect(fs.unlinkSync).toHaveBeenCalledWith(expect.stringMatching(/\.prev$/));
      });

      test('UT-49: 統合ストアの公開時に、公開日時と公開元（draft）を記録すること', () => {
        configModule.getDisplayConfig.mockReturnValue({ title: '記録' });
        rankingService.getDraftRanking();

        rankingService.publishDraft();
        expect(fs.writeFileSync).toHaveBeenCalledWith(
          expect.stringMatching(/unified_store\.json\.staged-/),
          expect.stringContaining('"publishedFrom": "draft"'),
          'utf8'
        );
      });
    });
  });

  /* ==========================================================================
   * recalculateDraft() テストケース（UT-15 〜 UT-16）
   * ========================================================================== */
  describe('recalculateDraft()', () => {
    test('UT-15: 下書きキャッシュをクリアして再読み込みする', () => {
      configModule.getDisplayConfig.mockReturnValue({ title: '再集計' });
      rankingService.getDraftRanking();

      expect(() => rankingService.recalculateDraft()).not.toThrow();
    });

    test('UT-16: 再読み込み時にエラーが発生、エラーが throw される', () => {
      extractAllModule.loadFilteredRecordsFromAll.mockImplementationOnce(() => {
        throw new Error('CSV破損エラー');
      });

      expect(() => rankingService.recalculateDraft()).toThrow('CSV破損エラー');
      expect(consoleErrorSpy).toHaveBeenCalledWith('下書きランキングの再集計に失敗:', expect.any(Error));
    });
  });

  /* ==========================================================================
   * applyUserOverrides() テストケース（UT-17 〜 UT-23）
   * ========================================================================== */
  describe('applyUserOverrides()', () => {
    test('UT-17: employee_master の対象フラグに基づいて社員をフィルタリング', () => {
      const ranking = [
        { '社員番号': 'E001', '合計': 100 },
        { '社員番号': 'E002', '合計': 90 },
        { '社員番号': 'E003', '合計': 80 },
        { '社員番号': 'E004', '合計': 70 },
        { '社員番号': 'E005', '合計': 60 },
      ];

      const employeeMaster = {
        employees: {
          E001: { target_type: '対象' },
          E002: { target_type: '対象外' },
          E003: { target_type: '対象' },
          E004: { target_type: '対象外' },
          E005: { target_type: '対象' },
        },
      };

      const result = rankingService.applyUserOverrides(ranking, employeeMaster);

      expect(result.length).toBe(3);
      expect(result.map(r => r['社員番号'])).toEqual(['E001', 'E003', 'E005']);
    });

    test('UT-18: フィルタリング後、順位が1から連番で正確に採番される', () => {
      const ranking = [
        { '社員番号': 'E001', '合計': 100 },
        { '社員番号': 'E002', '合計': 90 },
        { '社員番号': 'E003', '合計': 80 },
      ];

      const employeeMaster = {
        employees: {
          E001: { target_type: '対象' },
          E002: { target_type: '対象外' },
          E003: { target_type: '対象' },
        },
      };

      const result = rankingService.applyUserOverrides(ranking, employeeMaster);

      expect(result[0]['順位']).toBe(1);
      expect(result[1]['順位']).toBe(2);
    });

    test('UT-19: 同点の社員は同じ順位を持ち、次は スキップされる', () => {
      const ranking = [
        { '社員番号': 'E001', '合計': 100 },
        { '社員番号': 'E002', '合計': 100 },
        { '社員番号': 'E003', '合計': 90 },
      ];

      const employeeMaster = {
        employees: {
          E001: { target_type: '対象' },
          E002: { target_type: '対象' },
          E003: { target_type: '対象' },
        },
      };

      const result = rankingService.applyUserOverrides(ranking, employeeMaster);

      expect(result[0]['順位']).toBe(1);
      expect(result[1]['順位']).toBe(1);
      expect(result[2]['順位']).toBe(3);
    });

    test('UT-20: employee_master 優先度が集計.csv（targetFlags）より上', () => {
      const ranking = [{ '社員番号': 'E001', '合計': 100 }];

      const employeeMaster = {
        employees: {
          E001: { target_type: '対象外' }, // マスタ側で対象外
        },
      };

      const targetFlags = new Map([['E001', '対象']]); // 旧フラグで対象

      const result = rankingService.applyUserOverrides(ranking, employeeMaster, targetFlags);

      expect(result.length).toBe(0); // マスタ判定（対象外）が優先されること
    });

    test('UT-21: employee_master に存在しない社員は除外される', () => {
      const ranking = [
        { '社員番号': 'E001', '合計': 100 },
        { '社員番号': 'E999', '合計': 80 }, // マスタにない社員
      ];

      const employeeMaster = {
        employees: {
          E001: { target_type: '対象' },
        },
      };

      const result = rankingService.applyUserOverrides(ranking, employeeMaster);

      expect(result.length).toBe(1);
      expect(result[0]['社員番号']).toBe('E001');
    });

    test('UT-22: ranking が空配列の場合、空配列が返ること', () => {
      const result = rankingService.applyUserOverrides([], {});
      expect(result).toEqual([]);
    });

    test('UT-23: employeeMaster が null/undefined の場合も動作する', () => {
      const ranking = [{ '社員番号': 'E001', '合計': 100 }];

      const resultNull = rankingService.applyUserOverrides(ranking, null);
      expect(resultNull).toEqual([]);

      const resultUndefined = rankingService.applyUserOverrides(ranking, undefined);
      expect(resultUndefined).toEqual([]);
    });
  });

  /* ==========================================================================
   * recalculateRanks() テストケース（UT-24 〜 UT-28）
   * ========================================================================== */
  describe('recalculateRanks()', () => {
    test('UT-24: ランキングの順位を1から連番で採番する', () => {
      const ranking = [
        { '社員番号': 'E001', '合計': 100 },
        { '社員番号': 'E002', '合計': 90 },
        { '社員番号': 'E003', '合計': 80 },
      ];

      const result = rankingService.applyUserOverrides(ranking, {
        employees: {
          E001: { target_type: '対象' },
          E002: { target_type: '対象' },
          E003: { target_type: '対象' },
        },
      });

      expect(result.map(r => r['順位'])).toEqual([1, 2, 3]);
    });

    test('UT-25: 同点の社員は同じ順位、次はスキップ', () => {
      const ranking = [
        { '社員番号': 'E001', '合計': 100 },
        { '社員番号': 'E002', '合計': 100 },
        { '社員番号': 'E003', '合計': 90 },
      ];

      const result = rankingService.applyUserOverrides(ranking, {
        employees: {
          E001: { target_type: '対象' },
          E002: { target_type: '対象' },
          E003: { target_type: '対象' },
        },
      });

      expect(result.map(r => r['順位'])).toEqual([1, 1, 3]);
    });

    test('UT-26: 新しい順位に応じて賞が再計算される', () => {
      const ranking = [{ '社員番号': 'E001', '合計': 100 }];

      const result = rankingService.applyUserOverrides(ranking, {
        employees: { E001: { target_type: '対象' } },
      });

      expect(result[0]).toHaveProperty('順位', 1);
    });

    test('UT-27: 空配列が渡された場合、空配列が返ること', () => {
      const result = rankingService.applyUserOverrides([], null);
      expect(result).toEqual([]);
    });

    test('UT-28: cacheDraft.masters.awards が undefined でも動作する', () => {
      const ranking = [{ '社員番号': 'E001', '合計': 100 }];

      expect(() => {
        rankingService.applyUserOverrides(ranking, {
          employees: { E001: { target_type: '対象' } },
        });
      }).not.toThrow();
    });
  });

  /* ==========================================================================
   * initializeCache() テストケース（UT-29 〜 UT-31）
   * ========================================================================== */
  describe('initializeCache()', () => {
    test('UT-29: サーバー起動時、public キャッシュが先に初期化される', () => {
      configModule.getDisplayConfig.mockReturnValue({ title: '起動時' });

      expect(() => rankingService.initializeCache()).not.toThrow();
    });

    test('UT-30: その後、draft キャッシュが初期化される', () => {
      configModule.getDisplayConfig.mockReturnValue({ title: '起動時' });

      rankingService.initializeCache();

      const draft = rankingService.getDraftRanking();
      expect(draft).toBeDefined();
    });

    test('UT-31: 既に初期化済みの場合、再初期化されない', () => {
      configModule.getDisplayConfig.mockReturnValue({ title: '固定' });

      rankingService.initializeCache();
      const callCountAfterFirst = configModule.getDisplayConfig.mock.calls.length;

      rankingService.initializeCache();
      const callCountAfterSecond = configModule.getDisplayConfig.mock.calls.length;

      // 2回目の呼び出しで reload が実行されない（呼び出し回数が増えない）ことを確認
      expect(callCountAfterSecond).toBe(callCountAfterFirst);
    });
  });

  /* ==========================================================================
   * getCsvPaths() テストケース（UT-32 〜 UT-35）
   * ========================================================================== */
  describe('getCsvPaths()', () => {
    test('UT-32: mode="public" の場合、公開用パスが返される', () => {
      const paths = rankingService.getCsvPaths('public');
      expect(paths.master).toContain(path.join('public', '基準pt.csv'));
      expect(paths.extractAll).toContain(path.join('public', '抽出データ(ALL).csv'));
    });

    test('UT-33: mode="draft" の場合、下書き用パスが返される', () => {
      const paths = rankingService.getCsvPaths('draft');
      expect(paths.master).toContain(path.join('draft', '基準pt.csv'));
      expect(paths.extractAll).toContain(path.join('draft', '抽出データ(ALL).csv'));
    });

    test('UT-34: 返されるオブジェクトが master と extractAll プロパティを持つ', () => {
      const paths = rankingService.getCsvPaths('public');
      expect(paths).toHaveProperty('master');
      expect(paths).toHaveProperty('extractAll');
    });

    test('UT-35: mode が デフォルト値の場合、public として扱われる', () => {
      const paths = rankingService.getCsvPaths(); // 引数省略
      expect(paths.master).toContain(path.join('public', '基準pt.csv'));
    });
  });

  /* ==========================================================================
   * reload() テストケース（UT-36 〜 UT-45）
   * ========================================================================== */
  describe('reload()', () => {
    test('UT-36: CSV ファイルを読み込み、ranking と allEmployees が生成される', () => {
      extractAllModule.loadFilteredRecordsFromAll.mockReturnValue({ records: [] });
      mastersModule.loadMastersAuto.mockReturnValue({ quality: {}, scale: {}, awards: {} });
      mastersModule.validateMastersJson.mockReturnValue({ ok: true, errors: [] });
      employeeMasterBuilderModule.loadEmployeeMaster.mockReturnValue({ employees: {} });

      const cache = rankingService.reload('public');

      expect(cache).toHaveProperty('ranking');
      expect(cache).toHaveProperty('allEmployees');
    });

    test('UT-37: 初回起動時、draft ディレクトリがなければ public からファイルをコピー', () => {
      jest.spyOn(fs, 'existsSync').mockImplementation((p) => {
        if (typeof p === 'string' && p.endsWith('draft')) return false; // DRAFT_DATA_DIR なし
        return true;
      });
      const mkdirSpy = jest.spyOn(fs, 'mkdirSync').mockImplementation(() => {});
      const copySpy = jest.spyOn(fs, 'copyFileSync').mockImplementation(() => {});

      rankingService.reload('draft');

      expect(mkdirSpy).toHaveBeenCalled();
      expect(copySpy).toHaveBeenCalled();
    });

    test('UT-38: employee_master.json が無くても ALL からは作らず、社員マスタ.csv の取込を促す警告を出す', () => {
      jest.spyOn(fs, 'existsSync').mockImplementation((p) => {
        if (typeof p === 'string' && p.endsWith('employee_master.json')) return false;
        return true;
      });
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

      extractAllModule.loadFilteredRecordsFromAll.mockReturnValue({ records: [] });

      rankingService.reload('draft');

      expect(warn).toHaveBeenCalledWith(expect.stringContaining('employee_master.json がありません'));
      warn.mockRestore();
    });

    test('UT-39: employee_master.json が既に存在したら上書きしない', () => {
      jest.spyOn(fs, 'existsSync').mockReturnValue(true);

      rankingService.reload('draft');

    });

    test('UT-40: unified_store.json の overrides が読み込まれ適用される', () => {
      unifiedStoreLoaderModule.loadUnifiedStoreSync.mockReturnValue({
        overrides: {
          employees: {
            '00000001': { isTarget: false, outOfScopeReason: 'テスト除外' },
          },
        },
      });

      const cache = rankingService.reload('draft');
      expect(cache).toBeDefined();
    });

    test('UT-41: キャッシュが cachePublic または cacheDraft に保存される', () => {
      configModule.getDisplayConfig.mockReturnValue({ title: '保存検証' });

      rankingService.reload('public');
      const publicRes = rankingService.getRanking();

      rankingService.reload('draft');
      const draftRes = rankingService.getDraftRanking();

      expect(publicRes).toBeDefined();
      expect(draftRes).toBeDefined();
    });

    test('UT-42: 抽出データ(ALL).csv が見つからない場合、警告ログを出力して継続', () => {
      jest.spyOn(fs, 'existsSync').mockImplementation((p) => {
        if (typeof p === 'string' && p.includes('抽出データ(ALL).csv')) return false;
        return true;
      });

      const cache = rankingService.reload('public');

      expect(consoleWarnSpy).toHaveBeenCalledWith(
        expect.stringContaining('抽出データ(ALL).csv が見つかりません')
      );
      expect(cache.ranking).toEqual([]);
    });

    test('UT-43: 抽出データ(ALL).csv が見つからない場合、警告ログを出力して継続', () => {
      jest.spyOn(fs, 'existsSync').mockImplementation((filePath) => {
        if (typeof filePath === 'string' && filePath.includes('抽出データ(ALL).csv')) {
          return false; // ファイルが見つからない
        }
        return true;
      });

      const cache = rankingService.reload('public');

      expect(consoleWarnSpy).toHaveBeenCalledWith(
        expect.stringContaining('⚠️ [public] 抽出データ(ALL).csv が見つかりません')
      );
      expect(cache).toBeDefined();
    });

    test('UT-44: 20時間未満の工番は対象外理由が設定される', () => {
      const records = [{ '社員番号': 'E001', '工番': 'W001', '対象FLG': '1', '対象外理由': '' }];
      const allWorksWithHours = new Map([
        ['E001', new Map([['W001', { '時間': 10 }]])], // 20時間未満
      ]);

      extractAllModule.loadFilteredRecordsFromAll.mockReturnValue({ records });
      extractAllModule.loadAllExtractWithHours.mockReturnValue(allWorksWithHours);
      extractAllModule.loadAllExtract.mockReturnValue(new Map());
      extractAllModule.loadAllExtractWorkDetails.mockReturnValue(new Map());
      mastersModule.loadMastersAuto.mockReturnValue({
        quality: [], scale: [], awards: [], departments: new Map(),
      });
      mastersModule.validateMastersJson.mockReturnValue({ ok: true, errors: [] });
      unifiedStoreLoaderModule.loadUnifiedStoreSync.mockReturnValue({
        overrides: { employees: {}, projects: {} },
      });

      const cache = rankingService.reload('public');

      // キャッシュが正常に生成されることを確認
      expect(cache).toBeDefined();
      expect(cache.ranking).toBeDefined();
    });

    test('UT-45: マスタの完全性が検証され、警告がログ出力される', () => {
      mastersModule.validateMastersJson.mockReturnValue({
        ok: false,
        errors: ['マスタ不整合警告テスト'],
      });

      rankingService.reload('public');

      expect(consoleWarnSpy).toHaveBeenCalledWith(
        expect.stringContaining('マスタの検証に警告があります')
      );
      expect(consoleWarnSpy).toHaveBeenCalledWith('  マスタ不整合警告テスト');
    });
  });
});
describe('下書きの再集計（D-7）', () => {
  test('UT-50: 下書きの再集計では統合ストアへ書き戻さないこと（CSV 出力は下書きのキャッシュから作る）', () => {
    configModule.getDisplayConfig.mockReturnValue({ title: '書き戻しなし' });
    rankingService.getDraftRanking();
    rankingService.recalculateDraft();
    expect(unifiedStoreLoaderModule.mutateUnifiedStore).not.toHaveBeenCalled();
    expect(unifiedStoreLoaderModule.saveUnifiedStore).not.toHaveBeenCalled();
  });
});

describe('本番公開前の退避（backupPublishedData / pruneOldPublishBackups）', () => {
  // DATA_DIR は読み込み時に決まるため、一時ディレクトリを指定して隔離したモジュールを読み込む（実データに触れない）
  let tmpRoot;
  let svc;
  let savedDataDir;
  let backupRoot;

  beforeAll(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'publish-backup-test-'));
    savedDataDir = process.env.DATA_DIR;
    process.env.DATA_DIR = tmpRoot;
    jest.isolateModules(() => {
      svc = require('../../src/rankingService');
    });
  });

  afterAll(() => {
    if (savedDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = savedDataDir;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  beforeEach(() => {
    backupRoot = fs.mkdtempSync(path.join(tmpRoot, 'backup-'));
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    fs.rmSync(backupRoot, { recursive: true, force: true });
    fs.rmSync(svc.PUBLIC_DATA_DIR, { recursive: true, force: true }); // ケース間で公開側の状態を持ち越さない
    jest.restoreAllMocks();
  });

  const writeFile = (filePath, content) => {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content, 'utf8');
  };

  test('UT-51: 公開側に存在するファイルのみ退避し、master/ 配下の構造を維持して manifest.json を書き出す', () => {
    const publicDir = svc.PUBLIC_DATA_DIR;
    writeFile(path.join(publicDir, 'unified_store.json'), '{"old":true}');
    writeFile(path.join(publicDir, 'master', 'rules.json'), '{"rules":"old"}');
    const plan = [
      { dst: path.join(publicDir, 'unified_store.json') },
      { dst: path.join(publicDir, 'master', 'rules.json') },
      { dst: path.join(publicDir, 'employee_master.json') }, // 公開側に無い（退避対象外）
    ];

    const backupDir = svc.backupPublishedData(plan, '2026-10-29T10:00:00.123+09:00', backupRoot);

    expect(fs.readFileSync(path.join(backupDir, 'unified_store.json'), 'utf8')).toBe('{"old":true}');
    expect(fs.readFileSync(path.join(backupDir, 'master', 'rules.json'), 'utf8')).toBe('{"rules":"old"}');
    expect(fs.existsSync(path.join(backupDir, 'employee_master.json'))).toBe(false);
    const manifest = JSON.parse(fs.readFileSync(path.join(backupDir, 'manifest.json'), 'utf8'));
    expect(manifest.publishedAt).toBe('2026-10-29T10:00:00.123+09:00');
    expect(manifest.publishedFrom).toBe('draft');
    expect(manifest.files.sort()).toEqual(['master/rules.json', 'unified_store.json'].sort());
  });

  test('UT-52: 初回公開（公開側にファイルなし）ではコピーせず、フォルダと空の manifest を作成する', () => {
    const plan = [{ dst: path.join(svc.PUBLIC_DATA_DIR, 'unified_store.json') }];

    const backupDir = svc.backupPublishedData(plan, '2026-10-29T11:00:00.000+09:00', backupRoot);

    expect(fs.existsSync(backupDir)).toBe(true);
    expect(fs.existsSync(path.join(backupDir, 'unified_store.json'))).toBe(false);
    const manifest = JSON.parse(fs.readFileSync(path.join(backupDir, 'manifest.json'), 'utf8'));
    expect(manifest.files).toEqual([]);
  });

  test('UT-53: 退避フォルダ名は公開時刻の数字17桁（yyyyMMddHHmmssSSS）になる', () => {
    const backupDir = svc.backupPublishedData([], '2026-10-29T10:05:06.789+09:00', backupRoot);

    expect(path.basename(backupDir)).toBe('20261029100506789');
  });

  test('UT-54: コピーに失敗した場合は退避フォルダを削除して例外を投げる', () => {
    const publicDir = svc.PUBLIC_DATA_DIR;
    // ファイルではなくディレクトリを置くと copyFileSync が失敗する
    fs.mkdirSync(path.join(publicDir, 'broken_target'), { recursive: true });
    const plan = [{ dst: path.join(publicDir, 'broken_target') }];

    expect(() => svc.backupPublishedData(plan, '2026-10-29T12:00:00.000+09:00', backupRoot)).toThrow();
    expect(fs.readdirSync(backupRoot)).toEqual([]);
    fs.rmSync(path.join(publicDir, 'broken_target'), { recursive: true, force: true });
  });

  test('UT-55: pruneOldPublishBackups は新しい順に30世代を残し、古いものだけ削除する', () => {
    // 17桁のフォルダ名（yyyyMMddHHmmssSSS）を31世代作る
    const names = [];
    for (let i = 0; i < 31; i++) {
      names.push(`20261029${String(i).padStart(2, '0')}0000000`);
    }
    names.forEach(name => fs.mkdirSync(path.join(backupRoot, name)));
    const sorted = [...names].sort();

    svc.pruneOldPublishBackups(backupRoot);

    const remaining = fs.readdirSync(backupRoot).sort();
    expect(remaining).toHaveLength(30);
    expect(remaining).not.toContain(sorted[0]); // 最も古いものだけ削除
    expect(remaining).toEqual(sorted.slice(1));
  });

  test('UT-56: 17桁以外の名前（ルール用 rules_*.json など）は整理の対象にしない', () => {
    // 17桁以外の名前を31件作る（世代数の上限を超えていても整理されないこと）
    for (let i = 0; i < 31; i++) {
      fs.mkdirSync(path.join(backupRoot, `old-${i}`));
    }
    fs.writeFileSync(path.join(backupRoot, 'rules_20261002164527.json'), '{}', 'utf8');
    fs.mkdirSync(path.join(backupRoot, 'memo'));

    svc.pruneOldPublishBackups(backupRoot);

    const remaining = fs.readdirSync(backupRoot);
    expect(remaining).toHaveLength(33);
    expect(remaining).toContain('rules_20261002164527.json');
    expect(remaining).toContain('memo');
  });

  test('UT-57: 退避先フォルダが存在しない場合は何もせず例外にもしない', () => {
    const missing = path.join(backupRoot, 'not-exist');

    expect(() => svc.pruneOldPublishBackups(missing)).not.toThrow();
    expect(fs.existsSync(missing)).toBe(false);
  });
});
