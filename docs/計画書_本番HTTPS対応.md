# 計画書：本番環境の HTTPS 対応

- **対象ドメイン**：`https://dev-incentive.nekonet.co.jp`（本番）
- **方針**：本番のみ HTTPS 化。開発環境（`http://localhost:3001`）は HTTP のまま変更しない
- **作成日**：2026-10-26（改訂：決定事項の反映）
- **ステータス**：計画のみ。**修正作業は未実施**

---

## 1. 背景・目的

| 現状 | リスク |
|---|---|
| 本番も HTTP で配信している | 通信が平文。管理者キー（`x-admin-token` ヘッダー）・ログイン入力・社員の評価データが経路上で読める・改ざんされうる |
| 管理者キーは HTTP ヘッダーで送信される | 盗聴されると管理画面を乗っ取られる |
| Google OAuth のリダイレクト URI は `http://localhost:3001/...` | 本番ドメインでの Google 連携が成立しない（`redirect_uri_mismatch`） |

**ゴール**：本番への通信をすべて HTTPS 化し、HTTP アクセスは HTTPS へ自動転送する。Google 連携を本番ドメインで動かす。

---

## 2. 確定済みの前提

| 項目 | 内容 |
|---|---|
| 本番サーバー | 社内サーバー、**Windows Server 2022** |
| 起動方法 | **pm2 でサービス登録**して起動（Node を直接 `npm start` しない） |
| コンテナ | **Docker は未使用**（`docker_backups/` の構成は本番では使わない） |
| リバースプロキシ | **nginx**（Windows 版） |
| 証明書 | **プライベート証明書**（社内 CA 発行。開始時点） |
| DNS | **社内 DNS サーバーで管理。`dev-incentive.nekonet.co.jp` は登録済み** |
| ADMIN_KEY | **次回メンテナンス時に変更**。それまでは現行キーを使用 |

---

## 3. コード調査結果（変更なし・前回確認済み）

| 確認項目 | 結果 | 本計画での扱い |
|---|---|---|
| 待ち受け | `server.js` が `HOST`（既定 `0.0.0.0`）・`PORT`（既定 `3001`）で HTTP listen | 本番は `HOST=127.0.0.1` で待ち受け、外部から直接つながらないようにする |
| プロキシ対応 | `src/expressApp.js` に `TRUST_PROXY`（段数指定）あり | 本番で `TRUST_PROXY=1` を設定 |
| URL 直書き（`http://`） | `public/` `src/` `routes/` に無し | 変更不要 |
| `req.protocol` / `req.secure` 依存 | 無し | 変更不要 |
| Cookie / セッション | 未使用（管理者認証はヘッダーのキー照合） | Secure 属性の対応は不要 |
| Google OAuth | `GOOGLE_REDIRECT_URI`（`src/data/googleSheetsLoader.js`） | 本番 `.env` を変更し、Google Cloud Console にも登録 |
| リクエストサイズ | `express.json({ limit: '25mb' })`（CSV を base64 で送信） | **nginx の `client_max_body_size` を 30m 以上に** |
| ドキュメント | `docs/DEPLOY.md` に `?mode=admin&key=...` の具体的なキーの URL 例が残っている | API（`/api/admin/*`）はクエリのキーを受け付けない。管理画面は `?mode=admin&key=...` で入る（ARCHITECTURE.md の S-3）ため、具体例はプレースホルダーに置き換えた（ドキュメント修正のみ・メンテ作業前でも可） |
| アーカイブの接続 URL | 管理画面の保存済みアーカイブ一覧の接続 URL は `window.location.origin` で表示時に組み立てる（保存しない） | 本番は `https://dev-incentive.nekonet.co.jp` で管理画面を開けばドメイン名で表示される。`localhost` で開くと `localhost` のまま（案内時は本番ドメインで開いてもらう） |

---

## 4. 残る決定事項

| # | 項目 | 方針 |
|---|---|---|
| D-1 | nginx を Windows サービス化する方法 | nginx for Windows は単体ではサービスにならない。**NSSM または WinSW** でラップするのが一般的。どちらを使うか決める |
| D-2 | pm2 のサービス化方法 | `pm2-installer` 等の Windows 向けツールを想定。採用するツールと版を決める |
| D-3 | 社内 CA の運用 | 証明書の発行元（社内 CA）の**ルート証明書を利用者端末に配布**する方法を決める（後述 4-1） |
| D-4 | スマートフォンからのアクセス | プライベート証明書は端末側に CA を入れないと警告が出る。利用端末の範囲を確認する |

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

### フェーズ 1：証明書の準備（社内 CA）

1. 社内 CA に、次の情報で**サーバー証明書**を発行依頼する
   - Subject CN：`dev-incentive.nekonet.co.jp`
   - SAN（Subject Alternative Name）：`DNS:dev-incentive.nekonet.co.jp`
   - 鍵長：2048bit 以上、形式：PEM（秘密鍵と証明書チェーン）
2. 取得した証明書を nginx 用に配置する
   - 例：`C:\nginx\conf\ssl\fullchain.pem`（サーバー証明書＋中間 CA）
   - 例：`C:\nginx\conf\ssl\privkey.pem`（秘密鍵。アクセス権を管理者とサービスアカウントのみに制限）
3. 有効期限を記録し、更新担当者と期限アラートを決める（期限切れは全面停止につながる）
4. **ルート CA 証明書を利用者端末へ配布する**（D-3）
   - Windows 端末：グループポリシーで「信頼されたルート証明機関」へ配布するのが確実
   - スマートフォン：CA 証明書のインストールが必要（D-4）

### フェーズ 2：nginx の設定（Windows）

**役割**：443 番で TLS を終端し、`127.0.0.1:3001` の Node に転送する。80 番は HTTPS へ 301 転送する。

```nginx
server {
    listen 80;
    server_name dev-incentive.nekonet.co.jp;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    server_name dev-incentive.nekonet.co.jp;

    ssl_certificate     C:/nginx/conf/ssl/fullchain.pem;
    ssl_certificate_key C:/nginx/conf/ssl/privkey.pem;
    ssl_protocols       TLSv1.2 TLSv1.3;

    # CSV アップロード（base64・上限 25MB）が入るように余裕を持たせる
    client_max_body_size 30m;

    # HSTS は HTTPS 動作確認後に有効化する（最初は下記をコメントアウトしておく）
    # add_header Strict-Transport-Security "max-age=300" always;

    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
    }
}
```

**nginx の運用**
- 設定変更前に `nginx -t` で文法を確認し、`nginx -s reload` で反映する
- nginx 本体のサービス化は D-1（NSSM / WinSW）で行う
- ログ（`access.log` / `error.log`）の保存先と保持期間を決める

> HSTS は HTTPS が完全に動いたことを確認してから有効化する。最初は短い `max-age`（例：`300`）で試し、問題がなければ延ばす。プライベート証明書の場合も、CA が端末に配布されていない端末では接続できなくなるため注意する。

### フェーズ 3：アプリの設定変更（コード変更なし）

本番の `.env` を次のように変更する。

```env
# Google OAuth（本番ドメインに変更）
GOOGLE_REDIRECT_URI=https://dev-incentive.nekonet.co.jp/api/admin/google/callback

# 管理者キー：次回メンテナンス時に変更（現時点では変更しない）
ADMIN_KEY=<現行の値のまま>

# nginx 経由のみ受け付ける（外部から直接つながらない）
HOST=127.0.0.1
PORT=3001

# nginx 1 段の背後で動かす（req.ip を X-Forwarded-For から取得）
TRUST_PROXY=1
```

**注意事項**
- `HOST` は `localhost` ではなく **`127.0.0.1`** を指定する。Windows では `localhost` が `::1`（IPv6）に解決されると nginx の転送先と一致しなくなるため
- `TRUST_PROXY=1` は**必ず nginx を経由する構成でのみ**設定する。直接つながる構成で設定すると、`X-Forwarded-For` を偽装されてログイン制限を回避されうる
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
   - `https://dev-incentive.nekonet.co.jp/api/admin/google/callback`
2. 既存の `http://localhost:3001/api/admin/google/callback` は**開発用として残す**
3. 「承認済みの JavaScript 生成元」が必要な場合は `https://dev-incentive.nekonet.co.jp` を追加
4. 反映まで数分かかることがあるため、反映後に連携を試す

> 社内 CA の証明書は Google 側の検証には影響しない（Google はブラウザ経由で本番 URL にリダイレクトする）。ただし、Google が本番サーバーのコールバックを直接呼ぶ構成ではないことを前提としている。

### フェーズ 5：Windows ファイアウォールと DNS

1. 本番サーバーで受信規則を追加する：**TCP 80 / 443 を許可**
2. TCP 3001 は**外部に開けない**（既定では閉じたままにする）
3. 社内 DNS の `dev-incentive.nekonet.co.jp` が本番サーバーの IP を指すことを確認する

### フェーズ 6：切り替え（本番作業）

1. 利用者に告知し、作業時間帯（利用が少ない時間）を決める
2. nginx を起動（80 / 443 で待ち受け）
3. `.env` を変更し、pm2 で再起動（`pm2 restart incentive-viewer`）
4. フェーズ 7 の確認を実施
5. 問題がなければ利用者に案内（URL を `https://dev-incentive.nekonet.co.jp` に変更）

### フェーズ 7（別作業）：ADMIN_KEY の変更（次回メンテナンス時）

今回の HTTPS 切り替えでは**変更しない**。次回メンテナンスの作業項目として記録する。

1. 新しいキーを生成（推測されにくい 32 文字以上のランダム値）
2. 本番 `.env` を更新し、pm2 で再起動
3. 管理者は新しいキーでログインし直す（旧キーは無効になる）
4. 旧キーを使っていた共有先・メモを更新する

---

## 6. 検証計画

### 6-1. 通信・証明書

| # | 確認内容 | 方法 | 期待結果 |
|---|---|---|---|
| V-1 | HTTP→HTTPS 転送 | `curl -I http://dev-incentive.nekonet.co.jp/` | `301` / `Location: https://...` |
| V-2 | HTTPS 応答 | `curl -I https://dev-incentive.nekonet.co.jp/` | `200`（CA を信頼した端末で警告なし） |
| V-3 | 証明書の内容 | `openssl s_client -connect dev-incentive.nekonet.co.jp:443 -servername dev-incentive.nekonet.co.jp` | SAN に本ホスト名、チェーンが社内 CA まで正しい |
| V-4 | 直接アクセスの遮断 | 社内の別端末から `http://<サーバーIP>:3001` にアクセス | 接続できない（`HOST=127.0.0.1` の確認） |
| V-5 | HSTS ヘッダー | `curl -I https://...` | HSTS 有効化後のみ `Strict-Transport-Security` がある |
| V-6 | CA 未配布端末の挙動 | CA を入れていない端末で開く | 証明書警告が出る（想定どおり。配布対象外の確認） |

### 6-2. アプリ機能（本番ドメイン上で確認）

| # | 確認内容 | 観点 |
|---|---|---|
| A-1 | 一般ユーザー画面のランキング表示 | **public** データ（`data/public/`）が表示される |
| A-2 | 過去期のアーカイブ表示 | **archives** データ（`data/archives/`）が表示される（`?period=` の確認を含む）。管理画面の保存済みアーカイブ一覧の接続 URL が `https://dev-incentive.nekonet.co.jp/?period=...` で表示される（`localhost` のままでないこと） |
| A-3 | 管理者ログイン（現行 ADMIN_KEY） | 成功する |
| A-4 | 管理画面の表示と編集 | **draft** データ（`data/draft/`）が読み込まれ、保存できる |
| A-5 | ログイン試行制限 | 10 回失敗で 429。**別の端末（別 IP）からは制限されない**（`TRUST_PROXY` の確認） |
| A-6 | CSV アップロード | 数 MB のファイルでアップロードが成功する（nginx のサイズ上限の確認） |
| A-7 | Google 連携 | 認可画面に遷移し、コールバック後に連携状態が「有効」になる（`redirect_uri_mismatch` が出ない） |
| A-8 | 公開操作 | 管理画面の「本番公開」を**実施する場合のみ**、公開前後で public / archives の表示を確認（CLAUDE.md の必須ルール） |
| A-9 | ブラウザの混在コンテンツ | DevTools の Console に `Mixed Content` 警告が出ない |
| A-10 | pm2 の自動起動 | サーバー再起動後、nginx と pm2 のアプリが自動で起動する |

> 本計画ではデータの変更は行わない。A-8 を実施する場合は、事前に `unified_store.json` のバックアップを取る。

### 6-3. ログ

- アプリのログが JST で出力されていること（CLAUDE.md のルール）
- 管理者キーの誤入力時に、キーの値そのものがログに出ていないこと

---

## 7. ロールバック計画

| 段階 | 戻し方 |
|---|---|
| nginx の問題 | nginx を停止し、`.env` の `HOST` を `0.0.0.0`、`TRUST_PROXY` を削除して pm2 を再起動。HTTP 直接運用に戻す（ポート 3001 の開放も必要） |
| Google 連携の問題 | `GOOGLE_REDIRECT_URI` を旧値（`http://...`）に戻す。Google Cloud Console の登録は残しても害はない |
| 証明書の問題 | 旧証明書に戻す（フェーズ 1 で旧ファイルを退避しておく） |
| HSTS の問題 | HSTS を有効化していた場合、ブラウザに残るため**`max-age` の期限切れまで HTTP に戻せない**。だから最初は短い値にする |
| データの問題 | 本番 `data/` のバックアップから復元（フェーズ 0-3） |

**切り戻しの判断基準**：V-1〜V-3、A-1〜A-4 のいずれかが失敗し、30 分以内に原因が特定できない場合。

---

## 8. 運用・保守

1. **証明書の更新**：社内 CA の有効期限を管理台帳に記録し、期限 30 日前にリマインドする。更新後は nginx を reload する
2. **CA 証明書の配布状況**：新規端末への配布手順を情シス側の手順書に追加する
3. **TRUST_PROXY の管理**：nginx を経由しない構成に変えた場合は必ず `TRUST_PROXY` を削除する
4. **ADMIN_KEY の変更**：次回メンテナンスで実施（フェーズ 7）。以後は年 1 回などの定期変更を検討する
5. **ドキュメント更新**（CLAUDE.md の「UI 変更時は設計書反映」に準ずる）
   - `docs/DEPLOY.md`：本番は `https://dev-incentive.nekonet.co.jp` で案内。`?key=` の URL 例を削除。Docker 前提の記述との整理
   - `docs/ARCHITECTURE.md`「セキュリティ・認証」：HTTPS 終端（nginx）・TRUST_PROXY・HSTS の方針を追記
   - `.env.example`：本番例の `GOOGLE_REDIRECT_URI` を HTTPS の例に合わせる（開発の値は残す）

---

## 9. リスクと対策

| リスク | 影響 | 対策 |
|---|---|---|
| CA 証明書が一部端末に未配布 | 証明書警告が出て利用者が混乱 | GPO で配布、未配布端末の一覧を作る。V-6 で確認 |
| `localhost` が IPv6 に解決 | nginx からの転送が失敗（502） | `HOST=127.0.0.1` と `proxy_pass http://127.0.0.1:3001` で統一 |
| `TRUST_PROXY` の誤設定 | ログイン制限の回避 | nginx 経由の構成でのみ設定。A-5 で確認 |
| CSV アップロードが nginx で 413 | 管理者がデータを更新できない | `client_max_body_size 30m`。A-6 で確認 |
| Google 連携の `redirect_uri_mismatch` | 連携ができない | フェーズ 4 を先に済ませる。URI は完全一致で登録 |
| pm2 が再起動後に起動しない | 停止したままになる | pm2 の Windows サービス化と A-10 の確認 |
| pm2 の `cwd` 誤り | `.env` が読めず `ADMIN_KEY` 未設定で起動失敗 | `cwd` を明示し、起動ログで確認 |
| nginx の Windows サービスが停止 | 全面停止 | NSSM/WinSW で自動再起動を設定。死活監視を検討 |
| 旧 ADMIN_KEY の漏えい（HTTP 時代の送信分） | 管理画面の不正操作 | 次回メンテナンスで変更（フェーズ 7）までの間、管理者の操作履歴を確認する |
| 証明書期限切れ | 全面停止 | 台帳・リマインド（8-1） |

---

## 10. スケジュール（目安）

| フェーズ | 内容 | 作業量の目安 |
|---|---|---|
| 0 | 事前確認・決定（D-1〜D-4）・バックアップ | 半日 |
| 1 | 社内 CA への証明書発行依頼・CA 配布の準備 | CA 担当者の対応時間に依存 |
| 2〜5 | nginx 設定・.env・pm2 サービス化・Google 設定・FW | 半日〜1 日 |
| 6 | 切り替え・検証 | 1〜2 時間（利用者告知を含め、計画的に実施） |
| 7 | ADMIN_KEY 変更（次回メンテナンス） | 別途 |

---

## 11. 未確認事項

1. nginx・pm2 のサービス化ツール（D-1 / D-2）の採用
2. 社内 CA の証明書発行の担当者と発行までの期間（D-3）
3. 利用端末の範囲とスマートフォンの利用有無（D-4）
4. 本番の現在の起動方法（既存の `npm start` / 既存のサービス登録の有無）
