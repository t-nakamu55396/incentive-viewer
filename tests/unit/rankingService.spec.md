# rankingService.js テストケース仕様書

## getRanking() テストケース

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-01** | `getRanking` | 正常系 | 初回呼び出し時、キャッシュが生成される | サーバー起動直後、cachePublic が未設定（null） | reload('public') が実行され、キャッシュが生成・返却されること |
| **UT-02** | `getRanking` | 正常系 | 2回目以降の呼び出し時、キャッシュが再利用される | キャッシュが既に存在する状態 | reload() が呼ばれず、既存キャッシュが返却されること |
| **UT-03** | `getRanking` | 正常系 | 毎回呼び出しで config が最新に更新される | キャッシュ再利用時も、getDisplayConfig('public') で新しい設定を取得 | config が都度更新され、返されるキャッシュの config に反映されること |
| **UT-04** | `getRanking` | 正常系 | 返却されるキャッシュが期待された構造を持つ | 正常な再読み込み後 | { ranking: Array, config: Object, generatedAt: String, ... } の構造を持つこと |
| **UT-05** | `getRanking` | エッジケース | キャッシュに config が未定義（undefined）でも動作する | キャッシュの config が undefined である状態 | getDisplayConfig の結果で config が上書きされ、エラーが発生しないこと |
| **UT-06** | `getRanking` | エッジケース | getDisplayConfig が null を返す場合、config に null が反映される | getDisplayConfig('public') が null を返す | キャッシュの config が null で上書きされ、エラーが発生しないこと |
| **UT-07** | `getRanking` | エッジケース | キャッシュが最小限の構造（ranking, generatedAt のみ）でも動作する | config プロパティがないキャッシュ | config が追加され、正常に返却されること |

## getDraftRanking() テストケース

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-08** | `getDraftRanking` | 正常系 | 初回呼び出し時、下書きキャッシュが生成される | サーバー起動直後、cacheDraft が未設定（null） | reload('draft') が実行され、下書きキャッシュが生成・返却されること |
| **UT-09** | `getDraftRanking` | 正常系 | 2回目以降の呼び出し時、キャッシュが再利用される | 下書きキャッシュが既に存在する状態 | reload() が呼ばれず、既存キャッシュが返却されること |
| **UT-10** | `getDraftRanking` | 正常系 | 毎回呼び出しで config が最新に更新される（draft 用） | キャッシュ再利用時も、getDisplayConfig('draft') で新しい設定を取得 | config が都度更新され、下書き用の最新設定が反映されること |

## publishDraft() テストケース

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-11** | `publishDraft` | 正常系 | 下書きをファイルシステムから本番にコピー | cacheDraft が存在し、draft/ ディレクトリにファイルがある状態 | CSV・JSON ファイルが draft/ → public/ にコピーされること |
| **UT-12** | `publishDraft` | 正常系 | 本番公開直後に public キャッシュが再生成される | publishDraft() 実行 | reload('public') が呼ばれ、cachePublic が最新で更新されること |
| **UT-13** | `publishDraft` | 異常系 | cacheDraft が未生成の場合、エラーが発生する | cacheDraft が null の状態 | 「下書きデータが生成されていません」エラーが throw されること |
| **UT-14** | `publishDraft` | 正常系 | employee_master.json と unified_store.json もコピーされる | 下書きに両ファイルが存在 | 本番公開時に両ファイルが public/ にコピーされること |
| **UT-46** | `publishDraft` | 異常系 | 下書きの統合ストアが不正なら、公開側に何も書かずに中止する | 統合ストアの検証が失敗する | 「公開を中止しました」の例外、書き込み・名前変更なし |
| **UT-47** | `publishDraft` | 異常系 | 公開キャッシュの再読込に失敗したら、公開前の状態に戻して例外を投げる（下書きの内容は使わない） | 公開側の再読込が失敗する | 「公開前の状態に戻しました」の例外、退避した旧ファイルを元に戻す |
| **UT-48** | `publishDraft` | 正常系 | 公開が成功したら、退避した旧ファイル（.prev）を削除する | 公開が成功する | .prev の削除 |
| **UT-49** | `publishDraft` | 正常系 | 統合ストアの公開時に、公開日時と公開元（draft）を記録する | 下書きの統合ストアが有効 | 公開側の統合ストアに publishedFrom = draft を記録 |

## recalculateDraft() テストケース

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-15** | `recalculateDraft` | 正常系 | 下書きキャッシュをクリアして再読み込みする | 手修正後、cacheDraft が古い状態 | cacheDraft = null でクリアされ、reload('draft') で最新に再生成されること |
| **UT-16** | `recalculateDraft` | 異常系 | 再読み込み時にエラーが発生、エラーが throw される | 抽出データ(ALL).csv が破損・読めない状態 | エラーメッセージが console.error 出力され、エラーが throw されること |

## applyUserOverrides() テストケース

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-17** | `applyUserOverrides` | 正常系 | employee_master の対象フラグに基づいて社員をフィルタリング | ranking に5名、employee_master で2名が対象外に設定 | 対象外の2名が除外され、3名のランキングが返ること |
| **UT-18** | `applyUserOverrides` | 正常系 | フィルタリング後、順位が1から連番で正確に採番される | 対象外を除外した後のランキング | 返されたランキングの順位が 1, 2, 3, ... と連番であること |
| **UT-19** | `applyUserOverrides` | 正常系 | 同点の社員は同じ順位を持ち、次は スキップされる | ranking に [100点, 100点, 90点] の3名 | 順位が [1, 1, 3] となること |
| **UT-20** | `applyUserOverrides` | 正常系 | employee_master 優先度が集計.csv（targetFlags）より上 | employee_master と targetFlags で異なる対象判定 | employee_master の判定が優先されること |
| **UT-21** | `applyUserOverrides` | エッジケース | employee_master に存在しない社員は除外される | ranking に含まれるが employee_master にない社員 | その社員がランキングから除外されること |
| **UT-22** | `applyUserOverrides` | エッジケース | ranking が空配列の場合、空配列が返ること | ranking: [] | 空配列が返されること |
| **UT-23** | `applyUserOverrides` | エッジケース | employeeMaster が null/undefined の場合も動作する | employeeMaster: null または undefined | 空配列が返ること（全員除外） |

## recalculateRanks() テストケース

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-24** | `recalculateRanks` | 正常系 | ランキングの順位を1から連番で採番する | 対象外除外済みのランキング配列（合計で降順ソート済み） | ranking[i].順位 が 1, 2, 3, ... と正確に採番されること |
| **UT-25** | `recalculateRanks` | 正常系 | 同点の社員は同じ順位、次はスキップ | ranking に [100, 100, 90] 点の社員 | 順位が [1, 1, 3] となること |
| **UT-26** | `recalculateRanks` | 正常系 | 新しい順位に応じて賞が再計算される | 1位、20位、21位、... の社員 | 賞が [トップ賞, 金賞, 銀賞, ...] と正しく割り当てられること |
| **UT-27** | `recalculateRanks` | エッジケース | 空配列が渡された場合、空配列が返ること | ranking: [] | 空配列が返されること |
| **UT-28** | `recalculateRanks` | エッジケース | cacheDraft.masters.awards が undefined でも動作する | cacheDraft が null または masters.awards が undefined | エラーなく順位が採番されること（賞は設定されない） |

## initializeCache() テストケース

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-29** | `initializeCache` | 正常系 | サーバー起動時、public キャッシュが先に初期化される | サーバー起動直後、両キャッシュが null | cachePublic が reload('public') で生成されること |
| **UT-30** | `initializeCache` | 正常系 | その後、draft キャッシュが初期化される | cachePublic 生成後 | cacheDraft が reload('draft') で生成されること |
| **UT-31** | `initializeCache` | 正常系 | 既に初期化済みの場合、再初期化されない | 両キャッシュが既に存在 | reload() が呼ばれないこと |

## getCsvPaths() テストケース

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-32** | `getCsvPaths` | 正常系 | mode='public' の場合、公開用パスが返される | mode: 'public' | PUBLIC_DATA_DIR 配下のパスが返されること |
| **UT-33** | `getCsvPaths` | 正常系 | mode='draft' の場合、下書き用パスが返される | mode: 'draft' | DRAFT_DATA_DIR 配下のパスが返されること |
| **UT-34** | `getCsvPaths` | 正常系 | 返されるオブジェクトが master と extractAll プロパティを持つ | mode: 'public' | { master: '基準pt.csv', extractAll: '抽出データ(ALL).csv' } の構造 |
| **UT-35** | `getCsvPaths` | エッジケース | mode が デフォルト値の場合、public として扱われる | mode: undefined（デフォルト） | PUBLIC_DATA_DIR 配下のパスが返されること |

## reload() テストケース

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-36** | `reload` | 正常系 | CSV ファイルを読み込み、ranking と allEmployees が生成される | mode='public', 抽出データ(ALL).csv が存在 | { ranking: Array, allEmployees: Array, departments: Object, ... } が返ること |
| **UT-37** | `reload` | 正常系 | 初回起動時、draft ディレクトリがなければ public からファイルをコピー | mode='draft', draft/ ディレクトリなし、public/ に CSV あり | draft/ ディレクトリが作成され、public/ からファイルがコピーされること |
| **UT-38** | `reload` | 正常系 | employee_master.json が無くても ALL からは作らず、社員マスタ.csv の取込を促す警告を出す（案A） | ファイル無し | `buildEmployeeMaster` 未呼び出し、警告出力 |
| **UT-39** | `reload` | 正常系 | employee_master.json が既に存在したら上書きしない | mode='draft', employee_master.json が存在、新しい CSV アップロード | 既存の employee_master.json が保全されること |
| **UT-40** | `reload` | 正常系 | unified_store.json の overrides が読み込まれ適用される | unified_store.json に overrides.employees が存在 | applyUserOverrides() に overrides が渡されること |
| **UT-41** | `reload` | 正常系 | キャッシュが cachePublic または cacheDraft に保存される | mode='public' | cachePublic に新しいキャッシュが保存されること |
| **UT-42** | `reload` | 異常系 | 抽出データ(ALL).csv が見つからない場合、警告ログを出力して継続 | 抽出データ(ALL).csv が存在しない | 警告ログが出力され、records = [] で処理が続行されること |
| **UT-43** | `reload` | 異常系 | 破損した CSV を読み込む場合、エラーログを出力して継続 | 抽出データ(ALL).csv が不正な形式 | エラーログが出力され、エラーハンドリングで処理が継続すること |
| **UT-44** | `reload` | 正常系 | 20時間未満の工番は対象外理由「20時間未満のため」が自動設定される | 工番の時間が 19時間 | records に対象FLG=0、対象外理由が設定されること |
| **UT-45** | `reload` | 正常系 | マスタの完全性が検証され、警告がログ出力される | masterValidation.ok が false | 警告メッセージが console.warn 出力されること |
| **UT-50** | `recalculateDraft` | 正常系 | 下書きの再集計では統合ストアへ書き戻さない（CSV 出力は下書きのキャッシュから作る・D-7） | 下書きを再集計 | 統合ストアへの書き込みなし |

## 本番公開前の退避（backupPublishedData / pruneOldPublishBackups）テストケース

本番公開（publishDraft）の直前に、公開側の現在のファイルを `data/backup/publish/<公開時刻>/` へ退避する処理のテストです。退避先の親フォルダと公開側は一時ディレクトリで再現し、実データには触れません。

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-51** | `backupPublishedData` | 正常系 | 公開側に存在するファイルのみ退避し、master/ 配下の構造（フォルダ）を維持して manifest.json を書き出す | 公開側に unified_store.json と master/rules.json がある。計画の1件は公開側に無い | 存在する2件がコピーされ、無い1件はコピーされない。manifest の files は `/` 区切りで記録される |
| **UT-52** | `backupPublishedData` | 正常系 | 初回公開（公開側にファイルなし）では、コピーせずフォルダと空の manifest（files: []）を作成する | 公開側が空 | 退避フォルダが作られ、ファイルはコピーされず、files が空配列 |
| **UT-53** | `backupPublishedData` | 正常系 | 退避フォルダ名は公開時刻の数字17桁（yyyyMMddHHmmssSSS）になる | publishedAt: `2026-10-29T10:05:06.789+09:00` | フォルダ名が `20261029100506789` |
| **UT-54** | `backupPublishedData` | 異常系 | コピーに失敗した場合、途中まで作った退避フォルダを削除して例外を投げる（公開は中止される） | 公開側の対象パスにファイルではなくディレクトリがある（コピー不可） | 例外が投げられ、退避先の親フォルダに何も残らない |
| **UT-55** | `pruneOldPublishBackups` | 正常系 | 退避フォルダを新しい順に30世代残し、最も古いものだけ削除する | 17桁のフォルダが31件 | 30件に減り、最も古いフォルダのみ削除される |
| **UT-56** | `pruneOldPublishBackups` | エッジケース | 17桁以外の名前（ルール用の `rules_*.json`、その他のフォルダ）は世代数の対象外で削除しない | 17桁以外のフォルダが31件、`rules_20261002164527.json`、`memo` フォルダ | 件数が減らず、すべて残る |
| **UT-57** | `pruneOldPublishBackups` | エッジケース | 退避先フォルダが存在しない場合は何もせず、例外にもしない | 退避先フォルダが未作成 | 例外なし、フォルダは作られない |
