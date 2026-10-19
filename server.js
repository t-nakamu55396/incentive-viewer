require('dotenv').config();
const os = require('os');
const { getNowJst } = require('./src/utils/jst');
const { initializeCache } = require('./src/rankingService');
const { logGoogleAuthStatusOnStartup } = require('./src/data/googleSheetsLoader');

const PORT = process.env.PORT || 3001;
const HOST = process.env.HOST || '0.0.0.0';

// ===== ログ出力フォーマッタ：全ログにタイムスタンプとログレベルを自動付与 =====
const originalLog = console.log;
const originalWarn = console.warn;
const originalError = console.error;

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

// ===== アプリの読み込み（ADMIN_KEY 未設定ならここで終了する） =====
let app;
try {
  app = require('./src/expressApp');
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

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
