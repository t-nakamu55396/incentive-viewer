const fs = require('fs');
const os = require('os');
const path = require('path');

// 本番コードは読み込み時に DATA_DIR と OAuth 設定を環境変数から取るため、require より前に設定する
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gsl-'));
process.env.DATA_DIR = tmpRoot;
process.env.GOOGLE_CLIENT_ID = 'test-client-id.apps.googleusercontent.com';
process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';
process.env.GOOGLE_REDIRECT_URI = 'http://localhost:3001/api/admin/google/callback';

// Google API はモックに置き換える（実通信なし）
const mockOAuth = {
  generateAuthUrl: jest.fn(),
  getToken: jest.fn(),
  setCredentials: jest.fn(),
  on: jest.fn(),
  refreshAccessToken: jest.fn(),
  revokeToken: jest.fn(),
};
const mockValuesGet = jest.fn();

jest.mock('googleapis', () => ({
  google: {
    auth: { OAuth2: jest.fn() },
    sheets: jest.fn(),
  },
}));

const { google } = require('googleapis');
const {
  getAuthUrl,
  handleCallback,
  getAuthenticatedClient,
  getAuthStatus,
  logGoogleAuthStatusOnStartup,
  fetchSpreadsheetRows,
  disconnectGoogle,
  quoteSheetName,
  OAUTH_CONFIG,
  TOKENS_FILE,
} = require('../../src/data/googleSheetsLoader');

const TOKENS_DIR = path.dirname(TOKENS_FILE);

function setupMocks() {
  google.auth.OAuth2.mockImplementation(() => mockOAuth);
  google.sheets.mockImplementation(() => ({ spreadsheets: { values: { get: mockValuesGet } } }));
}

// 連携済み（トークンファイルあり）の状態を作る
function writeTokens(data = { access_token: 'at-old', refresh_token: 'rt-old', expiry_date: 1000 }) {
  fs.mkdirSync(TOKENS_DIR, { recursive: true });
  fs.writeFileSync(TOKENS_FILE, JSON.stringify(data), 'utf-8');
}

function readTokens() {
  return JSON.parse(fs.readFileSync(TOKENS_FILE, 'utf-8'));
}

let warnSpy;
let errorSpy;
let logSpy;

beforeEach(() => {
  jest.resetAllMocks();
  setupMocks();
  fs.rmSync(TOKENS_DIR, { recursive: true, force: true });
  warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
  errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('googleSheetsLoader ユニットテスト', () => {
  describe('OAUTH_CONFIG', () => {
    test('UT-01: 環境変数の値を OAuth 設定として保持していること', () => {
      expect(OAUTH_CONFIG).toEqual({
        clientId: 'test-client-id.apps.googleusercontent.com',
        clientSecret: 'test-client-secret',
        redirectUri: 'http://localhost:3001/api/admin/google/callback',
      });
    });
  });

  describe('getAuthUrl', () => {
    test('UT-02: 読み取り専用スコープ・オフライン・同意画面強制の設定で認証 URL を生成すること', () => {
      mockOAuth.generateAuthUrl.mockReturnValue('https://accounts.google.com/o/oauth2/v2/auth?x=1');

      getAuthUrl();

      expect(google.auth.OAuth2).toHaveBeenCalledWith(
        OAUTH_CONFIG.clientId,
        OAUTH_CONFIG.clientSecret,
        OAUTH_CONFIG.redirectUri
      );
      expect(mockOAuth.generateAuthUrl).toHaveBeenCalledWith({
        access_type: 'offline',
        scope: ['https://www.googleapis.com/auth/spreadsheets.readonly'],
        prompt: 'consent',
      });
    });

    test('UT-03: 生成された認証 URL をそのまま返すこと', () => {
      mockOAuth.generateAuthUrl.mockReturnValue('https://accounts.google.com/o/oauth2/v2/auth?x=1');

      expect(getAuthUrl()).toBe('https://accounts.google.com/o/oauth2/v2/auth?x=1');
    });
  });

  describe('handleCallback', () => {
    test('UT-04: トークンを取得し、保存先ディレクトリがなければ作成してトークンファイルに保存すること', async () => {
      mockOAuth.getToken.mockResolvedValue({
        tokens: { access_token: 'at-1', refresh_token: 'rt-1', expiry_date: 2000 },
      });

      const result = await handleCallback('auth-code-1');

      expect(mockOAuth.getToken).toHaveBeenCalledWith('auth-code-1');
      expect(result).toEqual({ ok: true, message: 'Google アカウントと連携しました' });
      expect(readTokens()).toEqual({
        access_token: 'at-1',
        refresh_token: 'rt-1',
        expiry_date: 2000,
        saved_at: expect.any(String),
      });
    });

    test('UT-05: 既存のトークンファイルがあっても上書きで再連携できること', async () => {
      writeTokens({ access_token: 'at-old', refresh_token: 'rt-old', expiry_date: 1000 });
      mockOAuth.getToken.mockResolvedValue({
        tokens: { access_token: 'at-new', refresh_token: 'rt-new', expiry_date: 3000 },
      });

      const result = await handleCallback('auth-code-2');

      expect(result.ok).toBe(true);
      expect(readTokens()).toMatchObject({ access_token: 'at-new', refresh_token: 'rt-new', expiry_date: 3000 });
    });

    test('UT-06: トークン取得に失敗した場合は ok: false を返し、トークンファイルを作らないこと', async () => {
      mockOAuth.getToken.mockRejectedValue(new Error('invalid_grant'));

      const result = await handleCallback('bad-code');

      expect(result).toEqual({ ok: false, message: 'Google 認証に失敗しました: invalid_grant' });
      expect(fs.existsSync(TOKENS_FILE)).toBe(false);
      expect(errorSpy).toHaveBeenCalled();
    });
  });

  describe('getAuthenticatedClient', () => {
    test('UT-07: トークンファイルがない場合は null を返し、警告を出すこと', async () => {
      const client = await getAuthenticatedClient();

      expect(client).toBeNull();
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('トークンファイルが見つかりません'));
    });

    test('UT-08: トークンファイルの内容を認証クライアントに設定し、tokens イベントを登録して返すこと', async () => {
      writeTokens({ access_token: 'at-1', refresh_token: 'rt-1', expiry_date: 1000 });

      const client = await getAuthenticatedClient();

      expect(client).toBe(mockOAuth);
      expect(mockOAuth.setCredentials).toHaveBeenCalledWith({
        access_token: 'at-1',
        refresh_token: 'rt-1',
        expiry_date: 1000,
      });
      expect(mockOAuth.on).toHaveBeenCalledWith('tokens', expect.any(Function));
    });

    test('UT-09: トークンファイルが壊れた JSON の場合は null を返し、エラーを出すこと', async () => {
      fs.mkdirSync(TOKENS_DIR, { recursive: true });
      fs.writeFileSync(TOKENS_FILE, '{ broken', 'utf-8');

      const client = await getAuthenticatedClient();

      expect(client).toBeNull();
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('トークン読み込みエラー'), expect.any(String));
    });

    test('UT-10: tokens イベントで新しい refresh_token・access_token・expiry_date をファイルに保存すること', async () => {
      writeTokens({ access_token: 'at-old', refresh_token: 'rt-old', expiry_date: 1000 });
      await getAuthenticatedClient();
      const onTokens = mockOAuth.on.mock.calls.find(([event]) => event === 'tokens')[1];

      onTokens({ access_token: 'at-new', refresh_token: 'rt-new', expiry_date: 5000 });

      expect(readTokens()).toMatchObject({ access_token: 'at-new', refresh_token: 'rt-new', expiry_date: 5000 });
    });

    test('UT-11: tokens イベントに refresh_token が含まれない場合は既存の refresh_token を維持すること', async () => {
      writeTokens({ access_token: 'at-old', refresh_token: 'rt-keep', expiry_date: 1000 });
      await getAuthenticatedClient();
      const onTokens = mockOAuth.on.mock.calls.find(([event]) => event === 'tokens')[1];

      onTokens({ access_token: 'at-new2', expiry_date: 6000 });

      expect(readTokens()).toMatchObject({ access_token: 'at-new2', refresh_token: 'rt-keep', expiry_date: 6000 });
    });
  });

  describe('getAuthStatus', () => {
    test('UT-12: トークンファイルがない場合は未連携（connected: false）を返すこと', async () => {
      const status = await getAuthStatus();

      expect(status).toEqual({ connected: false, message: 'Google アカウントと未連携です' });
      expect(mockOAuth.refreshAccessToken).not.toHaveBeenCalled();
    });

    test('UT-13: refresh が成功し access_token が得られた場合は連携済み（connected: true）を返すこと', async () => {
      writeTokens();
      mockOAuth.refreshAccessToken.mockResolvedValue({ credentials: { access_token: 'at-fresh' } });

      const status = await getAuthStatus();

      expect(mockOAuth.refreshAccessToken).toHaveBeenCalledTimes(1);
      expect(status).toEqual({ connected: true, message: 'Google アカウントと連携済みです' });
    });

    test('UT-14: refresh の結果に access_token が含まれない場合は未連携扱いにすること', async () => {
      writeTokens();
      mockOAuth.refreshAccessToken.mockResolvedValue({ credentials: {} });

      const status = await getAuthStatus();

      expect(status.connected).toBe(false);
      expect(status.message).toContain('access_token を取得できませんでした');
    });

    test('UT-15: refresh_token が失効して refresh が失敗した場合は未連携扱いにし、理由を含めること', async () => {
      writeTokens();
      mockOAuth.refreshAccessToken.mockRejectedValue(new Error('invalid_grant'));

      const status = await getAuthStatus();

      expect(status).toEqual({
        connected: false,
        message: 'Google 連携を確認できませんでした（invalid_grant）',
      });
    });

    test('UT-16: トークンファイルは存在するが読み込めない場合は未連携扱いにすること', async () => {
      fs.mkdirSync(TOKENS_DIR, { recursive: true });
      fs.writeFileSync(TOKENS_FILE, 'not json', 'utf-8');

      const status = await getAuthStatus();

      expect(status).toEqual({ connected: false, message: 'トークンを読み込めませんでした' });
      expect(mockOAuth.refreshAccessToken).not.toHaveBeenCalled();
    });
  });

  describe('logGoogleAuthStatusOnStartup', () => {
    test('UT-17: 連携が有効な場合は情報ログを出し、警告は出さないこと', async () => {
      writeTokens();
      mockOAuth.refreshAccessToken.mockResolvedValue({ credentials: { access_token: 'at-fresh' } });

      await logGoogleAuthStatusOnStartup();

      expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('連携は有効です'));
      expect(warnSpy).not.toHaveBeenCalled();
    });

    test('UT-18: 未連携の場合は再認可を促す警告を出すこと', async () => {
      await logGoogleAuthStatusOnStartup();

      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('Google アカウントと未連携です。管理画面の「Google ログイン」から再認可してください')
      );
    });
  });

  describe('quoteSheetName', () => {
    test('UT-28: シート名を引用符で囲み、引用符はエスケープすること', () => {
      expect(quoteSheetName('抽出データ(ALL)')).toBe("'抽出データ(ALL)'");
      expect(quoteSheetName("It's")).toBe("'It''s'");
    });
  });

  describe('fetchSpreadsheetRows', () => {
    const SHEET_ID = 'sheet-rows-test-id';

    test('UT-29: シート名のみを範囲に指定し、値は表示形式（FORMATTED_VALUE）で取得すること', async () => {
      writeTokens();
      mockValuesGet.mockResolvedValue({ data: { values: [['社員番号', '時間'], ['E001', '1,234']] } });

      const rows = await fetchSpreadsheetRows(SHEET_ID, '抽出データ(ALL)');

      expect(mockValuesGet).toHaveBeenCalledWith({
        spreadsheetId: SHEET_ID,
        range: "'抽出データ(ALL)'",
        valueRenderOption: 'FORMATTED_VALUE',
      });
      expect(rows).toEqual([['社員番号', '時間'], ['E001', '1,234']]);
    });

    test('UT-30: 行数の上限を設けず、社員番号が空の行も除外せずそのまま返すこと', async () => {
      writeTokens();
      mockValuesGet.mockResolvedValue({ data: { values: [['社員番号'], [''], ['E001']] } });

      await expect(fetchSpreadsheetRows(SHEET_ID, '社員マスタ')).resolves.toEqual([['社員番号'], [''], ['E001']]);
    });

    test('UT-31: シートが空（値なし）の場合は空配列を返すこと', async () => {
      writeTokens();
      mockValuesGet.mockResolvedValue({ data: {} });

      await expect(fetchSpreadsheetRows(SHEET_ID, '社員マスタ')).resolves.toEqual([]);
    });

    test('UT-32: 未連携の場合は連携を促すエラーを投げること', async () => {
      await expect(fetchSpreadsheetRows(SHEET_ID, '社員マスタ')).rejects.toThrow(
        'Google アカウントが連携されていません'
      );
    });

    test('UT-33: シート名が存在しない場合は、シート名を示す分かりやすいエラーを投げること', async () => {
      writeTokens();
      mockValuesGet.mockRejectedValue(new Error('Unable to parse range: 存在しない!A:Z'));

      await expect(fetchSpreadsheetRows(SHEET_ID, '存在しない')).rejects.toThrow(
        'シート名 "存在しない" が見つかりません'
      );
    });
  });

  describe('disconnectGoogle', () => {
    test('UT-34: 未連携（トークンなし）の場合は何もせず ok を返すこと', async () => {
      const result = await disconnectGoogle();
      expect(result).toEqual({ ok: true, revoked: false, message: 'Google アカウントと未連携です' });
      expect(mockOAuth.revokeToken).not.toHaveBeenCalled();
    });

    test('UT-35: Google 側の権限を取り消し（refresh_token を使用）、トークンファイルを削除すること', async () => {
      writeTokens();
      mockOAuth.revokeToken.mockResolvedValue({});

      const result = await disconnectGoogle();

      expect(mockOAuth.revokeToken).toHaveBeenCalledWith('rt-old');
      expect(fs.existsSync(TOKENS_FILE)).toBe(false);
      expect(result.ok).toBe(true);
      expect(result.revoked).toBe(true);
    });

    test('UT-36: Google 側の取り消しに失敗しても、トークンファイルは削除し、手動削除を案内すること', async () => {
      writeTokens();
      mockOAuth.revokeToken.mockRejectedValue(new Error('invalid_token'));

      const result = await disconnectGoogle();

      expect(fs.existsSync(TOKENS_FILE)).toBe(false);
      expect(result.ok).toBe(true);
      expect(result.revoked).toBe(false);
      expect(result.message).toContain('Google アカウントの設定から削除');
    });
  });
});
