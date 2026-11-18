# 計画書：本番環境の通信方式（HTTP 通常利用 ＋ Google OAuth コールバックのみ HTTPS）

- **対象ドメイン**：`dev-incentive.nekonet.co.jp`（本番）
- **採用方式**：通常の画面・API は **HTTP（80 番）** のまま。**HTTPS（443 番）は Google OAuth のコールバック専用**にする。開発環境（`http://localhost:3001`）は変更しない
- **作成日**：2026-10-26（改訂：2026-11-18 に採用方式を変更し、動作確認済みの内容を反映）
- **ステータス**：**方式決定・動作確認済み（2026-11-18）**

> **方式変更の経緯**：当初は「全通信を HTTPS 化し、80 番は 301 で HTTPS へ転送」する計画だった。その後、「ブラウザは HTTP のまま、Google OAuth だけ HTTPS で通したい」という要件に変更した。Google は、リダイレクト URI に `localhost` 以外の `http://` や IP アドレスを許可しないためである。HTTPS が必要なのは Google からブラウザへのリダイレクト先だけなので、そのパスだけを 443 番で受ける。本書の手順・検証・ロールバックは、この方式に合わせて改訂済み。

---

## 1. 背景・目的

| 論点 | 内容 |
|---|---|
| Google OAuth のリダイレクト URI | Google は `localhost` 以外の `http://` と IP アドレスを受け付けない。本番サーバーで連携するには、`https://` の URL が必要 |
| 通信の経路 | トークン交換・シート取得は **サーバーから Google への外向き通信**（`HTTPS_PROXY` 経由、常に HTTPS）。ブラウザが HTTP でも影響しない。HTTPS が必要なのは、Google が管理者のブラウザをリダイレクトする先（コールバック）だけ |
| 通常利用 | 利用者は `http://<サーバーIP または ホスト名>/` で利用する（80 番）。証明書の配布は不要 |
| 管理者キーの送信 | HTTP のため、`x-admin-token` ヘッダーは平文で流れる。**社内ネットワーク限定の運用を前提とする**（リスクは 9 を参照） |

**ゴール**：通常利用は HTTP（80 番）のまま、Google 連携を本番サーバーで動かす。

---

## 2. 確定済みの前提

| 項目 | 内容 |
|---|---|
| 本番サーバー | 社内サーバー、**Windows Server 2022** |
| 起動方法 | **pm2 でサービス登録**して起動（Node を直接 `npm start` しない） |
| コンテナ | **Docker は未使用**（`docker_backups/` の構成は本番では使わない） |
| リバースプロキシ | **nginx**（Windows 版） |
| 証明書 | 検証時は同居サイト（`balance-sheet-web`）と**共用の自己署名証明書**（`server.crt` / `server.key`）を使用。コールバック時に管理者のブラウザで警告が出る（「詳細設定 → 続行」で通過できる）。社内 CA 発行の証明書に差し替えれば警告は出なくなる |
| nginx | **`balance-sheet-web` と同居**（名前ベースの仮想ホスト）。同居サイトの設定は変更しない |
| DNS | **社内 DNS サーバーで管理。`dev-incentive.nekonet.co.jp` は登録済み**。管理者の PC から名前解決できること（コールバックの宛先のため） |
| サーバーの IP | `192.168.99.179`（nginx の 80 番の `server_name` に記載。変更時は設定も更新する） |
| ADMIN_KEY | **次回メンテナンス時に変更**。それまでは現行キーを使用 |

---

## 3. コード調査結果（変更なし・前回確認済み）

| 確認項目 | 結果 | 本計画での扱い |
|---|---|---|
| 待ち受け | `server.js` が `HOST`（既定 `0.0.0.0`）・`PORT`（既定 `3001`）で HTTP listen | 3001 番への直接接続を残すなら `HOST=0.0.0.0`、nginx 経由に一本化するなら `HOST=127.0.0.1`（フェーズ 3 を参照） |
| プロキシ対応 | `src/expressApp.js` に `TRUST_PROXY`（段数指定）あり | nginx 経由に一本化した場合のみ `TRUST_PROXY=1`。3001 番の直接接続を併用する間は未設定（フェーズ 3 の制約を参照） |
| OAuth コールバックの後処理 | `routes/api.js` が、成功・失敗のどちらでも `/?mode=admin#import` へ**相対パスで**リダイレクトする | 443 番では、コールバック以外のパスを HTTP（80 番）へ 302 で戻す。これでコード変更なしに管理画面へ戻れる（失敗時も同じ画面へ戻るため、成功判定は連携状態 API で行う） |
| コールバックの認証 | `GET /api/admin/google/callback` は `x-admin-token` を要求しない（認可コードは Google 側で検証） | 443 番で転送するパスは、このコールバックだけに限定する |
| URL 直書き（`http://`） | `public/` `src/` `routes/` に無し | 変更不要 |
| `req.protocol` / `req.secure` 依存 | 無し | 変更不要 |
| Cookie / セッション | 未使用（管理者認証はヘッダーのキー照合） | Secure 属性の対応は不要 |
| Google OAuth | `GOOGLE_REDIRECT_URI`（`src/data/googleSheetsLoader.js`） | 本番 `.env` を変更し、Google Cloud Console にも登録 |
| リクエストサイズ | `express.json({ limit: '25mb' })`（CSV を base64 で送信） | **nginx の `client_max_body_size` を 30m 以上に** |
| ドキュメント | `docs/DEPLOY.md` に `?mode=admin&key=...` の具体的なキーの URL 例が残っている | API（`/api/admin/*`）はクエリのキーを受け付けない。管理画面は `?mode=admin&key=...` で入る（ARCHITECTURE.md の S-3）ため、具体例はプレースホルダーに置き換えた（ドキュメント修正のみ・メンテ作業前でも可） |
| アーカイブの接続 URL | 管理画面の保存済みアーカイブ一覧の接続 URL は `window.location.origin` で表示時に組み立てる（保存しない） | 表示のたびに、ブラウザでアクセスしたアドレスから組み立てられる。`http://dev-incentive.nekonet.co.jp` で管理画面を開けばドメイン名で表示される。IP や `localhost` で開くとその値が表示される（案内時は管理者にドメイン名の URL で開いてもらう） |
| オリジンの違い | ブラウザの保存領域（`sessionStorage` など）はオリジン（スキーム＋ホスト＋ポート）ごとに別 | ホスト名の URL と IP の URL では、管理者キーの再入力が必要になる。**管理者は常にホスト名の URL を使う**ことで、連携後に戻ってきたときも同じオリジンになる |

---

## 4. 残る決定事項

| # | 項目 | 方針 |
|---|---|---|
| D-1 | nginx を Windows サービス化する方法 | nginx for Windows は単体ではサービスにならない。**NSSM または WinSW** でラップするのが一般的。どちらを使うか決める |
| D-2 | pm2 のサービス化方法 | `pm2-installer` 等の Windows 向けツールを想定。採用するツールと版を決める |
| D-3 | コールバック用の証明書 | 現状は自己署名（警告あり）。管理者の PC に警告を出したくない場合は、社内 CA 発行の証明書に差し替え、管理者の PC にルート CA を配布する（利用者全員への配布は不要） |
| D-4 | 3001 番の直接接続の扱い | 併用を続けるか、nginx 経由に一本化するか（フェーズ 3 の 2 案を参照） |

> 証明書の発行（D-3 の CA 側作業）は社内 CA の担当者が行う。本計画ではアプリ側・nginx 側の設定を明記する。

---

## 5. 作業手順

### フェーズ 0：事前準備（本番に影響なし）

1. D-1〜D-4 を確定する
2. 本番の `.env`、pm2 の現在の設定（既に登録済みか）、起動の仕組みを控える（ロールバック用）
3. 本番の `data/` をバックアップする（`unified_store.json` を含む）
4. Google Cloud Console の現在の OAuth クライアント設定を控える
5. 開発用 PC など本番外の環境で、nginx 設定の文法チェック（`nginx -t`）を行う
6. DNS の登録内容を確認する（`nslookup dev-incentive.nekonet.co.jp` が本番サーバーの IP を返すこと）

### フェーズ 1：コールバック用の証明書の準備

443 番はコールバック専用のため、証明書は**管理者のブラウザが Google 連携のときに受け取る**だけである。利用者全員への配布は不要。

1. 証明書の種類を決める（D-3）
   - **検証時の構成**：同居サイト（`balance-sheet-web`）と共用の自己署名証明書（`server.crt` / `server.key`）。管理者のブラウザには連携のたびに警告が出るが、「詳細設定 → 続行」で通信は成立する
   - **警告を出したくない場合**：社内 CA にサーバー証明書の発行を依頼する（Subject CN と SAN に `dev-incentive.nekonet.co.jp`、鍵長 2048bit 以上、PEM 形式）。管理者の PC にはルート CA を配布する
2. 証明書と秘密鍵を nginx の `conf` フォルダ等に配置する（秘密鍵は管理者とサービスアカウントのみにアクセス権を制限）
3. 有効期限を記録し、更新担当者を決める。**期限が切れると Google 連携だけが使えなくなる**（通常利用は HTTP のため影響しない）

### フェーズ 2：nginx の設定（Windows）

**役割**
- **80 番**：通常の画面・API を、そのまま `127.0.0.1:3001` の Node へ転送する（HTTP のまま。HTTPS への転送は**しない**）
- **443 番**：Google OAuth のコールバック（`/api/admin/google/callback`）だけを Node へ転送する。それ以外のパスは HTTP（80 番）へ 302 で戻す

`balance-sheet-web` と同居しているため、次の点に注意する。

- 80 番は名前ベースの仮想ホスト。`dev-incentive` の `server_name` に**ホスト名と IP の両方**を書く
- `default_server` にはしない（同居サイトなど、他のホスト名の挙動を変えないため）
- `balance-sheet-web` のブロックは変更しない

```nginx
# --- dev-incentive: HTTP(80) → 3001番（通常利用）---
server {
    listen       80;
    server_name  dev-incentive.nekonet.co.jp 192.168.99.179;

    # CSV アップロード（base64・上限 25MB）が入るように余裕を持たせる
    client_max_body_size 50M;

    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;

        proxy_set_header Connection "";
        proxy_set_header Host $host;

        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto http;
    }
}

# --- dev-incentive: HTTPS(443) は Google OAuth コールバック専用 ---
server {
    listen       443 ssl;
    server_name  dev-incentive.nekonet.co.jp;

    ssl_certificate      server.crt;
    ssl_certificate_key  server.key;

    ssl_protocols        TLSv1.2 TLSv1.3;
    ssl_ciphers          HIGH:!aNULL:!MD5;

    # HSTS は有効にしない（有効にすると同じホスト名の HTTP(80) が HTTPS へ強制され、通常利用が壊れる）

    # Google OAuth コールバックのみ Node.js へ転送
    location = /api/admin/google/callback {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;

        proxy_set_header Connection "";
        proxy_set_header Host $host;

        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
    }

    # それ以外は HTTP(80) へ戻す（連携後の /?mode=admin#import など。URL の # 以降はブラウザが保持する）
    location / {
        return 302 http://$host$request_uri;
    }
}
```

> 検証済みの全体設定（`balance-sheet-web` を含む）は、ローカルの `docs/検証/nginx_http80.conf` にある。`docs/検証/` は `.gitignore` の対象でリポジトリには含まれないため、本書の上記ブロックを正とする。

**nginx の運用**
- 設定変更前に `nginx -t` で文法を確認し、`nginx -s reload` で反映する
- nginx 本体のサービス化は D-1（NSSM / WinSW）で行う
- ログ（`access.log` / `error.log`）の保存先と保持期間を決める
- 80 番を IIS など他のプロセスが使っていないことを事前に確認する（`Get-NetTCPConnection -State Listen -LocalPort 80,443`）

> **HSTS は有効にしない**。ブラウザが同じホスト名の HTTP を HTTPS に強制するようになり、80 番での通常利用が壊れる。過去に HSTS を有効にした履歴がある場合は、ブラウザの HSTS 設定が残っていないか確認する。

### フェーズ 3：アプリの設定変更（コード変更なし）

本番の `.env` を次のように変更する。

```env
# Google OAuth（コールバックは HTTPS の本番ドメイン）
GOOGLE_REDIRECT_URI=https://dev-incentive.nekonet.co.jp/api/admin/google/callback

# 管理者キー：次回メンテナンス時に変更（現時点では変更しない）
ADMIN_KEY=<現行の値のまま>

PORT=3001
```

`HOST` と `TRUST_PROXY` は、3001 番の直接接続を残すかどうか（D-4）で決める。

| 案 | `HOST` | `TRUST_PROXY` | 特徴 |
|---|---|---|---|
| **A：併用（検証時の構成）** | `0.0.0.0` | **未設定** | 既存の `http://<IP>:3001/` の接続を止めずに運用できる。移行期間に向く。下記の制約がある |
| **B：nginx に一本化** | `127.0.0.1` | `1` | `http://<IP>/`（80 番）だけで受ける。ログイン失敗の制限が利用者ごとに効く。3001 番の許可ルールは削除する |

**案 A の制約（`TRUST_PROXY` 未設定）**
- nginx 経由（80 番）のリクエストは、Node から見ると送信元がすべて `127.0.0.1` になる
- そのため、ログイン失敗の制限（15 分間に 10 回、`src/expressApp.js`）が、**80 番経由の全員で 1 つに共有される**。誰かが管理者キーを 10 回間違えると、80 番経由の全員が一時的にログインできなくなる
- 3001 番の直接接続は、送信元 IP ごとに数えられるので影響を受けない
- `X-Forwarded-For` を信頼しないので、IP を偽装して制限を回避されることはない

**注意事項**
- `TRUST_PROXY=1` は**必ず nginx を経由する構成（案 B）でのみ**設定する。3001 番の直接接続が残る構成で設定すると、`X-Forwarded-For` を偽装されてログイン制限を回避されうる
- 案 B の `HOST` は `localhost` ではなく **`127.0.0.1`** を指定する。Windows では `localhost` が `::1`（IPv6）に解決されると nginx の転送先と一致しなくなるため
- `GOOGLE_REDIRECT_URI` は Node の起動時に読み込まれる。変更したら Node を再起動する
- `.env` は `dotenv` が**起動時のカレントディレクトリ**から読み込む。pm2 では `cwd` を必ずプロジェクトフォルダに指定する（フェーズ 3-1 参照）

#### 3-1. pm2 でのサービス化

1. プロジェクトフォルダで pm2 の設定を用意する（例：`ecosystem.config.js`。**コミットはしない**）
   ```js
   module.exports = {
     apps: [{
       name: 'incentive-viewer',
       script: 'server.js',
       cwd: 'C:/path/to/incentive-viewer',   // .env の読み込み元
       env: { NODE_ENV: 'production' }
     }]
   };
   ```
2. `pm2 start ecosystem.config.js` で起動し、`pm2 save` で現在の一覧を保存する
3. pm2 を Windows サービスとして登録する（D-2 のツール。サーバー再起動後に自動起動すること）
4. `pm2 logs incentive-viewer` で `サーバー起動` のログと、ログインや Google 連携の警告がないことを確認する

> 既存の起動方法（`npm start` 等）が稼働中の場合は、二重起動を防ぐため**旧プロセスを止めてから** pm2 で起動する（ポート 3001 の競合に注意）。

### フェーズ 4：Google Cloud Console の設定

1. OAuth 2.0 クライアント ID の「承認済みのリダイレクト URI」に次を追加
   - `https://dev-incentive.nekonet.co.jp/api/admin/google/callback`（`.env` の `GOOGLE_REDIRECT_URI` と**完全一致**させる）
2. 既存の `http://localhost:3001/api/admin/google/callback` は**開発用として残す**
3. 「承認済みの JavaScript 生成元」が必要な場合は `https://dev-incentive.nekonet.co.jp` を追加
4. 反映まで数分かかることがあるため、反映後に連携を試す

> Google は証明書を検証しない。リダイレクトは**管理者のブラウザ**が行うため、証明書の警告が出るのはそのブラウザだけである（自己署名証明書なら「続行」で通過できる）。Google がサーバーのコールバックを直接呼ぶ構成ではない。

### フェーズ 5：Windows ファイアウォールと DNS

1. 本番サーバーで受信規則を追加する：**TCP 80 / 443 を許可**
   ```powershell
   New-NetFirewallRule -DisplayName "nginx HTTP 80"   -Direction Inbound -Protocol TCP -LocalPort 80  -Action Allow -Profile Any
   New-NetFirewallRule -DisplayName "nginx HTTPS 443" -Direction Inbound -Protocol TCP -LocalPort 443 -Action Allow -Profile Any
   ```
2. TCP 3001：案 A（併用）なら許可を残す。案 B（nginx に一本化）なら許可ルールを削除する
3. 社内 DNS の `dev-incentive.nekonet.co.jp` が本番サーバーの IP を指すことを確認する
4. 別セグメントの端末からつながらない場合は、途中のネットワーク機器（ルーター・L3 スイッチ等）が遮断している可能性がある。情シスに TCP 80 / 443 の許可を依頼する

### フェーズ 6：切り替え（本番作業）

1. 利用者に告知し、作業時間帯（利用が少ない時間）を決める
2. nginx を起動（80 / 443 で待ち受け）。**案 A なら、既存の 3001 番の接続は止まらない**
3. `.env` を変更し、pm2 で再起動（`pm2 restart incentive-viewer --update-env`）。`GOOGLE_REDIRECT_URI` が起動済みの値と同じなら再起動は不要
4. 6 章の検証を実施
5. 問題がなければ利用者に案内（通常利用は `http://dev-incentive.nekonet.co.jp/` または `http://192.168.99.179/`。**管理者はドメイン名の URL**で開くよう案内する）

### フェーズ 7（別作業）：ADMIN_KEY の変更（次回メンテナンス時）

今回の HTTPS 切り替えでは**変更しない**。次回メンテナンスの作業項目として記録する。

1. 新しいキーを生成（推測されにくい 32 文字以上のランダム値）
2. 本番 `.env` を更新し、pm2 で再起動
3. 管理者は新しいキーでログインし直す（旧キーは無効になる）
4. 旧キーを使っていた共有先・メモを更新する

---

## 6. 検証計画

### 6-1. 通信・nginx（サーバー上と他端末から）

| # | 確認内容 | 方法 | 期待結果 |
|---|---|---|---|
| V-1 | 80 番で通常画面が返る | サーバー上で `curl.exe -i http://127.0.0.1/api/hello`。他端末のブラウザで `http://192.168.99.179/` | `200`。**HTTPS へ転送されない**。画面が表示される |
| V-2 | 443 番のコールバックが Node に届く | `curl.exe -ik --resolve dev-incentive.nekonet.co.jp:443:127.0.0.1 https://dev-incentive.nekonet.co.jp/api/admin/google/callback` | `400` と「code パラメータが必要です」（`code` なしで呼んだため。Node まで届いている証拠） |
| V-3 | 443 番のコールバック以外は HTTP へ戻る | `curl.exe -ik --resolve dev-incentive.nekonet.co.jp:443:127.0.0.1 https://dev-incentive.nekonet.co.jp/api/hello` | `302`、`Location: http://dev-incentive.nekonet.co.jp/api/hello` |
| V-4 | 同居サイトに影響がない | `balance-sheet-web.nekonet.co.jp` に HTTP / HTTPS でアクセス | これまでどおり（80 番は HTTPS へ 301、443 番は 3000 番のアプリ） |
| V-5 | HSTS が出ていない | `curl.exe -ik https://dev-incentive.nekonet.co.jp/...` | `Strict-Transport-Security` ヘッダーがない |
| V-6 | 証明書警告の想定 | 管理者の PC で連携を実行 | 自己署名証明書なら警告が出る（想定どおり。「続行」で進める） |

> PowerShell では `curl` が別のコマンドの別名のため、`curl.exe` と書く。`-k` は証明書の検証を省略する指定。

### 6-2. アプリ機能（`http://dev-incentive.nekonet.co.jp/` 上で確認）

| # | 確認内容 | 観点 |
|---|---|---|
| A-1 | 一般ユーザー画面のランキング表示 | **public** データ（`data/public/`）が表示される |
| A-2 | 過去期のアーカイブ表示 | **archives** データ（`data/archives/`）が表示される（`?period=` の確認を含む）。管理画面の保存済みアーカイブ一覧の接続 URL が、アクセスしたアドレス（`http://dev-incentive.nekonet.co.jp/?period=...`）で表示される |
| A-3 | 管理者ログイン（現行 ADMIN_KEY） | 成功する |
| A-4 | 管理画面の表示と編集 | **draft** データ（`data/draft/`）が読み込まれ、保存できる |
| A-5 | ログイン試行制限 | 10 回失敗で 429。案 A（`TRUST_PROXY` 未設定）では 80 番経由の全員で共有される（6-4 の制約）。案 B（`TRUST_PROXY=1`）では別の端末（別 IP）は制限されない |
| A-6 | CSV アップロード | 数 MB のファイルでアップロードが成功する（nginx のサイズ上限 50M の確認） |
| A-7 | Google 連携（6-3 の手順で確認） | 管理画面から連携を実行し、コールバック後に連携状態が「連携済み」になる（`redirect_uri_mismatch` が出ない） |
| A-8 | 公開操作 | 管理画面の「本番公開」を**実施する場合のみ**、公開前後で public / archives の表示を確認（CLAUDE.md の必須ルール） |
| A-9 | pm2・nginx の自動起動 | サーバー再起動後、nginx と pm2 のアプリが自動で起動する |

> 本計画ではデータの変更は行わない。A-8 を実施する場合は、事前に `unified_store.json` のバックアップを取る。

### 6-3. Google 連携の確認手順（データを変更しない）

連携ボタンの操作だけでは確認として不十分である。**トークン交換に失敗しても、コールバックは同じ `/?mode=admin#import` へリダイレクトする**ため、管理画面に戻ってきただけでは成功の証拠にならない。

管理者の PC で**ドメイン名の URL**（`http://dev-incentive.nekonet.co.jp/?mode=admin`）を開いて行う。

| # | 確認内容 | 成功の目安 |
|---|---|---|
| G-1 | Google ログイン後、`https://dev-incentive.../callback` を経由して HTTP の管理画面に戻る | アドレスバーが `http://dev-incentive.nekonet.co.jp/...` になり、`#import` タブが開く |
| G-2 | 画面の連携状態が「連携済み」になる | 未連携の表示から変わる |
| G-3 | `GET /api/admin/google/status` が `connected: true` を返す | 管理画面の F12 コンソールで `adminFetch('/api/admin/google/status').then(r => r.json()).then(console.log)`。この API は Google へトークン更新を問い合わせるため、**トークン交換の成功と、サーバーから Google への外向き通信（`HTTPS_PROXY` 経由）の両方**の確認になる |
| G-4 | サーバーログに `[Google Auth] コールバック失敗` が出ていない | エラーログがない |
| G-5 | （任意）シートの読み取りを確認する | 下記の読み取り専用コマンド |

G-5 は、シートの取込（社員マスタと下書きランキングを更新する）を実行せずに、シート読み取りの権限と通信（`sheets.googleapis.com`）だけを確認する方法である。サーバーのアプリのフォルダで実行する。

```powershell
node -e "require('./src/data/googleSheetsLoader').fetchSpreadsheetRows('<スプレッドシートID>','<シート名>').then(r=>console.log('行数:',r.length,'列数:',(r[0]||[]).length)).catch(e=>console.error(e.message))"
```

- 行数と列数だけを出力する（中身は出さない）。業務データは更新されない（更新されるのはアクセストークンのファイルのみ）
- 結果：行数・列数が出れば成功。`ETIMEDOUT` ならプロキシが `sheets.googleapis.com` を通していない。`403` / `PERMISSION_DENIED` なら連携したアカウントにシートの閲覧権限がない

**途中で止まるときの見分け方**

| 症状 | 原因の見当 |
|---|---|
| Google から戻るとき、証明書の警告が出る | 自己署名証明書のため。「詳細設定 → 続行」で進める |
| Google 側で `redirect_uri_mismatch` | Google Cloud Console の登録と、`.env` の `GOOGLE_REDIRECT_URI` が一致していない |
| コールバックで接続できない | 443 番のファイアウォール、DNS、nginx の起動状態 |
| 戻ってきたが未連携のまま | サーバーログの `[Google Auth] コールバック失敗`（トークン交換の失敗。プロキシ設定を確認） |
| 連携後に管理者キーの入力画面が出る | 異常ではない。ホスト名と IP ではブラウザの保存領域が別のため。ホスト名の URL で開く |

### 6-4. 運用上の制約（`TRUST_PROXY` 未設定の案 A）

- nginx 経由（80 番）のログイン失敗は、送信元が `127.0.0.1` に見えるため全員で共有される。**80 番経由で管理者キーを 10 回（15 分間）間違えると、80 番経由の全員が一時的にログインできなくなる**。検証中は、80 番経由でログインを失敗させない
- 3001 番の直接接続は、送信元 IP ごとに数えられるので影響を受けない

### 6-5. ログ

- アプリのログが JST で出力されていること（CLAUDE.md のルール）
- 管理者キーの誤入力時に、キーの値そのものがログに出ていないこと

---

## 7. ロールバック計画

| 段階 | 戻し方 |
|---|---|
| nginx の問題 | nginx を停止し、80/443 のファイアウォールルールを削除する。**案 A では 3001 番の直接接続が最初から残っているため、通常利用は止まらない**。案 B に移行済みの場合は、`.env` の `HOST` を `0.0.0.0`、`TRUST_PROXY` を削除して Node を再起動し、3001 番の許可ルールを戻す |
| Google 連携の問題 | `GOOGLE_REDIRECT_URI` を旧値（`http://localhost:3001/...`）に戻し、Node を再起動する。サーバー上のブラウザ（`localhost`）なら、HTTPS なしで連携できる。Google Cloud Console の登録は残しても害はない |
| 証明書の問題 | 旧証明書に戻す（フェーズ 1 で旧ファイルを退避しておく）。**影響は Google 連携のみ**で、通常利用には影響しない |
| HSTS の問題 | HSTS は有効にしない方針。過去に有効にした履歴がある場合は、ブラウザの HSTS 設定を削除する（`chrome://net-internals/#hsts`） |
| データの問題 | 本番 `data/` のバックアップから復元（フェーズ 0-3） |

**切り戻しの判断基準**：V-1〜V-3、A-1〜A-4 のいずれかが失敗し、30 分以内に原因が特定できない場合。

---

## 8. 運用・保守

1. **証明書の更新**：コールバック用の証明書の有効期限を管理台帳に記録し、期限 30 日前にリマインドする。更新後は nginx を reload する。期限切れで影響を受けるのは Google 連携のみ
2. **CA 証明書の配布**：社内 CA 発行の証明書に差し替える場合のみ、管理者の PC に配布する
3. **TRUST_PROXY の管理**：案 A（3001 番の直接接続を併用）の間は設定しない。nginx に一本化（案 B）したら設定する。nginx を経由しない構成に戻したら必ず削除する
4. **ADMIN_KEY の変更**：次回メンテナンスで実施（フェーズ 7）。HTTP 運用のため、管理者キーは平文で流れる。**社内ネットワーク限定で運用する**。以後は年 1 回などの定期変更を検討する
5. **サーバーの IP 変更時**：nginx の 80 番の `server_name` の IP を更新する
6. **ドキュメント更新**（CLAUDE.md の「UI 変更時は設計書反映」に準ずる）
   - `docs/DEPLOY.md`：7 章を本方式に合わせる
   - `docs/ARCHITECTURE.md`「通信の暗号化」：本方式の構成と制約を記載
   - `.env.example`：`GOOGLE_REDIRECT_URI`・`HOST`・`TRUST_PROXY` の本番例を本方式に合わせる

---

## 9. リスクと対策

| リスク | 影響 | 対策 |
|---|---|---|
| 管理者キーが HTTP で平文送信される | 同一ネットワーク上で盗聴されると、管理画面を乗っ取られる | **社内ネットワーク限定で運用する**。外部（インターネット）へ公開しない。ADMIN_KEY の定期変更。将来、通常利用も HTTPS 化する場合は、nginx の 80 番を 301 転送に戻す |
| 管理者がホスト名と IP を使い分ける | 管理者キーの再入力が必要になる | 管理者はドメイン名の URL で開くよう案内する |
| `TRUST_PROXY` 未設定（案 A）で、80 番経由のログイン失敗が共有される | 1 人の失敗で、80 番経由の全員が一時的にログインできない | 3001 番の直接接続を併用する間の制約として周知。解消するなら案 B へ移行 |
| `TRUST_PROXY` の誤設定 | ログイン制限の回避 | 3001 番の直接接続が残る構成では設定しない |
| HSTS の誤有効化 | 同じホスト名の HTTP(80) が HTTPS へ強制され、通常利用が壊れる | nginx で HSTS ヘッダーを付けない。V-5 で確認 |
| 自己署名証明書の警告 | 連携時に管理者が警告に戸惑う | 管理者へ「続行」で進める旨を案内。必要なら社内 CA の証明書へ差し替え |
| `localhost` が IPv6 に解決（案 B） | nginx からの転送が失敗（502） | `HOST=127.0.0.1` と `proxy_pass http://127.0.0.1:3001` で統一 |
| 80 番を他のプロセスが使用 | nginx が起動できない | 事前に `Get-NetTCPConnection -LocalPort 80` で確認 |
| 同居サイトへの影響 | `balance-sheet-web` が表示できなくなる | `default_server` にしない。同居サイトのブロックは変更しない。V-4 で確認 |
| CSV アップロードが nginx で 413 | 管理者がデータを更新できない | `client_max_body_size 50M`。A-6 で確認 |
| Google 連携の `redirect_uri_mismatch` | 連携ができない | フェーズ 4 を先に済ませる。URI は完全一致で登録 |
| pm2 が再起動後に起動しない | 停止したままになる | pm2 の Windows サービス化と A-9 の確認 |
| pm2 の `cwd` 誤り | `.env` が読めず `ADMIN_KEY` 未設定で起動失敗 | `cwd` を明示し、起動ログで確認 |
| nginx の Windows サービスが停止 | Google 連携ができなくなる（案 B では全面停止） | NSSM/WinSW で自動再起動を設定。死活監視を検討 |
| 証明書期限切れ | Google 連携のみ使えなくなる | 台帳・リマインド（8-1） |
| 旧 ADMIN_KEY の漏えい（HTTP 時代の送信分） | 管理画面の不正操作 | 次回メンテナンスで変更（フェーズ 7）までの間、管理者の操作履歴を確認する |

---

## 10. スケジュール（目安）

| フェーズ | 内容 | 作業量の目安 |
|---|---|---|
| 0 | 事前確認・決定（D-1〜D-4）・バックアップ | 半日 |
| 1 | コールバック用の証明書の準備（自己署名のままなら不要。社内 CA 発行にする場合は依頼） | 自己署名なら即日。CA 発行なら CA 担当者の対応時間に依存 |
| 2〜5 | nginx 設定・.env・pm2 サービス化・Google 設定・FW | 半日〜1 日 |
| 6 | 切り替え・検証 | 1〜2 時間（利用者告知を含め、計画的に実施） |
| 7 | ADMIN_KEY 変更（次回メンテナンス） | 別途 |

---

## 11. 未確認事項

1. nginx・pm2 のサービス化ツール（D-1 / D-2）の採用
2. コールバック用の証明書を、自己署名のまま使うか、社内 CA 発行に差し替えるか（D-3）
3. 3001 番の直接接続を併用し続けるか、nginx に一本化するか（D-4。案 A / 案 B）
4. 本番の現在の起動方法（既存の `npm start` / 既存のサービス登録の有無）

> 動作確認（2026-11-18）：nginx の 80 番での通常表示、443 番のコールバック経由での Google 連携まで確認済み。
