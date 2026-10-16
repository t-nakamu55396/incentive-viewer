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
const ADMIN_KEY = process.env.ADMIN_KEY || 'Incentive2026';

/**
 * 管理者認証ミドルウェア
 * ヘッダー（x-admin-token）またはクエリ（adminKey）で管理者キーを検証
 * 一致しない場合は 403 エラーを返す
 */
function requireAdminAuth(req, res, next) {
  const tokenFromHeader = req.headers['x-admin-token'];
  const tokenFromQuery = req.query.adminKey;
  const token = tokenFromHeader || tokenFromQuery;

  if (!token || token !== ADMIN_KEY) {
    return res.status(403).json({
      error: 'Forbidden',
      message: '管理者認証が必要です'
    });
  }

  // 認証成功、次のミドルウェアへ
  next();
}

// JSONボディのパース（CSVアップロードはbase64で送るため上限を引き上げる）
app.use(express.json({ limit: '25mb' }));

// 静的ファイル配信 (public ディレクトリ)
app.use(express.static(path.join(__dirname, 'public')));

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
