# 別PCへの移行・実行手順

このアプリ（Incentive-Viewer）を別のPCへ移動して動かすための手順です。
**移行先のPCではコードの改修は行わず、実行のみ**を想定しています。

> **詳細な手順**: より詳しい説明・トラブルシューティングは [docs/移行手順書_Node.js.md](docs/移行手順書_Node.js.md) をご参照ください。

**対応バージョン**: v3.0.7 以降

---

## 1. 移行先PCの準備（初回のみ）

### Node.js のインストール
1. https://nodejs.org/ja から **LTS版**（または現在の開発環境と同じ系統）をダウンロード
2. インストーラを実行（「Add to PATH」オプションは**チェックを入れたまま**進める）
3. 新しいPowerShell / コマンドプロンプトを開き、インストールを確認：
   ```powershell
   node --version
   npm --version
   ```
   > 開発環境では `node v24.15.0` / `npm 11.12.1` を使用していました。
   > メジャーバージョン（24系）を合わせると差異が出にくく安全です。

---

## 2. ファイルの移行

### コピーするもの
プロジェクトフォルダ `Incentive-Viewer` を、USBメモリ・共有フォルダ・クラウド等で移行先PCにコピーします。

**含めるファイル/フォルダ:**
- `package.json`
- `package-lock.json` ← **重要**（依存パッケージのバージョンを固定するため必ず含める）
- `server.js`
- `public/`（`index.html` など）
- `src/`（バックエンド実装）
- `routes/`（API エンドポイント）
- `data/public/`（本番用CSV データ）← **重要**
- `.gitignore`、`DEPLOY.md`、`CLAUDE.md` など

**【v2.15.0 以降】データフォルダの構造**
- `data/public/` : 本番用データ（一般ユーザーが見るランキング）
  - 必ず含めてください（初期表示データ）
- `data/draft/` : 管理者用下書きデータ（任意）
  - 初回起動時に自動作成されるため、コピー不要

**コピーから除外してよいもの:**
- `node_modules/` ← コピー不要。移行先で再インストールします
  （サイズが大きく、OS差異で動かない場合があるため、コピーするより再生成が確実）
- `data/draft/` ← 初回起動時に自動作成される

> `node_modules` を除外して、移行先で `npm install` するのが推奨手順です。
> オフライン環境で `npm install` ができない場合に限り、`node_modules` ごとコピーしてください
> （その場合 OS / アーキテクチャは同一が前提）。

---

## 3. 依存パッケージのインストール（移行先PCで初回のみ）

コピーした `Incentive-Viewer` フォルダ内でターミナルを開き、実行：

```powershell
cd <Incentive-Viewer をコピーした場所>
npm ci
```

- `npm ci` は `package-lock.json` に従って**バージョンを完全に再現**してインストールします（`npm install` より移行向き）。
- `package-lock.json` が無い場合は `npm install` を使用してください。

---

## 4. サーバーの起動

```powershell
npm start
```

起動に成功すると、以下のように表示されます：

```
サーバー起動: http://localhost:3000 (待ち受け: 0.0.0.0:3000)
```

**【初回起動時】**
- `data/public/` フォルダ内のCSVファイルが自動読み込みされます
- ブラウザでランキング表示を確認できます

ブラウザで以下にアクセスして動作確認：
- そのPC自身から: **http://localhost:3000**
- ランキング、部署集計、ルール画面が表示される

停止するには、ターミナルで `Ctrl + C` を押します。

**【管理者モード】（データ更新・編集が必要な場合）**

管理者が下書きデータを編集してから本番に公開する場合は、次の形式の URL を開きます（`<ADMIN_KEY>` は `.env` の `ADMIN_KEY` の値に置き換える）：

```
http://localhost:3000?mode=admin&key=<ADMIN_KEY>
```

> キーの値はドキュメントに書かないこと。管理者モードの入口と注意点は [ARCHITECTURE.md](docs/ARCHITECTURE.md) の「セキュリティ・認証」を参照。

詳細は [docs/移行手順書_Node.js.md](docs/移行手順書_Node.js.md) の「管理者モード」セクションを参照してください。

---

## 5. （任意）他端末からアクセスさせる場合

このアプリは `0.0.0.0` で待ち受けるため、同一ネットワーク内の他端末からもアクセス可能です。

1. 移行先PCのIPアドレスを確認：
   ```powershell
   ipconfig
   ```
   「IPv4 アドレス」（例: `192.168.x.x`）を確認します。

2. 他端末（スマホ等。**同じWi-Fi/LANに接続**）のブラウザから：
   ```
   http://<移行先PCのIPアドレス>:3000
   ```

3. つながらない場合は、移行先PCのファイアウォールでポート3000を許可（管理者権限のPowerShell）：
   ```powershell
   New-NetFirewallRule -DisplayName "Node Incentive-Viewer 3000" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow
   ```

---

## 6. ポート番号を変えたい場合（任意）

3000番が他で使われている場合、環境変数 `PORT` で変更できます（コード改修不要）：

```powershell
$env:PORT = 8080
npm start
```

---

## トラブルシューティング

| 症状 | 対処 |
|------|------|
| `node` / `npm` が認識されない | Node.js 未インストール、またはPATH未設定。手順1をやり直し、ターミナルを開き直す |
| `Error: listen EADDRINUSE :::3000` | ポート3000が使用中。手順6でポートを変更する |
| 他端末からつながらない | 同一ネットワークか確認 → ファイアウォール許可（手順5-3） |
| `npm ci` でエラー | `package-lock.json` があるか確認。無ければ `npm install` を使用 |

---

## 7. 本番環境（通常は HTTP、Google 連携のコールバックのみ HTTPS）

本番は社内サーバー上で、nginx が次の 2 つの入口を持ちます。開発環境（`http://localhost:3001`）は変更しません。

| 入口 | 用途 | 転送先 |
|---|---|---|
| HTTP（80 番） | 通常の画面・API | Node（`127.0.0.1:3001`）へそのまま転送（HTTPS への転送はしない） |
| HTTPS（443 番） | **Google OAuth のコールバック専用**（`/api/admin/google/callback`） | 同じ Node へ転送。それ以外のパスは HTTP（80 番）へ 302 で戻す |

Google は、リダイレクト URI に `localhost` 以外の `http://` や IP アドレスを許可しないため、コールバックだけを HTTPS で受けます。トークン交換・シート取得は、サーバーから Google への外向き通信（常に HTTPS）なので、ブラウザが HTTP でも影響しません。

- 通常利用の URL: `http://dev-incentive.nekonet.co.jp/` または `http://192.168.99.179/`
- **管理者はドメイン名の URL（`http://dev-incentive.nekonet.co.jp/?mode=admin`）で開く**（ホスト名と IP ではブラウザの保存領域が別になり、連携後に管理者キーの再入力が必要になるため）
- 本番の `.env`（主な項目）
  - `GOOGLE_REDIRECT_URI=https://dev-incentive.nekonet.co.jp/api/admin/google/callback`（Google Cloud Console の登録と完全一致させる）
  - `HOST` / `TRUST_PROXY` は次の 2 案から選ぶ

    | 案 | `HOST` | `TRUST_PROXY` | 特徴 |
    |---|---|---|---|
    | A：併用（検証時の構成） | `0.0.0.0` | 未設定 | `http://<IP>:3001/` の直接接続も使える。80 番経由のログイン失敗の制限は**全員で共有**される（誰かが 10 回間違えると 80 番経由の全員が一時的にログイン不可） |
    | B：nginx に一本化 | `127.0.0.1` | `1` | 80 番だけで受ける。ログイン失敗の制限が利用者ごとに効く。3001 番の許可ルールは削除する |

    `TRUST_PROXY=1` は、nginx を必ず経由する案 B でのみ設定する（直接つながる構成で設定すると IP を偽装されて制限を回避されうる）
  - `HTTPS_PROXY=http://<社内プロキシ>:<ポート>`（サーバーから Google へ直接出られない環境のみ。未設定だと Google 連携の token 交換が `ETIMEDOUT` で失敗する。`TRUST_PROXY` とは別の設定）
  - `NO_PROXY=localhost,127.0.0.1`（プロキシを使う場合に併記を推奨）
- nginx は `balance-sheet-web` と同居。80 番の `server_name` にホスト名と IP を並べ、`default_server` にはしない。**HSTS は有効にしない**
- ファイアウォールは TCP 80 / 443 を許可する（案 A なら 3001 の許可も残す）
- 起動は pm2（Windows サービス登録）で行う。`cwd` はプロジェクトフォルダを指定し、`.env` を読ませる
- **管理者キーは HTTP で平文送信されるため、社内ネットワーク限定で運用する**
- nginx の設定・検証手順・ロールバックの詳細は [docs/計画書_本番HTTPS対応.md](docs/計画書_本番HTTPS対応.md) を参照
