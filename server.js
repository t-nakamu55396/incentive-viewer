const express = require('express');
const path = require('path');
const apiRouter = require('./routes/api');
const { initializeCache } = require('./src/rankingService');

const app = express();
const PORT = process.env.PORT || 3001;
const HOST = process.env.HOST || '0.0.0.0';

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
  console.log(`サーバー起動: http://localhost:${PORT} (待ち受け: ${HOST}:${PORT})`);
  console.log(`同一ネットワーク内の他端末からは http://<このPCのIP>:${PORT} でアクセスできます`);

  // 本番公開データのキャッシュを初期化
  try {
    initializeCache();
  } catch (err) {
    console.error('キャッシュ初期化エラー:', err.message);
  }
});
