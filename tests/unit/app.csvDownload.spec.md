# テスト仕様書: app.js CSV ダウンロード処理

- **対象ファイル**: `public/js/app.js`（`handleExportIncentiveCsv` / `saveCsvFile`）
- **テストコード**: `tests/unit/app.csvDownload.test.js`
- **役割**: インセンティブ CSV の出力時に、BOM（`EF BB BF`）が消えずに保存されることを検証する。BOM が消えると Excel（日本語環境）で文字化けするため。
- **検証方法**: `app.js` はブラウザ用スクリプトのため `require` できない。ソースから関数本体を取り出し、スタブ化した `window` / `document` / `URL` の中で実行する。

> 補足: 「BOM」はファイル先頭の文字コード識別マーク（UTF-8 BOM）、`arrayBuffer()` はレスポンスをバイト列のまま受け取る Fetch API のメソッドです。

| ケースID | 対象 | 種別 | テスト内容 | 入力 | 期待結果 |
|---|---|---|---|---|---|
| **UT-01** | `handleExportIncentiveCsv` | 正常系 | レスポンスをバイト列（`res.arrayBuffer()`）で受け取っている | 関数ソース | `res.arrayBuffer()` を含む |
| **UT-02** | `handleExportIncentiveCsv` | 異常系（回帰防止） | `res.text()` を使っていない（BOM が消える経路の禁止） | 関数ソース | `res.text()` を含まない |
| **UT-03** | `saveCsvFile` | 正常系 | 従来のダウンロード経路で、保存される Blob の先頭が BOM | BOM + CSV のバイト列 | Blob 先頭3バイトが `EF BB BF` |
| **UT-04** | `saveCsvFile` | 正常系 | `showSaveFilePicker` 経路で、書き込まれる Blob の先頭が BOM。従来のダウンロードは使わない | BOM + 日本語 CSV のバイト列 | 書き込み Blob 先頭3バイトが `EF BB BF`、`URL.createObjectURL` は呼ばれない |
| **UT-05** | `saveCsvFile` | エッジケース | バイト列を変換せず、BOM を二重に付けない | BOM + 日本語 CSV のバイト列 | 保存された Blob が入力バイト列と完全に一致 |
| **UT-06** | `handleExportIncentiveCsv` | 異常系 | エラー応答は サーバーが返す `error` キーを表示する（`message` キーは参照しない） | 関数ソース | `data.error` を含み、`data.message` を含まない |

- ケース数: 6 件（Jest テスト数 6 件と一致）
- 関連: `tests/unit/exportIncentiveCsv.spec.md`（サーバー側の BOM 付与 UT-22 など）
