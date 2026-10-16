const fsp = require('fs').promises;
const fs = require('fs');
const path = require('path');

// 本来の関数を退避（data 配下以外のファイル読み込みは、Jest 自身が使うため差し替えない）
const realReadFile = fsp.readFile;
const realWriteFile = fsp.writeFile;
const realRename = fsp.rename;
const realUnlink = fsp.unlink;
const realAccess = fsp.access;
const realReadFileSync = fs.readFileSync;

const {
  loadUnifiedStore,
  loadUnifiedStoreSync,
  saveUnifiedStore,
  validateUnifiedStore,
  updateEmployee,
  updateProject,
  copyBetweenModes,
  mutateUnifiedStore,
  normalizeEmployeeId,
  UnifiedStoreError,
} = require('../../src/data/unifiedStoreLoader');

// モジュールが参照するファイルの場所（プロジェクトの data/{mode}/unified_store.json）
const PROJECT_ROOT = path.join(__dirname, '..', '..');
const storePath = (mode) => path.join(PROJECT_ROOT, 'data', mode, 'unified_store.json');
const DATA_ROOT = path.join(PROJECT_ROOT, 'data');
/** 差し替え対象（データフォルダ配下）かどうか */
const isDataPath = (p) => typeof p === 'string' && p.startsWith(DATA_ROOT);

/** 必須セクションをすべて持つ正しいストア */
const validStore = () => ({
  version: '1.0',
  masters: {
    targetFlags: {},
    qualities: [],
    scales: [],
    departments: [],
    awards: [],
    employees: {},
  },
  rankings: {},
  overrides: { employees: {}, projects: {} },
  metadata: {},
  lastModifiedAt: '2026-01-01T00:00:00.000Z',
});

// 実ファイルには触れず、メモリ上のファイル群で読み書きを再現する
let files;

function enoent(p) {
  const err = new Error(`ENOENT: no such file or directory, '${p}'`);
  err.code = 'ENOENT';
  return err;
}

beforeEach(() => {
  files = new Map();
  jest.spyOn(fsp, 'readFile').mockImplementation((p, ...rest) => {
    if (!isDataPath(p)) return realReadFile(p, ...rest);
    if (!files.has(p)) return Promise.reject(enoent(p));
    return Promise.resolve(files.get(p));
  });
  jest.spyOn(fsp, 'writeFile').mockImplementation((p, content, ...rest) => {
    if (!isDataPath(p)) return realWriteFile(p, content, ...rest);
    files.set(p, String(content));
    return Promise.resolve();
  });
  jest.spyOn(fsp, 'rename').mockImplementation((from, to) => {
    if (!isDataPath(from)) return realRename(from, to);
    if (!files.has(from)) return Promise.reject(enoent(from));
    files.set(to, files.get(from));
    files.delete(from);
    return Promise.resolve();
  });
  jest.spyOn(fsp, 'unlink').mockImplementation((p) => {
    if (!isDataPath(p)) return realUnlink(p);
    if (!files.has(p)) return Promise.reject(enoent(p));
    files.delete(p);
    return Promise.resolve();
  });
  jest.spyOn(fsp, 'access').mockImplementation((p, ...rest) => {
    if (!isDataPath(p)) return realAccess(p, ...rest);
    if (!files.has(p)) return Promise.reject(enoent(p));
    return Promise.resolve();
  });
  jest.spyOn(fs, 'readFileSync').mockImplementation((p, ...rest) => {
    if (!isDataPath(p)) return realReadFileSync(p, ...rest);
    if (!files.has(p)) throw enoent(p);
    return files.get(p);
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('unifiedStoreLoader.js ユニットテスト', () => {

  // ===== 1. loadUnifiedStoreSync（同期読み込み） =====
  describe('loadUnifiedStoreSync()', () => {
    test('UT-01: 指定モードのファイルを読み込み、検証済みのストアを返すこと', () => {
      files.set(storePath('draft'), JSON.stringify(validStore()));
      const store = loadUnifiedStoreSync('draft');
      expect(store.version).toBe('1.0');
    });

    test('UT-02: モードを省略すると draft のファイルを読むこと', () => {
      files.set(storePath('draft'), JSON.stringify(validStore()));
      expect(loadUnifiedStoreSync().version).toBe('1.0');
    });

    test('UT-03: ファイルが無い場合は code=load の UnifiedStoreError を投げること', () => {
      expect(() => loadUnifiedStoreSync('public')).toThrow(UnifiedStoreError);
      try {
        loadUnifiedStoreSync('public');
      } catch (e) {
        expect(e.section).toBe('load');
        expect(e.message).toContain('unified_store.json not found');
      }
    });

    test('UT-04: JSON として不正な場合は section=parse の UnifiedStoreError を投げること', () => {
      files.set(storePath('draft'), '{ broken');
      try {
        loadUnifiedStoreSync('draft');
        throw new Error('expected throw');
      } catch (e) {
        expect(e).toBeInstanceOf(UnifiedStoreError);
        expect(e.section).toBe('parse');
      }
    });

    test('UT-05: 必須セクションが無い場合は検証エラー（section=validate）を投げること', () => {
      const store = validStore();
      delete store.metadata;
      files.set(storePath('draft'), JSON.stringify(store));
      try {
        loadUnifiedStoreSync('draft');
        throw new Error('expected throw');
      } catch (e) {
        expect(e.section).toBe('validate');
        expect(e.message).toBe('Missing required section: metadata');
      }
    });

    test('UT-06: ENOENT・SyntaxError 以外のエラーはそのまま再送出すること', () => {
      fs.readFileSync.mockImplementationOnce(() => {
        const err = new Error('permission denied');
        err.code = 'EACCES';
        throw err;
      });
      expect(() => loadUnifiedStoreSync('draft')).toThrow('permission denied');
    });
  });

  // ===== 2. loadUnifiedStore（非同期読み込み） =====
  describe('loadUnifiedStore()', () => {
    test('UT-07: 指定モードのファイルを読み込み、検証済みのストアを返すこと', async () => {
      files.set(storePath('public'), JSON.stringify(validStore()));
      const store = await loadUnifiedStore('public');
      expect(store.masters.qualities).toEqual([]);
    });

    test('UT-08: ファイルが無い場合は code=load の UnifiedStoreError を投げること', async () => {
      await expect(loadUnifiedStore('draft')).rejects.toMatchObject({ section: 'load' });
    });

    test('UT-09: JSON として不正な場合は section=parse の UnifiedStoreError を投げること', async () => {
      files.set(storePath('draft'), 'not json');
      await expect(loadUnifiedStore('draft')).rejects.toMatchObject({ section: 'parse' });
    });

    test('UT-10: 必須マスタが無い場合は section=validate.masters の検証エラーになること', async () => {
      const store = validStore();
      delete store.masters.awards;
      files.set(storePath('draft'), JSON.stringify(store));
      await expect(loadUnifiedStore('draft')).rejects.toMatchObject({
        section: 'validate.masters',
        message: 'Missing master: awards',
      });
    });
  });

  // ===== 3. saveUnifiedStore（保存：一時ファイル経由の atomic write） =====
  describe('saveUnifiedStore()', () => {
    test('UT-11: 一時ファイルに書いて検証し、本来のファイル名へ rename して保存すること', async () => {
      await saveUnifiedStore('draft', validStore());
      expect(files.has(storePath('draft'))).toBe(true);
      expect(files.has(`${storePath('draft')}.tmp`)).toBe(false);
      expect(JSON.parse(files.get(storePath('draft'))).version).toBe('1.0');
    });

    test('UT-12: 保存内容は 2 スペースのインデント付き JSON であること', async () => {
      await saveUnifiedStore('draft', validStore());
      expect(files.get(storePath('draft'))).toBe(JSON.stringify(validStore(), null, 2));
    });

    test("UT-13: mode に 'public' を指定すると public のファイルに保存されること", async () => {
      await saveUnifiedStore('public', validStore());
      expect(files.has(storePath('public'))).toBe(true);
      expect(files.has(storePath('draft'))).toBe(false);
    });

    test('UT-14: 検証に失敗する内容は保存せず、一時ファイルを削除して section=save のエラーを投げること', async () => {
      const broken = validStore();
      delete broken.overrides;
      await expect(saveUnifiedStore('draft', broken)).rejects.toMatchObject({ section: 'save' });
      expect(files.has(storePath('draft'))).toBe(false);
      expect(files.has(`${storePath('draft')}.tmp`)).toBe(false);
    });

    test('UT-15: rename に失敗した場合は一時ファイルを削除し、section=save のエラーを投げること', async () => {
      fsp.rename.mockRejectedValueOnce(new Error('disk full'));
      await expect(saveUnifiedStore('draft', validStore())).rejects.toMatchObject({
        section: 'save',
        message: 'Failed to save unified_store.json: disk full',
      });
      // 一時ファイル名は一意（"<本体>.<pid>.<時刻>.<乱数>.tmp"）になっている
      const unlinkedPath = fsp.unlink.mock.calls[0][0];
      expect(unlinkedPath.startsWith(`${storePath('draft')}.`)).toBe(true);
      expect(unlinkedPath.endsWith('.tmp')).toBe(true);
    });
  });

  // ===== 4. validateUnifiedStore（検証） =====
  describe('validateUnifiedStore()', () => {
    test('UT-16: 必須セクションとマスタがすべてあれば true を返すこと', () => {
      expect(validateUnifiedStore(validStore())).toBe(true);
    });

    test('UT-17: 必須セクションが無ければ、そのセクション名を含むエラーになること', () => {
      const store = validStore();
      delete store.rankings;
      expect(() => validateUnifiedStore(store)).toThrow('Missing required section: rankings');
    });

    test('UT-18: 必須マスタ（targetFlags など）が無ければエラーになること', () => {
      const store = validStore();
      delete store.masters.targetFlags;
      expect(() => validateUnifiedStore(store)).toThrow('Missing master: targetFlags');
    });

    test('UT-19: employees マスタは必須ではないこと（employee_master.json が真実のソース）', () => {
      const store = validStore();
      delete store.masters.employees;
      expect(validateUnifiedStore(store)).toBe(true);
    });
  });

  // ===== 5. 【廃止】loadSection（削除） =====
  describe('【廃止】loadSection', () => {
    test.todo('UT-20: 【廃止】指定セクションの内容を返す（関数削除）');
    test.todo('UT-21: 【廃止】セクションの値が無い場合は空オブジェクト（関数削除）');
    test.todo('UT-22: 【廃止】不正なセクション名はエラー（関数削除）');
  });

  // ===== 6〜7. 【廃止】updateSection / extractBuildRankingParams（削除） =====
  describe('【廃止】updateSection・extractBuildRankingParams', () => {
    test.todo('UT-23: 【廃止】既定の浅いマージ（関数削除）');
    test.todo('UT-24: 【廃止】deep マージ（関数削除）');
    test.todo('UT-25: 【廃止】配列の置き換え（関数削除）');
    test.todo('UT-26: 【廃止】lastModifiedAt の更新（関数削除）');
    test.todo('UT-27: 【廃止】存在しないセクションの扱い（関数削除）');
    test.todo('UT-28: 【廃止】buildRanking 用パラメータの組み立て（関数削除）');
    test.todo('UT-29: 【廃止】社員・工番が無い場合の既定値（関数削除）');
  });

  // ===== 8. normalizeEmployeeId（社員番号の正規化） =====
  describe('normalizeEmployeeId()', () => {
    test('UT-30: 数字の社員番号は 8 桁にゼロ埋めすること', () => {
      expect(normalizeEmployeeId('123')).toBe('00000123');
      expect(normalizeEmployeeId(42)).toBe('00000042');
    });

    test('UT-31: 既に 8 桁の社員番号は変わらず、前後の空白は除去すること', () => {
      expect(normalizeEmployeeId('00052852')).toBe('00052852');
      expect(normalizeEmployeeId(' 00056437 ')).toBe('00056437');
    });

    test('UT-32: 数字でない社員番号（PA で始まるなど）はそのまま返すこと（前後空白は除去）', () => {
      expect(normalizeEmployeeId('PA522276')).toBe('PA522276');
      expect(normalizeEmployeeId(' E001 ')).toBe('E001');
    });

    test('UT-33: 先頭が数字で後ろに文字がある場合は、数字部分だけで判定されること（仕様確認）', () => {
      // parseInt により "12abc" は 12 として扱われ、"00000012" になる
      expect(normalizeEmployeeId('12abc')).toBe('00000012');
    });
  });

  // ===== 9. updateEmployee（社員の手修正データ） =====
  describe('updateEmployee()', () => {
    test('UT-34: 社員番号を正規化して overrides.employees に反映し、updatedAt を付与して保存すること', async () => {
      files.set(storePath('draft'), JSON.stringify(validStore()));
      const result = await updateEmployee('draft', '123', { isTarget: false, johoKaten: 5 });
      expect(result).toMatchObject({ isTarget: false, johoKaten: 5 });
      expect(typeof result.updatedAt).toBe('string');
      const saved = JSON.parse(files.get(storePath('draft')));
      expect(saved.overrides.employees['00000123']).toBeDefined();
    });

    test('UT-35: overrides.employees が無い場合は作成してから更新すること', async () => {
      const store = validStore();
      delete store.overrides.employees;
      files.set(storePath('draft'), JSON.stringify(store));
      await updateEmployee('draft', '00056437', { isTarget: true });
      const saved = JSON.parse(files.get(storePath('draft')));
      expect(saved.overrides.employees['00056437'].isTarget).toBe(true);
    });
  });

  // ===== 10. updateProject（工番ごとの手修正データ） =====
  describe('updateProject()', () => {
    test('UT-36: 工番ごとに社員の状態を登録し、既定値（理由 ""、進捗 null、isFromAllData true）を補うこと', async () => {
      files.set(storePath('draft'), JSON.stringify(validStore()));
      const result = await updateProject('draft', 'K-1', [{ empId: '123', isTarget: true }]);
      expect(result['00000123']).toMatchObject({
        isTarget: true,
        reason: '',
        progress: null,
        isFromAllData: true,
      });
    });

    test('UT-37: 進捗率と isFromAllData が指定された場合は、その値を使うこと', async () => {
      files.set(storePath('draft'), JSON.stringify(validStore()));
      const result = await updateProject('draft', 'K-1', [
        { empId: '00056437', isTarget: false, reason: '休職', progress: 103.5, isFromAllData: false },
      ]);
      expect(result['00056437']).toMatchObject({ reason: '休職', progress: 103.5, isFromAllData: false });
    });

    test('UT-38: 社員ごとの指定が空なら、工番の枠だけを作って保存すること', async () => {
      files.set(storePath('draft'), JSON.stringify(validStore()));
      const result = await updateProject('draft', 'K-9');
      expect(result).toEqual({});
      expect(JSON.parse(files.get(storePath('draft'))).overrides.projects['K-9']).toEqual({});
    });
  });

  // ===== 11. 【廃止】mergeCSVData（削除） =====
  describe('【廃止】mergeCSVData', () => {
    test.todo('UT-39: 【廃止】レコードが空の場合は警告を出し、保存しない（関数削除）');
    test.todo('UT-40: 【廃止】CSV 種別ごとの取込時刻を記録して保存（関数削除）');
    test.todo('UT-41: 【廃止】csvInputs が無ければ作成して記録（関数削除）');
  });

  // ===== 12. copyBetweenModes（draft → public の複製） =====
  describe('copyBetweenModes()', () => {
    test('UT-42: draft の内容を public に保存し、公開日時と公開元（draft）を metadata に記録すること', async () => {
      files.set(storePath('draft'), JSON.stringify(validStore()));
      const draft = await copyBetweenModes();
      expect(draft.version).toBe('1.0');
      const pub = JSON.parse(files.get(storePath('public')));
      expect(pub.metadata.publishedFrom).toBe('draft');
      expect(typeof pub.metadata.publishedAt).toBe('string');
    });
  });

  // ===== 13. 【廃止】autoMigrateIfNeeded（削除） =====
  describe('【廃止】autoMigrateIfNeeded', () => {
    test.todo('UT-43: 【廃止】ファイルが既にある場合は何もしない（関数削除）');
    test.todo('UT-44: 【廃止】無い場合のマイグレーション呼び出し（関数削除）');
    test.todo('UT-45: 【廃止】マイグレーション失敗時の続行（関数削除）');
  });

  // ===== 14. エクスポート =====
  describe('エクスポート', () => {
    test('UT-46: 公開関数がすべて公開されていること', () => {
      const mod = require('../../src/data/unifiedStoreLoader');
      expect(Object.keys(mod).sort()).toEqual(
        [
          'UnifiedStoreError',
          'copyBetweenModes',
          'loadUnifiedStore',
          'loadUnifiedStoreSync',
          'mutateUnifiedStore',
          'normalizeEmployeeId',
          'saveUnifiedStore',
          'updateEmployee',
          'updateProject',
          'validateUnifiedStore',
        ].sort()
      );
    });
  });
});

// ===== 5. 同時更新（D-6）: 書き込みを直列化し、変更が消えないことを確認 =====
describe('統合ストアの同時更新（D-6）', () => {
  const savedStore = () => JSON.parse(files.get(storePath('draft')));

  test('UT-47: 同じ社員の手修正を 2 件同時に保存しても、両方が残ること', async () => {
    files.set(storePath('draft'), JSON.stringify(validStore()));
    await Promise.all([
      updateEmployee('draft', '1', { isTarget: true }),
      updateEmployee('draft', '2', { isTarget: false }),
    ]);
    expect(Object.keys(savedStore().overrides.employees).sort()).toEqual(['00000001', '00000002']);
  });

  test('UT-48: 社員の手修正と工番の手修正を同時に保存しても、両方が残ること', async () => {
    files.set(storePath('draft'), JSON.stringify(validStore()));
    await Promise.all([
      updateEmployee('draft', '1', { isTarget: true }),
      updateProject('draft', 'W001', [{ empId: '1', isTarget: true }]),
    ]);
    const saved = savedStore();
    expect(saved.overrides.employees['00000001']).toBeDefined();
    expect(saved.overrides.projects.W001['00000001']).toBeDefined();
  });

  test('UT-49: 変更処理が例外を投げた場合は保存せず、後続の保存は止まらないこと', async () => {
    files.set(storePath('draft'), JSON.stringify(validStore()));
    await expect(
      mutateUnifiedStore('draft', () => {
        throw new Error('boom');
      })
    ).rejects.toThrow('boom');
    await updateEmployee('draft', '1', { isTarget: true });
    expect(savedStore().overrides.employees['00000001']).toBeDefined();
  });
});
