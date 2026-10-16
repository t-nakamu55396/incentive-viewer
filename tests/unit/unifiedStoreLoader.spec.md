# unifiedStoreLoader.js テスト仕様書

- **対象ファイル**: `src/data/unifiedStoreLoader.js`
- **テストコード**: `tests/unit/unifiedStoreLoader.test.js`
- **役割**: 統合データストア（`unified_store.json`）の読み込み・保存・検証、セクション単位の更新、社員・工番の手修正データの更新、draft から public への複製。
- **利用元**: `src/rankingService.js`（同期読み込み・保存）、`routes/api.js`（社員・工番の手修正、公開時の複製、社員番号の正規化）
- **総ケース数**: 46（うち廃止 16）

> 補足: 「draft」は下書き、「public」は公開データです。「atomic write」は、一時ファイルに書いてから本来のファイル名に変えることで、書きかけのファイルを残さない保存方法です。「浅いマージ」は、セクションの直下のキーだけを置き換える方法です。「deep マージ」は、ネストしたオブジェクトも結合する方法です。

## 確認事項・注意点

- **保存先が `DATA_DIR` を見ない**: ファイルの場所は `__dirname` から決まり、環境変数 `DATA_DIR` を見ません。そのため、`DATA_DIR` をコピー先に向けて `rankingService.reload('draft')` を実行すると、実データの `data/draft/unified_store.json` が書き換えられる場合があります（rankingService の draft 再集計は、バックグラウンドで保存します）。今回の確認では、実データは整合しており（社員マスタ 358 人、順位表 358 人）、書き換えの影響は確認されませんでした。ただし、書き込みがどの実行によるものかは特定していません。テストは実ファイルに触れないよう、ファイル操作を差し替えています。
- **社員番号の正規化（UT-33）**: 先頭が数字で後ろに文字がある場合（例 `12abc`）は、数字部分だけで判定されます（`parseInt` の仕様）。


---

## 1. loadUnifiedStoreSync（同期読み込み）

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-01** | `loadUnifiedStoreSync` | 正常系 | 指定モードのファイルを読み、検証済みのストアを返す | draft のファイル | `version` が一致 |
| **UT-02** | `loadUnifiedStoreSync` | 正常系 | モードを省略すると draft を読む | 引数なし | draft の内容 |
| **UT-03** | `loadUnifiedStoreSync` | 異常系 | ファイルが無ければ section=load のエラー | public に無い | `UnifiedStoreError`、「not found」 |
| **UT-04** | `loadUnifiedStoreSync` | 異常系 | JSON が不正なら section=parse のエラー | 壊れた JSON | `UnifiedStoreError`（parse） |
| **UT-05** | `loadUnifiedStoreSync` | 異常系 | 必須セクションが無ければ検証エラー | metadata が無い | 「Missing required section: metadata」 |
| **UT-06** | `loadUnifiedStoreSync` | 異常系 | ENOENT・SyntaxError 以外のエラーは再送出 | 権限エラー | そのまま throw |
| **UT-07** | `loadUnifiedStore` | 正常系 | 指定モードのファイルを読み、検証済みのストアを返す | public のファイル | 内容が一致 |
| **UT-08** | `loadUnifiedStore` | 異常系 | ファイルが無ければ section=load | 無し | `section:'load'` |
| **UT-09** | `loadUnifiedStore` | 異常系 | JSON が不正なら section=parse | 不正な JSON | `section:'parse'` |
| **UT-10** | `loadUnifiedStore` | 異常系 | 必須マスタが無ければ section=validate.masters | awards が無い | 「Missing master: awards」 |
| **UT-11** | `saveUnifiedStore` | 正常系 | 一時ファイルに書いて検証し、本来のファイル名へ rename する | 正しいストア | 本来のファイルのみ残る |
| **UT-12** | `saveUnifiedStore` | 正常系 | 2 スペースのインデント付き JSON で保存 | 正しいストア | 期待どおりの文字列 |
| **UT-13** | `saveUnifiedStore` | 正常系 | mode が public なら public に保存 | `'public'` | public のみ作成 |
| **UT-14** | `saveUnifiedStore` | 異常系 | 検証に失敗する内容は保存せず、一時ファイルを削除。section=save | overrides が無い | 保存されない、一時ファイル無し |
| **UT-15** | `saveUnifiedStore` | 異常系 | rename に失敗したら一時ファイルを削除し、section=save | rename が失敗 | 「Failed to save unified_store.json: disk full」、unlink 呼び出し |
| **UT-16** | `validateUnifiedStore` | 正常系 | 必須セクションとマスタが揃えば true | 正しいストア | `true` |
| **UT-17** | `validateUnifiedStore` | 異常系 | 必須セクションが無ければエラー | rankings が無い | 「Missing required section: rankings」 |
| **UT-18** | `validateUnifiedStore` | 異常系 | 必須マスタが無ければエラー | targetFlags が無い | 「Missing master: targetFlags」 |
| **UT-19** | `validateUnifiedStore` | 仕様確認 | masters.employees は必須ではない（employee_master.json が真実のソース） | employees が無い | `true` |
| **UT-20** | `loadSection` | 廃止 | 【廃止】指定セクションの内容を返す（関数削除） | - | - |
| **UT-21** | `loadSection` | 廃止 | 【廃止】セクションの値が無い場合は空オブジェクトを返す（関数削除） | - | - |
| **UT-22** | `loadSection` | 廃止 | 【廃止】不正なセクション名はエラーにする（関数削除） | - | - |
| **UT-23** | `updateSection・extractBuildRankingParams` | 廃止 | 【廃止】既定の浅いマージ（関数削除） | - | - |
| **UT-24** | `updateSection・extractBuildRankingParams` | 廃止 | 【廃止】deep マージ（関数削除） | - | - |
| **UT-25** | `updateSection・extractBuildRankingParams` | 廃止 | 【廃止】配列の置き換え（関数削除） | - | - |
| **UT-26** | `updateSection・extractBuildRankingParams` | 廃止 | 【廃止】lastModifiedAt の更新（関数削除） | - | - |
| **UT-27** | `updateSection・extractBuildRankingParams` | 廃止 | 【廃止】存在しないセクションの扱い（関数削除） | - | - |
| **UT-28** | `updateSection・extractBuildRankingParams` | 廃止 | 【廃止】buildRanking 用パラメータの組み立て（関数削除） | - | - |
| **UT-29** | `updateSection・extractBuildRankingParams` | 廃止 | 【廃止】社員・工番が無い場合の既定値（関数削除） | - | - |
| **UT-30** | `normalizeEmployeeId` | 正常系 | 数字は 8 桁にゼロ埋め | `'123'`、`42` | `'00000123'`、`'00000042'` |
| **UT-31** | `normalizeEmployeeId` | 正常系 | 8 桁はそのまま、前後の空白は除去 | `'00052852'`、`' 00056437 '` | 8 桁の値 |
| **UT-32** | `normalizeEmployeeId` | 正常系 | 数字でない社員番号はそのまま（前後の空白は除去） | `'PA522276'`、`' E001 '` | `'PA522276'`、`'E001'` |
| **UT-33** | `normalizeEmployeeId` | 仕様確認 | 先頭が数字なら数字部分だけで判定される（parseInt の仕様） | `'12abc'` | `'00000012'` |
| **UT-34** | `updateEmployee` | 正常系 | 社員番号を正規化して overrides.employees に反映し、updatedAt を付与して保存 | `'123'` | キー `'00000123'`、updatedAt あり |
| **UT-35** | `updateEmployee` | エッジケース | overrides.employees が無ければ作成する | 無し | 更新された値 |
| **UT-36** | `updateProject` | 正常系 | 既定値（理由 ""、進捗 null、isFromAllData true）を補う | 社員 `'123'` | キー `'00000123'`、既定値 |
| **UT-37** | `updateProject` | 正常系 | 進捗率と isFromAllData は指定された値を使う | 103.5、false | 指定値 |
| **UT-38** | `updateProject` | エッジケース | 社員の指定が無ければ、工番の枠だけ作る | 指定なし | `{}` |
| **UT-39** | `mergeCSVData` | 廃止 | 【廃止】レコードが空の場合は警告を出し、保存しない（関数削除） | - | - |
| **UT-40** | `mergeCSVData` | 廃止 | 【廃止】CSV 種別ごとの取込時刻を記録して保存（関数削除） | - | - |
| **UT-41** | `mergeCSVData` | 廃止 | 【廃止】csvInputs が無ければ作成して記録する（関数削除） | - | - |
| **UT-42** | `copyBetweenModes` | 正常系 | draft の内容を public に保存し、公開日時と公開元を記録 | draft あり | publishedFrom `'draft'`、publishedAt あり |
| **UT-43** | `autoMigrateIfNeeded` | 廃止 | 【廃止】ファイルが既にある場合は何もしない（関数削除） | - | - |
| **UT-44** | `autoMigrateIfNeeded` | 廃止 | 【廃止】無い場合のマイグレーション呼び出し（関数削除） | - | - |
| **UT-45** | `autoMigrateIfNeeded` | 廃止 | 【廃止】マイグレーション失敗時の続行（関数削除） | - | - |
| **UT-46** | モジュール | 正常系 | 公開関数がすべて公開されている | `require` の結果 | 10 種類のキーが存在（削除後） |
| **UT-47** | `updateEmployee` | 正常系 | 同じ社員の手修正を 2 件同時に保存しても、両方が残る（D-6：書き込みを直列化） | `updateEmployee` を 2 件、`Promise.all` で同時に実行（社員番号 1、2） | 両方の社員が overrides.employees に残る |
| **UT-48** | `updateEmployee・updateProject` | 正常系 | 社員の手修正と工番の手修正を同時に保存しても、両方が残る（D-6） | `updateEmployee`（社員 1）と `updateProject`（工番 W001）を同時に実行 | overrides.employees と overrides.projects の両方に残る |
| **UT-49** | `mutateUnifiedStore` | 異常系 | 変更処理が例外を投げた場合は保存せず、後続の保存は止まらない（D-6） | 例外を投げる変更処理、続けて `updateEmployee` | 例外が伝わり、後続の保存は成功する |

---

## 補足: テスト実行結果

- 実行コマンド: `npx jest tests/unit/unifiedStoreLoader.test.js`
- 結果: 30 件 PASS / 0 件 FAIL / 16 件 廃止（test.todo として出力）
- テストはファイル操作をメモリ上に差し替えており、実データには触れません。
