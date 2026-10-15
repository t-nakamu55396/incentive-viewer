const fs = require('fs');
const os = require('os');
const path = require('path');

// DATA_DIR は モジュール読み込み時に決まるため、ケースごとに一時ディレクトリを指定して読み直す
let tmpRoot;
let seq = 0;

beforeAll(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sysconfig-test-'));
});

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
  delete process.env.DATA_DIR;
});

/** ケース専用のデータディレクトリ（draft / public の下位フォルダを作成）を作って返す */
function freshDataDir() {
  const dir = path.join(tmpRoot, `case-${seq++}`);
  fs.mkdirSync(path.join(dir, 'draft'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'public'), { recursive: true });
  return dir;
}

/** 指定したデータディレクトリを DATA_DIR にしてモジュールを読み直す */
function loadWithDataDir(dataDir) {
  process.env.DATA_DIR = dataDir;
  jest.resetModules();
  return require('../../src/data/systemConfigLoader');
}

/** system_config.json を書き出す（content が文字列ならそのまま、オブジェクトなら JSON 化） */
function writeConfig(dataDir, mode, content) {
  const text = typeof content === 'string' ? content : JSON.stringify(content);
  fs.writeFileSync(path.join(dataDir, mode, 'system_config.json'), text, 'utf8');
}

const VALID_CONFIG = {
  investment: { unitPrice: 4000, profitMargin: 0.75 },
  maxPoints: { revenue: 80 },
};

describe('systemConfigLoader.js ユニットテスト', () => {

  // ===== 1. 既定値 =====
  describe('DEFAULTS', () => {
    test('UT-01: 既定値は単価 3600、利益率 0.8、収益上限 70 であること', () => {
      const { DEFAULTS } = loadWithDataDir(freshDataDir());
      expect(DEFAULTS).toEqual({
        investment: { unitPrice: 3600, profitMargin: 0.8 },
        maxPoints: { revenue: 70 },
      });
    });
  });

  // ===== 2. 設定ファイルが無い場合（既定値を使用） =====
  describe('設定ファイルが無い場合', () => {
    test('UT-02: 設定ファイルが無ければ既定値（DEFAULTS と同じ値）を返すこと（エラーにしない）', () => {
      const mod = loadWithDataDir(freshDataDir());
      expect(mod.loadSystemConfig('draft')).toEqual(mod.DEFAULTS);
    });

    test('UT-03: 存在しないモード名（フォルダが無い）の場合も既定値を返すこと', () => {
      const mod = loadWithDataDir(freshDataDir());
      expect(mod.loadSystemConfig('archives')).toEqual(mod.DEFAULTS);
    });

    test('UT-04: 引数を省略すると public の設定を読み、無ければ既定値を返すこと', () => {
      const mod = loadWithDataDir(freshDataDir());
      expect(mod.loadSystemConfig()).toEqual(mod.DEFAULTS);
    });
  });

  // ===== 3. 正しい設定ファイルの読み込み =====
  describe('正しい設定ファイルの読み込み', () => {
    test('UT-05: investment と maxPoints を設定ファイルの値で返すこと', () => {
      const dir = freshDataDir();
      writeConfig(dir, 'public', VALID_CONFIG);
      expect(loadWithDataDir(dir).loadSystemConfig('public')).toEqual(VALID_CONFIG);
    });

    test("UT-06: mode に 'draft' を指定すると draft の設定を読むこと", () => {
      const dir = freshDataDir();
      writeConfig(dir, 'public', VALID_CONFIG);
      writeConfig(dir, 'draft', { investment: { unitPrice: 1000, profitMargin: 1 }, maxPoints: { revenue: 60 } });
      const result = loadWithDataDir(dir).loadSystemConfig('draft');
      expect(result.maxPoints.revenue).toBe(60);
      expect(result.investment.unitPrice).toBe(1000);
    });

    test('UT-07: 引数を省略すると public の設定を読むこと', () => {
      const dir = freshDataDir();
      writeConfig(dir, 'public', VALID_CONFIG);
      writeConfig(dir, 'draft', { investment: { unitPrice: 1, profitMargin: 1 }, maxPoints: { revenue: 1 } });
      expect(loadWithDataDir(dir).loadSystemConfig().maxPoints.revenue).toBe(80);
    });

    test('UT-08: 設定ファイルの余分なキー（version など）は返さないこと', () => {
      const dir = freshDataDir();
      writeConfig(dir, 'public', { ...VALID_CONFIG, version: '1.0', extra: 'x' });
      const result = loadWithDataDir(dir).loadSystemConfig('public');
      expect(Object.keys(result).sort()).toEqual(['investment', 'maxPoints']);
      expect(Object.keys(result.investment).sort()).toEqual(['profitMargin', 'unitPrice']);
    });

    test('UT-09: 境界値（profitMargin = 1、revenue = 0）は有効であること', () => {
      const dir = freshDataDir();
      writeConfig(dir, 'public', { investment: { unitPrice: 1, profitMargin: 1 }, maxPoints: { revenue: 0 } });
      const result = loadWithDataDir(dir).loadSystemConfig('public');
      expect(result.investment.profitMargin).toBe(1);
      expect(result.maxPoints.revenue).toBe(0);
    });
  });

  // ===== 4. 設定ファイルはあるが、不完全・不正な場合（エラー） =====
  describe('設定ファイルが不完全・不正な場合', () => {
    test('UT-10: investment が無い場合はエラーにすること（既定値では補わない）', () => {
      const dir = freshDataDir();
      writeConfig(dir, 'public', { maxPoints: { revenue: 90 } });
      expect(() => loadWithDataDir(dir).loadSystemConfig('public')).toThrow(/investment\.unitPrice は 0 より大きい数値/);
      expect(() => loadWithDataDir(dir).loadSystemConfig('public')).toThrow(/investment\.profitMargin/);
    });

    test('UT-11: maxPoints が無い場合はエラーにすること', () => {
      const dir = freshDataDir();
      writeConfig(dir, 'public', { investment: { unitPrice: 5000, profitMargin: 0.5 } });
      expect(() => loadWithDataDir(dir).loadSystemConfig('public')).toThrow(/maxPoints\.revenue は 0 以上の数値/);
    });

    test('UT-12: 粗利率（profitMargin）が無い場合はエラーにすること（項目単位の補完をしない）', () => {
      const dir = freshDataDir();
      writeConfig(dir, 'public', { investment: { unitPrice: 5000 }, maxPoints: { revenue: 70 } });
      expect(() => loadWithDataDir(dir).loadSystemConfig('public')).toThrow(/investment\.profitMargin は 0 より大きく 1 以下の数値/);
    });

    test('UT-13: maxPoints が空オブジェクトの場合（revenue 欠落）はエラーにすること', () => {
      const dir = freshDataDir();
      writeConfig(dir, 'public', { investment: { unitPrice: 1, profitMargin: 1 }, maxPoints: {} });
      expect(() => loadWithDataDir(dir).loadSystemConfig('public')).toThrow(/maxPoints\.revenue/);
    });

    test('UT-14: 数値でない値（文字列・null）はエラーにすること', () => {
      const dir = freshDataDir();
      writeConfig(dir, 'public', { investment: { unitPrice: 'abc', profitMargin: 0.8 }, maxPoints: { revenue: null } });
      expect(() => loadWithDataDir(dir).loadSystemConfig('public')).toThrow(/investment\.unitPrice.*got "abc"/);
      expect(() => loadWithDataDir(dir).loadSystemConfig('public')).toThrow(/maxPoints\.revenue.*got null/);
    });

    test('UT-15: 単価が 0 以下の場合はエラーにすること', () => {
      const dir = freshDataDir();
      writeConfig(dir, 'public', { investment: { unitPrice: 0, profitMargin: 0.8 }, maxPoints: { revenue: 70 } });
      expect(() => loadWithDataDir(dir).loadSystemConfig('public')).toThrow(/investment\.unitPrice は 0 より大きい数値/);
      writeConfig(dir, 'public', { investment: { unitPrice: -100, profitMargin: 0.8 }, maxPoints: { revenue: 70 } });
      expect(() => loadWithDataDir(dir).loadSystemConfig('public')).toThrow(/investment\.unitPrice/);
    });

    test('UT-16: 粗利率が 0 または 1 を超える場合はエラーにすること（0 は割り算ができない）', () => {
      const dir = freshDataDir();
      writeConfig(dir, 'public', { investment: { unitPrice: 3600, profitMargin: 0 }, maxPoints: { revenue: 70 } });
      expect(() => loadWithDataDir(dir).loadSystemConfig('public')).toThrow(/investment\.profitMargin/);
      writeConfig(dir, 'public', { investment: { unitPrice: 3600, profitMargin: 1.5 }, maxPoints: { revenue: 70 } });
      expect(() => loadWithDataDir(dir).loadSystemConfig('public')).toThrow(/investment\.profitMargin/);
    });

    test('UT-17: 収益上限が負の場合はエラーにすること', () => {
      const dir = freshDataDir();
      writeConfig(dir, 'public', { investment: { unitPrice: 3600, profitMargin: 0.8 }, maxPoints: { revenue: -1 } });
      expect(() => loadWithDataDir(dir).loadSystemConfig('public')).toThrow(/maxPoints\.revenue は 0 以上の数値/);
    });

    test('UT-18: 不正な項目が複数ある場合は、すべてをまとめた 1 つのエラーにすること', () => {
      const dir = freshDataDir();
      writeConfig(dir, 'public', { investment: { unitPrice: 0, profitMargin: 2 }, maxPoints: { revenue: 'x' } });
      let message = '';
      try {
        loadWithDataDir(dir).loadSystemConfig('public');
      } catch (e) {
        message = e.message;
      }
      expect(message).toContain('investment.unitPrice');
      expect(message).toContain('investment.profitMargin');
      expect(message).toContain('maxPoints.revenue');
      expect(message).toContain('(public)');
    });

    test('UT-19: JSON の解析に失敗した場合はエラーにすること（既定値は使わない）', () => {
      const dir = freshDataDir();
      writeConfig(dir, 'public', '{ broken json');
      expect(() => loadWithDataDir(dir).loadSystemConfig('public')).toThrow(/system_config\.json の読み込みに失敗しました \(public\)/);
    });

    test('UT-20: 中身が JSON の null や配列の場合はエラーにすること', () => {
      const dir = freshDataDir();
      writeConfig(dir, 'draft', 'null');
      expect(() => loadWithDataDir(dir).loadSystemConfig('draft')).toThrow(/形式が不正です \(draft\)/);
      writeConfig(dir, 'draft', '[1, 2]');
      expect(() => loadWithDataDir(dir).loadSystemConfig('draft')).toThrow(/形式が不正です \(draft\)/);
    });
  });

  // ===== 5. 既定値の参照（共有しない） =====
  describe('既定値の参照', () => {
    test('UT-21: 設定ファイルが無い場合は DEFAULTS と別のオブジェクトを返すこと（コピーして返す）', () => {
      const mod = loadWithDataDir(freshDataDir());
      const result = mod.loadSystemConfig('public');
      expect(result).not.toBe(mod.DEFAULTS);
      expect(result.investment).not.toBe(mod.DEFAULTS.investment);
      expect(result.maxPoints).not.toBe(mod.DEFAULTS.maxPoints);
    });

    test('UT-22: 返された既定値を書き換えても DEFAULTS と後続の呼び出しには影響しないこと', () => {
      const mod = loadWithDataDir(freshDataDir());
      const first = mod.loadSystemConfig('public');
      first.maxPoints.revenue = 999;
      first.investment.unitPrice = 1;
      expect(mod.DEFAULTS.maxPoints.revenue).toBe(70);
      expect(mod.DEFAULTS.investment.unitPrice).toBe(3600);
      const second = mod.loadSystemConfig('public');
      expect(second).toEqual({ investment: { unitPrice: 3600, profitMargin: 0.8 }, maxPoints: { revenue: 70 } });
    });
  });
});
