const fs = require('fs');
const os = require('os');
const path = require('path');

// DATA_DIR はモジュール読み込み時に決まるため、ケースごとに一時ディレクトリを指定して読み直す
let tmpRoot;
let seq = 0;

const ENV_KEYS = ['TERM_NO', 'QUARTER_NO', 'PERIOD_LABEL'];
let savedEnv;

beforeAll(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'config-test-'));
});

beforeEach(() => {
  savedEnv = {};
  for (const key of ENV_KEYS) {
    savedEnv[key] = process.env[key];
    delete process.env[key];
  }
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
  delete process.env.DATA_DIR;
});

/** ケース専用のデータディレクトリ（draft / public）を作って返す */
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
  return require('../../src/config');
}

/** 保存済みの display-config.json を書き出す（文字列ならそのまま、オブジェクトなら JSON 化） */
function writeSaved(dataDir, mode, content) {
  const text = typeof content === 'string' ? content : JSON.stringify(content);
  fs.writeFileSync(path.join(dataDir, mode, 'display-config.json'), text, 'utf8');
}

describe('config.js ユニットテスト', () => {
  let warn;

  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
  });

  // ===== 1. isValidPeriod: 集計期間の形式判定 =====
  describe('isValidPeriod()', () => {
    let isValidPeriod;
    beforeAll(() => {
      ({ isValidPeriod } = loadWithDataDir(freshDataDir()));
    });

    test('UT-01: 「YYYY/MM」の単体は有効であること', () => {
      expect(isValidPeriod('2026/04')).toBe(true);
    });

    test('UT-02: 「YYYY/MM～YYYY/MM」の範囲は有効であること', () => {
      expect(isValidPeriod('2026/01～2026/03')).toBe(true);
    });

    test('UT-03: 範囲の区切りは波ダッシュ・チルダ・ハイフン各種を許容し、前後の空白も可であること', () => {
      for (const sep of ['~', '〜', '～', '-', '–', 'ー']) {
        expect(isValidPeriod(`2026/01 ${sep} 2026/03`)).toBe(true);
      }
    });

    test('UT-04: 月が 00 や 13 以上の場合は無効であること', () => {
      expect(isValidPeriod('2026/00')).toBe(false);
      expect(isValidPeriod('2026/13')).toBe(false);
    });

    test('UT-05: 月が 1 桁、年が 4 桁でない、区切りが無い形式は無効であること', () => {
      expect(isValidPeriod('2026/4')).toBe(false);
      expect(isValidPeriod('202604')).toBe(false);
      expect(isValidPeriod('26/04')).toBe(false);
    });

    test('UT-06: 前後に余分な文字がある場合は無効であること', () => {
      expect(isValidPeriod('2026/04 abc')).toBe(false);
      expect(isValidPeriod('期間: 2026/04')).toBe(false);
    });

    test('UT-07: null・undefined・空文字は無効であること', () => {
      expect(isValidPeriod(null)).toBe(false);
      expect(isValidPeriod(undefined)).toBe(false);
      expect(isValidPeriod('')).toBe(false);
    });
  });

  // ===== 2. formatFromTermQuarter: 期・四半期形式 → 表示名 =====
  describe('formatFromTermQuarter()', () => {
    let formatFromTermQuarter;
    beforeAll(() => {
      ({ formatFromTermQuarter } = loadWithDataDir(freshDataDir()));
    });

    test('UT-08: 「55_Q1」〜「55_Q4」は「55期第N四半期」に変換されること', () => {
      expect(formatFromTermQuarter('55_Q1')).toBe('55期第1四半期');
      expect(formatFromTermQuarter('55_Q4')).toBe('55期第4四半期');
    });

    test('UT-09: 上期・下期・通期（UP / DOWN / FULL）は対応する名称に変換されること', () => {
      expect(formatFromTermQuarter('55_QUP')).toBe('55期上期');
      expect(formatFromTermQuarter('55_QDOWN')).toBe('55期下期');
      expect(formatFromTermQuarter('55_QFULL')).toBe('55期通期');
    });

    test('UT-10: 対応表にない四半期番号（5 など）は null を返すこと', () => {
      expect(formatFromTermQuarter('55_Q5')).toBeNull();
    });

    test('UT-11: 形式に合わない文字列は null を返すこと', () => {
      expect(formatFromTermQuarter('55Q1')).toBeNull();
      expect(formatFromTermQuarter('abc')).toBeNull();
      expect(formatFromTermQuarter('')).toBeNull();
    });
  });

  // ===== 3. formatFromYearMonth: 年月形式 → 表示名 =====
  describe('formatFromYearMonth()', () => {
    let formatFromYearMonth;
    beforeAll(() => {
      ({ formatFromYearMonth } = loadWithDataDir(freshDataDir()));
    });

    test('UT-12: 「202604_202606」は「2026/04～2026/06」に変換されること', () => {
      expect(formatFromYearMonth('202604_202606')).toBe('2026/04～2026/06');
    });

    test('UT-13: 形式に合わない文字列（区切り違い・桁数違い）は null を返すこと', () => {
      expect(formatFromYearMonth('2026-04_2026-06')).toBeNull();
      expect(formatFromYearMonth('20260_202606')).toBeNull();
      expect(formatFromYearMonth('202604')).toBeNull();
    });
  });

  // ===== 4. getDisplayConfig: 表示設定の取得（環境変数・保存ファイル・既定値） =====
  describe('getDisplayConfig()', () => {
    test('UT-14: 環境変数も保存ファイルも無ければ既定値（54期第4四半期）を返すこと', () => {
      const cfg = loadWithDataDir(freshDataDir()).getDisplayConfig('public');
      expect(cfg).toEqual({
        termNo: 54,
        quarterNo: 4,
        periodLabel: '2026/01～2026/03',
        title: '54期第4四半期 開発インセンティブ ランキング',
      });
    });

    test('UT-15: 環境変数（TERM_NO・QUARTER_NO・PERIOD_LABEL）で既定値を上書きできること', () => {
      process.env.TERM_NO = '55';
      process.env.QUARTER_NO = '1';
      process.env.PERIOD_LABEL = '2026/04～2026/06';
      const cfg = loadWithDataDir(freshDataDir()).getDisplayConfig('public');
      expect(cfg.termNo).toBe(55);
      expect(cfg.quarterNo).toBe(1);
      expect(cfg.periodLabel).toBe('2026/04～2026/06');
      expect(cfg.title).toBe('55期第1四半期 開発インセンティブ ランキング');
    });

    test('UT-16: 環境変数が数値でない・空の場合は既定値を使うこと', () => {
      process.env.TERM_NO = 'abc';
      process.env.QUARTER_NO = '   ';
      const cfg = loadWithDataDir(freshDataDir()).getDisplayConfig('public');
      expect(cfg.termNo).toBe(54);
      expect(cfg.quarterNo).toBe(4);
    });

    test('UT-17: PERIOD_LABEL が空白のみの場合は既定値を使い、前後の空白は除去すること', () => {
      process.env.PERIOD_LABEL = '   ';
      const mod = loadWithDataDir(freshDataDir());
      expect(mod.getDisplayConfig('public').periodLabel).toBe('2026/01～2026/03');
      process.env.PERIOD_LABEL = '  2026/07～2026/09  ';
      expect(mod.getDisplayConfig('public').periodLabel).toBe('2026/07～2026/09');
    });

    test('UT-18: 保存ファイルの title があれば title を上書きし、期・四半期も title から取り出すこと', () => {
      const dir = freshDataDir();
      writeSaved(dir, 'public', { title: '55期第2四半期 社内ランキング' });
      const cfg = loadWithDataDir(dir).getDisplayConfig('public');
      expect(cfg.title).toBe('55期第2四半期 社内ランキング');
      expect(cfg.termNo).toBe(55);
      expect(cfg.quarterNo).toBe(2);
    });

    test('UT-19: title に「第N四半期」が無い場合（例: 上期）は四半期を変えず、期だけ取り出すこと', () => {
      const dir = freshDataDir();
      writeSaved(dir, 'public', { title: '55期上期 ランキング' });
      const cfg = loadWithDataDir(dir).getDisplayConfig('public');
      expect(cfg.termNo).toBe(55);
      expect(cfg.quarterNo).toBe(4);
    });

    test('UT-20: 保存ファイルの title が空白のみなら無視し、既定のタイトルを使うこと', () => {
      const dir = freshDataDir();
      writeSaved(dir, 'public', { title: '   ' });
      const cfg = loadWithDataDir(dir).getDisplayConfig('public');
      expect(cfg.title).toBe('54期第4四半期 開発インセンティブ ランキング');
    });

    test('UT-21: 保存ファイルの periodLabel・periodKey・updatedAt を返すこと（updatedAt は文字列のみ）', () => {
      const dir = freshDataDir();
      writeSaved(dir, 'public', {
        periodLabel: ' 2026/04～2026/06 ',
        periodKey: '202604_202606',
        updatedAt: '2026-06-30 10:00',
      });
      const cfg = loadWithDataDir(dir).getDisplayConfig('public');
      expect(cfg.periodLabel).toBe('2026/04～2026/06');
      expect(cfg.periodKey).toBe('202604_202606');
      expect(cfg.updatedAt).toBe('2026-06-30 10:00');
    });

    test('UT-22: updatedAt が文字列でない場合は含めないこと', () => {
      const dir = freshDataDir();
      writeSaved(dir, 'public', { updatedAt: 1234 });
      const cfg = loadWithDataDir(dir).getDisplayConfig('public');
      expect(cfg).not.toHaveProperty('updatedAt');
    });

    test('UT-23: 保存ファイルが壊れている場合は警告を出し、既定値で継続すること', () => {
      const dir = freshDataDir();
      writeSaved(dir, 'public', '{ broken');
      const cfg = loadWithDataDir(dir).getDisplayConfig('public');
      expect(cfg.title).toBe('54期第4四半期 開発インセンティブ ランキング');
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('display-config.json の読み込みに失敗（public'), expect.any(String));
    });

    test('UT-24: 保存ファイルの中身がオブジェクトでない（null・文字列）場合は無視すること', () => {
      const dir = freshDataDir();
      writeSaved(dir, 'public', 'null');
      const mod = loadWithDataDir(dir);
      expect(mod.getDisplayConfig('public').title).toBe('54期第4四半期 開発インセンティブ ランキング');
      writeSaved(dir, 'public', '"text"');
      expect(mod.getDisplayConfig('public').title).toBe('54期第4四半期 開発インセンティブ ランキング');
    });

    test('UT-25: 引数 mode で読み先が切り替わること（既定は public、draft は draft フォルダ）', () => {
      const dir = freshDataDir();
      writeSaved(dir, 'public', { title: '公開用タイトル' });
      writeSaved(dir, 'draft', { title: '下書き用タイトル' });
      const mod = loadWithDataDir(dir);
      expect(mod.getDisplayConfig().title).toBe('公開用タイトル');
      expect(mod.getDisplayConfig('public').title).toBe('公開用タイトル');
      expect(mod.getDisplayConfig('draft').title).toBe('下書き用タイトル');
    });
  });

  // ===== 5. saveDisplayConfig: 表示設定の検証と保存 =====
  describe('saveDisplayConfig()', () => {
    test('UT-26: タイトル・集計期間が空の場合はそれぞれエラーを返し、保存しないこと', () => {
      const dir = freshDataDir();
      const mod = loadWithDataDir(dir);
      const result = mod.saveDisplayConfig({ title: '  ', periodLabel: '' }, 'public');
      expect(result.ok).toBe(false);
      expect(result.errors).toEqual(['メインタイトルを入力してください。', '集計期間を入力してください。']);
      expect(fs.existsSync(path.join(dir, 'public', 'display-config.json'))).toBe(false);
    });

    test('UT-27: タイトル・集計期間がそれぞれ 200 文字を超える場合はエラーになること（200 文字ちょうどは可）', () => {
      const mod = loadWithDataDir(freshDataDir());
      const longTitle = 'あ'.repeat(201);
      const result = mod.saveDisplayConfig({ title: longTitle, periodLabel: 'あ'.repeat(201) }, 'public');
      expect(result.ok).toBe(false);
      expect(result.errors).toEqual([
        'メインタイトルは200文字以内で入力してください。',
        '集計期間は200文字以内で入力してください。',
      ]);
      const okResult = mod.saveDisplayConfig({ title: 'あ'.repeat(200), periodLabel: '2026/04' }, 'public');
      expect(okResult.ok).toBe(true);
    });

    test('UT-28: 正しい入力は public フォルダに保存し、保存後の設定を返すこと', () => {
      const dir = freshDataDir();
      const result = loadWithDataDir(dir).saveDisplayConfig(
        { title: '55期第1四半期 ランキング', periodLabel: '2026/04～2026/06', periodKey: '202604_202606' },
        'public'
      );
      expect(result.ok).toBe(true);
      expect(result.config.title).toBe('55期第1四半期 ランキング');
      expect(result.config.periodLabel).toBe('2026/04～2026/06');
      const saved = JSON.parse(fs.readFileSync(path.join(dir, 'public', 'display-config.json'), 'utf8'));
      expect(saved).toEqual({
        title: '55期第1四半期 ランキング',
        periodLabel: '2026/04～2026/06',
        periodKey: '202604_202606',
      });
    });

    test("UT-29: mode に 'draft' を指定すると draft フォルダに保存されること", () => {
      const dir = freshDataDir();
      loadWithDataDir(dir).saveDisplayConfig({ title: '下書き', periodLabel: '2026/04' }, 'draft');
      expect(fs.existsSync(path.join(dir, 'draft', 'display-config.json'))).toBe(true);
      expect(fs.existsSync(path.join(dir, 'public', 'display-config.json'))).toBe(false);
    });

    test('UT-30: 入力値は前後の空白を除去してから保存されること', () => {
      const dir = freshDataDir();
      loadWithDataDir(dir).saveDisplayConfig({ title: '  タイトル  ', periodLabel: ' 2026/04 ' }, 'public');
      const saved = JSON.parse(fs.readFileSync(path.join(dir, 'public', 'display-config.json'), 'utf8'));
      expect(saved.title).toBe('タイトル');
      expect(saved.periodLabel).toBe('2026/04');
    });

    test('UT-31: periodKey を省略した場合は空文字として保存され、返却値には periodKey が含まれないこと', () => {
      const dir = freshDataDir();
      const result = loadWithDataDir(dir).saveDisplayConfig({ title: 'T', periodLabel: '2026/04' }, 'public');
      const saved = JSON.parse(fs.readFileSync(path.join(dir, 'public', 'display-config.json'), 'utf8'));
      expect(saved.periodKey).toBe('');
      expect(result.config).not.toHaveProperty('periodKey');
    });

    test('UT-32: 保存先のフォルダを作成できない場合はエラーを返すこと（例外にしない）', () => {
      const dir = freshDataDir();
      // public という名前のファイルを置き、フォルダとして作成できない状態にする
      fs.rmSync(path.join(dir, 'public'), { recursive: true, force: true });
      fs.writeFileSync(path.join(dir, 'public'), 'not a directory', 'utf8');
      const result = loadWithDataDir(dir).saveDisplayConfig({ title: 'T', periodLabel: '2026/04' }, 'public');
      expect(result.ok).toBe(false);
      expect(result.errors[0]).toMatch(/^設定の保存に失敗しました: /);
    });
  });

  // ===== 6. エクスポート（パス定数） =====
  describe('パス定数', () => {
    test('UT-33: 公開・下書きのデータフォルダのパスが DATA_DIR 配下であること', () => {
      const dir = freshDataDir();
      const mod = loadWithDataDir(dir);
      expect(mod.PUBLIC_DATA_DIR).toBe(path.join(dir, 'public'));
      expect(mod.DRAFT_DATA_DIR).toBe(path.join(dir, 'draft'));
    });
  });
});
