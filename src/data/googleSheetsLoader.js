'use strict';

const fs = require('fs');
const path = require('path');
const { google } = require('googleapis');
const crypto = require('crypto');
require('dotenv').config();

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

  console.log(`[Google Auth] 認証 URL を生成しました`);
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

    console.log(`[Google Auth] 認可コードをトークンに変換中...`);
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

    // トークンを暗号化保存（本実装ではシンプルな JSON 保存で対応）
    const tokenData = {
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      expiry_date: tokens.expiry_date,
      saved_at: new Date().toISOString(),
    };

    fs.writeFileSync(TOKENS_FILE, JSON.stringify(tokenData, null, 2), 'utf-8');

    // ファイルパーミッション制限（Linux/Mac のみ）
    try {
      fs.chmodSync(TOKENS_FILE, 0o600);
    } catch (err) {
      console.warn(`[Google Auth] ファイルパーミッション設定に失敗（Windows では無視）: ${err.message}`);
    }

    console.log(`[Google Auth] トークンを安全に保存しました: ${TOKENS_FILE}`);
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
      console.log(`[Google Auth] トークンを自動更新・保存しました`);
    });

    console.log(`[Google Auth] トークンを読み込みました`);
    return oauth2;
  } catch (err) {
    console.error(`[Google Auth] トークン読み込みエラー:`, err.message);
    return null;
  }
}

/**
 * Google 認証状態を確認する
 *
 * @returns {{connected: boolean, message: string}}
 */
function getAuthStatus() {
  const isConnected = fs.existsSync(TOKENS_FILE);
  return {
    connected: isConnected,
    message: isConnected ? 'Google アカウントと連携済みです' : 'Google アカウントと未連携です',
  };
}

/**
 * スプレッドシートからデータを取得する
 *
 * @param {string} spreadsheetId - スプレッドシート ID
 * @param {string} sheetName - シート名（デフォルト: '社員マスタ'）
 * @returns {Promise<Array<Object>>} オブジェクト配列（ヘッダー付き）
 */
async function fetchSpreadsheetData(spreadsheetId, sheetName = '社員マスタ') {
  try {
    const oauth2 = await getAuthenticatedClient();
    if (!oauth2) {
      throw new Error('Google アカウントが連携されていません。先に Google ログインを実行してください。');
    }

    const sheets = google.sheets({ version: 'v4', auth: oauth2 });

    console.log(`[Sheets API] スプレッドシート取得中... ID: ${spreadsheetId}, シート: ${sheetName}`);

    const response = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: `${sheetName}!A1:Z1000`, // A1:Z1000 の範囲を取得
    });

    const rows = response.data.values || [];
    if (rows.length === 0) {
      throw new Error(`スプレッドシートが空です または シート名 "${sheetName}" が見つかりません`);
    }

    // 1行目をヘッダーとして使用
    const header = rows[0];
    const dataRows = rows.slice(1);

    // 2次元配列をオブジェクト配列に変換
    const records = dataRows
      .map((row) => {
        const record = {};
        header.forEach((col, idx) => {
          if (col && col.trim()) {
            record[col.trim()] = row[idx] || '';
          }
        });
        return record;
      })
      .filter((record) => {
        // 社員番号が空の行はスキップ
        return record['社員番号'] && String(record['社員番号']).trim();
      });

    console.log(`[Sheets API] ${records.length} 件のレコードを取得しました`);
    return records;
  } catch (err) {
    console.error(`[Sheets API] データ取得エラー:`, err.message);
    throw new Error(`スプレッドシートの取得に失敗しました: ${err.message}`);
  }
}

module.exports = {
  getAuthUrl,
  handleCallback,
  getAuthenticatedClient,
  getAuthStatus,
  fetchSpreadsheetData,
  OAUTH_CONFIG,
  TOKENS_FILE,
};
