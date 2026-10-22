# masterValidation.js テスト仕様書

- **対象ファイル**: `src/data/masterValidation.js`
- **テストコード**: `tests/unit/masterValidation.test.js`
- **役割**: JSON マスタ（品質・規模・部署・賞判定）のスキーマチェック（必須項目・型・範囲）とビジネスルールチェック（重複・降順・ポイント逆転・コード変更・削除制限）
- **利用元**: `routes/api.js`（マスタ編集時の検証）、`src/rankingService.js`（読み込み時の検証）、（`test/validate-masters.js` は archived_tests に移動済み）
- **総ケース数**: 50（うち廃止 0）

> 補足: 「lowerBound」は下限値（この値以上で該当するという判定しきい値）、「ポイント逆転」は下限値の大きい区分のポイントが小さくなっている状態、「maxRank」は賞判定の順位上限、「Infinity」は上限なし（最下位区分「支給無し」）を表します。`null` は未設定を意味し、賞判定の maxRank では Infinity として扱います。「deptCd」は部署コード、「deptName」は部署名です。

---

## 1. validateQualityMaster（品質マスタ）

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-01** | `validateQualityMaster` | 正常系 | 下限値・ポイントが降順の正しい設定 | 3 件（lowerBound 100/50/0） | `{ ok: true, errors: [], warnings: [] }` |
| **UT-02** | `validateQualityMaster` | 異常系 | items が配列でない（null） | `null` | `ok: false`、「品質マスタ: データの形式が正しくありません」 |
| **UT-03** | `validateQualityMaster` | エッジケース | 空配列は最低 1 件必要 | `[]` | `ok: false`、「品質マスタ: 区分を1件以上登録してください」 |
| **UT-04** | `validateQualityMaster` | 異常系 | id 未指定 | `id` なし | 「品質マスタ（1行目）: 内部IDがありません。画面を再読み込みしてください」 |
| **UT-05** | `validateQualityMaster` | 異常系 | point が整数でない（小数・文字列） | point `1.5` / `'10'` | 「品質マスタ（1行目）: ポイントは整数で入力してください（入力値: 1.5）」 |
| **UT-06** | `validateQualityMaster` | 境界値 | point の境界値 0 と 100 は有効 | point 0 / 100 | `ok: true` |
| **UT-07** | `validateQualityMaster` | 異常系 | point が 0～100 の範囲外（-1, 101） | point `-1` / `101` | 範囲外エラー（入力値を含む：「品質マスタ（1行目）: ポイントは0～100の範囲で入力してください（入力値: -1）」） |
| **UT-08** | `validateQualityMaster` | 異常系 | 下限値（lowerBound）の重複 | 両方 lowerBound `50` | 「品質マスタ（2行目）: 下限値 (%) 50 が重複しています」 |
| **UT-09** | `validateQualityMaster` | 異常系 | 下限値が降順でない | lowerBound `30` → `50` | 「品質マスタ: 下限値 (%) は大きい順に並べてください（30% の次に 50%）」 |
| **UT-10** | `validateQualityMaster` | 異常系 | ポイント逆転（下限値の大きい区分のポイントが小さい） | `{50, 5pt}`, `{30, 10pt}` | 「より大きく設定してください」を含むエラー（品質マスタ: 下限値 …% のポイント…） |
| **UT-11** | `validateQualityMaster` | 境界値 | lowerBound が null の項目は降順・逆転チェックの対象外 | `{50, 5pt}`, `{null, 20pt}` | `ok: true` |
| **UT-12** | `validateQualityMaster` | エッジケース | point が数値型でない場合は範囲チェックを行わず、整数チェックのみ | point `'150'`（文字列） | エラー 1 件（整数エラーのみ） |

## 2. validateScaleMaster（規模マスタ）

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-13** | `validateScaleMaster` | 正常系 | 正しい設定（下限値の単位は円） | lowerBound `1000000` / `0` | `{ ok: true, errors: [], warnings: [] }` |
| **UT-14** | `validateScaleMaster` | 異常系 | items が配列でない（文字列） | `'abc'` | 「規模マスタ: データの形式が正しくありません」 |
| **UT-15** | `validateScaleMaster` | エッジケース | 空配列は最低 1 件必要 | `[]` | 「規模マスタ: 区分を1件以上登録してください」 |
| **UT-16** | `validateScaleMaster` | 異常系 | id 未指定と point 範囲外（150）を同時に検出 | `{lowerBound:100, point:150}` | 「規模マスタ（1行目）: 内部IDがありません。画面を再読み込みしてください」「point は 0～100 の範囲内」 |
| **UT-17** | `validateScaleMaster` | 異常系 | 下限値の重複と非降順を検出 | 両方 lowerBound `100` | 「lowerBound が重複」「lowerBound が降順でありません: 100 → 100」 |
| **UT-18** | `validateScaleMaster` | 異常系 | ポイント逆転を検出し、メッセージの単位は「円」 | `{1000円, 5pt}`, `{500円, 10pt}` | 「規模マスタ: 下限値」かつ「1000円」を含む |

## 3. validateDepartmentMaster（部署マスタ）

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-19** | `validateDepartmentMaster` | 正常系 | 標準形式（GB20）の正しい設定は警告なし | `{id:'d1', deptCd:'GB20', deptName:'営業部'}` | `{ ok: true, errors: [], warnings: [] }` |
| **UT-20** | `validateDepartmentMaster` | 異常系 | items が null の場合、型と値を含むエラーを返し console.error を出力 | `null` | 「部署マスタ: データの形式が正しくありません」、console.error 1 回 |
| **UT-21** | `validateDepartmentMaster` | エッジケース | 空配列は最低 1 件必要 | `[]` | 「部署マスタ: 部署を1件以上登録してください」 |
| **UT-22** | `validateDepartmentMaster` | 異常系 | id 未指定 | `id` なし | 「部署マスタ（1行目）: 内部IDがありません。画面を再読み込みしてください」 |
| **UT-23** | `validateDepartmentMaster` | エッジケース | deptCd が空文字の場合はエラーとなり、同じ項目の deptName チェックは行わない | `{deptCd:'', deptName:''}` | エラー 1 件のみ（deptCd のエラー） |
| **UT-24** | `validateDepartmentMaster` | 異常系 | deptName が空白のみ | `deptName: '   '` | 「deptName は空でない文字列である必要があります」 |
| **UT-25** | `validateDepartmentMaster` | 異常系 | deptCd の重複 | 両方 `GB20` | 「部署マスタ（2行目）: 部署CD "GB20" が重複しています」 |
| **UT-26** | `validateDepartmentMaster` | 正常系 | 標準形式でない deptCd は警告のみ（ok のまま） | `deptCd: 'ABC'` | `ok: true`、警告「部署マスタ（1行目）: 部署CD "ABC" は標準形式（例: GB20）ではありません」 |
| **UT-27** | `validateDepartmentMaster` | 異常系 | 既存の id に対して部署コードを変更 | 既存 `GB20` → 新規 `GB30`（同じ id） | 「部署コードは変更できません: GB20 → GB30」 |
| **UT-28** | `validateDepartmentMaster` | 正常系 | 既存に存在しない新規 id はコード変更チェックの対象外 | 新規 id `d2` | `ok: true` |
| **UT-29** | `validateDepartmentMaster` | 正常系 | checkDeletion 未指定なら削除された部署があってもエラーにならない | 旧 `d1` が新規に無い | `ok: true` |
| **UT-30** | `validateDepartmentMaster` | 正常系 | checkDeletion 指定でもパス未指定なら削除制限チェックを行わない | `checkDeletion: true`、パスなし | `ok: true` |
| **UT-31** | `validateDepartmentMaster` | 異常系 | 削除対象が社員マスタ（employee_master.json）で使用中 | 社員 E001 の dept_cd `GB20`、GB20 を削除 | 「部署CD "GB20" は社員・実績データで使用中のため削除できません」 |
| **UT-32** | `validateDepartmentMaster` | 異常系 | 削除対象が抽出データ(ALL).csv の部署CD で使用中 | CSV の部署CD `GB30`、GB30 を削除 | 同上（GB30） |
| **UT-33** | `validateDepartmentMaster` | 正常系 | 削除対象が両方のファイルで未使用なら削除可能 | 使用は `GB99` のみ、GB20 を削除 | `ok: true` |
| **UT-34** | `validateDepartmentMaster` | エッジケース | 社員マスタの JSON が壊れていても例外にせず警告を出して処理を継続 | 不正な JSON | `ok: true`、console.warn「employee_master.json の読み込みに失敗」 |
| **UT-35** | `validateDepartmentMaster` | 正常系 | 同じ id が残っている部署は、使用中でも削除扱いにならない | id `d1` を残し deptCd は変更なし（名称のみ変更） | `ok: true` |

## 4. validateAwardMaster（賞判定マスタ）

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-36** | `validateAwardMaster` | 正常系 | 最下位に Infinity（null）がある正しい設定 | maxRank `1` / `null` | `{ ok: true, errors: [], warnings: [] }` |
| **UT-37** | `validateAwardMaster` | 異常系・エッジケース | items が配列でない（undefined）／空配列 | `undefined`、`[]` | それぞれ「賞判定マスタ: データの形式が正しくありません」「賞判定マスタ: 賞を1件以上登録してください」 |
| **UT-38** | `validateAwardMaster` | 異常系 | awardName・awardKey が空白のみ | `awardName: '  '`、awardKey 未設定 | 両方の「空でない文字列」エラー |
| **UT-39** | `validateAwardMaster` | 異常系 | maxRank が文字列（数値・Infinity・null 以外） | maxRank `'3'` | 「賞判定マスタ（1行目）: 対象順位は数値で入力してください」 |
| **UT-40** | `validateAwardMaster` | 正常系 | maxRank が null の場合は Infinity として扱い、型エラーにならない | maxRank `null` | `ok: true`、警告なし |
| **UT-41** | `validateAwardMaster` | 異常系 | maxRank の重複 | 両方 `3` | 「賞判定マスタ（2行目）: 対象順位 3 が重複しています」 |
| **UT-42** | `validateAwardMaster` | 異常系 | null と Infinity は同一視されて重複扱いになる | `null` と `Infinity` | 「賞判定マスタ（2行目）: 対象順位 Infinity が重複しています」 |
| **UT-43** | `validateAwardMaster` | 異常系 | maxRank が昇順でない（recalculateRanks の前提違反） | `5` → `3` → `null` | 「対象順位は昇順になるように設定してください」を含むエラー |
| **UT-44** | `validateAwardMaster` | 境界値 | Infinity が未設定の場合は警告（ok は true のまま） | maxRank `1` のみ | `ok: true`、警告「賞判定マスタ: 最下位の賞（対象順位が空欄）が設定されていません」 |
| **UT-45** | `validateAwardMaster` | 正常系 | maxRank に数値の Infinity を直接指定しても有効 | maxRank `Infinity` | `ok: true`、警告なし |

## 5. validateAllMasters（マスタ全体の統合チェック）

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-46** | `validateAllMasters` | 異常系 | masters が object でない（null・undefined） | `null`、`undefined` | `ok: false`、「マスタ: データの形式が正しくありません」 |
| **UT-47** | `validateAllMasters` | 正常系 | 4 種類すべてのマスタが正しい | 各マスタ 1 件以上の正しい設定 | `ok: true`、errors 空 |
| **UT-48** | `validateAllMasters` | エッジケース | マスタが未定義（空）の場合、各マスタのタグ付きエラーを 4 件返す | `{}` | 「品質マスタ: 区分を1件以上登録してください」・「規模マスタ: …」・「部署マスタ: …」・「賞判定マスタ: …」の各エラー |
| **UT-49** | `validateAllMasters` | 異常系 | 個別マスタのエラーに項目名を二重に付けない（「品質マスタ」は 1 回だけ） | 品質マスタの id 未指定 | `['品質マスタ（1行目）: 内部IDがありません。画面を再読み込みしてください']` |
| **UT-50** | `validateAllMasters` | 正常系 | 賞判定の警告（Infinity 未設定）が warnings に集約される | 賞判定に Infinity なし | `ok: true`、`warnings` に「賞判定マスタ: 最下位の賞（対象順位が空欄）が設定されていません」の警告 1 件 |
| **UT-51** | `validateTierList` | 正常系 | 正しい区分（降順・重複なし・点数は数値）は ok | 下限値 75・50・-∞、点数 15・10・5 | ok=true、エラーなし |
| **UT-52** | `validateTierList` | 異常系 | 点数が数値でない区分はエラー | 点数 `abc` | エラー（点数が数値ではない） |
| **UT-53** | `validateTierList` | 異常系 | 下限値が重複する区分はエラー | 下限値 50 が 2 件 | エラー（下限値の重複） |
| **UT-54** | `validateTierList` | 異常系 | 下限値が降順でない区分はエラー | 下限値 20 の後に 50 | エラー（降順でない） |
| **UT-55** | `validateTierList` | 異常系 | 区分が 1 件も無い場合はエラー | 空配列 | エラー（区分が 1 件もない） |

---

## 補足: テスト実行結果

- 実行コマンド: `npx jest tests/unit/masterValidation.test.js`
- 結果: 50 件 PASS / 0 件 FAIL / 0 件 SKIP

## 補足: 修正履歴

- 統合関数 `validateAllMasters()` の `【品質】` などの接頭辞を廃止しました（修正案A）。子バリデータの `[マスタ名]` タグのみを使う形に統一し、タグが無かった「items がArray型ではありません」「最低1件の設定が必要です」にもタグを付けました。
- 影響: 管理画面の API（`POST /api/admin/masters/:type`）が返すエラー文言のうち上記 8 種類の表示が変わります（例: 「品質マスタ: 区分を1件以上登録してください」）。
