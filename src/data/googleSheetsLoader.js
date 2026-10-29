'use strict';

const fs = require('fs');
const path = require('path');
const { google } = require('googleapis');
const crypto = require('crypto');
require('dotenv').config();
const { getNowJst } = require('../utils/jst');

/**
 * Google Sheets ローダー
 *
 * 役割: Google OAuth 2.0 認証を使用してスプレッドシートからデータを取得する。
 * - 認証フロー管理（Authorization Code Flow）
 * - トークン管理（access_token / refresh_token）
 * - Sheets API v4 からのデータ取得
 * - データ変換（2次元配列 → オブジェクト配列）
 */

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');
const TOKENS_DIR = path.join(DATA_DIR, 'secret');
const TOKENS_FILE = path.join(TOKENS_DIR, 'google_tokens.json');

// OAuth 2.0 認証情報
const OAUTH_CONFIG = {
  clientId: process.env.GOOGLE_CLIENT_ID,
  clientSecret: process.env.GOOGLE_CLIENT_SECRET,
  redirectUri: process.env.GOOGLE_REDIRECT_URI,
};

/**
 * OAuth2 クライアントを生成する
 * @returns {google.auth.OAuth2}
 */
function createOAuth2Client() {
  return new google.auth.OAuth2(OAUTH_CONFIG.clientId, OAUTH_CONFIG.clientSecret, OAUTH_CONFIG.redirectUri);
}

/**
 * Google 認証用 URL を生成する
 *
 * @returns {string} 認証 URL
 */
function getAuthUrl() {
  const oauth2 = createOAuth2Client();

  const authUrl = oauth2.generateAuthUrl({
    access_type: 'offline',
    scope: ['https://www.googleapis.com/auth/spreadsheets.readonly'],
    prompt: 'consent', // ユーザーに同意画面を強制表示
  });

  return authUrl;
}

/**
 * 認可コード（code）をトークンに変換し、安全に保存する
 *
 * @param {string} code - Google から受け取った認可コード
 * @returns {Promise<{ok: boolean, message: string}>}
 */
async function handleCallback(code) {
  try {
    const oauth2 = createOAuth2Client();

    const { tokens } = await oauth2.getToken(code);

    // tokens_dir を確保
    if (!fs.existsSync(TOKENS_DIR)) {
      fs.mkdirSync(TOKENS_DIR, { recursive: true });
      // パーミッション制限（Linux/Mac のみ）
      try {
        fs.chmodSync(TOKENS_DIR, 0o700);
      } catch (err) {
        console.warn(`[Google Auth] パーミッション設定に失敗（Windows では無視）: ${err.message}`);
      }
    }

    // トークンは平文の JSON で保存する（暗号化はしていない。保護はファイル権限に依存する）
    const tokenData = {
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      expiry_date: tokens.expiry_date,
      saved_at: getNowJst(),
    };

    fs.writeFileSync(TOKENS_FILE, JSON.stringify(tokenData, null, 2), 'utf-8');

    // ファイルパーミッション制限（Linux/Mac のみ）
    try {
      fs.chmodSync(TOKENS_FILE, 0o600);
    } catch (err) {
      console.warn(`[Google Auth] ファイルパーミッション設定に失敗（Windows では無視）: ${err.message}`);
    }

    return {
      ok: true,
      message: 'Google アカウントと連携しました',
    };
  } catch (err) {
    console.error(`[Google Auth] コールバック処理エラー:`, err.message);
    return {
      ok: false,
      message: `Google 認証に失敗しました: ${err.message}`,
    };
  }
}

/**
 * 保存されたトークンを取得し、自動的に refresh する
 *
 * @returns {Promise<google.auth.OAuth2|null>}
 */
async function getAuthenticatedClient() {
  if (!fs.existsSync(TOKENS_FILE)) {
    console.warn(`[Google Auth] トークンファイルが見つかりません: ${TOKENS_FILE}`);
    return null;
  }

  try {
    const tokenData = JSON.parse(fs.readFileSync(TOKENS_FILE, 'utf-8'));
    const oauth2 = createOAuth2Client();

    oauth2.setCredentials(tokenData);

    // 自動リフレッシュを設定
    oauth2.on('tokens', (tokens) => {
      if (tokens.refresh_token) {
        // 新しい refresh_token が返された場合のみ更新
        tokenData.refresh_token = tokens.refresh_token;
      }
      tokenData.access_token = tokens.access_token;
      tokenData.expiry_date = tokens.expiry_date;

      // ファイルに保存
      fs.writeFileSync(TOKENS_FILE, JSON.stringify(tokenData, null, 2), 'utf-8');
    });

    return oauth2;
  } catch (err) {
    console.error(`[Google Auth] トークン読み込みエラー:`, err.message);
    return null;
  }
}

/**
 * Google 認証状態を確認する
 *
 * トークンファイルの有無だけでなく、refresh を含めて実際に有効かを確認する。
 * 失効している場合は connected: false を返し、画面に再認可を促せるようにする。
 *
 * @returns {Promise<{connected: boolean, message: string}>}
 */
async function getAuthStatus() {
  if (!fs.existsSync(TOKENS_FILE)) {
    return { connected: false, message: 'Google アカウントと未連携です' };
  }

  try {
    const oauth2 = await getAuthenticatedClient();
    if (!oauth2) {
      return { connected: false, message: 'トークンを読み込めませんでした' };
    }

    // 常に refresh_token で更新を試みる。getAccessToken() は期限内のキャッシュを返すだけで、
    // refresh_token の失効（取り消し等）を検知できないため使わない。
    // 成功時は tokens イベントでトークンファイルも更新される。
    const { credentials } = await oauth2.refreshAccessToken();
    if (!credentials.access_token) {
      throw new Error('access_token を取得できませんでした');
    }

    return { connected: true, message: 'Google アカウントと連携済みです' };
  } catch (err) {
    return {
      connected: false,
      message: `Google 連携を確認できませんでした（${err.message}）`,
    };
  }
}

/**
 * Google 連携を解除する（権限の取り消し → 保存済みトークンの削除）
 *
 * 管理者の交代に備えて、現在の連携を解除して別の管理者が再連携できるようにする。
 * Google 側の取り消しは失敗しても続行する（トークンファイルは必ず削除する）。
 * 取り消しに失敗した場合、Google 側の権限は残るため、利用者は Google アカウントの
 * 「サードパーティ製アプリとサービス」から手動で削除する必要がある。
 *
 * @returns {Promise<{ok: boolean, revoked: boolean, message: string}>}
 */
async function disconnectGoogle() {
  if (!fs.existsSync(TOKENS_FILE)) {
    return { ok: true, revoked: false, message: 'Google アカウントと未連携です' };
  }

  let revoked = false;
  try {
    const tokenData = JSON.parse(fs.readFileSync(TOKENS_FILE, 'utf-8'));
    // refresh_token を取り消すと、そこから発行されたアクセス権もまとめて無効になる
    const token = tokenData.refresh_token || tokenData.access_token;
    if (token) {
      await createOAuth2Client().revokeToken(token);
      revoked = true;
    }
  } catch (err) {
    console.warn(`[Google Auth] 権限の取り消しに失敗（トークンは削除します）: ${err.message}`);
  }

  fs.unlinkSync(TOKENS_FILE);

  return {
    ok: true,
    revoked,
    message: revoked
      ? 'Google 連携を解除しました'
      : 'Google 連携を解除しました（Google 側の権限取り消しに失敗したため、Google アカウントの設定から削除してください）',
  };
}

/**
 * サーバー起動時に Google 連携の状態をログに出す。
 * 起動時に refresh を一度行うため、長期間使われなかったトークンの失効を防ぐ効果もある。
 */
async function logGoogleAuthStatusOnStartup() {
  const status = await getAuthStatus();
  if (status.connected) {
    console.log('[Google Auth] 起動時確認: 連携は有効です（再ログインは不要）');
  } else {
    console.warn(`[Google Auth] 起動時確認: ${status.message}。管理画面の「Google ログイン」から再認可してください`);
  }
}

/**
 * スプレッドシートのシート全体を 2 次元配列で取得する（CSV 取込と同じ経路で使う）
 *
 * 範囲はシート名のみ指定し、使用されている全セルを取得する（行数・列数の上限を設けない）。
 * 値は表示形式の文字列（FORMATTED_VALUE）で取得する。Google スプレッドシートの CSV ダウンロードと同じ値になる。
 *
 * @param {string} spreadsheetId - スプレッドシート ID
 * @param {string} sheetName - シート名
 * @returns {Promise<Array<Array<string>>>} 1 行目がヘッダーの 2 次元配列（シートが空なら空配列）
 */
async function fetchSpreadsheetRows(spreadsheetId, sheetName) {
  try {
    const oauth2 = await getAuthenticatedClient();
    if (!oauth2) {
      throw new Error('Google アカウントが連携されていません。先に Google ログインを実行してください。');
    }

    const sheets = google.sheets({ version: 'v4', auth: oauth2 });
    const response = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: quoteSheetName(sheetName),
      valueRenderOption: 'FORMATTED_VALUE',
    });

    return response.data.values || [];
  } catch (err) {
    console.error(`[Sheets API] データ取得エラー:`, err.message);
    // シート名が存在しない場合、Sheets API は範囲の解析エラーを返すため、分かりやすい文言に置き換える
    if (/Unable to parse range/i.test(err.message)) {
      throw new Error(`シート名 "${sheetName}" が見つかりません。シート名を確認してください`);
    }
    throw new Error(`スプレッドシートの取得に失敗しました: ${err.message}`);
  }
}

/**
 * シート名を A1 表記の範囲として使えるように引用符で囲む
 * 例: 抽出データ(ALL) → '抽出データ(ALL)'、It's → 'It''s'
 *
 * @param {string} sheetName - シート名
 * @returns {string}
 */
function quoteSheetName(sheetName) {
  return `'${String(sheetName).replace(/'/g, "''")}'`;
}

module.exports = {
  getAuthUrl,
  handleCallback,
  getAuthenticatedClient,
  getAuthStatus,
  logGoogleAuthStatusOnStartup,
  disconnectGoogle,
  fetchSpreadsheetRows,
  quoteSheetName,
  OAUTH_CONFIG,
  TOKENS_FILE,
};
