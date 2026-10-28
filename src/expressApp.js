'use strict';

/**
 * Express アプリの組み立て（起動はしない）
 *
 * 本番（server.js）とテスト（tests/）の両方から読み込む。
 * ポートの待ち受け・起動時の処理は server.js に置く。
 *
 * 注意: ADMIN_KEY が未設定の場合は例外を投げる（終了はしない。終了は server.js が行う）。
 */

const crypto = require('crypto');
const express = require('express');
const path = require('path');
const apiRouter = require('../routes/api');
const { getNowJst } = require('./utils/jst');

const ADMIN_KEY = process.env.ADMIN_KEY;
if (!ADMIN_KEY) {
  throw new Error('ADMIN_KEY が設定されていません。.env に ADMIN_KEY を設定してから起動してください。');
}

// リバースプロキシの段数（例: 1）。未設定なら従来どおり（プロキシを信頼しない）
// 設定すると req.ip を X-Forwarded-For から取るため、ログイン失敗の制限が利用者ごとに効く
// 注意: プロキシを経由しない環境で設定すると、X-Forwarded-For を偽装されて制限を回避されうる
const TRUST_PROXY_RAW = process.env.TRUST_PROXY;
let trustProxyHops = null;
if (TRUST_PROXY_RAW !== undefined && TRUST_PROXY_RAW.trim() !== '') {
  trustProxyHops = Number(TRUST_PROXY_RAW.trim());
  if (!Number.isInteger(trustProxyHops) || trustProxyHops < 0) {
    throw new Error('TRUST_PROXY は 0 以上の整数で指定してください（例: 1）。');
  }
}

const app = express();

if (trustProxyHops !== null) {
  app.set('trust proxy', trustProxyHops);
}

// ===== 管理者認証 =====

/**
 * 管理者キーの照合（タイミング攻撃を避けるため定数時間で比較）
 * @param {*} given - 受け取ったキー
 * @returns {boolean}
 */
function keysMatch(given) {
  if (typeof given !== 'string') return false;
  const a = Buffer.from(given, 'utf8');
  const b = Buffer.from(ADMIN_KEY, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * 管理者認証ミドルウェア
 * x-admin-token ヘッダーのみで管理者キーを検証する（URL のクエリでは受け付けない）
 * 一致しない場合は 403 エラーを返す
 */
function requireAdminAuth(req, res, next) {
  if (!keysMatch(req.headers['x-admin-token'])) {
    return res.status(403).json({
      error: 'Forbidden',
      message: '管理者認証が必要です'
    });
  }

  // 認証成功、次のミドルウェアへ
  next();
}

// ログイン試行の制限（IP ごと、一定時間内の失敗回数）
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 10;
const loginFailures = new Map(); // IP → { count, firstAt }

// ===== ミドルウェア・ルーティング =====

// JSONボディのパース（CSVアップロードはbase64で送るため上限を引き上げる）
app.use(express.json({ limit: '25mb' }));

// 静的ファイル配信 (public ディレクトリ)
app.use(express.static(path.join(__dirname, '..', 'public')));

// 管理者キーの検証（管理画面のログイン用）。/api/admin の外に置く（認証前に呼ばれるため）
// リクエスト: { key: string }。成功時のみ 200 を返す。キーは URL に含めない
app.post('/api/auth/verify', (req, res) => {
  const ip = req.ip;
  const now = Date.now();
  const entry = loginFailures.get(ip);
  const inWindow = entry && now - entry.firstAt < LOGIN_WINDOW_MS;

  if (inWindow && entry.count >= LOGIN_MAX_FAILURES) {
    return res.status(429).json({ ok: false, message: '試行回数の上限に達しました。しばらく待ってから再度お試しください' });
  }

  if (keysMatch(req.body && req.body.key)) {
    loginFailures.delete(ip);
    return res.json({ ok: true });
  }

  if (inWindow) {
    entry.count += 1;
  } else {
    loginFailures.set(ip, { count: 1, firstAt: now });
  }
  return res.status(403).json({ ok: false, message: '管理者キーが正しくありません' });
});

// 管理者API ルーターに認証ミドルウェアを適用（API ルーターの前に配置）
// Google OAuth のコールバックは Google からのブラウザ リダイレクトのため x-admin-token を付けられない。
// 認可コードは Google 側で検証されるので、このパスだけ認証の対象外にする
app.use('/api/admin', (req, res, next) => {
  if (req.path === '/google/callback') return next();
  requireAdminAuth(req, res, next);
});

// インセンティブ ランキング API
app.use('/api', apiRouter);

// サンプルAPIエンドポイント
app.get('/api/hello', (req, res) => {
  res.json({
    message: 'こんにちは！Node.js サーバーから応答しています。',
    time: getNowJst(),
  });
});

module.exports = app;
