# 移行手順書（Docker版）

このアプリ（Incentive-Viewer）を **Docker** を使って別のPCで起動するための手順です。
**移行先のPCではコードの改修は行わず、実行のみ**を想定しています。

Dockerを使わずNode.jsを直接インストールして動かす方法は [DEPLOY.md](../DEPLOY.md) を参照してください。

> Docker版のメリット：移行先PCに **Node.jsをインストール不要**。OSやNodeバージョンの差異に影響されず、開発環境と同一のコンテナで動作します。

---

## 0. 構成の概要（前提）

| 項目 | 値 |
|------|----|
| ベースイメージ | `node:24-alpine` |
| コンテナ内ポート | 3000 |
| ホスト公開ポート | **8080**（`docker-compose.yml` で `8080:3000`） |
| ブラウザアクセス先 | http://localhost:8080 |
| データ永続化 | ホストの `./data` ↔ コンテナの `/app/data` をマウント |
| 再起動ポリシー | `unless-stopped`（Docker Desktop起動時に自動で立ち上がる） |

CSVデータ（`data/基準pt.csv`, `data/抽出データ.csv`, `data/集計.csv`）はホストの `./data` に置かれ、
管理画面からの更新内容もホスト側に残ります。コンテナを削除してもデータは消えません。

> **v2.9.0以降**：AI評価データは `集計.csv` 内の「AI評価」列から取得されます。
> 以前の `AI評価.csv` は不要です（管理画面から削除済み）。

---

## 1. 移行先PCの準備（初回のみ）

### Docker Desktop のインストール
1. https://www.docker.com/products/docker-desktop/ から **Docker Desktop** をダウンロード
2. インストーラを実行し、PCを再起動（必要に応じてWSL2の有効化を求められたら従う）
3. Docker Desktop を起動し、画面右下のクジラアイコンが緑（Running）になるのを待つ
4. ターミナル（PowerShell等）でインストールを確認：
   ```powershell
   docker --version
   docker compose version
   ```
   > 開発環境では `Docker 29.4.3` / `Docker Compose v5.1.3` を使用していました。

> **重要**：`docker` コマンドは Docker Desktop（バックグラウンドのエンジン）が起動していないと
> `Docker Desktop is unable to start` 等で失敗します。必ずアイコンが Running の状態で実行してください。

---

## 2. ファイルの移行

プロジェクトフォルダ `Incentive-Viewer` を、USBメモリ・共有フォルダ・クラウド・git等で移行先PCにコピーします。

### 必ず含めるもの
- `Dockerfile`
- `docker-compose.yml`
- `.dockerignore`
- `package.json`
- `package-lock.json` ← **重要**（依存パッケージのバージョンを固定）
- `server.js` / `routes/` / `public/` / `src/`（アプリ本体）
- **`data/` フォルダとその中のCSV** ← ★後述の注意を必ず確認

### コピー不要なもの
- `node_modules/` ← コンテナのビルド時に自動で再インストールされます
- `docs/`、`*.md` ← `.dockerignore` で除外されるため動作には不要（手順書として持っていく分には可）
- `AI評価.csv` ← **v2.9.0以降は使用していません**（集計.csvに統合）

### ★ データCSVの注意（最重要）
`.gitignore` で `data/*.csv` が除外されているため、**git clone / git pull では CSVファイルは移行されません。**

**必須のCSVファイル:**
- `data/基準pt.csv` ← 判定基準マスタ
- `data/抽出データ.csv` ← 実績データ
- `data/集計.csv` ← 対象外理由・有効社員フィルタ・**AI評価データ**

**移行方法:**
- 現在のデータを引き継ぐ場合：上記3つのCSVを
  **手動でコピー**して移行先の `data/` フォルダに置いてください。
- 初期状態（データなし）から始める場合：`data/` フォルダだけ存在すればOKです。
  CSVが無い場合は、起動後に管理画面から登録してください。

> **重要（v2.9.0以降）**：AI評価データは `集計.csv` 内の「AI評価」列に含まれます。
> 以前と異なり、`AI評価.csv` は**不要**です。

---

## 3. ビルドと起動（移行先PCで初回）

コピーした `Incentive-Viewer` フォルダ内でターミナルを開き、実行：

```powershell
cd <Incentive-Viewer をコピーした場所>
docker compose up -d --build
```

- `--build` でイメージをビルドしてから起動します（初回はベースイメージのダウンロードで数分かかります）。
- `-d` はバックグラウンド起動（デタッチ）です。

起動の確認：
```powershell
docker compose ps
docker compose logs --tail=20
```
ログに以下が出ていれば成功です：
```
サーバー起動: http://localhost:3000 (待ち受け: 0.0.0.0:3000)
```
> コンテナ内では3000番ですが、ホストからは **8080番** に公開されています。

ブラウザで動作確認：
- そのPC自身から: **http://localhost:8080**

---

## 4. 2回目以降の起動・停止

コードを変えていなければビルドは不要です。

| 操作 | コマンド |
|------|----------|
| 起動 | `docker compose up -d` |
| 停止（コンテナは残す） | `docker compose stop` |
| 停止＆コンテナ削除（データは保持） | `docker compose down` |
| ログ確認（追従） | `docker compose logs -f` |
| 状態確認 | `docker compose ps` |
| コード変更後の再ビルド起動 | `docker compose up -d --build` |

> `restart: unless-stopped` のため、`down` で明示的に削除しない限り、
> PC再起動後にDocker Desktopが立ち上がると自動でコンテナも復帰します。

---

## 5. （任意）他端末からアクセスさせる場合

このアプリは同一ネットワーク内の他端末からもアクセス可能です（公開ポートは **8080**）。

1. 移行先PCのIPアドレスを確認：
   ```powershell
   ipconfig
   ```
   「IPv4 アドレス」（例: `192.168.x.x`）を確認します。

2. 他端末（スマホ等。**同じWi-Fi/LANに接続**）のブラウザから：
   ```
   http://<移行先PCのIPアドレス>:8080
   ```

3. つながらない場合は、移行先PCのファイアウォールでポート8080を許可（管理者権限のPowerShell）：
   ```powershell
   New-NetFirewallRule -DisplayName "Docker Incentive-Viewer 8080" -Direction Inbound -Protocol TCP -LocalPort 8080 -Action Allow
   ```

---

## 6. （任意）公開ポートを変えたい場合

8080番が他で使われている場合、`docker-compose.yml` のポート設定を変更します（左がホスト側）：

```yaml
    ports:
      - "9090:3000"   # 例：ホスト9090で公開
```

変更後に再作成：
```powershell
docker compose up -d
```

---

## 7. （任意）オフライン環境への移行

移行先がインターネットに繋がらず、ビルド時のイメージ取得ができない場合は、
**開発環境でビルド済みイメージを書き出し → 移行先で読み込み**ます。

開発環境（ビルド済みのPC）で：
```powershell
docker save Incentive-Viewer-app:latest -o Incentive-Viewer-image.tar
```

移行先PCで（`Incentive-Viewer-image.tar` をコピー後）：
```powershell
docker load -i Incentive-Viewer-image.tar
docker compose up -d        # --build を付けずに既存イメージで起動
```

---

## トラブルシューティング

| 症状 | 対処 |
|------|------|
| `Docker Desktop is unable to start` / `daemon` 系エラー | Docker Desktop（クジラアイコン）が Running か確認。起動直後は数十秒待つ |
| `docker: command not found` | Docker Desktop 未インストール、またはターミナルを開き直していない（手順1） |
| ポート8080が使用中（`port is already allocated`） | 手順6で公開ポートを変更する |
| ブラウザで表示されない | `docker compose ps` で `Up` か、`docker compose logs` でエラーが無いか確認 |
| 移行後にデータが空 | `data/*.csv` はgit管理外。手順2★に従いCSVを手動コピーしたか確認 |
| 社員ホバーのAI評価が空 | `集計.csv` の「AI評価」列にデータがあるか確認（v2.9.0以降） |
| 管理画面に「AI評価.csv」セクションがある | 旧バージョン。v2.9.0以降はUI削除済み。最新版へ更新 |
| 他端末からつながらない | 同一ネットワークか確認 → ファイアウォールで8080を許可（手順5-3） |
| コード変更が反映されない | `--build` を付け忘れ。`docker compose up -d --build` で再ビルド |

---

## 附録A. `.dockerignore` の内容確認

Dockerビルド時に除外されるファイルを確認します：

```
node_modules/
.git/
.gitignore
docs/
*.md
.DS_Store
```

これらは本番環境では不要のため除外しており、イメージサイズを削減しています。

---

## 附録B. 環境変数のカスタマイズ

`docker-compose.yml` の `environment` セクションで、以下の環境変数が設定されています：

```yaml
environment:
  - PORT=3000          # コンテナ内のリスニングポート
  - HOST=0.0.0.0       # 全インターフェースで受け付け（重要）
  - DATA_DIR=/app/data # CSVデータの読み込み元
```

**カスタマイズ例（タイムゾーン設定）:**
```yaml
environment:
  - PORT=3000
  - HOST=0.0.0.0
  - DATA_DIR=/app/data
  - TZ=Asia/Tokyo      # ログのタイムスタンプがJSTに
```

変更後は再ビルド：
```powershell
docker compose up -d --build
```

---

## 附録C. イメージサイズとリソース

**開発環境での実測値:**
- ビルド済みイメージサイズ: 約 280 MB
- 実行時メモリ使用量: 約 50～100 MB
- ディスク空き容量の推奨: 1 GB以上

小型デバイス（Raspberry Pi等）への配置も可能ですが、ビルド時間が長くなります。
その場合は **附録D（オフライン環境への移行）** を参照して、
ビルド済みイメージを移行先に転送するのが効率的です。

---

## 附録D. バージョン管理（アップデート時）

アプリをアップデートしたい場合：

```powershell
# 1. 最新コードをgitから取得（コンテナ停止後）
docker compose down
git pull origin main

# 2. イメージを再ビルドして起動
docker compose up -d --build

# 3. ログで起動を確認
docker compose logs --tail=30
```

**重要：** `.dockerignore` で除外されているため、`data/*.csv` は保持されます。
コード更新後もCSVデータは失われません。
