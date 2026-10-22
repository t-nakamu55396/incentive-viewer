const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  loadEmployeeMaster,
  updateEmployeeMasterFromCsv,
  updateEmployeeMasterFromSpreadsheetUrl,
  updateEmployeeMasterFromSheetObjects,
  generateMasterDiffReport,
} = require('../../src/data/employeeMasterBuilder');

// テスト用の一時ディレクトリ（ケースごとに専用サブディレクトリを作る）
let tmpRoot;
let seq = 0;

beforeAll(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'empmaster-test-'));
});

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

/** ケース専用の空ディレクトリを作成して返す */
function freshDir() {
  const dir = path.join(tmpRoot, `case-${seq++}`);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** 2次元配列を CSV 文字列に変換する（カンマ・改行・ダブルクォートを含むセルは引用符で囲む） */
function toCsv(rows) {
  return rows
    .map((cells) =>
      cells
        .map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c))
        .join(',')
    )
    .join('\n');
}

/** CSV を書き出してパスを返す */
function writeCsv(dir, name, rows) {
  const filePath = path.join(dir, name);
  fs.writeFileSync(filePath, toCsv(rows), 'utf8');
  return filePath;
}

/** JSON を書き出してパスを返す */
function writeJson(dir, name, obj) {
  const filePath = path.join(dir, name);
  fs.writeFileSync(filePath, typeof obj === 'string' ? obj : JSON.stringify(obj), 'utf8');
  return filePath;
}

/** 抽出データ(ALL).csv から社員を作るときのヘッダー（コード上の列名） */

/** 社員マスタ.csv（更新用）のヘッダー（列は位置で読むため、名前は一意であればよい） */
const HDR_UPDATE = ['区分', '社員番号', '社員名', '部署CD', 'スキルポジション', '対象', '対象外理由', '上長加点'];

/** 既存の employee_master.json の 1 社員分 */
const existingEmp = (overrides = {}) => ({
  emp_no: 'E001',
  emp_name: '既存太郎',
  dept_cd: 'GB20',
  skill_position: 'PL',
  target_type: '対象',
  out_of_scope_reason: '',
  jocho_katen: 5,
  ...overrides,
});

describe('employeeMasterBuilder.js ユニットテスト', () => {
  let warn;
  let error;

  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    error = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
    error.mockRestore();
  });

  // ===== 1〜2. 【廃止】ALL からの社員マスタ生成と、その補助関数 =====
  // 案A の実装に伴い、ALL からの社員マスタ生成を廃止し、関数とその補助関数を削除した。
  // ケース ID は欠番にせず、廃止として残す。
  describe('【廃止】buildEmployeeMaster 系', () => {
    test.todo('UT-01: 【廃止】computeFileHash（関数削除）');
    test.todo('UT-02: 【廃止】computeFileHash のハッシュ形式と内容一致（関数削除）');
    test.todo('UT-03: 【廃止】sourceHasChanged（関数削除）');
    test.todo('UT-04: 【廃止】sourceHasChanged の一致・不一致判定（関数削除）');
    test.todo('UT-05: 【廃止】buildEmployeeMaster CSV からの生成（関数削除）');
    test.todo('UT-06: 【廃止】buildEmployeeMaster の出力項目（関数削除）');
    test.todo('UT-07: 【廃止】buildEmployeeMaster の重複・空の社員番号（関数削除）');
    test.todo('UT-08: 【廃止】buildEmployeeMaster の sourceVersion（関数削除）');
    test.todo('UT-09: 【廃止】buildEmployeeMaster の skipped 判定（関数削除）');
    test.todo('UT-10: 【廃止】buildEmployeeMaster の再生成（関数削除）');
    test.todo('UT-11: 【廃止】buildEmployeeMaster の既存ファイル破損時（関数削除）');
    test.todo('UT-12: 【廃止】buildEmployeeMaster の出力フォルダ作成（関数削除）');
    test.todo('UT-13: 【廃止】buildEmployeeMaster の部署CD 空（関数削除）');
    test.todo('UT-14: 【廃止】buildEmployeeMaster の部署CD 読取（関数削除）');
    test.todo('UT-15: 【廃止】buildEmployeeMaster レコード配列からの生成（関数削除）');
    test.todo('UT-16: 【廃止】buildEmployeeMaster 既存マスタがあれば skipped（関数削除）');
    test.todo('UT-17: 【廃止】buildEmployeeMaster レコード配列の社員番号の空白除去（関数削除）');
  });

  // ===== 3. loadEmployeeMaster（読み込み） =====
  describe('loadEmployeeMaster()', () => {
    test('UT-18: ファイルが無い場合は社員が空のオブジェクトを返すこと', () => {
      expect(loadEmployeeMaster(path.join(freshDir(), 'none.json'))).toEqual({ employees: {} });
    });

    test('UT-19: JSON が壊れている場合はエラーを出力し、社員が空のオブジェクトを返すこと', () => {
      const dir = freshDir();
      expect(loadEmployeeMaster(writeJson(dir, 'm.json', '{ broken'))).toEqual({ employees: {} });
      expect(error).toHaveBeenCalledWith(expect.stringContaining('employee_master.json の読み込みに失敗'), expect.any(String));
    });

    test('UT-20: 正しい JSON はそのまま返すこと', () => {
      const dir = freshDir();
      const data = { employees: { E001: existingEmp() } };
      expect(loadEmployeeMaster(writeJson(dir, 'm.json', data))).toEqual(data);
    });
  });

  // ===== 4. updateEmployeeMasterFromCsv（社員マスタ.csv のアップロード） =====
  describe('updateEmployeeMasterFromCsv()', () => {
    test('UT-21: 社員マスタ.csv が無い場合は例外を投げること', () => {
      const dir = freshDir();
      expect(() => updateEmployeeMasterFromCsv(path.join(dir, 'none.csv'), path.join(dir, 'm.json'))).toThrow('社員マスタ.csv が見つかりません');
    });

    test('UT-22: 区分 1 は追加・更新し、対象=1 は「対象」、対象=0 は「対象外」になること', () => {
      const dir = freshDir();
      const csv = writeCsv(dir, 'upd.csv', [
        HDR_UPDATE,
        ['1', 'E001', '山田', 'GB20', 'PL', '1', '', '3'],
        ['1', 'E002', '佐藤', 'HC10', 'PM', '0', '休職', ''],
      ]);
      const out = path.join(dir, 'm.json');
      const result = updateEmployeeMasterFromCsv(csv, out);
      expect(result).toEqual({ updateCount: 2, deleteCount: 0, errors: [], warnings: [] });
      const { employees } = JSON.parse(fs.readFileSync(out, 'utf8'));
      expect(employees.E001).toEqual({
        emp_no: 'E001', emp_name: '山田', dept_cd: 'GB20', skill_position: 'PL',
        target_type: '対象', out_of_scope_reason: '', jocho_katen: 3,
      });
      expect(employees.E002.target_type).toBe('対象外');
      expect(employees.E002.out_of_scope_reason).toBe('休職');
    });

    test('UT-23: 対象外で理由が空欄の場合は「(理由未設定)」を設定し、警告を出すこと', () => {
      const dir = freshDir();
      const csv = writeCsv(dir, 'upd.csv', [HDR_UPDATE, ['1', 'E001', '山田', 'GB20', 'PL', '0', '', '']]);
      const out = path.join(dir, 'm.json');
      updateEmployeeMasterFromCsv(csv, out);
      expect(JSON.parse(fs.readFileSync(out, 'utf8')).employees.E001.out_of_scope_reason).toBe('(理由未設定)');
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('E001'));
    });

    test('UT-24: 区分 2 は既存社員を削除し、件数に含めること（存在しない社員は件数に含めない）', () => {
      const dir = freshDir();
      const out = writeJson(dir, 'm.json', { employees: { E001: existingEmp(), E002: existingEmp({ emp_no: 'E002' }) } });
      const csv = writeCsv(dir, 'upd.csv', [HDR_UPDATE, ['2', 'E001', '', '', '', '', '', ''], ['2', 'E999', '', '', '', '', '', '']]);
      const result = updateEmployeeMasterFromCsv(csv, out);
      expect(result.deleteCount).toBe(1);
      const { employees } = JSON.parse(fs.readFileSync(out, 'utf8'));
      expect(employees.E001).toBeUndefined();
      expect(employees.E002).toBeDefined();
    });

    test('UT-25: 区分が空欄またはそれ以外の行は処理せず、件数にも含めないこと', () => {
      const dir = freshDir();
      const csv = writeCsv(dir, 'upd.csv', [HDR_UPDATE, ['', 'E001', '山田', 'GB20', 'PL', '1', '', ''], ['9', 'E002', '佐藤', 'HC10', 'PM', '1', '', '']]);
      const out = path.join(dir, 'm.json');
      const result = updateEmployeeMasterFromCsv(csv, out);
      expect(result).toEqual({
        updateCount: 0,
        deleteCount: 0,
        errors: [],
        warnings: ['行 2: 区分の値が不正です（9）- 処理しません'],
      });
      expect(JSON.parse(fs.readFileSync(out, 'utf8')).employees).toEqual({});
    });

    test('UT-26: 区分 1 で必須項目（社員番号・社員名・部署CD・スキルポジション・対象）が空欄の行はスキップしエラーを記録すること', () => {
      const dir = freshDir();
      const csv = writeCsv(dir, 'upd.csv', [HDR_UPDATE, ['1', 'E001', '', '', '', '', '', '']]);
      const out = path.join(dir, 'm.json');
      const result = updateEmployeeMasterFromCsv(csv, out);
      expect(result.updateCount).toBe(0);
      expect(result.errors).toEqual(['行 1: 必須項目が空欄です（社員名, 部署CD, スキルポジション, 対象）- スキップします']);
    });

    test('UT-27: 列数が 8 未満の CSV は行ごとにエラーを記録すること', () => {
      const dir = freshDir();
      const csv = writeCsv(dir, 'upd.csv', [
        ['区分', '社員番号', '社員名', '部署CD', 'スキルポジション', '対象', '対象外理由'],
        ['1', 'E001', '山田', 'GB20', 'PL', '1', ''],
      ]);
      const result = updateEmployeeMasterFromCsv(csv, path.join(dir, 'm.json'));
      expect(result.updateCount).toBe(0);
      expect(result.errors).toEqual(['行 1: カラム数が不足しています（7列、要8列以上）']);
    });

    test('UT-28: 上長加点が数値でない・範囲外（±30 を超える）の行はスキップしエラーを記録すること', () => {
      const dir = freshDir();
      const csv = writeCsv(dir, 'upd.csv', [
        HDR_UPDATE,
        ['1', 'E001', '山田', 'GB20', 'PL', '1', '', 'abc'],
        ['1', 'E002', '佐藤', 'GB20', 'PL', '1', '', '31'],
        ['1', 'E003', '鈴木', 'GB20', 'PL', '1', '', '-31'],
      ]);
      const result = updateEmployeeMasterFromCsv(csv, path.join(dir, 'm.json'));
      expect(result.updateCount).toBe(0);
      expect(result.errors).toEqual([
        '行 1: 上長加点が数値ではありません（abc）- スキップします',
        '行 2: 上長加点の値が範囲外です（31、-30～+30の範囲で指定）- スキップします',
        '行 3: 上長加点の値が範囲外です（-31、-30～+30の範囲で指定）- スキップします',
      ]);
    });

    test('UT-29: 上長加点の境界値 ±30 は有効であること', () => {
      const dir = freshDir();
      const csv = writeCsv(dir, 'upd.csv', [
        HDR_UPDATE,
        ['1', 'E001', '山田', 'GB20', 'PL', '1', '', '30'],
        ['1', 'E002', '佐藤', 'GB20', 'PL', '1', '', '-30'],
      ]);
      const out = path.join(dir, 'm.json');
      const result = updateEmployeeMasterFromCsv(csv, out);
      expect(result.updateCount).toBe(2);
      const { employees } = JSON.parse(fs.readFileSync(out, 'utf8'));
      expect(employees.E001.jocho_katen).toBe(30);
      expect(employees.E002.jocho_katen).toBe(-30);
    });

    test('UT-30: 既存社員で上長加点が空欄なら既存の値を維持し、既存社員の空欄項目も既存値を維持すること', () => {
      const dir = freshDir();
      const out = writeJson(dir, 'm.json', { employees: { E001: existingEmp() } });
      const csv = writeCsv(dir, 'upd.csv', [HDR_UPDATE, ['1', 'E001', '', '', '', '1', '', '']]);
      updateEmployeeMasterFromCsv(csv, out);
      expect(JSON.parse(fs.readFileSync(out, 'utf8')).employees.E001).toEqual({
        emp_no: 'E001', emp_name: '既存太郎', dept_cd: 'GB20', skill_position: 'PL',
        target_type: '対象', out_of_scope_reason: '', jocho_katen: 5,
      });
    });

    test('UT-31: 新規社員で上長加点が空欄なら 0 になること', () => {
      const dir = freshDir();
      const csv = writeCsv(dir, 'upd.csv', [HDR_UPDATE, ['1', 'E001', '山田', 'GB20', 'PL', '1', '', '']]);
      const out = path.join(dir, 'm.json');
      updateEmployeeMasterFromCsv(csv, out);
      expect(JSON.parse(fs.readFileSync(out, 'utf8')).employees.E001.jocho_katen).toBe(0);
    });

    test('UT-32: 既存の employee_master.json が壊れている場合は警告を出し、新規として保存すること', () => {
      const dir = freshDir();
      const out = writeJson(dir, 'm.json', '{ broken');
      const csv = writeCsv(dir, 'upd.csv', [HDR_UPDATE, ['1', 'E001', '山田', 'GB20', 'PL', '1', '', '']]);
      const result = updateEmployeeMasterFromCsv(csv, out);
      expect(result.updateCount).toBe(1);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('既存 employee_master.json の読み込み失敗'), expect.any(String));
    });

    test('UT-33: 保存時に generatedAt・updatedAt を付与し、一時ファイルを残さないこと', () => {
      const dir = freshDir();
      const csv = writeCsv(dir, 'upd.csv', [HDR_UPDATE, ['1', 'E001', '山田', 'GB20', 'PL', '1', '', '']]);
      const out = path.join(dir, 'm.json');
      updateEmployeeMasterFromCsv(csv, out);
      const saved = JSON.parse(fs.readFileSync(out, 'utf8'));
      expect(saved.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(saved.updatedAt).toBeDefined();
      expect(fs.existsSync(`${out}.tmp`)).toBe(false);
    });

    test('UT-52: 区分が 1・2 以外、または対象が 0・1 以外の行は警告を出すこと（区分の空欄は警告しない）', () => {
      const dir = freshDir();
      const csv = writeCsv(dir, 'upd.csv', [
        HDR_UPDATE,
        ['9', 'E001', '山田', 'GB20', 'PL', '1', '', ''],
        ['1', 'E002', '佐藤', 'GB20', 'PL', '2', '', ''],
      ]);
      const out = path.join(dir, 'm.json');
      const result = updateEmployeeMasterFromCsv(csv, out);
      expect(result.warnings).toEqual([
        '行 1: 区分の値が不正です（9）- 処理しません',
        '行 2: 対象の値が不正です（2）- 対象外として取り込みます',
      ]);
      expect(JSON.parse(fs.readFileSync(out, 'utf8')).employees.E002.target_type).toBe('対象外');
    });
  });

  // ===== 5. updateEmployeeMasterFromSheetObjects（Sheets のオブジェクト配列） =====
  describe('updateEmployeeMasterFromSheetObjects()', () => {
    test('UT-34: 空の配列は ok=false を返すこと', async () => {
      const dir = freshDir();
      const result = await updateEmployeeMasterFromSheetObjects([], path.join(dir, 'm.json'));
      expect(result.ok).toBe(false);
      expect(result.message).toBe('エラー: レコード配列が空です');
    });

    test('UT-35: 必須列（社員番号・対象）が無い場合は ok=false を返すこと', async () => {
      const dir = freshDir();
      const result = await updateEmployeeMasterFromSheetObjects([{ 社員名: '山田' }], path.join(dir, 'm.json'));
      expect(result.ok).toBe(false);
      expect(result.errors).toEqual(['必須列がありません: 社員番号, 対象']);
    });

    test('UT-36: 区分 1 は追加・更新し、部署は「部署CD」と「部署コード」のどちらの列名でも読めること', async () => {
      const dir = freshDir();
      const out = path.join(dir, 'm.json');
      const result = await updateEmployeeMasterFromSheetObjects(
        [
          { 区分: '1', 社員番号: 'E001', 社員名: '山田', 部署CD: 'GB20', スキルポジション: 'PL', 対象: '1' },
          { 区分: '1', 社員番号: 'E002', 社員名: '佐藤', 部署コード: 'HC10', スキルポジション: 'PM', 対象: '1' },
        ],
        out
      );
      expect(result).toMatchObject({ ok: true, updateCount: 2, deleteCount: 0 });
      const { employees } = JSON.parse(fs.readFileSync(out, 'utf8'));
      expect(employees.E001.dept_cd).toBe('GB20');
      expect(employees.E002.dept_cd).toBe('HC10');
    });

    test('UT-37: 対象=0 で理由が空欄なら「(理由未設定)」を設定すること', async () => {
      const dir = freshDir();
      const out = path.join(dir, 'm.json');
      await updateEmployeeMasterFromSheetObjects(
        [{ 区分: '1', 社員番号: 'E001', 社員名: '山田', 部署CD: 'GB20', スキルポジション: 'PL', 対象: '0', 対象外理由: '' }],
        out
      );
      const emp = JSON.parse(fs.readFileSync(out, 'utf8')).employees.E001;
      expect(emp.target_type).toBe('対象外');
      expect(emp.out_of_scope_reason).toBe('(理由未設定)');
    });

    test('UT-38: 区分 2 は既存社員を削除すること', async () => {
      const dir = freshDir();
      const out = writeJson(dir, 'm.json', { employees: { E001: existingEmp() } });
      const result = await updateEmployeeMasterFromSheetObjects([{ 区分: '2', 社員番号: 'E001', 対象: '' }], out);
      expect(result.deleteCount).toBe(1);
      expect(JSON.parse(fs.readFileSync(out, 'utf8')).employees.E001).toBeUndefined();
    });

    test('UT-39: 必須項目が空の区分 1 行はスキップし、エラーを記録すること', async () => {
      const dir = freshDir();
      const result = await updateEmployeeMasterFromSheetObjects(
        [{ 区分: '1', 社員番号: 'E001', 社員名: '', 部署CD: 'GB20', スキルポジション: 'PL', 対象: '1' }],
        path.join(dir, 'm.json')
      );
      expect(result.updateCount).toBe(0);
      expect(result.errors).toEqual(['行 1: 必須項目が空欄です（社員名）- スキップします']);
    });

    test('UT-40: 上長加点が数値でない行はスキップし、エラーを記録すること（CSV 版と同じ）', async () => {
      const dir = freshDir();
      const out = path.join(dir, 'm.json');
      const result = await updateEmployeeMasterFromSheetObjects(
        [{ 区分: '1', 社員番号: 'E001', 社員名: '山田', 部署CD: 'GB20', スキルポジション: 'PL', 対象: '1', 上長加点: 'abc' }],
        out
      );
      expect(result.updateCount).toBe(0);
      expect(result.errors).toEqual(['行 1: 上長加点が数値ではありません（abc）- スキップします']);
      expect(JSON.parse(fs.readFileSync(out, 'utf8')).employees.E001).toBeUndefined();
    });

    test('UT-55: 上長加点が範囲外（±30 超）の行はスキップし、エラーを記録すること（境界 ±30 は有効）', async () => {
      const dir = freshDir();
      const out = path.join(dir, 'm.json');
      const base = { 区分: '1', 社員名: '山田', 部署CD: 'GB20', スキルポジション: 'PL', 対象: '1' };
      const result = await updateEmployeeMasterFromSheetObjects(
        [
          { ...base, 社員番号: 'E001', 上長加点: '31' },
          { ...base, 社員番号: 'E002', 上長加点: '-31' },
          { ...base, 社員番号: 'E003', 上長加点: '30' },
          { ...base, 社員番号: 'E004', 上長加点: '-30' },
        ],
        out
      );
      expect(result.updateCount).toBe(2);
      expect(result.errors).toEqual([
        '行 1: 上長加点の値が範囲外です（31、-30～+30の範囲で指定）- スキップします',
        '行 2: 上長加点の値が範囲外です（-31、-30～+30の範囲で指定）- スキップします',
      ]);
      const { employees } = JSON.parse(fs.readFileSync(out, 'utf8'));
      expect(employees.E003.jocho_katen).toBe(30);
      expect(employees.E004.jocho_katen).toBe(-30);
    });

    test('UT-53: 区分が 1・2 以外、または対象が 0・1 以外の行は警告を出すこと（CSV 版と同じ）', async () => {
      const dir = freshDir();
      const result = await updateEmployeeMasterFromSheetObjects(
        [
          { 区分: '9', 社員番号: 'E001', 社員名: '山田', 部署CD: 'GB20', スキルポジション: 'PL', 対象: '1' },
          { 区分: '1', 社員番号: 'E002', 社員名: '佐藤', 部署CD: 'GB20', スキルポジション: 'PL', 対象: '2' },
        ],
        path.join(dir, 'm.json')
      );
      expect(result.warnings).toEqual([
        '行 1: 区分の値が不正です（9）- 処理しません',
        '行 2: 対象の値が不正です（2）- 対象外として取り込みます',
      ]);
    });

    test('UT-54: 区分が空欄の行と対象=0 の行では警告を出さないこと', async () => {
      const dir = freshDir();
      const result = await updateEmployeeMasterFromSheetObjects(
        [
          { 区分: '', 社員番号: 'E001', 社員名: '山田', 部署CD: 'GB20', スキルポジション: 'PL', 対象: '1' },
          { 区分: '1', 社員番号: 'E002', 社員名: '佐藤', 部署CD: 'GB20', スキルポジション: 'PL', 対象: '0', 対象外理由: '休職' },
        ],
        path.join(dir, 'm.json')
      );
      expect(result.warnings).toEqual([]);
    });
  });

  // ===== 6. updateEmployeeMasterFromSpreadsheetUrl（スプレッドシート取得） =====
  describe('updateEmployeeMasterFromSpreadsheetUrl()', () => {
    const realFetch = global.fetch;
    afterEach(() => {
      global.fetch = realFetch;
    });

    test('UT-41: スプレッドシートの URL が不正な場合は ok=false を返すこと', async () => {
      const dir = freshDir();
      const result = await updateEmployeeMasterFromSpreadsheetUrl('https://example.com/none', path.join(dir, 'm.json'));
      expect(result.ok).toBe(false);
      expect(result.message).toContain('スプレッドシートURLが無効です');
    });

    test('UT-42: 取得 URL は ID を使った CSV エクスポート形式になること', async () => {
      const dir = freshDir();
      global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200, text: async () => toCsv([HDR_UPDATE]) });
      await updateEmployeeMasterFromSpreadsheetUrl('https://docs.google.com/spreadsheets/d/ABC_123-xyz/edit#gid=0', path.join(dir, 'm.json'));
      expect(global.fetch.mock.calls[0][0]).toBe('https://docs.google.com/spreadsheets/d/ABC_123-xyz/export?format=csv');
    });

    test('UT-43: HTTP エラー（403 など）の場合は ok=false とステータスを含むメッセージを返すこと', async () => {
      const dir = freshDir();
      global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 403, text: async () => '' });
      const result = await updateEmployeeMasterFromSpreadsheetUrl('https://docs.google.com/spreadsheets/d/ABC/edit', path.join(dir, 'm.json'));
      expect(result.ok).toBe(false);
      expect(result.message).toContain('HTTP 403');
    });

    test('UT-44: 取得内容が空白のみの場合は ok=false を返すこと', async () => {
      const dir = freshDir();
      global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200, text: async () => '   ' });
      const result = await updateEmployeeMasterFromSpreadsheetUrl('https://docs.google.com/spreadsheets/d/ABC/edit', path.join(dir, 'm.json'));
      expect(result.ok).toBe(false);
      expect(result.message).toContain('スプレッドシートが空です');
    });

    test('UT-45: 通信エラーの場合は ok=false と例外のメッセージを返すこと', async () => {
      const dir = freshDir();
      global.fetch = jest.fn().mockRejectedValue(new Error('network down'));
      const result = await updateEmployeeMasterFromSpreadsheetUrl('https://docs.google.com/spreadsheets/d/ABC/edit', path.join(dir, 'm.json'));
      expect(result.ok).toBe(false);
      expect(result.errors).toEqual(['network down']);
    });

    test('UT-46: 取得成功時は社員マスタを更新し、一時 CSV を削除すること', async () => {
      const dir = freshDir();
      const out = path.join(dir, 'm.json');
      const csv = toCsv([HDR_UPDATE, ['1', 'E001', '山田', 'GB20', 'PL', '1', '', '']]);
      global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200, text: async () => csv });
      const result = await updateEmployeeMasterFromSpreadsheetUrl('https://docs.google.com/spreadsheets/d/ABC/edit', out);
      expect(result).toMatchObject({ ok: true, updateCount: 1, deleteCount: 0 });
      expect(result.message).toContain('更新: 1件');
      expect(fs.readdirSync(dir).some((f) => f.startsWith('.employee_master_temp_'))).toBe(false);
    });
  });

  // ===== 7. generateMasterDiffReport（差異レポート） =====
  describe('generateMasterDiffReport()', () => {
    test('UT-47: 抽出データ(ALL).csv が無い場合は ok=false を返し、reports フォルダも作らないこと', () => {
      const dir = freshDir();
      const result = generateMasterDiffReport(dir);
      expect(result).toEqual({ ok: false, csvText: null, filename: null, unregisteredCount: 0, deptMismatchCount: 0 });
      expect(fs.existsSync(path.join(dir, 'reports'))).toBe(false);
    });

    test('UT-48: マスタに未登録の社員と、部署が不一致の社員を検出し、BOM 付き CSV の内容を返すこと（ファイルは作らない）', () => {
      const dir = freshDir();
      writeCsv(dir, '抽出データ(ALL).csv', [
        ['社員番号', '社員名', '部署CD'],
        ['E001', '山田', 'GB20'],
        ['E002', '佐藤', 'HC10'],
        ['E003', '鈴木', 'GB20'],
      ]);
      writeJson(dir, 'employee_master.json', {
        employees: {
          E001: existingEmp({ dept_cd: 'GB20' }),
          E003: existingEmp({ emp_no: 'E003', dept_cd: 'GB99' }),
        },
      });
      const result = generateMasterDiffReport(dir);
      expect(result).toMatchObject({ ok: true, unregisteredCount: 1, deptMismatchCount: 1 });
      expect(result.filename).toMatch(/^master_diff_\d{14}\.csv$/);
      expect(result.csvText.charCodeAt(0)).toBe(0xfeff); // UTF-8 BOM
      const lines = result.csvText.slice(1).split('\n');
      expect(lines[0]).toBe('"種別","社員番号","社員名","部署CD","マスタ部署CD","不一致内容"');
      expect(lines[1]).toBe('"未登録","E002","佐藤","HC10","","マスタに未登録"');
      expect(lines[2]).toBe('"部署不一致","E003","鈴木","GB20","GB99","抽出データ: GB20 vs マスタ: GB99"');
      expect(lines).toHaveLength(3);
      expect(fs.existsSync(path.join(dir, 'reports'))).toBe(false);
    });

    test('UT-49: 同じ社員番号が複数行ある場合は 1 回だけ判定すること', () => {
      const dir = freshDir();
      writeCsv(dir, '抽出データ(ALL).csv', [['社員番号', '社員名', '部署CD'], ['E002', '佐藤', 'HC10'], ['E002', '佐藤', 'HC10']]);
      writeJson(dir, 'employee_master.json', { employees: {} });
      expect(generateMasterDiffReport(dir).unregisteredCount).toBe(1);
    });

    test('UT-50: 差異がない場合は ok=true で、CSV 内容を返さず、ファイルも作らないこと', () => {
      const dir = freshDir();
      writeCsv(dir, '抽出データ(ALL).csv', [['社員番号', '社員名', '部署CD'], ['E001', '山田', 'GB20']]);
      writeJson(dir, 'employee_master.json', { employees: { E001: existingEmp({ dept_cd: 'GB20' }) } });
      const result = generateMasterDiffReport(dir);
      expect(result).toEqual({ ok: true, csvText: null, filename: null, unregisteredCount: 0, deptMismatchCount: 0 });
      expect(fs.existsSync(path.join(dir, 'reports'))).toBe(false);
    });
  });

  // ===== 8. エクスポート =====
  describe('エクスポート', () => {
    test('UT-51: 公開関数がすべて公開されていること', () => {
      const mod = require('../../src/data/employeeMasterBuilder');
      expect(Object.keys(mod).sort()).toEqual(
        [
          'generateMasterDiffReport',
          'loadEmployeeMaster',
          'updateEmployeeMasterFromCsv',
          'updateEmployeeMasterFromSheetObjects',
          'updateEmployeeMasterFromSpreadsheetUrl',
        ].sort()
      );
    });
  });
});
