const express = require('express');
const path = require('path');
const apiRouter = require('./routes/api');

const app = express();
const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';

// JSONボディのパース
app.use(express.json());

// 静的ファイル配信 (public ディレクトリ)
app.use(express.static(path.join(__dirname, 'public')));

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
});
