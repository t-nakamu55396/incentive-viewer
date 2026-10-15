# extractAll.js テスト仕様書

- **対象ファイル**: `src/data/extractAll.js`
- **テストコード**: `tests/unit/extractAll.test.js`
- **役割**: 抽出データ(ALL).csv（社員ごとの全工番の一覧）を読み込み、集計に使う対応表を作る。
  - 対象工番の絞り込み（`loadFilteredRecordsFromAll`）
  - 社員 → 工番一覧（`loadAllExtract`）
  - 社員・工番 → 工番名・時間（`loadAllExtractWithHours`）
  - 工番 → 詳細（`loadAllExtractWorkDetails`）
  - 工番の表記統一（`normalizeWorkNo`、全関数で共通）
- **利用元**: `src/rankingService.js`（全関数）、`routes/api.js`（`loadFilteredRecordsFromAll`）、`scripts/v5-migration/initializeUnifiedStore.js`（`loadAllExtract`）
- **総ケース数**: 43（うち廃止 6）

> 補足: 「工番」は案件の番号、「収支区分」は工番の区分（00: 収支対応、25: ソフトウェア仮勘定）、「10扱い」は区分（07: システム開発）です。「対象FLG」は対象かどうかのフラグ（1: 対象、0: 対象外）です。「ハイフンの正規化」は、全角の「－」「～」などを標準の「-」に統一することです。

## 確認事項

- **工番の表記統一（対応済み）**: 全ての読み込み関数で、工番を `normalizeWorkNo` により統一します。
  - 前後の空白を除去します。
  - 全角・特殊なハイフン類（`－` `～` `‐` `−` `‑`）を半角の `-` に置き換えます。
  - 半角のチルダ（`~`）、半角ダッシュ（`–`）、長音記号（`ー`）は変更しません（UT-37）。
  - 以前は関数によって統一の有無が異なっていました。現在は全関数で同じ規則を使います（UT-17、UT-39〜UT-41）。
- **工番の出力**: `loadFilteredRecordsFromAll` は、出力レコードの工番も統一します。ほかの列は元の値のままです（UT-42）。
- **社員番号**: 正規化していません（前後の空白の除去のみ）。
- **時間の読み取り**: 数値化は `parseFloat` を使うため、「12時間」のような文字列は先頭の数字 `12` として読みます（UT-28）。
- **工番の重複**: `loadAllExtractWorkDetails` は工番だけで重複を判定するため、別の社員が同じ工番を持つ場合は最初の 1 件のみになります（UT-31）。

---

## 1. COL（列名の定数）

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-01** | `COL` | 正常系 | 正規化済みの列名定数が想定どおり | 定数の参照 | 社員番号・工番・工番名・時間・工番収支区分・10扱い・工番別合計時間・売上(進行基準収益含む) |

## 2. loadFilteredRecordsFromAll（対象工番の絞り込み）

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-02** | `loadFilteredRecordsFromAll` | 正常系 | 収支区分 00 または 25、10扱い 07 の行だけを残す | 区分 00／25／10、10扱い 07／01 の組合せ | 社員 E001・E002 のみ、件数 2 |
| **UT-03** | `loadFilteredRecordsFromAll` | 正常系 | 20 時間未満は対象FLG=0 と理由「20時間未満のため」 | 時間 `19.5` | 対象FLG `0`、理由「20時間未満のため」 |
| **UT-04** | `loadFilteredRecordsFromAll` | 境界値 | 20 時間ちょうどは対象（対象FLG=1） | 時間 `20` | 対象FLG `1`、理由 `''` |
| **UT-05** | `loadFilteredRecordsFromAll` | 正常系 | 時間の桁区切り・全角スペースを除いて判定 | `1,025.5`、`1　5` | 1,025.5 は対象、15 は対象外 |
| **UT-06** | `loadFilteredRecordsFromAll` | エッジケース | 時間が空・数値化できない場合は 0 時間（対象外） | 空、`abc` | 2 件とも対象FLG `0` |
| **UT-07** | `loadFilteredRecordsFromAll` | エッジケース | 負の時間は対象外 | 時間 `-5` | 対象FLG `0` |
| **UT-08** | `loadFilteredRecordsFromAll` | 正常系 | CSV に対象FLG があり 20 時間以上なら既存の値を保持 | 対象FLG `0`、時間 30 | 対象FLG `0`、理由は CSV の値 |
| **UT-09** | `loadFilteredRecordsFromAll` | 正常系 | 20 時間未満の場合は CSV の理由より「20時間未満のため」を優先 | 時間 5、CSV 理由「別の理由」 | 理由「20時間未満のため」 |
| **UT-10** | `loadFilteredRecordsFromAll` | 正常系 | ヘッダーの改行（`10\n扱い`）を正規化して列を認識 | ヘッダー `10\n扱い` | 1 件を取得 |
| **UT-11** | `loadFilteredRecordsFromAll` | エッジケース | 対象となる行が無ければ空 | ヘッダーのみ | `{ records: [], totalFiltered: 0 }` |
| **UT-12** | `loadFilteredRecordsFromAll` | 正常系 | 加工した行は元の時間を保持し、対象FLG などを追加 | 時間 5 | 対象FLG `0`、時間 `'5'` |

## 3. loadAllExtract（社員 → 工番一覧）

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-13** | `loadAllExtract` | 正常系 | 社員ごとに工番と工番名の一覧を出現順に作る | E001 に K-1・K-2、E002 に K-3 | 各社員の一覧が出現順 |
| **UT-14** | `loadAllExtract` | エッジケース | 同一社員内の工番重複は最初の 1 件 | K-1 が 2 行 | 最初の工番名のみ |
| **UT-15** | `loadAllExtract` | エッジケース | 社員番号・工番が空の行は除外 | 社員番号空、工番空 | 件数 0 |
| **UT-16** | `loadAllExtract` | エッジケース | 前後の空白を除去し、工番名が空なら `''` | `' E001 '`、工番名 `' '` | 社員 E001、工番名 `''` |
| **UT-17** | `loadAllExtract` | 正常系 | 工番は表記を統一して登録する | 工番 `K－1` | `K-1` |
| **UT-18** | `loadAllExtract` | エッジケース | ヘッダーのみの CSV は空の Map | ヘッダーのみ | 件数 0 |

## 4. 【廃止】loadOutOfScopeReasons

- **廃止理由**: 抽出データ.csv は v7.2.0 で廃止されました。本番コードでは呼び出しがなく（rankingService の結果も空 Map で固定）、関数を削除しました。ケース ID は欠番にせず、廃止として残します。

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-19** | `loadOutOfScopeReasons` | 廃止 | 社員・工番ごとの対象外理由を返す | — | — |
| **UT-20** | `loadOutOfScopeReasons` | 廃止 | 同じ社員・工番が重複する場合は最初の理由 | — | — |
| **UT-21** | `loadOutOfScopeReasons` | 廃止 | 理由が空の行も空文字で登録 | — | — |
| **UT-22** | `loadOutOfScopeReasons` | 廃止 | 対象外理由の列が無い CSV は空文字 | — | — |
| **UT-23** | `loadOutOfScopeReasons` | 廃止 | 社員番号・工番が空の行は除外 | — | — |

## 5. loadAllExtractWithHours（社員 → 工番 → {工番名, 時間}）

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-24** | `loadAllExtractWithHours` | 正常系 | 工番名と時間（数値）を返す | 時間 `12.5` | `{ 工番名: '案件A', 時間: 12.5 }` |
| **UT-25** | `loadAllExtractWithHours` | 正常系 | 全角の「－」「～」「‐」「−」「‑」を `-` に統一 | 5 種類の表記 | キーは `K-1`〜`K-5` |
| **UT-25b** | `loadAllExtractWithHours` | 仕様確認 | ASCII のチルダ（`~`）は統一しない（現行仕様） | `K~3` | キー `K~3` のまま |
| **UT-26** | `loadAllExtractWithHours` | エッジケース | 正規化後に同じ工番になる重複は最初の 1 件 | `K－1` と `K-1` | 時間は最初の `1` |
| **UT-27** | `loadAllExtractWithHours` | エッジケース | 時間の桁区切りを除去し、数値化できなければ 0 | `1,234.5`、`abc`、空 | `1234.5`、`0`、`0` |
| **UT-28** | `loadAllExtractWithHours` | 仕様確認 | 先頭の数字部分だけを読む（`parseFloat` の仕様） | `12時間` | `12` |
| **UT-29** | `loadAllExtractWithHours` | エッジケース | 社員番号・工番が空の行は除外 | 空 | 件数 0 |

## 6. loadAllExtractWorkDetails（工番 → 詳細）

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-30** | `loadAllExtractWorkDetails` | 正常系 | 収支区分・工番別合計時間・売上・工番名を返す | 工番 K-1、区分 25、時間 120、売上 500000 | `{ profitSection:'25', totalHours:120, revenue:500000, workName:'案件A' }` |
| **UT-31** | `loadAllExtractWorkDetails` | 仕様確認 | 工番だけで重複を判定し、最初の 1 件を採用（社員が違っても同じ工番は 1 件） | 同じ工番を社員 E001・E002 が持つ | 件数 1、最初の値 |
| **UT-32** | `loadAllExtractWorkDetails` | 正常系 | 工番のハイフンを正規化して登録 | `K－1` | キー `K-1` |
| **UT-33** | `loadAllExtractWorkDetails` | エッジケース | 桁区切りを除去し、数値化できなければ 0 | 時間 `1,200`、売上 `abc` | `1200`、`0` |
| **UT-34** | `loadAllExtractWorkDetails` | エッジケース | 工番が空の行は除外 | 工番空 | 件数 0 |

## 7. 工番の表記統一（全関数で共通）

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-35** | `normalizeWorkNo` | 正常系 | 前後の空白を除去 | `'  K-1  '` | `'K-1'` |
| **UT-36** | `normalizeWorkNo` | 正常系 | 対象の 5 種類のハイフン類を半角の `-` に統一 | `K－1`、`K～1`、`K‐1`、`K−1`、`K‑1` | すべて `K-1` |
| **UT-37** | `normalizeWorkNo` | 仕様確認 | 半角チルダ・半角ダッシュ・長音記号は変更しない | `K~1`、`K–1`、`Kー1` | 変更なし |
| **UT-38** | `normalizeWorkNo` | エッジケース | null・undefined は空文字、数値は文字列 | `null`、`undefined`、`100` | `''`、`''`、`'100'` |
| **UT-39** | `loadOutOfScopeReasons` | 廃止 | 工番を統一したキーで登録（関数削除） | — | — |
| **UT-40** | `loadAllExtract` | 正常系 | 表記違いの同一工番は 1 件にまとめる | `K－1` と `K-1` | 1 件（最初の工番名） |
| **UT-41** | `loadAllExtractWorkDetails` | 正常系 | 工番キーは `loadAllExtractWithHours` と同じ表記 | 工番 `K～2` | 両方で `K-2` |
| **UT-42** | `loadFilteredRecordsFromAll` | 正常系 | 出力の工番は統一、ほかの列は元の値 | 工番 `K－1`、工番名 `案件A－B` | 工番 `K-1`、工番名 `案件A－B` |

---

## 補足: テスト実行結果

- 実行コマンド: `npx jest tests/unit/extractAll.test.js`
- 結果: 37 件 PASS / 0 件 FAIL / 6 件 廃止（test.todo として出力）
