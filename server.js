require('dotenv').config();
const crypto = require('crypto');
const express = require('express');
const path = require('path');
const os = require('os');
const apiRouter = require('./routes/api');
const { initializeCache } = require('./src/rankingService');
const { logGoogleAuthStatusOnStartup } = require('./src/data/googleSheetsLoader');

const app = express();
const PORT = process.env.PORT || 3001;
const HOST = process.env.HOST || '0.0.0.0';

// ===== ログ出力フォーマッタ：全ログにタイムスタンプとログレベルを自動付与 =====
const originalLog = console.log;
const originalWarn = console.warn;
const originalError = console.error;

function getNowJst() {
  const now = new Date();
  const jstTime = new Date(now.getTime() + 9 * 3600000);
  return jstTime.toISOString();
}

function formatLog(level, message) {
  const timestamp = `[${getNowJst()}]`;
  const levelTag = `[${level}]`;

  // 改行を含むメッセージを分割し、各行にタイムスタンプとレベルを付与
  const lines = message.split('\n');
  return lines.map(line => `${timestamp} ${levelTag} ${line}`).join('\n');
}

console.log = function(...args) {
  const message = args.map(arg => typeof arg === 'object' ? JSON.stringify(arg) : String(arg)).join(' ');
  originalLog(formatLog('INFO', message));
};

console.warn = function(...args) {
  const message = args.map(arg => typeof arg === 'object' ? JSON.stringify(arg) : String(arg)).join(' ');
  originalWarn(formatLog('WARN', message));
};

console.error = function(...args) {
  const message = args.map(arg => typeof arg === 'object' ? JSON.stringify(arg) : String(arg)).join(' ');
  originalError(formatLog('ERROR', message));
};

// ===== 管理者認証設定 =====
// ADMIN_KEY は必須。未設定のまま起動させない（既定値は持たない）
const ADMIN_KEY = process.env.ADMIN_KEY;
if (!ADMIN_KEY) {
  console.error('ADMIN_KEY が設定されていません。.env に ADMIN_KEY を設定してから起動してください。');
  process.exit(1);
}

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

// JSONボディのパース（CSVアップロードはbase64で送るため上限を引き上げる）
app.use(express.json({ limit: '25mb' }));

// 静的ファイル配信 (public ディレクトリ)
app.use(express.static(path.join(__dirname, 'public')));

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
app.use('/api/admin', requireAdminAuth);

// インセンティブ ランキング API
app.use('/api', apiRouter);

// サンプルAPIエンドポイント
app.get('/api/hello', (req, res) => {
  res.json({
    message: 'こんにちは！Node.js サーバーから応答しています。',
    time: new Date().toISOString(),
  });
});

// サーバー起動 (0.0.0.0 で全ネットワークインターフェースを待ち受け)
app.listen(PORT, HOST, () => {
  console.log(`サーバー起動: http://localhost:${PORT}`);

  // 同一ネットワーク内のアクセスURL情報を表示
  const interfaces = os.networkInterfaces();
  for (const [name, addrs] of Object.entries(interfaces)) {
    for (const addr of addrs) {
      if (addr.family === 'IPv4' && !addr.internal) {
        console.log(`ネットワークアクセス: http://${addr.address}:${PORT}`);
        break;
      }
    }
  }

  // 本番公開データのキャッシュを初期化
  try {
    initializeCache();
  } catch (err) {
    console.error('キャッシュ初期化エラー:', err.message);
  }

  // Google 連携の状態を起動時に確認（失効していれば警告を出す）
  logGoogleAuthStatusOnStartup().catch((err) => {
    console.error('[Google Auth] 起動時確認エラー:', err.message);
  });
});
