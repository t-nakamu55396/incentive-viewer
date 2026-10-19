const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  validateQualityMaster,
  validateScaleMaster,
  validateDepartmentMaster,
  validateAwardMaster,
  validateAllMasters,
} = require('../../src/data/masterValidation');

// 部署マスタの削除制限チェックで使う一時ファイル置き場
let tmpDir;

beforeAll(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mastervalidation-test-'));
});

afterAll(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

/**
 * テスト用ファイルを一時ディレクトリに書き出し、そのパスを返す
 * @param {string} name ファイル名
 * @param {string} content 書き出す内容
 * @returns {string}
 */
function writeTmp(name, content) {
  const filePath = path.join(tmpDir, name);
  fs.writeFileSync(filePath, content, 'utf8');
  return filePath;
}

describe('masterValidation.js ユニットテスト', () => {

  // ===== 1. validateQualityMaster: 品質マスタ =====
  describe('validateQualityMaster()', () => {
    test('UT-01: 正しい設定（下限値が降順・ポイントも降順）の場合は ok になること', () => {
      const items = [
        { id: 'q1', lowerBound: 100, point: 10 },
        { id: 'q2', lowerBound: 50, point: 5 },
        { id: 'q3', lowerBound: 0, point: 0 },
      ];
      expect(validateQualityMaster(items)).toEqual({ ok: true, errors: [], warnings: [] });
    });

    test('UT-02: items が配列でない場合（null）はエラーになること', () => {
      const result = validateQualityMaster(null);
      expect(result.ok).toBe(false);
      expect(result.errors).toEqual(['[品質] items がArray型ではありません']);
    });

    test('UT-03: 空配列は最低1件必要という理由でエラーになること', () => {
      const result = validateQualityMaster([]);
      expect(result.ok).toBe(false);
      expect(result.errors).toEqual(['[品質] 品質マスタは最低1件の設定が必要です']);
    });

    test('UT-04: id が未指定の項目はエラーになること', () => {
      const result = validateQualityMaster([{ lowerBound: 50, point: 5 }]);
      expect(result.ok).toBe(false);
      expect(result.errors).toContain('[品質][0] id が指定されていません');
    });

    test('UT-05: point が整数でない場合（小数・文字列）はエラーになること', () => {
      const decimal = validateQualityMaster([{ id: 'q1', lowerBound: 50, point: 1.5 }]);
      expect(decimal.errors).toContain('[品質][0] point は整数である必要があります（got 1.5）');

      const str = validateQualityMaster([{ id: 'q1', lowerBound: 50, point: '10' }]);
      expect(str.errors).toContain('[品質][0] point は整数である必要があります（got 10）');
    });

    test('UT-06: point の境界値 0 と 100 は範囲内として ok になること', () => {
      const items = [
        { id: 'q1', lowerBound: 100, point: 100 },
        { id: 'q2', lowerBound: 0, point: 0 },
      ];
      expect(validateQualityMaster(items).ok).toBe(true);
    });

    test('UT-07: point が 0～100 の範囲外（-1, 101）の場合はエラーになること', () => {
      const low = validateQualityMaster([{ id: 'q1', lowerBound: 50, point: -1 }]);
      expect(low.errors).toContain('[品質][0] point は 0～100 の範囲内である必要があります（got -1）');

      const high = validateQualityMaster([{ id: 'q1', lowerBound: 50, point: 101 }]);
      expect(high.errors).toContain('[品質][0] point は 0～100 の範囲内である必要があります（got 101）');
    });

    test('UT-08: 同一の下限値（lowerBound）が重複している場合はエラーになること', () => {
      const items = [
        { id: 'q1', lowerBound: 50, point: 10 },
        { id: 'q2', lowerBound: 50, point: 5 },
      ];
      const result = validateQualityMaster(items);
      expect(result.ok).toBe(false);
      expect(result.errors).toContain('[品質][1] lowerBound が重複しています: 50');
    });

    test('UT-09: 下限値が降順でない場合はエラーになること', () => {
      const items = [
        { id: 'q1', lowerBound: 30, point: 10 },
        { id: 'q2', lowerBound: 50, point: 5 },
      ];
      const result = validateQualityMaster(items);
      expect(result.ok).toBe(false);
      expect(result.errors).toContain('[品質] lowerBound が降順でありません: 30 → 50');
    });

    test('UT-10: 下限値の大きいランクのポイントが小さい場合（ポイント逆転）はエラーになること', () => {
      const items = [
        { id: 'q1', lowerBound: 50, point: 5 },
        { id: 'q2', lowerBound: 30, point: 10 },
      ];
      const result = validateQualityMaster(items);
      expect(result.ok).toBe(false);
      expect(result.errors.some((e) => e.includes('ポイント逆転'))).toBe(true);
    });

    test('UT-11: lowerBound が null の項目は降順・ポイント逆転の比較対象外になること', () => {
      const items = [
        { id: 'q1', lowerBound: 50, point: 5 },
        { id: 'q2', lowerBound: null, point: 20 },
      ];
      expect(validateQualityMaster(items).ok).toBe(true);
    });

    test('UT-12: point が数値型でない場合は範囲チェックをスキップし、整数チェックのみ行うこと', () => {
      const result = validateQualityMaster([{ id: 'q1', lowerBound: 50, point: '150' }]);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toContain('point は整数である必要があります');
    });
  });

  // ===== 2. validateScaleMaster: 規模マスタ =====
  describe('validateScaleMaster()', () => {
    test('UT-13: 正しい設定の場合は ok になること（下限値の単位は円）', () => {
      const items = [
        { id: 's1', lowerBound: 1000000, point: 10 },
        { id: 's2', lowerBound: 0, point: 0 },
      ];
      expect(validateScaleMaster(items)).toEqual({ ok: true, errors: [], warnings: [] });
    });

    test('UT-14: items が配列でない場合はエラーになること', () => {
      expect(validateScaleMaster('abc')).toEqual({
        ok: false,
        errors: ['[規模] items がArray型ではありません'],
        warnings: [],
      });
    });

    test('UT-15: 空配列は最低1件必要という理由でエラーになること', () => {
      const result = validateScaleMaster([]);
      expect(result.errors).toEqual(['[規模] 規模マスタは最低1件の設定が必要です']);
    });

    test('UT-16: point の範囲外・id 未指定は規模の接頭辞付きでエラーになること', () => {
      const result = validateScaleMaster([{ lowerBound: 100, point: 150 }]);
      expect(result.errors).toContain('[規模][0] id が指定されていません');
      expect(result.errors).toContain('[規模][0] point は 0～100 の範囲内である必要があります（got 150）');
    });

    test('UT-17: 下限値の重複と非降順をそれぞれ検出すること', () => {
      const items = [
        { id: 's1', lowerBound: 100, point: 10 },
        { id: 's2', lowerBound: 100, point: 5 },
      ];
      const result = validateScaleMaster(items);
      expect(result.errors).toContain('[規模][1] lowerBound が重複しています: 100');
      expect(result.errors).toContain('[規模] lowerBound が降順でありません: 100 → 100');
    });

    test('UT-18: ポイント逆転を検出し、メッセージの単位が「円」になること', () => {
      const items = [
        { id: 's1', lowerBound: 1000, point: 5 },
        { id: 's2', lowerBound: 500, point: 10 },
      ];
      const result = validateScaleMaster(items);
      expect(result.ok).toBe(false);
      expect(result.errors.some((e) => e.includes('[規模] ポイント逆転') && e.includes('1000円'))).toBe(true);
    });
  });

  // ===== 3. validateDepartmentMaster: 部署マスタ =====
  describe('validateDepartmentMaster()', () => {
    test('UT-19: 標準形式（GB20）の正しい設定は ok かつ警告なしになること', () => {
      const items = [{ id: 'd1', deptCd: 'GB20', deptName: '営業部' }];
      expect(validateDepartmentMaster(items)).toEqual({ ok: true, errors: [], warnings: [] });
    });

    test('UT-20: items が配列でない場合は型と値を含むエラーを返し、console.error を出力すること', () => {
      const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
      try {
        const result = validateDepartmentMaster(null);
        expect(result.ok).toBe(false);
        expect(result.errors[0]).toBe('[部署] items がArray型ではありません（受け取った型: null, 値: null）');
        expect(spy).toHaveBeenCalledTimes(1);
      } finally {
        spy.mockRestore();
      }
    });

    test('UT-21: 空配列は最低1件必要という理由でエラーになること', () => {
      const result = validateDepartmentMaster([]);
      expect(result.errors).toEqual(['[部署] 部署マスタは最低1件の設定が必要です']);
    });

    test('UT-22: id が未指定の項目はエラーになること', () => {
      const result = validateDepartmentMaster([{ deptCd: 'GB20', deptName: '営業部' }]);
      expect(result.errors).toContain('[部署][0] id が指定されていません');
    });

    test('UT-23: deptCd が空文字の場合はエラーとなり、同じ項目の deptName チェックは行わないこと', () => {
      const result = validateDepartmentMaster([{ id: 'd1', deptCd: '', deptName: '' }]);
      expect(result.errors).toEqual(['[部署][0] deptCd は空でない文字列である必要があります']);
    });

    test('UT-24: deptName が空白のみの場合はエラーになること', () => {
      const result = validateDepartmentMaster([{ id: 'd1', deptCd: 'GB20', deptName: '   ' }]);
      expect(result.errors).toContain('[部署][0] deptName は空でない文字列である必要があります');
    });

    test('UT-25: deptCd が重複している場合はエラーになること', () => {
      const items = [
        { id: 'd1', deptCd: 'GB20', deptName: '営業部' },
        { id: 'd2', deptCd: 'GB20', deptName: '総務部' },
      ];
      const result = validateDepartmentMaster(items);
      expect(result.errors).toContain('[部署][1] deptCd が重複しています: GB20');
    });

    test('UT-26: 標準形式でない deptCd は警告のみでエラーにはならないこと', () => {
      const result = validateDepartmentMaster([{ id: 'd1', deptCd: 'ABC', deptName: '営業部' }]);
      expect(result.ok).toBe(true);
      expect(result.errors).toEqual([]);
      expect(result.warnings).toEqual(['[部署][0] deptCd が標準形式（例: GB20）でありません: ABC']);
    });

    test('UT-27: 既存の id に対して部署コードを変更するとエラーになること', () => {
      const oldItems = [{ id: 'd1', deptCd: 'GB20', deptName: '営業部' }];
      const items = [{ id: 'd1', deptCd: 'GB30', deptName: '営業部' }];
      const result = validateDepartmentMaster(items, { oldItems });
      expect(result.ok).toBe(false);
      expect(result.errors).toContain('[部署][0] 部署コードは変更できません: GB20 → GB30');
    });

    test('UT-28: 既存に存在しない新規 id の場合は部署コード変更チェックの対象外になること', () => {
      const oldItems = [{ id: 'd1', deptCd: 'GB20', deptName: '営業部' }];
      const items = [{ id: 'd2', deptCd: 'GB30', deptName: '総務部' }];
      expect(validateDepartmentMaster(items, { oldItems }).ok).toBe(true);
    });

    test('UT-29: checkDeletion が未指定なら、削除された部署があってもエラーにならないこと', () => {
      const oldItems = [{ id: 'd1', deptCd: 'GB20', deptName: '営業部' }];
      const items = [{ id: 'd2', deptCd: 'GB30', deptName: '総務部' }];
      expect(validateDepartmentMaster(items, { oldItems }).ok).toBe(true);
    });

    test('UT-30: checkDeletion 指定でもパスが未指定の場合は削除制限チェックを行わないこと', () => {
      const oldItems = [{ id: 'd1', deptCd: 'GB20', deptName: '営業部' }];
      const items = [{ id: 'd2', deptCd: 'GB30', deptName: '総務部' }];
      expect(validateDepartmentMaster(items, { oldItems, checkDeletion: true }).ok).toBe(true);
    });

    test('UT-31: 削除対象の部署コードが社員マスタで使用中の場合はエラーになること', () => {
      const employeeMasterPath = writeTmp(
        'emp-used.json',
        JSON.stringify({ employees: { E001: { dept_cd: 'GB20' } } })
      );
      const extractDataPath = path.join(tmpDir, 'no-extract-used.csv'); // 存在しないパス
      const oldItems = [{ id: 'd1', deptCd: 'GB20', deptName: '営業部' }];
      const result = validateDepartmentMaster([{ id: 'd9', deptCd: 'GB99', deptName: '別部署' }], {
        oldItems,
        checkDeletion: true,
        employeeMasterPath,
        extractDataPath,
      });
      expect(result.ok).toBe(false);
      expect(result.errors).toContain('部署コード GB20 は社員マスタまたは実績データで使用中のため削除できません');
    });

    test('UT-32: 削除対象の部署コードが抽出データ(ALL).csv の部署CDで使用中の場合はエラーになること', () => {
      const employeeMasterPath = path.join(tmpDir, 'no-emp-used.json'); // 存在しないパス
      const extractDataPath = writeTmp('extract-used.csv', '社員番号,部署CD\nE001,GB30\n');
      const oldItems = [{ id: 'd1', deptCd: 'GB30', deptName: '総務部' }];
      const result = validateDepartmentMaster([{ id: 'd9', deptCd: 'GB99', deptName: '別部署' }], {
        oldItems,
        checkDeletion: true,
        employeeMasterPath,
        extractDataPath,
      });
      expect(result.errors).toContain('部署コード GB30 は社員マスタまたは実績データで使用中のため削除できません');
    });

    test('UT-33: 削除対象が社員マスタ・抽出データのどちらでも未使用なら削除可能であること', () => {
      const employeeMasterPath = writeTmp(
        'emp-unused.json',
        JSON.stringify({ employees: { E001: { dept_cd: 'GB99' } } })
      );
      const extractDataPath = writeTmp('extract-unused.csv', '社員番号,部署CD\nE001,GB99\n');
      const oldItems = [{ id: 'd1', deptCd: 'GB20', deptName: '営業部' }];
      const result = validateDepartmentMaster([{ id: 'd9', deptCd: 'GB99', deptName: '別部署' }], {
        oldItems,
        checkDeletion: true,
        employeeMasterPath,
        extractDataPath,
      });
      expect(result.ok).toBe(true);
    });

    test('UT-34: 社員マスタの JSON が壊れていても例外にせず警告を出して処理を続けること', () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        const employeeMasterPath = writeTmp('emp-broken.json', '{ broken json');
        const extractDataPath = path.join(tmpDir, 'no-extract-broken.csv'); // 存在しないパス
        const oldItems = [{ id: 'd1', deptCd: 'GB20', deptName: '営業部' }];
        const result = validateDepartmentMaster([{ id: 'd9', deptCd: 'GB99', deptName: '別部署' }], {
          oldItems,
          checkDeletion: true,
          employeeMasterPath,
          extractDataPath,
        });
        expect(result.ok).toBe(true);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('employee_master.json の読み込みに失敗'));
      } finally {
        warn.mockRestore();
      }
    });

    test('UT-35: 削除されていない（同じ id が残っている）部署は使用中でも削除制限のエラーにならないこと', () => {
      const employeeMasterPath = writeTmp(
        'emp-kept.json',
        JSON.stringify({ employees: { E001: { dept_cd: 'GB20' } } })
      );
      const extractDataPath = path.join(tmpDir, 'no-extract-kept.csv'); // 存在しないパス
      const oldItems = [{ id: 'd1', deptCd: 'GB20', deptName: '営業部' }];
      const items = [{ id: 'd1', deptCd: 'GB20', deptName: '営業部（改名）' }];
      const result = validateDepartmentMaster(items, {
        oldItems,
        checkDeletion: true,
        employeeMasterPath,
        extractDataPath,
      });
      expect(result.ok).toBe(true);
    });
  });

  // ===== 4. validateAwardMaster: 賞判定マスタ =====
  describe('validateAwardMaster()', () => {
    test('UT-36: 正しい設定（最下位に Infinity あり）の場合は ok かつ警告なしになること', () => {
      const items = [
        { id: 'a1', awardName: 'トップ賞', awardKey: 'top', maxRank: 1 },
        { id: 'a2', awardName: '支給無し', awardKey: 'none', maxRank: null },
      ];
      expect(validateAwardMaster(items)).toEqual({ ok: true, errors: [], warnings: [] });
    });

    test('UT-37: items が配列でない場合、空配列の場合はそれぞれエラーになること', () => {
      expect(validateAwardMaster(undefined).errors).toEqual(['[賞判定] items がArray型ではありません']);
      expect(validateAwardMaster([]).errors).toEqual(['[賞判定] 賞判定マスタは最低1件の設定が必要です']);
    });

    test('UT-38: awardName・awardKey が空、または未設定の場合はエラーになること', () => {
      const result = validateAwardMaster([{ id: 'a1', awardName: '  ', maxRank: Infinity }]);
      expect(result.errors).toContain('[賞判定][0] awardName は空でない文字列である必要があります');
      expect(result.errors).toContain('[賞判定][0] awardKey は空でない文字列である必要があります');
    });

    test('UT-39: maxRank が数値・Infinity・null 以外（文字列）の場合はエラーになること', () => {
      const result = validateAwardMaster([
        { id: 'a1', awardName: 'トップ賞', awardKey: 'top', maxRank: '3' },
      ]);
      expect(result.errors).toContain(
        '[賞判定][0] maxRank は数値、Infinity、またはnullである必要があります（got string）'
      );
    });

    test('UT-40: maxRank が null の場合は Infinity として扱われ、型エラーにならないこと', () => {
      const result = validateAwardMaster([
        { id: 'a1', awardName: '支給無し', awardKey: 'none', maxRank: null },
      ]);
      expect(result.ok).toBe(true);
      expect(result.warnings).toEqual([]);
    });

    test('UT-41: maxRank が重複している場合はエラーになること', () => {
      const items = [
        { id: 'a1', awardName: 'A賞', awardKey: 'a', maxRank: 3 },
        { id: 'a2', awardName: 'B賞', awardKey: 'b', maxRank: 3 },
      ];
      const result = validateAwardMaster(items);
      expect(result.ok).toBe(false);
      expect(result.errors).toContain('[賞判定][1] maxRank が重複しています: 3');
    });

    test('UT-42: 同じ Infinity（null と Infinity の混在を含む）が重複するとエラーになること', () => {
      const items = [
        { id: 'a1', awardName: 'A賞', awardKey: 'a', maxRank: null },
        { id: 'a2', awardName: 'B賞', awardKey: 'b', maxRank: Infinity },
      ];
      const result = validateAwardMaster(items);
      expect(result.errors).toContain('[賞判定][1] maxRank が重複しています: Infinity');
    });

    test('UT-43: maxRank が昇順でない場合はエラーになること（recalculateRanks の前提違反）', () => {
      const items = [
        { id: 'a1', awardName: 'A賞', awardKey: 'a', maxRank: 5 },
        { id: 'a2', awardName: 'B賞', awardKey: 'b', maxRank: 3 },
        { id: 'a3', awardName: '支給無し', awardKey: 'none', maxRank: null },
      ];
      const result = validateAwardMaster(items);
      expect(result.ok).toBe(false);
      expect(result.errors.some((e) => e.includes('maxRank が昇順でありません'))).toBe(true);
    });

    test('UT-44: Infinity が設定されていない場合は警告になり、ok は true のままであること', () => {
      const items = [
        { id: 'a1', awardName: 'トップ賞', awardKey: 'top', maxRank: 1 },
      ];
      const result = validateAwardMaster(items);
      expect(result.ok).toBe(true);
      expect(result.warnings).toEqual(['[賞判定] maxRank に Infinity（最下位「支給無し」）が設定されていません']);
    });

    test('UT-45: maxRank に数値の Infinity を直接指定した場合も有効として扱われること', () => {
      const items = [
        { id: 'a1', awardName: 'トップ賞', awardKey: 'top', maxRank: 1 },
        { id: 'a2', awardName: '支給無し', awardKey: 'none', maxRank: Infinity },
      ];
      const result = validateAwardMaster(items);
      expect(result.ok).toBe(true);
      expect(result.warnings).toEqual([]);
    });
  });

  // ===== 5. validateAllMasters: マスタ全体の統合チェック =====
  describe('validateAllMasters()', () => {
    test('UT-46: masters が object でない場合（null・undefined）はエラーになること', () => {
      expect(validateAllMasters(null)).toEqual({
        ok: false,
        errors: ['masters がobject型ではありません'],
        warnings: [],
      });
      expect(validateAllMasters(undefined).ok).toBe(false);
    });

    test('UT-47: 全マスタが正しい場合は ok になること', () => {
      const masters = {
        quality: { items: [{ id: 'q1', lowerBound: 50, point: 5 }] },
        scale: { items: [{ id: 's1', lowerBound: 1000, point: 5 }] },
        department: { items: [{ id: 'd1', deptCd: 'GB20', deptName: '営業部' }] },
        award: { items: [{ id: 'a1', awardName: '支給無し', awardKey: 'none', maxRank: null }] },
      };
      const result = validateAllMasters(masters);
      expect(result.ok).toBe(true);
      expect(result.errors).toEqual([]);
    });

    test('UT-48: マスタが未定義（空）の場合、各マスタごとの接頭辞付きエラーをすべて返すこと', () => {
      const result = validateAllMasters({});
      expect(result.ok).toBe(false);
      expect(result.errors).toEqual([
        '[品質] 品質マスタは最低1件の設定が必要です',
        '[規模] 規模マスタは最低1件の設定が必要です',
        '[部署] 部署マスタは最低1件の設定が必要です',
        '[賞判定] 賞判定マスタは最低1件の設定が必要です',
      ]);
    });

    test('UT-49: 統合チェックでも子バリデータのタグ（[品質]）を二重にしないこと', () => {
      const masters = {
        quality: { items: [{ lowerBound: 50, point: 5 }] },
        scale: { items: [{ id: 's1', lowerBound: 1000, point: 5 }] },
        department: { items: [{ id: 'd1', deptCd: 'GB20', deptName: '営業部' }] },
        award: { items: [{ id: 'a1', awardName: '支給無し', awardKey: 'none', maxRank: null }] },
      };
      const result = validateAllMasters(masters);
      expect(result.errors).toEqual(['[品質][0] id が指定されていません']);
    });

    test('UT-50: 賞判定マスタの警告が warnings に集約されること（Infinity 未設定）', () => {
      const masters = {
        quality: { items: [{ id: 'q1', lowerBound: 50, point: 5 }] },
        scale: { items: [{ id: 's1', lowerBound: 1000, point: 5 }] },
        department: { items: [{ id: 'd1', deptCd: 'GB20', deptName: '営業部' }] },
        award: { items: [{ id: 'a1', awardName: 'トップ賞', awardKey: 'top', maxRank: 1 }] },
      };
      const result = validateAllMasters(masters);
      expect(result.ok).toBe(true);
      expect(result.warnings).toEqual([
        '[賞判定] maxRank に Infinity（最下位「支給無し」）が設定されていません',
      ]);
    });
  });
});

// ===== validateTierList（区分マスタの形式検証、UT-51〜55） =====
describe('validateTierList()（区分マスタの形式検証）', () => {
  const { validateTierList } = require('../../src/data/masterValidation');

  test('UT-51: 正しい区分（降順・重複なし・点数は数値）は ok になること', () => {
    const r = validateTierList([{ lowerBound: 75, pt: 15 }, { lowerBound: 50, pt: 10 }, { lowerBound: -Infinity, pt: 5 }], '品質');
    expect(r.ok).toBe(true);
    expect(r.errors).toEqual([]);
  });

  test('UT-52: 点数が数値でない区分はエラーになること', () => {
    const r = validateTierList([{ lowerBound: 50, pt: 'abc' }], '品質');
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toContain('点数（pt）が数値ではありません');
  });

  test('UT-53: 下限値が重複する区分はエラーになること', () => {
    const r = validateTierList([{ lowerBound: 50, pt: 10 }, { lowerBound: 50, pt: 5 }], '規模');
    expect(r.ok).toBe(false);
    expect(r.errors.some((e) => e.includes('下限値が重複しています: 50'))).toBe(true);
  });

  test('UT-54: 下限値が降順になっていない区分はエラーになること', () => {
    const r = validateTierList([{ lowerBound: 20, pt: 5 }, { lowerBound: 50, pt: 10 }], '品質');
    expect(r.ok).toBe(false);
    expect(r.errors.some((e) => e.includes('降順になっていません'))).toBe(true);
  });

  test('UT-55: 区分が 1 件も無い場合はエラーになること', () => {
    const r = validateTierList([], '規模');
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toContain('区分が 1 件もありません');
  });
});
