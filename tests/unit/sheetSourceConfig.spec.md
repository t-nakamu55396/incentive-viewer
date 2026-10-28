# sheetSourceConfig.js テスト仕様書

- **対象ファイル**: `src/data/sheetSourceConfig.js`
- **テストコード**: `tests/unit/sheetSourceConfig.test.js`
- **役割**: スプレッドシート取込元の「ID」と「シート名」の検証、保存、読み込みを共通化する。社員マスタ・抽出データ(ALL) の設定ストアを作る `createSheetSourceConfig()` を含む。
- **利用元**: `src/data/employeeMasterSheetConfig.js`、`src/data/extractAllSheetConfig.js`（両者は本ファイルの薄いラッパー。ラッパー側のテストはそれぞれのテストコードで行う）
- **テストの前提**: `DATA_DIR` を一時ディレクトリに向けて実データ（`data/secret/`）に触れないようにする。テストごとに設定ディレクトリを削除して、ケース同士が干渉しないようにする。

## 用語補足

- **スプレッドシート ID**: Google スプレッドシートの URL `https://docs.google.com/spreadsheets/d/{ID}/edit` の `{ID}` 部分。英数字・ハイフン（`-`）・アンダースコア（`_`）のみ、最大 100 文字。
- **シート名**: スプレッドシート内のタブの名前。Google の仕様で `\ / ? * [ ] :` は使えず、100 文字以内。
- **既定のシート名**: 設定が無い、またはシート名が不正な場合に使う名前。テストでは `既定` という名前を使う。
- **未設定**: ID が保存されていない状態。`spreadsheetId` は空文字、`updatedAt` は `null`、`sheetName` は既定値。
- **保存日時（updatedAt）**: JST（+09:00）の ISO 文字列。
- **一時ファイル（.tmp）**: 書き込み途中の破損を防ぐため、保存時に一度書く中間ファイル。保存完了後は残らない。
- **空白のみ**: 半角・全角の空白やタブだけで、文字を含まない文字列。前後の空白は判定前に除去する。

## テストケース一覧

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-01** | `validateSpreadsheetId` | 正常系 | 英数字・`-`・`_` を含む ID は有効 | `'1AbC_def-GHI234'` | `{ ok: true, value: '1AbC_def-GHI234', message: '' }` |
| **UT-02** | `validateSpreadsheetId` | 正常系 | 前後の空白は除去してから判定・返却する | `'  abc_DEF-123  '` | `value` が `'abc_DEF-123'`、`ok: true` |
| **UT-03** | `validateSpreadsheetId` | 異常系 | 空（空白のみを含む）は入力を促す文言で無効 | `'   '` | `ok: false`、`value: ''`、「スプレッドシート ID を入力してください」 |
| **UT-04** | `validateSpreadsheetId` | 異常系 | 文字列以外（未設定の null・数値）は無効 | `null` / `12345` | 両方 `ok: false` |
| **UT-05** | `validateSpreadsheetId` | 異常系 | URL 形式の入力は無効で、ID のみ入力するよう案内する | `https://docs.google.com/spreadsheets/d/abc/edit` | `ok: false`、`message` に「ID の部分のみ」を含む |
| **UT-06** | `validateSpreadsheetId` | 境界値 | 長さの上限（100 文字は有効、101 文字は無効） | `'a'.repeat(100)` / `'a'.repeat(101)` | 100 文字は `ok: true`、101 文字は `ok: false` |
| **UT-07** | `validateSheetName` | 正常系 | 括弧・日本語を含む名前は有効で、前後の空白は除去する | `'  抽出データ(ALL)  '` | `{ ok: true, value: '抽出データ(ALL)', message: '' }` |
| **UT-08** | `validateSheetName` | 異常系 | 空（空白のみ）や未定義（undefined）は無効 | `'   '` / `undefined` | 両方 `ok: false` |
| **UT-09** | `validateSheetName` | 境界値 | 長さの上限（100 文字は有効、101 文字は無効） | `'a'.repeat(100)` / `'a'.repeat(101)` | 100 文字は `ok: true`、101 文字は `ok: false` |
| **UT-10** | `validateSheetName` | 異常系 | Google で使えない文字（`\ / ? * [ ] :`）を含む名前は無効 | `a/b`、`a?b`、`a*b`、`a[b`、`a]b`、`a:b`、`a\b` | いずれも `ok: false` |
| **UT-11** | `validateSheetName` | 異常系 | 文字列以外（数値）は無効 | `123` | `ok: false` |
| **UT-12** | `createSheetSourceConfig().load` | 正常系 | 設定ファイルが無い場合は既定のシート名で未設定を返す | 設定ファイルなし。既定名 `既定` | `{ spreadsheetId: '', sheetName: '既定', updatedAt: null }` |
| **UT-13** | `createSheetSourceConfig().load` | 異常系 | 保存されたシート名が不正なら既定のシート名で読み込み、ID は保持する | ファイルの `sheetName` が `a/b`、ID は正しい | `sheetName: '既定'`、ID は保存値のまま |
| **UT-14** | `createSheetSourceConfig().load` | 異常系 | 保存された ID が不正なら未設定（ID 空・既定のシート名）として扱う | ファイルの `spreadsheetId` が `a b` | `{ spreadsheetId: '', sheetName: '既定', updatedAt: null }` |
| **UT-15** | `createSheetSourceConfig().load` | 異常系 | JSON が壊れている場合は未設定として扱い、警告を出して例外を投げない | `{ broken json` | 未設定を返す。`console.warn` に「読み込めませんでした」を含む |
| **UT-16** | `createSheetSourceConfig().load` | エッジケース | 保存日時（updatedAt）が無い旧形式のファイルは `updatedAt: null` で読み込む | `spreadsheetId` と `sheetName` のみ | ID・シート名を返し、`updatedAt` は `null` |
| **UT-17** | `createSheetSourceConfig().save` | 正常系 | ID とシート名を保存し、JST の保存日時を付けて返す。読み直せる | `save(ID, 'シート1')` | `ok: true`、`updatedAt` が JST 形式、読み込み結果が一致 |
| **UT-18** | `createSheetSourceConfig().save` | 正常系 | シート名を省略すると既定のシート名で保存される | `save(ID)` | `ok: true`、`sheetName` が `既定` |
| **UT-19** | `createSheetSourceConfig().save` | 異常系 | 不正な ID は保存せず `ok: false` を返し、設定ファイルも作らない | URL 形式の文字列 | `ok: false`、「ID の部分のみ」を含む `message`、設定ファイルが存在しない |
| **UT-20** | `createSheetSourceConfig().save` | 異常系 | 不正なシート名は保存せず `ok: false` を返し、設定ファイルも作らない | `save(ID, 'a/b')` | `ok: false`、「使えない文字」を含む `message`、設定ファイルが存在しない |
| **UT-21** | `createSheetSourceConfig().save` | エッジケース | 保存先ディレクトリ（data/secret）が無ければ作成して保存し、一時ファイル（.tmp）を残さない | ディレクトリなし | 保存成功、設定ファイルは存在し `.tmp` は存在しない |
| **UT-22** | `createSheetSourceConfig().save` | 正常系 | 既存の設定は新しい値で上書きされる | 2 回保存（2 回目は別 ID・別シート名） | 読み込むと 2 回目の値になる |

## 件数

- 総ケース数: 22（正常系 7、異常系 11、境界値 2、エッジケース 2、廃止 0）
- 廃止ケース: 0

## テスト結果

- 実行コマンド: `npx jest tests/unit/sheetSourceConfig.test.js`
- 結果: 22 件 PASS / 0 件 FAIL / 0 件 SKIP（仕様書 22 件と一致）
