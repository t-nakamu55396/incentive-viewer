# employeeMasterSheetConfig.js テスト仕様書

- **対象ファイル**: `src/data/employeeMasterSheetConfig.js`
- **役割**: 社員マスタの取得元スプレッドシート ID とシート名（既定「社員マスタ」）を `data/secret/employee_master_sheet.json` に保存・読み込みする。通常は変更しないため、一度保存すれば画面を開き直しても自動で入力される。
- **共通処理**: 検証・保存・読込は `src/data/sheetSourceConfig.js` の `createSheetSourceConfig()` を使う（この関数はそのラッパー）。
- **利用元**: `routes/api.js`（`GET/PUT /api/admin/employee-master/sheet-config`、`sync-spreadsheet-oauth` の既定 ID）
- **テスト方針**: `DATA_DIR` を一時ディレクトリに向けて実データ（`data/secret/`）に触れないようにする。

## 用語補足

- **スプレッドシート ID**: Google スプレッドシートの URL `https://docs.google.com/spreadsheets/d/{ID}/edit` の `{ID}` 部分。英数字・ハイフン（`-`）・アンダースコア（`_`）のみ、最大 100 文字。
- **未設定**: ID が保存されていない状態。`spreadsheetId` は空文字（`''`）、`sheetName` は既定値「社員マスタ」、`updatedAt` は `null`。
- **シート名**: 取得するタブの名前。保存時に省略すると「社員マスタ」になる。
- **保存日時（updatedAt）**: JST（+09:00）の ISO 文字列。
- **一時ファイル（.tmp）**: 書き込み途中の破損を防ぐため、保存時に一度書く中間ファイル。保存完了後は残らない。

## テストケース一覧

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-01** | `validateSpreadsheetId` | 正常系 | 英数字・`-`・`_` を含む ID は有効 | `'1AbC_def-GHI234'` | `{ ok: true, value: '1AbC_def-GHI234', message: '' }` |
| **UT-02** | `validateSpreadsheetId` | 正常系 | 前後の空白は除去してから判定・返却する | `'  abc_DEF-123  '` | `value` が `'abc_DEF-123'`、`ok: true` |
| **UT-03** | `validateSpreadsheetId` | 異常系 | 空（空白のみを含む）は入力を促す文言で無効 | `'   '` | `ok: false`、`message` が「スプレッドシート ID を入力してください」 |
| **UT-04** | `validateSpreadsheetId` | 異常系 | 文字列以外（null・数値）は無効 | `null` / `12345` | 両方 `ok: false` |
| **UT-05** | `validateSpreadsheetId` | 異常系 | URL 形式の入力は無効で、ID のみ入力するよう案内する | `https://docs.google.com/spreadsheets/d/abc/edit` | `ok: false`、`message` に「ID の部分のみ」を含む |
| **UT-06** | `validateSpreadsheetId` | 境界値 | 長さの上限（100 文字は有効、101 文字は無効） | `'a'.repeat(100)` / `'a'.repeat(101)` | 100 文字は `ok: true`、101 文字は `ok: false` |
| **UT-07** | `loadEmployeeMasterSheetConfig` | 正常系 | 設定ファイルが無い場合は未設定として返す | 設定ファイルなし | `{ spreadsheetId: '', sheetName: '社員マスタ', updatedAt: null }` |
| **UT-08** | `loadEmployeeMasterSheetConfig` | 正常系 | 保存済みの ID と保存日時を読み込む（シート名は未保存のため既定値） | `{"spreadsheetId": "1AbC_def-GHI234", "updatedAt": "2026-10-27T19:32:00+09:00"}` | 同じ ID と日時、`sheetName` は「社員マスタ」 |
| **UT-09** | `loadEmployeeMasterSheetConfig` | 異常系 | JSON が壊れている場合は未設定として扱い、警告を出して例外を投げない | `{ broken json` | 未設定を返す（`sheetName` は「社員マスタ」）。`console.warn` に「読み込めませんでした」を含む |
| **UT-10** | `loadEmployeeMasterSheetConfig` | 異常系 | 保存されている ID が不正形式なら未設定として扱う | `spreadsheetId` が URL 形式 | 未設定を返す（`sheetName` は「社員マスタ」） |
| **UT-11** | `loadEmployeeMasterSheetConfig` | エッジケース | 保存日時（updatedAt）が無い旧形式のファイルも読み込める | `{"spreadsheetId": "1AbC_def-GHI234"}` | `updatedAt: null`、`sheetName` は「社員マスタ」で ID を返す |
| **UT-12** | `saveEmployeeMasterSheetConfig` | 正常系 | 前後空白を除去して保存し、JST の保存日時を付けて返す（シート名は省略→「社員マスタ」） | `'  1AbC_def-GHI234  '` | `ok: true`、ID が除去後の値、`sheetName: '社員マスタ'`、`updatedAt` が JST 形式。読み直すと同じ ID |
| **UT-13** | `saveEmployeeMasterSheetConfig` | 異常系 | 不正な ID は保存せず、設定ファイルも作らない | URL 形式の文字列 | `ok: false`、`sheetName: ''`、設定ファイルが存在しない |
| **UT-14** | `saveEmployeeMasterSheetConfig` | 正常系 | 保存完了後に一時ファイル（.tmp）が残らない | 有効な ID | 設定ファイルは存在し、`.tmp` は存在しない |
| **UT-15** | `saveEmployeeMasterSheetConfig` | エッジケース | 保存先ディレクトリ（data/secret）が無くても作成して保存する | ディレクトリなし | 保存成功、設定ファイルが存在する |
| **UT-16** | `saveEmployeeMasterSheetConfig` | 正常系 | 既存の ID は新しい値で上書きされる | 有効な ID を 2 回保存 | 読み込むと後の値になる |

## 件数

- 総ケース数: 16（正常系 7、異常系 6、境界値 1、エッジケース 2）
- 廃止ケース: 0

## テスト結果

- 実行コマンド: `npx jest tests/unit/employeeMasterSheetConfig.test.js`
- 結果: 16 件 PASS / 0 件 FAIL / 0 件 SKIP（仕様書 16 件と一致）
