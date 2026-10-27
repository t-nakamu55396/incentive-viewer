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
  fetchSpreadsheetData,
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

  describe('fetchSpreadsheetData', () => {
    const SHEET_ID = 'sheet-id-1';

    test('UT-19: 連携されていない場合は連携エラーを含む例外を投げること', async () => {
      await expect(fetchSpreadsheetData(SHEET_ID)).rejects.toThrow(
        'スプレッドシートの取得に失敗しました: Google アカウントが連携されていません'
      );
      expect(mockValuesGet).not.toHaveBeenCalled();
    });

    test('UT-20: 既定のシート名「社員マスタ」・A1:Z1000 の範囲で取得し、1行目をキーにしたオブジェクト配列を返すこと', async () => {
      writeTokens();
      mockValuesGet.mockResolvedValue({
        data: {
          values: [
            ['社員番号', '社員名', '部署CD'],
            ['E001', '山田 太郎', 'D01'],
            ['E002', '佐藤 花子', 'D02'],
          ],
        },
      });

      const records = await fetchSpreadsheetData(SHEET_ID);

      expect(mockValuesGet).toHaveBeenCalledWith({ spreadsheetId: SHEET_ID, range: '社員マスタ!A1:Z1000' });
      expect(records).toEqual([
        { 社員番号: 'E001', 社員名: '山田 太郎', 部署CD: 'D01' },
        { 社員番号: 'E002', 社員名: '佐藤 花子', 部署CD: 'D02' },
      ]);
    });

    test('UT-21: 指定したシート名を範囲に反映すること', async () => {
      writeTokens();
      mockValuesGet.mockResolvedValue({ data: { values: [['社員番号'], ['E001']] } });

      await fetchSpreadsheetData(SHEET_ID, 'テスト');

      expect(mockValuesGet).toHaveBeenCalledWith({ spreadsheetId: SHEET_ID, range: 'テスト!A1:Z1000' });
    });

    test('UT-22: 値が空（シートが空または存在しない）の場合は例外を投げること', async () => {
      writeTokens();
      mockValuesGet.mockResolvedValue({ data: {} });

      await expect(fetchSpreadsheetData(SHEET_ID)).rejects.toThrow(
        'スプレッドシートが空です または シート名 "社員マスタ" が見つかりません'
      );
    });

    test('UT-23: ヘッダー行のみでデータ行がない場合は空配列を返すこと', async () => {
      writeTokens();
      mockValuesGet.mockResolvedValue({ data: { values: [['社員番号', '社員名']] } });

      await expect(fetchSpreadsheetData(SHEET_ID)).resolves.toEqual([]);
    });

    test('UT-24: 社員番号が空（空白のみを含む）の行はスキップすること', async () => {
      writeTokens();
      mockValuesGet.mockResolvedValue({
        data: {
          values: [
            ['社員番号', '社員名'],
            ['E001', 'A'],
            ['', 'B'],
            ['   ', 'C'],
          ],
        },
      });

      const records = await fetchSpreadsheetData(SHEET_ID);

      expect(records).toEqual([{ 社員番号: 'E001', 社員名: 'A' }]);
    });

    test('UT-25: ヘッダーの前後空白を除去し、空のヘッダー列は無視すること', async () => {
      writeTokens();
      mockValuesGet.mockResolvedValue({
        data: {
          values: [
            ['  社員番号 ', '', '社員名'],
            ['E001', 'ignored', '山田'],
          ],
        },
      });

      const records = await fetchSpreadsheetData(SHEET_ID);

      expect(records).toEqual([{ 社員番号: 'E001', 社員名: '山田' }]);
    });

    test('UT-26: 行のセルが不足している場合は空文字で補完すること', async () => {
      writeTokens();
      mockValuesGet.mockResolvedValue({
        data: {
          values: [
            ['社員番号', '社員名', '部署CD'],
            ['E001'],
          ],
        },
      });

      const records = await fetchSpreadsheetData(SHEET_ID);

      expect(records).toEqual([{ 社員番号: 'E001', 社員名: '', 部署CD: '' }]);
    });

    test('UT-27: Sheets API がエラーを返した場合は取得失敗の例外を投げること', async () => {
      writeTokens();
      mockValuesGet.mockRejectedValue(new Error('The caller does not have permission'));

      await expect(fetchSpreadsheetData(SHEET_ID)).rejects.toThrow(
        'スプレッドシートの取得に失敗しました: The caller does not have permission'
      );
    });
  });
});
