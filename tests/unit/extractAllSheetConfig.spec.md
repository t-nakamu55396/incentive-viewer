# extractAllSheetConfig.js テスト仕様書

- **対象ファイル**: `src/data/extractAllSheetConfig.js`
- **テストコード**: `tests/unit/extractAllSheetConfig.test.js`
- **役割**: 抽出データ(ALL) の取得元スプレッドシート ID とシート名を `data/secret/extract_all_sheet.json` に保存・読み込みする。既定のシート名は「抽出データ(ALL)」。
- **利用元**: `routes/api.js`（`GET/PUT /api/admin/extract-all/sheet-config`、`POST /api/admin/extract-all/sync-spreadsheet-oauth` の既定値）
- **テストの前提**: `DATA_DIR` を一時ディレクトリに向けて実データ（`data/secret/`）に触れないようにする。検証ロジック自体は `sheetSourceConfig.js` 側のテストで確認する。

## 用語補足

- **シート名**: スプレッドシート内のタブの名前。抽出データ(ALL) では既定で「抽出データ(ALL)」というタブを読む。
- **未設定**: ID が保存されていない状態。`spreadsheetId` は空文字、`updatedAt` は `null`。
- **設定ファイルの分離**: 社員マスタの設定（`employee_master_sheet.json`）とは別ファイルに保存し、互いの値が混ざらないようにすること。

## テストケース一覧

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-01** | `loadExtractAllSheetConfig` | 正常系 | 未設定時は既定のシート名「抽出データ(ALL)」で未設定を返す | 設定ファイルなし | `{ spreadsheetId: '', sheetName: '抽出データ(ALL)', updatedAt: null }` |
| **UT-02** | `saveExtractAllSheetConfig` | 正常系 | ID とシート名を保存し、そのまま読み込める | `save(ID, '抽出データ2026')` | `ok: true`、読み込み結果の ID・シート名が一致 |
| **UT-03** | 設定ファイルの分離 | 正常系 | 抽出データ(ALL) の設定は社員マスタの設定とは別ファイル（`extract_all_sheet.json`）に保存され、互いに影響しない | 両方に別の ID を保存 | 各 `load` が自分の ID を返す。ファイル名は `extract_all_sheet.json` |

## 件数

- 総ケース数: 3（正常系 3）
- 廃止ケース: 0

## テスト結果

- 実行コマンド: `npx jest tests/unit/extractAllSheetConfig.test.js`
- 結果: 3 件 PASS / 0 件 FAIL / 0 件 SKIP（仕様書 3 件と一致）
