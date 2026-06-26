# Node.js 公式軽量イメージ (alpine) をベースにする
FROM node:24-alpine

WORKDIR /app

# 本番依存のみインストールするための設定
ENV NODE_ENV=production

# 依存定義を先にコピーして npm ci（レイヤーキャッシュを効かせる）
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# アプリ本体をコピー（.dockerignore で node_modules / docs / .git 等は除外）
COPY . .

# Express の待ち受けポート（コンテナ内）
EXPOSE 3000

# アプリ起動
CMD ["node", "server.js"]
