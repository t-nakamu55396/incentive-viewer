# googleSheetsLoader.js テスト仕様書

- **対象ファイル**: `src/data/googleSheetsLoader.js`
- **テストコード**: `tests/unit/googleSheetsLoader.test.js`
- **役割**: Google の OAuth 2.0 認証（認可 URL の生成、認可コードのトークン交換・保存、トークンの自動更新）と、Google スプレッドシートからの社員データ取得（Sheets API v4）。
  - 認証フロー: `getAuthUrl`（認可 URL 生成）→ Google 画面で許可 → `handleCallback`（認可コードをトークンに交換して保存）
  - 認証状態: `getAuthStatus`（refresh できるかで連携の有効性を判定）、`logGoogleAuthStatusOnStartup`（起動時のログ出力）
  - データ取得: `fetchSpreadsheetRows`（シート全体を 2 次元配列で取得）。旧 `fetchSpreadsheetData` は v7.3.29 で削除
- **利用元**: `routes/api.js`（Google 関連の API）、`server.js`（起動時の状態確認）
- **テストの前提**: Google API（`googleapis`）はモックに置き換え、実際の通信は行いません。トークン保存先は一時ディレクトリ（`DATA_DIR`）を使い、実データには触れません。
- **総ケース数**: 33（うち廃止 9）

> 補足: 「トークン」は Google が発行する利用許可証です。`access_token` は API 呼び出し用の短期の鍵、`refresh_token` は期限切れ時に新しい `access_token` を取るための長期の鍵です。「認可コード（code）」は、Google の許可画面の後にリダイレクトで渡される一度だけ使える文字列です。「refresh」は `access_token` を取り直すことを指します。「スコープ」は許可する権限の範囲で、本システムは読み取り専用（`spreadsheets.readonly`）です。

## テストケース

### OAuth 設定

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-01** | `OAUTH_CONFIG` | 正常系 | 環境変数の値が OAuth 設定として保持されること | 環境変数 `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REDIRECT_URI` を設定（テスト用の値） | `clientId`・`clientSecret`・`redirectUri` が環境変数の値と一致 |

### 認可 URL の生成

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-02** | `getAuthUrl` | 正常系 | 読み取り専用スコープ・オフライン・同意画面の強制表示の設定で認可 URL を生成すること | 引数なし（Google クライアントのモックが URL を返す） | 生成時に `access_type: 'offline'`（refresh_token を得るため）、`scope: spreadsheets.readonly`、`prompt: 'consent'`（同意画面を毎回表示）を指定 |
| **UT-03** | `getAuthUrl` | 正常系 | 生成された認可 URL をそのまま返すこと | モックが `https://accounts.google.com/...` を返す | 同じ URL を返す |

### 認可コードの処理（コールバック）

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-04** | `handleCallback` | 正常系 | 認可コードをトークンに交換し、保存先ディレクトリを作成して保存すること | 認可コード `auth-code-1`。保存先ディレクトリなし。交換結果にトークンあり | `{ ok: true, message: 'Google アカウントと連携しました' }`。トークンファイルに `access_token`・`refresh_token`・`expiry_date`・`saved_at`（保存日時）を保存 |
| **UT-05** | `handleCallback` | 正常系 | 既存のトークンファイルを上書きして再連携できること | トークンファイルが既に存在（旧トークン）。新しいトークンの交換結果あり | `ok: true`。ファイルの内容が新しいトークンに置き換わる |
| **UT-06** | `handleCallback` | 異常系 | 交換に失敗した場合は失敗を返し、トークンファイルを作らないこと | 認可コード `bad-code`。交換が `invalid_grant` で失敗 | `{ ok: false, message: 'Google 認証に失敗しました: invalid_grant' }`。トークンファイルなし。エラーログ出力 |

### 認証クライアントの生成

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-07** | `getAuthenticatedClient` | 異常系 | トークンファイルがない場合は null を返し、警告を出すこと | トークンファイルなし（未連携） | `null`。`トークンファイルが見つかりません` の警告 |
| **UT-08** | `getAuthenticatedClient` | 正常系 | トークンファイルの内容を認証クライアントに設定し、自動更新の監視を登録すること | トークンファイルあり（`access_token`・`refresh_token`・`expiry_date`） | 認証クライアントを返す。`setCredentials` に保存内容を渡す。`tokens` イベントの監視を登録 |
| **UT-09** | `getAuthenticatedClient` | 異常系 | トークンファイルが壊れた JSON の場合は null を返し、エラーを出すこと | トークンファイルの中身が `{ broken`（JSON として不正） | `null`。`トークン読み込みエラー` のエラーログ |
| **UT-10** | `getAuthenticatedClient` | 正常系 | 自動更新で新しい `refresh_token` を受け取ったら、トークンファイルを更新すること | 旧トークンあり。`tokens` イベントで新しい `refresh_token`・`access_token`・`expiry_date` を受信 | トークンファイルの `refresh_token`・`access_token`・`expiry_date` が新しい値に更新 |
| **UT-11** | `getAuthenticatedClient` | エッジケース | `tokens` イベントに `refresh_token` が含まれない場合、既存の `refresh_token` を残すこと | 旧トークンあり（`refresh_token: rt-keep`）。`tokens` イベントは `access_token` と `expiry_date` のみ | `refresh_token` は `rt-keep` のまま。`access_token` と `expiry_date` は更新 |

### 連携状態の確認

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-12** | `getAuthStatus` | 異常系 | トークンファイルがない場合は未連携と返し、refresh を試みないこと | トークンファイルなし | `{ connected: false, message: 'Google アカウントと未連携です' }`。refresh は呼ばれない |
| **UT-13** | `getAuthStatus` | 正常系 | refresh が成功し `access_token` を得られた場合は連携済みと返すこと | トークンファイルあり。refresh の結果に `access_token` あり | `{ connected: true, message: 'Google アカウントと連携済みです' }`。refresh は 1 回呼ばれる |
| **UT-14** | `getAuthStatus` | エッジケース | refresh の結果に `access_token` がない場合は未連携扱いにすること | トークンファイルあり。refresh の結果が空（`access_token` なし） | `connected: false`。メッセージに `access_token を取得できませんでした` を含む |
| **UT-15** | `getAuthStatus` | 異常系 | `refresh_token` が失効して refresh に失敗した場合は未連携扱いにし、理由を含めること | トークンファイルあり。refresh が `invalid_grant` で失敗 | `{ connected: false, message: 'Google 連携を確認できませんでした（invalid_grant）' }` |
| **UT-16** | `getAuthStatus` | 異常系 | トークンファイルが存在するが読み込めない場合は未連携扱いにし、refresh を試みないこと | トークンファイルの中身が JSON として不正 | `{ connected: false, message: 'トークンを読み込めませんでした' }`。refresh は呼ばれない |

### 起動時の確認

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-17** | `logGoogleAuthStatusOnStartup` | 正常系 | 連携が有効な場合は情報ログを出し、警告は出さないこと | トークンファイルあり。refresh 成功 | 「連携は有効です」の情報ログ。警告なし |
| **UT-18** | `logGoogleAuthStatusOnStartup` | 異常系 | 未連携の場合は、管理画面からの再認可を促す警告を出すこと | トークンファイルなし | 「未連携です。管理画面の「Google ログイン」から再認可してください」の警告 |

### 【廃止・削除済み】fetchSpreadsheetData（v7.3.29 で削除）

以下 UT-19〜27 は `fetchSpreadsheetData` の仕様。関数と対応テストは削除済みのため廃止とし、ケースは記録として残す。

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-19**（廃止） | `fetchSpreadsheetData` | 異常系 | 連携されていない場合は、連携を促すエラーを投げ、Sheets API を呼ばないこと | トークンファイルなし。スプレッドシート ID `sheet-id-1` | `取得に失敗しました: Google アカウントが連携されていません` の例外。API 呼び出しなし |
| **UT-20**（廃止） | `fetchSpreadsheetData` | 正常系 | 既定のシート名「社員マスタ」・範囲 `A1:Z1000` で取得し、1 行目をキーにしたオブジェクト配列を返すこと | トークンファイルあり。値は 3 行（ヘッダー＋社員 2 名） | 範囲 `社員マスタ!A1:Z1000` で取得。`[{社員番号, 社員名, 部署CD}, ...]` の 2 件 |
| **UT-21**（廃止） | `fetchSpreadsheetData` | 正常系 | 指定したシート名を取得範囲に反映すること | トークンファイルあり。シート名 `テスト` を指定 | 範囲 `テスト!A1:Z1000` で取得 |
| **UT-22**（廃止） | `fetchSpreadsheetData` | 異常系 | 値が空（シートが空、またはシート名が存在しない）の場合は例外を投げること | トークンファイルあり。API の応答に `values` がない | `スプレッドシートが空です または シート名 "社員マスタ" が見つかりません` の例外 |
| **UT-23**（廃止） | `fetchSpreadsheetData` | エッジケース | ヘッダー行のみでデータ行がない場合は空配列を返すこと | トークンファイルあり。値はヘッダー行のみ | `[]`（例外にはしない） |
| **UT-24**（廃止） | `fetchSpreadsheetData` | エッジケース | 社員番号が空（空白のみを含む）の行は取り込まないこと | 社員番号が `E001`・空・空白のみの 3 行 | `E001` の 1 件のみ |
| **UT-25**（廃止） | `fetchSpreadsheetData` | エッジケース | ヘッダーの前後の空白を除去し、空のヘッダー列は無視すること | ヘッダーが `'  社員番号 '`（前後に空白）と `''`（空）と `社員名` | キーは `社員番号`・`社員名`。空ヘッダーの列は含まない |
| **UT-26**（廃止） | `fetchSpreadsheetData` | エッジケース | 行のセルが不足している場合は空文字で補うこと | ヘッダー 3 列に対し、データ行はセル 1 つ（社員番号のみ） | `{社員番号: 'E001', 社員名: '', 部署CD: ''}` |
| **UT-27**（廃止） | `fetchSpreadsheetData` | 異常系 | Sheets API がエラーを返した場合は、取得失敗の例外を投げること | トークンファイルあり。API が権限エラー（`The caller does not have permission`） | `スプレッドシートの取得に失敗しました: The caller does not have permission` の例外 |

### シート名の引用・シート全体の取得（v7.3.29 追加）

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-28** | `quoteSheetName` | 正常系 | シート名を引用符で囲み、引用符はエスケープすること | `抽出データ(ALL)`、`It's` | `'抽出データ(ALL)'`、`'It''s'` |
| **UT-29** | `fetchSpreadsheetRows` | 正常系 | シート名のみを範囲に指定し、値は表示形式（FORMATTED_VALUE）で取得すること | トークンあり。シート名 `抽出データ(ALL)` | 範囲 `'抽出データ(ALL)'`、`valueRenderOption: FORMATTED_VALUE`。2 次元配列をそのまま返す |
| **UT-30** | `fetchSpreadsheetRows` | エッジケース | 行数の上限を設けず、社員番号が空の行も除外せずそのまま返すこと | 値に空の社員番号の行を含む | 全行を返す |
| **UT-31** | `fetchSpreadsheetRows` | エッジケース | シートが空（値なし）の場合は空配列を返すこと | API の応答に `values` がない | `[]`（例外にはしない） |
| **UT-32** | `fetchSpreadsheetRows` | 異常系 | 未連携の場合は連携を促すエラーを投げること | トークンなし | `Google アカウントが連携されていません` を含む例外 |
| **UT-33** | `fetchSpreadsheetRows` | 異常系 | シート名が存在しない場合は、シート名を示す分かりやすいエラーを投げること | API が `Unable to parse range` を返す | `シート名 "存在しない" が見つかりません` を含む例外 |

### Google 連携の解除（v7.3.x 追加）

| ID | 対象 | 区分 | 確認内容 | 入力・前提 | 期待結果 |
|---|---|---|---|---|---|
| **UT-34** | `disconnectGoogle` | 正常系 | 未連携（トークンなし）の場合は何もせず ok を返すこと | トークンファイルなし | `{ ok: true, revoked: false }`、取り消し API は呼ばれない |
| **UT-35** | `disconnectGoogle` | 正常系 | Google 側の権限を取り消し（refresh_token 使用）、トークンファイルを削除すること | トークンあり、取り消し成功 | `revokeToken('rt-old')` が呼ばれ、ファイルが消え `revoked: true` |
| **UT-36** | `disconnectGoogle` | 異常系 | Google 側の取り消しに失敗してもトークンファイルは削除し、手動削除を案内すること | トークンあり、取り消し失敗 | ファイル削除、`revoked: false`、メッセージに「Google アカウントの設定から削除」を含む |

## テスト結果

- 実行コマンド: `npm test -- googleSheetsLoader.test.js`（または `npx jest tests/unit/googleSheetsLoader.test.js`）
- 結果: 27 件 PASS / 0 件 FAIL（廃止 9 件はテストコードから削除済み）
- 注: UT-28〜33 は `quoteSheetName` / `fetchSpreadsheetRows` のテスト（上の「シート名の引用・シート全体の取得」を参照）。UT-34〜36 は連携解除のテスト
- 補足: モジュール読み込み時に `dotenv` が `injected env` のメッセージを出力するが、テストの結果には影響しない
