# masters.js テスト仕様書

- **対象ファイル**: `src/data/masters.js`
- **テストコード**: `tests/unit/masters.test.js`
- **役割**: マスタの読み込みと検証。縦積みの基準CSV（旧形式）と JSON マスタ（現行形式）の両方を読み込み、品質・規模・部署・賞判定の 4 種類の内部形式に変換する。
- **利用元**: `src/rankingService.js`（`loadMastersAuto` / `validateMastersJson`）、`scripts/generate-master-json.js`（`loadMasters`）
- **総ケース数**: 33（うち廃止 0）

> 補足: 「lowerBound」は下限値（この値以上で該当）、「pt」はポイント、「maxRank」は賞判定の順位上限です。「-Infinity」は下限なし（「未満」の行）、「Infinity」は上限なし（最下位の「支給無し」）を表します。「縦積みCSV」は 1 ファイルに 4 種類のマスタが縦に並んだ基準pt.csv の形式です。「マーカー行」は各セクションの先頭行で、1 列目に「品質」「規模」「部署」「賞判定」を含みます。
> **現行の本番経路は JSON マスタ（`loadMastersAuto` → `loadMastersFromJson`）です。** JSON 経路は読み込み時に下限値の降順へ並べ替えます（`sortTiersDesc`、UT-15〜15c）。縦積みCSV 経路（`loadMasters`）も同じく降順に並べ替えます。

---

## 1. loadMasters（縦積み基準CSV の読み込み）

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-01** | `loadMasters` | 正常系 | 4 セクションをそれぞれ分解して返す | 実運用と同じ縦積みレイアウト | 品質 5 件、規模 4 件、部署 Map 2 件、賞判定 3 件 |
| **UT-02** | `loadMasters` | 正常系 | 品質は入力順に関係なく下限値の降順に並べ替える（CSV 経路） | 98% → 120% → 104% の順の行 | `[120, 104, 98]` |
| **UT-03** | `loadMasters` | 境界値 | 「未満」の行は下限値 -Infinity となり末尾に並ぶ | 下限が「未満」の行（pt 0） | 末尾の lowerBound が `-Infinity`、pt 0 |
| **UT-04** | `loadMasters` | 正常系 | 品質の範囲ラベル: 先頭「以上」、中間「〜」、末尾「未満」 | 120 / 110 / 104 / 98 / 未満 | `120.00%以上`、`110.00%〜119.99%`、…、`97.99%未満` |
| **UT-05** | `loadMasters` | エッジケース | Pt が数値でない品質行は除外する | Pt が `#N/A` の行 | 有効な 1 件のみ |
| **UT-06** | `loadMasters` | 正常系 | 規模の金額（カンマ区切り）を数値化し、降順に並べる | 20,000,000 / 10,000,000 / 500,000 / 500,000未満 | 下限値 `[20000000, 10000000, 500000, -Infinity]`、pt `[70, 50, 5, 0]` |
| **UT-07** | `loadMasters` | 正常系 | 規模のラベルは「円以上」。「未満」行は直前の有限下限値を使った「円未満」 | 同上 | `20,000,000円以上` ～ `500,000円未満` |
| **UT-08** | `loadMasters` | 正常系 | 部署コードをキーに Map 化し、部署名の前後空白を除去する | `HC10` の名称 ` 営業２ ` | `departments.get('HC10') === '営業２'` |
| **UT-09** | `loadMasters` | エッジケース | 部署コードまたは部署名が空の行は除外する | 空行を含む | 空キーは存在しない、件数 2 |
| **UT-10** | `loadMasters` | 正常系 | 賞判定は順位上限の昇順に並び、「以上」の行は maxRank が Infinity | 1 / 16 / 以上 | `[1, 16, Infinity]`、賞名・賞キーを対応付け |
| **UT-11** | `loadMasters` | エッジケース | 賞名または賞キーが欠けている賞判定行は除外する | 賞キーが空の行を追加 | 有効な「トップ賞」のみ |
| **UT-12** | `loadMasters` | 境界値 | 賞判定セクションがない旧レイアウトでは awards が空配列。部署は末尾まで読む | 賞判定マーカーなし | awards `[]`、部署は末尾まで読める |
| **UT-13** | `loadMasters` | 異常系 | 存在しないファイルは例外 | 存在しないパス | throw |

## 2. loadMastersFromJson（JSON マスタの読み込み）

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-14** | `loadMastersFromJson` | 正常系 | 4 ファイルを読み込み、JSON から内部形式へ変換する | 4 ファイルすべて存在 | 品質・規模は `{lowerBound, pt, label}`（null → -Infinity）、部署は Map、賞判定は `{maxRank, 賞, 賞キー}`（null → Infinity） |
| **UT-15** | `loadMastersFromJson` | 正常系 | JSON の並び順に関係なく下限値の降順に並べ替える（現行仕様・修正済み） | 品質の並びが 98 / 120 / null / 110 | `[120, 110, 98, -Infinity]`、label も対応した順序 |
| **UT-15b** | `loadMastersFromJson` | 正常系 | 逆順の JSON を読み込んでも区分判定（`qualityPt` / `scalePt`）の結果が正しい | 品質・規模を逆順で配置 | `qualityPt(110)=80`、`scalePt(3000000)=30`、該当なしは末尾の pt |
| **UT-15c** | `loadMastersFromJson` | エッジケース | 下限値 null が複数あっても並べ替えが例外にならず、null は末尾に並ぶ | null が 2 件 + 50 | `[50, -Infinity, -Infinity]` |
| **UT-16** | `loadMastersFromJson` | 異常系 | 品質ファイルが無い場合は品質を空配列とし、警告を出して他は読み込む | 品質ファイルを削除 | quality `[]`、規模 2 件、警告出力 |
| **UT-17** | `loadMastersFromJson` | 異常系 | 全ファイルが無くても例外にせず、すべて空のマスタを返す | 空ディレクトリ | 4 種類とも空 |
| **UT-18** | `loadMastersFromJson` | 異常系 | JSON の解析に失敗したファイルは空として扱い、他は続行する | 規模ファイルが壊れている | scale `[]`、quality は 2 件、エラー出力 |
| **UT-19** | `loadMastersFromJson` | エッジケース | `items` を持たない JSON は空配列として扱う | `items` なし | quality `[]` |
| **UT-20** | `loadMastersFromJson` | 仕様確認 | 部署コードが重複する場合は後の定義で上書きされる（Map の仕様） | GB20 が 2 件 | size 1、名称は後の値 |

## 3. loadMastersAuto（JSON 必須の自動読み込み）

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-21** | `loadMastersAuto` | 異常系 | JSON ディレクトリが存在しない場合は例外 | 存在しないディレクトリ | 「マスタ JSON ディレクトリが見つかりません」を含む throw |
| **UT-22** | `loadMastersAuto` | 正常系 | 正常な JSON があれば `loadMastersFromJson` と同じ結果を返し、CSV パスは使わない | 4 ファイルすべて存在 | 同じ構造の結果 |
| **UT-23** | `loadMastersAuto` | 異常系 | 検証に失敗（品質が空）の場合は例外。理由を含む | 品質の items が空 | 「品質マスタが空です」を含む throw |
| **UT-24** | `loadMastersAuto` | 異常系 | 品質 JSON が壊れていて読めない場合も検証で例外 | 品質ファイルが壊れている | 「マスタJSONが不完全です」を含む throw |

## 4. validateMastersJson（読み込み結果の空チェック）

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-25** | `validateMastersJson` | 正常系 | 4 種類すべてが揃っていれば ok | 各マスタ 1 件以上 | `{ ok: true, errors: [] }` |
| **UT-26** | `validateMastersJson` | 異常系 | 品質が空の場合は品質のエラー | 品質 `[]` | 「品質マスタが空です。quality_point_master.json を確認してください。」 |
| **UT-27** | `validateMastersJson` | 異常系 | 規模が空の場合は規模のエラー | 規模 `[]` | 「規模マスタが空です。」 |
| **UT-28** | `validateMastersJson` | 異常系 | 部署が空（Map のサイズ 0）の場合はエラー | 部署 Map 空 | 「部署マスタが空です。」 |
| **UT-29** | `validateMastersJson` | エッジケース | 部署が未定義でも例外にならず、エラーになる | 部署 `undefined` | ok false、部署のエラー |
| **UT-30** | `validateMastersJson` | 異常系 | 賞判定が空の場合はエラー | 賞判定 `[]` | 「賞判定マスタが空です。award_master.json を確認してください。」 |
| **UT-31** | `validateMastersJson` | 異常系 | 4 種類すべてが空なら 4 件のエラーをすべて返す | 全マスタ空 | errors の件数 4 |
| **UT-32** | `loadMastersFromJson` | 正常系 | 賞マスタが昇順でなくても、読み込み時に maxRank の昇順に並べる | 賞マスタの maxRank が 16・1・null の順 | 賞キーが top・gold・none の順 |

---

## 補足: テスト実行結果

- 実行コマンド: `npx jest tests/unit/masters.test.js`
- 結果: 33 件 PASS / 0 件 FAIL / 0 件 SKIP

## 補足: 修正履歴

- `loadMastersFromJson` で品質・規模を読み込み時に下限値の降順へ並べ替えるようにしました（`sortTiersDesc`）。以前は並べ替えを行わず、ファイルの並び順に依存していました。逆順の JSON では区分判定が誤り、エラーなしで pt 0 が返っていました。

## 補足: 既存テストとの関係

- `tests/unit/rankingService.test.js` は `masters.js` をモックしており、この関数群の挙動は検証していませんでした。今回の `masters.test.js` で直接検証します。
- `test/phase1-validation.js`、`test/phase3-validation.js` は実データに対する手動確認スクリプトで、Jest の対象ではありません。（`test/validate-masters.js` は `test/archived_tests/` に移動済み）
