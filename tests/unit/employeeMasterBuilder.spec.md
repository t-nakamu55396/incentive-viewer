# employeeMasterBuilder.js テスト仕様書

- **対象ファイル**: `src/data/employeeMasterBuilder.js`
- **テストコード**: `tests/unit/employeeMasterBuilder.test.js`
- **役割**: 社員マスタ（`employee_master.json`）の読み込み・更新（社員マスタ.csv・スプレッドシート）と、差異レポートの生成。
  - 社員マスタ.csv、Google スプレッドシート、オブジェクト配列から更新（`updateEmployeeMasterFromCsv` など）
  - 変更検知（`computeFileHash`、`sourceHasChanged`）
  - 差異レポート（`generateMasterDiffReport`）
- **利用元**: `routes/api.js`（CSV・スプレッドシートの更新、差異レポート）、`src/rankingService.js`（初回の生成と読み込み）
- **総ケース数**: 51（うち廃止 17）

> **注記（案A）**: ALL（抽出データ(ALL).csv）から社員マスタを作る処理は廃止し、関数（`buildEmployeeMaster` ほか補助関数）を削除しました。UT-01〜UT-17 は廃止として残しています。社員マスタは、社員マスタ.csv の取込とスプレッドシート同期でのみ作成・更新されます。

> 補足: 「区分」は社員マスタ.csv の 1 列目で、1 は追加・更新、2 は削除を表します。「対象」は 1 が対象、0 が対象外です。「上長加点」は、マネージャーの加点（-30〜+30）です。「差異レポート」は、マスタと抽出データの食い違いを CSV にまとめたものです。

## 確認事項・不具合

- **部署コードが空になる（修正済み、UT-13・UT-14）**: 抽出データ(ALL).csv の部署列は「部署CD」です。以前は「部署コード」を読んでいたため、生成された社員の部署が全員空になっていました（draft の実データでは 355 人すべて）。読み取り列を「部署CD」に修正し、テストを通常のテストに変更しました。
- **既存の社員マスタ（data 配下）**: `data/draft`（358 人）と `data/public`（192 人）の `employee_master.json` は、いずれも部署が入っています（確認済み）。
- **廃止ファイルへの依存（修正済み、UT-47、UT-48）**: 差異レポートは、廃止された `抽出データ.csv` ではなく `抽出データ(ALL).csv` を読むように修正しました。部署の列も「部署CD」に合わせています。以前は、API の社員マスタ.csv アップロード時のレポートが常に失敗扱いでした。
- **差異レポートの未登録件数（実データで確認）**: 差異レポートは抽出データ(ALL).csv の全行（606 人）を対象にします。社員マスタは CSV 取込でのみ作られるため、絞り込み外の社員（252 人）が「未登録」として報告されます。絞り込み後の社員だけを対象にするかは、判断が必要です（未対応）。
- **対象外の判定**: ALL からの生成は廃止したため、対象外は社員マスタ.csv やスプレッドシートから設定します（案A）。
- **上長加点の不正値の扱いが二つの経路で異なる（UT-28、UT-40）**: 社員マスタ.csv では、不正な値の行をスキップしてエラーを記録します。スプレッドシートでは、0 として取り込みます。
- **コメント**: 廃止ファイル（抽出データ.csv、集計.csv）を指していた説明は、実装に合わせて修正しました。

---

## 1〜3. 【廃止】ALL からの社員マスタ生成（UT-01〜UT-17）

- **廃止理由**: 案A の実装により、ALL からの社員マスタ生成を廃止しました。関数（`computeFileHash`、`sourceHasChanged`、`buildEmployeeMaster` ほか補助関数）を削除したため、これらのケースは廃止です。ケース ID は欠番にせず、廃止として残します（テスト側は `test.todo`）。

| ケースID | 対象 | 分類 | 廃止理由 |
| :--- | :--- | :--- | :--- |
| UT-01〜UT-04 | `computeFileHash`、`sourceHasChanged` | 廃止 | ALL からの生成の変更検知に使われていたため |
| UT-05〜UT-17 | `buildEmployeeMaster` | 廃止 | ALL からの社員マスタ生成を廃止（案A） |

## 4. loadEmployeeMaster（読み込み）

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-01** | `computeFileHash` | 廃止 | 【廃止】ファイルのハッシュ計算 (関数削除。ALL からの社員マスタ自動生成を廃止したため。commit 18fd043) | - | - |
| **UT-02** | `computeFileHash` | 廃止 | 【廃止】ハッシュ形式と内容一致 (関数削除。ALL からの社員マスタ自動生成を廃止したため。commit 18fd043) | - | - |
| **UT-03** | `sourceHasChanged` | 廃止 | 【廃止】入力ファイルの変更判定 (関数削除。ALL からの社員マスタ自動生成を廃止したため。commit 18fd043) | - | - |
| **UT-04** | `sourceHasChanged` | 廃止 | 【廃止】変更判定の一致・不一致 (関数削除。ALL からの社員マスタ自動生成を廃止したため。commit 18fd043) | - | - |
| **UT-05** | `buildEmployeeMaster` | 廃止 | 【廃止】CSV からの生成 (関数削除。ALL からの社員マスタ自動生成を廃止したため。commit 18fd043) | - | - |
| **UT-06** | `buildEmployeeMaster` | 廃止 | 【廃止】出力項目 (関数削除。ALL からの社員マスタ自動生成を廃止したため。commit 18fd043) | - | - |
| **UT-07** | `buildEmployeeMaster` | 廃止 | 【廃止】重複・空の社員番号 (関数削除。ALL からの社員マスタ自動生成を廃止したため。commit 18fd043) | - | - |
| **UT-08** | `buildEmployeeMaster` | 廃止 | 【廃止】sourceVersion (関数削除。ALL からの社員マスタ自動生成を廃止したため。commit 18fd043) | - | - |
| **UT-09** | `buildEmployeeMaster` | 廃止 | 【廃止】skipped 判定 (関数削除。ALL からの社員マスタ自動生成を廃止したため。commit 18fd043) | - | - |
| **UT-10** | `buildEmployeeMaster` | 廃止 | 【廃止】再生成 (関数削除。ALL からの社員マスタ自動生成を廃止したため。commit 18fd043) | - | - |
| **UT-11** | `buildEmployeeMaster` | 廃止 | 【廃止】既存ファイル破損時 (関数削除。ALL からの社員マスタ自動生成を廃止したため。commit 18fd043) | - | - |
| **UT-12** | `buildEmployeeMaster` | 廃止 | 【廃止】出力フォルダ作成 (関数削除。ALL からの社員マスタ自動生成を廃止したため。commit 18fd043) | - | - |
| **UT-13** | `buildEmployeeMaster` | 廃止 | 【廃止】部署CD 空 (関数削除。ALL からの社員マスタ自動生成を廃止したため。commit 18fd043) | - | - |
| **UT-14** | `buildEmployeeMaster` | 廃止 | 【廃止】部署CD 読取 (関数削除。ALL からの社員マスタ自動生成を廃止したため。commit 18fd043) | - | - |
| **UT-15** | `buildEmployeeMaster` | 廃止 | 【廃止】レコード配列からの生成 (関数削除。ALL からの社員マスタ自動生成を廃止したため。commit 18fd043) | - | - |
| **UT-16** | `buildEmployeeMaster` | 廃止 | 【廃止】既存マスタがあれば skipped (関数削除。ALL からの社員マスタ自動生成を廃止したため。commit 18fd043) | - | - |
| **UT-17** | `buildEmployeeMaster` | 廃止 | 【廃止】レコード配列の社員番号の空白除去 (関数削除。ALL からの社員マスタ自動生成を廃止したため。commit 18fd043) | - | - |
| **UT-18** | `loadEmployeeMaster` | エッジケース | ファイルが無ければ社員が空 | 存在しないパス | `{employees:{}}` |
| **UT-19** | `loadEmployeeMaster` | 異常系 | JSON が壊れていればエラーを出力し、社員が空 | 壊れた JSON | `{employees:{}}`、エラー出力 |
| **UT-20** | `loadEmployeeMaster` | 正常系 | 正しい JSON はそのまま返す | 社員 1 名 | 入力と同じ |

## 5. updateEmployeeMasterFromCsv（社員マスタ.csv の反映）

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-21** | `updateEmployeeMasterFromCsv` | 異常系 | 社員マスタ.csv が無ければ例外 | 存在しないパス | 「社員マスタ.csv が見つかりません」 |
| **UT-22** | `updateEmployeeMasterFromCsv` | 正常系 | 区分 1 は追加・更新。対象 1 は「対象」、0 は「対象外」 | 2 名（対象・対象外） | 件数 2、対象の設定が正しい |
| **UT-23** | `updateEmployeeMasterFromCsv` | エッジケース | 対象外で理由が空なら「(理由未設定)」と警告 | 理由なし | `(理由未設定)`、警告 |
| **UT-24** | `updateEmployeeMasterFromCsv` | 正常系 | 区分 2 は既存社員を削除。存在しない社員は件数に含めない | 削除 2 件（1 件は存在しない） | `deleteCount:1` |
| **UT-25** | `updateEmployeeMasterFromCsv` | エッジケース | 区分が空欄・その他の行は処理しない。空欄以外の不正値は警告 | 区分 空・9 | 件数 0、エラー無し、警告は 9 の 1 件 |
| **UT-26** | `updateEmployeeMasterFromCsv` | 異常系 | 区分 1 で必須項目が空の行はスキップし、エラーを記録 | 社員名など空 | 件数 0、エラーメッセージ |
| **UT-27** | `updateEmployeeMasterFromCsv` | 異常系 | 列数が 8 未満の CSV は行ごとにエラー | 7 列 | `カラム数が不足` のエラー |
| **UT-28** | `updateEmployeeMasterFromCsv` | 異常系 | 上長加点が数値でない・範囲外（±30 超）はスキップしエラー | `abc`、`31`、`-31` | 3 件のエラー、件数 0 |
| **UT-29** | `updateEmployeeMasterFromCsv` | 境界値 | 上長加点の ±30 は有効 | `30`、`-30` | 件数 2、値の一致 |
| **UT-30** | `updateEmployeeMasterFromCsv` | 正常系 | 既存社員の空欄項目と上長加点は既存値を維持 | 空欄の更新 | 既存の値 |
| **UT-31** | `updateEmployeeMasterFromCsv` | 正常系 | 新規社員で上長加点が空なら 0 | 新規 | `jocho_katen:0` |
| **UT-32** | `updateEmployeeMasterFromCsv` | 異常系 | 既存マスタが壊れていれば警告を出して新規作成 | 壊れた JSON | 件数 1、警告 |
| **UT-33** | `updateEmployeeMasterFromCsv` | 正常系 | generatedAt・updatedAt を付与し、一時ファイルを残さない | 1 名 | 日付形式、`.tmp` 無し |
| **UT-52** | `updateEmployeeMasterFromCsv` | 異常系 | 区分が 1・2 以外、または対象が 0・1 以外の行は警告を出す（区分の空欄は警告しない） | 区分 9、対象 2 | 警告 2 件（行番号付き）、対象 2 は「対象外」 |

## 6. 【廃止・削除済み】updateEmployeeMasterFromSheetObjects（v7.3.29 で削除）

以下のケースは関数と対応テストを削除したため廃止。記録として残す。

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-34**（廃止） | `updateEmployeeMasterFromSheetObjects` | 異常系 | 空の配列は ok=false | `[]` | 「エラー: レコード配列が空です」 |
| **UT-35**（廃止） | `updateEmployeeMasterFromSheetObjects` | 異常系 | 必須列（社員番号・対象）が無ければ ok=false | 社員名のみ | `必須列がありません: 社員番号, 対象` |
| **UT-36**（廃止） | `updateEmployeeMasterFromSheetObjects` | 正常系 | 部署は「部署CD」と「部署コード」のどちらの列名でも読める | 2 名（列名が違う） | 両方の部署が正しい |
| **UT-37**（廃止） | `updateEmployeeMasterFromSheetObjects` | 正常系 | 対象 0 で理由が空なら「(理由未設定)」 | 理由なし | `(理由未設定)` |
| **UT-38**（廃止） | `updateEmployeeMasterFromSheetObjects` | 正常系 | 区分 2 は既存社員を削除 | 削除 1 件 | `deleteCount:1` |
| **UT-39**（廃止） | `updateEmployeeMasterFromSheetObjects` | 異常系 | 必須項目が空の区分 1 行はスキップし、エラーを記録 | 社員名なし | 件数 0、エラー |
| **UT-40**（廃止） | `updateEmployeeMasterFromSheetObjects` | 異常系 | 上長加点が数値でない行はスキップし、エラーを記録（CSV 版と同じ） | `abc` | 件数 0、エラー 1 件 |
| **UT-55**（廃止） | `updateEmployeeMasterFromSheetObjects` | 境界値 | 上長加点が範囲外（±30 超）の行はスキップしエラー。±30 は有効 | `31`、`-31`、`30`、`-30` | 件数 2、エラー 2 件、±30 は取り込み |
| **UT-53**（廃止） | `updateEmployeeMasterFromSheetObjects` | 異常系 | 区分が 1・2 以外、または対象が 0・1 以外の行は警告を出す（CSV 版と同じ） | 区分 9、対象 2 | 警告 2 件（行番号付き） |
| **UT-54**（廃止） | `updateEmployeeMasterFromSheetObjects` | エッジケース | 区分が空欄の行と対象=0 の行は警告を出さない | 区分 空、対象 0 | 警告 0 件 |

## 7. updateEmployeeMasterFromSpreadsheetUrl（スプレッドシート取得）

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-41** | `updateEmployeeMasterFromSpreadsheetUrl` | 異常系 | URL が不正なら ok=false | `https://example.com/none` | 「スプレッドシートURLが無効です」 |
| **UT-42** | `updateEmployeeMasterFromSpreadsheetUrl` | 正常系 | 取得 URL は ID を使った CSV エクスポート形式 | `…/d/ABC_123-xyz/edit#gid=0` | `…/d/ABC_123-xyz/export?format=csv` |
| **UT-43** | `updateEmployeeMasterFromSpreadsheetUrl` | 異常系 | HTTP エラー（403）は ok=false とステータスを含む | 403 | 「HTTP 403」を含む |
| **UT-44** | `updateEmployeeMasterFromSpreadsheetUrl` | エッジケース | 空白のみの内容は ok=false | `'   '` | 「スプレッドシートが空です」 |
| **UT-45** | `updateEmployeeMasterFromSpreadsheetUrl` | 異常系 | 通信エラーは ok=false と例外のメッセージ | 接続失敗 | `errors:['network down']` |
| **UT-46** | `updateEmployeeMasterFromSpreadsheetUrl` | 正常系 | 成功時は更新し、一時 CSV を削除 | 1 名 | `ok:true`、一時ファイル無し |

## 8. generateMasterDiffReport（差異レポート）

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-47** | `generateMasterDiffReport` | 仕様確認 | 抽出データ(ALL).csv が無ければ ok=false。reports フォルダも作らない（v7.3.21 以降） | ファイル無し | `ok:false`、`csvText:null`、`reports` フォルダなし |
| **UT-48** | `generateMasterDiffReport` | 正常系 | 抽出データ(ALL).csv の未登録・部署不一致（列「部署CD」）を検出し、BOM 付き CSV の内容を返す（ファイルは作らない） | 未登録 1 名、部署不一致 1 名 | 件数、`filename`、`csvText` の先頭 BOM・行内容、`reports` フォルダなし |
| **UT-49** | `generateMasterDiffReport` | エッジケース | 同じ社員番号が複数行あっても 1 回だけ判定 | 重複行 | 未登録 1 件 |
| **UT-50** | `generateMasterDiffReport` | 正常系 | 差異が無ければ ok=true で、`csvText:null`、ファイルも作らない | 一致 | `csvText:null`、`filename:null`、`reports` フォルダなし |

## 9. エクスポート

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-51** | モジュール | 正常系 | 公開関数がすべて公開されている | `require` の結果 | 4 種類のキーが存在（updateEmployeeMasterFromSheetObjects は削除） |

---

## 補足: テスト実行結果

- 実行コマンド: `npx jest tests/unit/employeeMasterBuilder.test.js`
- 結果: 28 件 PASS / 0 件 FAIL / 17 件 廃止（test.todo として出力）
