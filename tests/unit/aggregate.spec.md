# aggregate.js テストケース仕様書

## 1. awardForRank() テストケース

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-A01** | `awardForRank` | 正常系 | デフォルトマスターで1位を判定 | `rank: 1`、`awardMaster: undefined` | `{ 賞: 'トップ賞', 賞キー: 'top' }` |
| **UT-A02** | `awardForRank` | 正常系 | デフォルトマスターで20位（金賞上限）を判定 | `rank: 20` | `{ 賞: '金賞', 賞キー: 'gold' }` |
| **UT-A03** | `awardForRank` | 正常系 | デフォルトマスターで21位（銀賞開始）を判定 | `rank: 21` | `{ 賞: '銀賞', 賞キー: 'silver' }` |
| **UT-A04** | `awardForRank` | 正常系 | デフォルトマスターで50位（銀賞上限）を判定 | `rank: 50` | `{ 賞: '銀賞', 賞キー: 'silver' }` |
| **UT-A05** | `awardForRank` | 正常系 | デフォルトマスターで51位（銅賞開始）を判定 | `rank: 51` | `{ 賞: '銅賞', 賞キー: 'bronze' }` |
| **UT-A06** | `awardForRank` | 正常系 | デフォルトマスターで100位（銅賞上限）を判定 | `rank: 100` | `{ 賞: '銅賞', 賞キー: 'bronze' }` |
| **UT-A07** | `awardForRank` | 正常系 | デフォルトマスターで101位（期待賞開始）を判定 | `rank: 101` | `{ 賞: '期待賞', 賞キー: 'expect' }` |
| **UT-A08** | `awardForRank` | 正常系 | デフォルトマスターで150位（期待賞上限）を判定 | `rank: 150` | `{ 賞: '期待賞', 賞キー: 'expect' }` |
| **UT-A09** | `awardForRank` | 正常系 | デフォルトマスターで151位以上（支給無し）を判定 | `rank: 151` | `{ 賞: '支給無し', 賞キー: 'none' }` |
| **UT-A10** | `awardForRank` | 正常系 | 大きな順位（9999位）でも支給無しと判定 | `rank: 9999` | `{ 賞: '支給無し', 賞キー: 'none' }` |
| **UT-A11** | `awardForRank` | 正常系 | カスタムマスターで2位を判定 | `rank: 2`, `awardMaster: [{ maxRank: 3, 賞: '特別賞', 賞キー: 'special' }, ...]` | `{ 賞: '特別賞', 賞キー: 'special' }` |
| **UT-A12** | `awardForRank` | 正常系 | カスタムマスターで4位（次の区分へ遷移）を判定 | `rank: 4`, `awardMaster: カスタム定義` | `{ 賞: '入賞', 賞キー: 'prize' }` |
| **UT-A13** | `awardForRank` | フォールバック | 空配列が渡された場合、デフォルトマスターにフォールバック | `rank: 1`, `awardMaster: []` | `{ 賞: 'トップ賞', 賞キー: 'top' }` |
| **UT-A14** | `awardForRank` | フォールバック | null が渡された場合、デフォルトマスターにフォールバック | `rank: 1`, `awardMaster: null` | `{ 賞: 'トップ賞', 賞キー: 'top' }` |
| **UT-A15** | `awardForRank` | フォールバック | 不正な値（文字列等）が渡された場合、デフォルトマスターにフォールバック | `rank: 1`, `awardMaster: "invalid"` | `{ 賞: 'トップ賞', 賞キー: 'top' }` |

---

## 2. getDepartmentName() テストケース

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-01** | `getDepartmentName` | 正常系 | 有効な deptCd を渡した場合、部署名を返す | `deptCd: 'D001'`, `departmentMaster.items: [{ deptCd: 'D001', deptName: '営業部' }, ...]` | `'営業部'` |
| **UT-02** | `getDepartmentName` | 正常系 | 複数の有効な deptCd に対応する部署名を返す | `deptCd: 'D002'`, マスター同上 | `'企画部'` |
| **UT-03** | `getDepartmentName` | 正常系 | 最後の項目も正確に取得できる | `deptCd: 'D003'`, マスター同上 | `'技術部'` |
| **UT-04** | `getDepartmentName` | エッジケース | deptCd が空文字列の場合、プレースホルダー「？」を返す | `deptCd: ''`, 有効なマスター | `'？'` ＋ コンソール警告出力 |
| **UT-05** | `getDepartmentName` | エッジケース | deptCd が null の場合、プレースホルダー「？」を返す | `deptCd: null` | `'？'` ＋ コンソール警告出力 |
| **UT-06** | `getDepartmentName` | エッジケース | deptCd が undefined の場合、プレースホルダー「？」を返す | `deptCd: undefined` | `'？'` ＋ コンソール警告出力 |
| **UT-07** | `getDepartmentName` | エッジケース | deptCd がスペースのみの場合、「部署マスタ未登録」を返す（スペースは有効な文字として扱われるため） | `deptCd: '   '`, 有効なマスター | `'部署マスタ未登録'` |
| **UT-08** | `getDepartmentName` | 異常系 | departmentMaster が null の場合、「部署マスタ未登録」を返す | `deptCd: 'D001'`, `departmentMaster: null` | `'部署マスタ未登録'` |
| **UT-09** | `getDepartmentName` | 異常系 | departmentMaster が undefined の場合、「部署マスタ未登録」を返す | `deptCd: 'D001'`, `departmentMaster: undefined` | `'部署マスタ未登録'` |
| **UT-10** | `getDepartmentName` | 異常系 | departmentMaster が空オブジェクト {} の場合、「部署マスタ未登録」を返す | `departmentMaster: {}` | `'部署マスタ未登録'` |
| **UT-11** | `getDepartmentName` | 異常系 | departmentMaster.items が undefined の場合、「部署マスタ未登録」を返す | `departmentMaster: { items: undefined }` | `'部署マスタ未登録'` |
| **UT-12** | `getDepartmentName` | 異常系 | departmentMaster.items が null の場合、「部署マスタ未登録」を返す | `departmentMaster: { items: null }` | `'部署マスタ未登録'` |
| **UT-13** | `getDepartmentName` | 異常系 | departmentMaster.items が空配列の場合、「部署マスタ未登録」を返す | `departmentMaster: { items: [] }` | `'部署マスタ未登録'` |
| **UT-14** | `getDepartmentName` | 異常系 | 登録されていない deptCd を検索した場合、「部署マスタ未登録」を返す | `deptCd: 'D999'`, items 内に存在しない | `'部署マスタ未登録'` ＋ コンソール情報ログ出力 |
| **UT-15** | `getDepartmentName` | エッジケース | deptCd の大文字・小文字は区別される | `deptCd: 'd001'` vs `'D001'` | `'部署マスタ未登録'` vs `'営業部'` |
| **UT-16** | `getDepartmentName` | エッジケース | deptCd の先頭末尾スペースは含まれて検索される（完全一致のため） | `deptCd: ' D001 '`, マスター内は `'D001'` | `'部署マスタ未登録'`（スペース付きで検索、完全一致しないため） |
| **UT-17** | `getDepartmentName` | 異常系 | マスター内の deptName が undefined の場合、「部署マスタ未登録」を返す | `items: [{ deptCd: 'D001', deptName: undefined }]` | `'部署マスタ未登録'` |
| **UT-18** | `getDepartmentName` | 異常系 | マスター内の deptName が null の場合、「部署マスタ未登録」を返す | `items: [{ deptCd: 'D001', deptName: null }]` | `'部署マスタ未登録'` |
| **UT-19** | `getDepartmentName` | 異常系 | マスター内の deptName が空文字列の場合、「部署マスタ未登録」を返す | `items: [{ deptCd: 'D001', deptName: '' }]` | `'部署マスタ未登録'` |
| **UT-19** | `getDepartmentName` | 複合系 | 大量の項目を含むマスターでも正確に検索できる | `items: 100件の部署定義`, `deptCd: 'D050'` | `'部署50'` |
| **UT-20** | `getDepartmentName` | 複合系 | 大量マスターで最初の項目を検索 | `deptCd: 'D001'` | `'部署1'` |
| **UT-21** | `getDepartmentName` | 複合系 | 大量マスターで最後の項目を検索 | `deptCd: 'D100'` | `'部署100'` |
| **UT-22** | `getDepartmentName` | 複合系 | 大量マスターで範囲外の項目を検索 | `deptCd: 'D101'` | `'部署マスタ未登録'` |
| **UT-23** | `getDepartmentName` | 複合系 | deptName に特殊文字や日本語を含む場合、正確に返す | `deptName: '営業部 東京'` | `'営業部 東京'` |
| **UT-24** | `getDepartmentName` | 複合系 | deptName に記号を含む場合、正確に返す | `deptName: 'R&D（研究開発）'` | `'R&D（研究開発）'` |
| **UT-25** | `getDepartmentName` | 複合系 | deptName にスラッシュを含む場合、正確に返す | `deptName: '顧客サポート/カスタマーサクセス'` | `'顧客サポート/カスタマーサクセス'` |
| **UT-26** | `getDepartmentName` | ログ検証 | deptCd が空の場合、警告ログが出力される | `deptCd: ''` | コンソール出力：`[WARNING] 部署コードが空です` |
| **UT-27** | `getDepartmentName` | ログ検証 | deptCd が未登録の場合、情報ログが出力される | `deptCd: 'D999'` （未登録） | コンソール出力：`[INFO] 部署コード D999 が department_master.json に存在しません → "部署マスタ未登録" を使用` |
| **UT-28** | `getDepartmentName` | ログ検証 | 複数回呼び出した場合でも各回ログが出力される | `getDepartmentName('D999', master1)`, `getDepartmentName('D888', master2)` | コンソール情報ログが2回出力される |

---

## 3. getManagerBonus() テストケース

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-G01** | `getManagerBonus` | 正常系 | overrides に上長加点がある場合、overrides から取得 | `empId: "E001"`, `employeeOverrides: { E001: { johoKaten: 10 } }` | `10` |
| **UT-G02** | `getManagerBonus` | 正常系 | employee_master に上長加点がある場合（overrides にない） | `empId: "E002"`, `employeeMaster: { employees: { E002: { jocho_katen: 15 } } }` | `15` |
| **UT-G03** | `getManagerBonus` | 正常系 | overrides と employee_master 両方にある場合、overrides を優先 | `empId: "E003"`, `employeeOverrides: { E003: { johoKaten: 20 } }`, `employeeMaster: { employees: { E003: { jocho_katen: 5 } } }` | `20`（overrides 優先） |
| **UT-G04** | `getManagerBonus` | 正常系 | 正の上長加点（上限値 30）を返す | `empId: "E004"`, `employeeOverrides: { E004: { johoKaten: 30 } }` | `30` |
| **UT-G05** | `getManagerBonus` | 正常系 | 負の上長加点（下限値 -30）を返す | `empId: "E005"`, `employeeOverrides: { E005: { johoKaten: -30 } }` | `-30` |
| **UT-G06** | `getManagerBonus` | 正常系 | 0 を上長加点として返す | `empId: "E006"`, `employeeOverrides: { E006: { johoKaten: 0 } }` | `0` |
| **UT-G07** | `getManagerBonus` | エッジケース | empId が空文字列の場合、0 を返す | `empId: ""` | `0` |
| **UT-G08** | `getManagerBonus` | エッジケース | empId が null の場合、0 を返す | `empId: null` | `0` |
| **UT-G09** | `getManagerBonus` | エッジケース | empId が undefined の場合、0 を返す | `empId: undefined` | `0` |
| **UT-G10** | `getManagerBonus` | 異常系 | overrides の johoKaten が NaN の場合、0 を返す | `johoKaten: NaN` | `0`（Number.isFinite チェック） |
| **UT-G11** | `getManagerBonus` | 異常系 | overrides の johoKaten が Infinity の場合、0 を返す | `johoKaten: Infinity` | `0` |
| **UT-G12** | `getManagerBonus` | 異常系 | overrides の johoKaten が -Infinity の場合、0 を返す | `johoKaten: -Infinity` | `0` |
| **UT-G13** | `getManagerBonus` | 異常系 | employee_master の jocho_katen が NaN の場合、0 を返す | `jocho_katen: NaN` | `0` |
| **UT-G14** | `getManagerBonus` | 異常系 | overrides の johoKaten が undefined の場合、デフォルト 0 を使用 | `johoKaten: undefined` | `0` |
| **UT-G15** | `getManagerBonus` | 異常系 | overrides に johoKaten プロパティが存在しない場合、デフォルト 0 を使用 | `employeeOverrides: { E012: {} }` | `0` |
| **UT-G16** | `getManagerBonus` | フォールバック | employeeOverrides が null の場合、employee_master を参照 | `employeeOverrides: null`, `employeeMaster: { employees: { E013: { jocho_katen: 5 } } }` | `5` |
| **UT-G17** | `getManagerBonus` | フォールバック | employeeOverrides が undefined の場合、employee_master を参照 | `employeeOverrides: undefined` | `5`（employee_master から） |
| **UT-G18** | `getManagerBonus` | フォールバック | employeeOverrides が空オブジェクト {} の場合、employee_master を参照 | `employeeOverrides: {}` | `12`（employee_master から） |
| **UT-G19** | `getManagerBonus` | フォールバック | employeeOverrides に該当 empId がない場合、employee_master を参照 | `empId: "E016"`, `employeeOverrides: { E999: {...} }` | `3`（employee_master から） |
| **UT-G20** | `getManagerBonus` | 異常系 | employeeMaster が null の場合、0 を返す | `employeeMaster: null` | `0` |
| **UT-G21** | `getManagerBonus` | 異常系 | employeeMaster が undefined の場合、0 を返す | `employeeMaster: undefined` | `0` |
| **UT-G22** | `getManagerBonus` | 異常系 | employeeMaster が空オブジェクト {} の場合、0 を返す | `employeeMaster: {}` | `0` |
| **UT-G23** | `getManagerBonus` | 異常系 | employeeMaster.employees が undefined の場合、0 を返す | `employeeMaster: { employees: undefined }` | `0` |
| **UT-G24** | `getManagerBonus` | 異常系 | employeeMaster.employees が null の場合、0 を返す | `employeeMaster: { employees: null }` | `0` |
| **UT-G25** | `getManagerBonus` | 異常系 | employeeMaster.employees に該当 empId がない場合、0 を返す | `empId: "E022"`, `employeeMaster: { employees: { E999: {...} } }` | `0` |
| **UT-G26** | `getManagerBonus` | デフォルト | 引数が empId のみの場合、デフォルト {} で動作 | `getManagerBonus("E023")` | `0` |
| **UT-G27** | `getManagerBonus` | デフォルト | 引数が empId と employeeOverrides のみの場合 | `getManagerBonus("E024", { E024: { johoKaten: 7 } })` | `7` |

---

## 4. isEligible() テストケース

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-E01** | `isEligible` | 正常系 | 対象FLGが「1」の場合、true を返す | `record: { 対象FLG: "1" }` | `true` |
| **UT-E02** | `isEligible` | 正常系 | 対象FLGが先頭スペース付き「 1」の場合、trim() で処理されて true を返す | `対象FLG: " 1"` | `true` |
| **UT-E03** | `isEligible` | 正常系 | 対象FLGが末尾スペース付き「1 」の場合、trim() で処理されて true を返す | `対象FLG: "1 "` | `true` |
| **UT-E04** | `isEligible` | 正常系 | 対象FLGが両側スペース付き「 1 」の場合、trim() で処理されて true を返す | `対象FLG: "  1  "` | `true` |
| **UT-E05** | `isEligible` | 正常系 | 対象FLGが数値 1 の場合、String() で文字列化されて true を返す | `対象FLG: 1`（数値） | `true` |
| **UT-E06** | `isEligible` | 正常系 | 対象FLGが「0」の場合、false を返す | `対象FLG: "0"` | `false` |
| **UT-E07** | `isEligible` | 正常系 | 対象FLGが「0 」（スペース付き）の場合、false を返す | `対象FLG: "0 "` | `false` |
| **UT-E08** | `isEligible` | 正常系 | 対象FLGが数値 0 の場合、false を返す | `対象FLG: 0`（数値） | `false` |
| **UT-E09** | `isEligible` | エッジケース | 対象FLGが null の場合、false を返す | `対象FLG: null` | `false` |
| **UT-E10** | `isEligible` | エッジケース | 対象FLGが undefined の場合、false を返す | `対象FLG: undefined` | `false` |
| **UT-E11** | `isEligible` | エッジケース | 対象FLGが空文字列「」の場合、false を返す | `対象FLG: ""` | `false` |
| **UT-E12** | `isEligible` | 異常系 | 対象FLGが「11」の場合、正確に「1」のみという条件に不一致のため false を返す | `対象FLG: "11"` | `false`（正規表現 /^1$/ で不一致） |
| **UT-E13** | `isEligible` | 異常系 | 対象FLGが「1.0」の場合、false を返す | `対象FLG: "1.0"` | `false` |
| **UT-E14** | `isEligible` | 異常系 | 対象FLGが「 10 」の場合、false を返す | `対象FLG: " 10 "` | `false` |
| **UT-E15** | `isEligible` | 異常系 | 対象FLGが「yes」の場合、false を返す | `対象FLG: "yes"` | `false` |
| **UT-E16** | `isEligible` | 異常系 | 対象FLGが「true」の場合、false を返す | `対象FLG: "true"` | `false` |
| **UT-E17** | `isEligible` | 異常系 | 対象FLGが 2 以上の数値の場合、false を返す | `対象FLG: 2`（数値） | `false` |
| **UT-E18** | `isEligible` | 異常系 | record が null の場合、エラーが発生する | `record: null` | エラー（TypeError） |
| **UT-E19** | `isEligible` | 異常系 | record が undefined の場合、エラーが発生する | `record: undefined` | エラー（TypeError） |
| **UT-E20** | `isEligible` | エッジケース | record が空オブジェクト {} で、対象FLG キーが存在しない場合、false を返す | `record: {}` | `false` |
| **UT-E21** | `isEligible` | エッジケース | record が { 対象FLG: undefined } の場合、false を返す | `対象FLG: undefined` | `false` |
| **UT-E22** | `isEligible` | 正常系 | COL.targetFlg キー（「対象FLG」）で正確にアクセスされる | `{ "対象FLG": "1" }` | `true` |
| **UT-E23** | `isEligible` | エッジケース | 誤ったキー名（例：「対象フラグ」）では認識されない場合、false を返す | `{ "対象フラグ": "1" }` | `false` |
| **UT-E24** | `isEligible` | 複合系 | 対象FLGの値が多くのスペース「   1   」の場合、true を返す | `対象FLG: "   1   "` | `true` |
| **UT-E25** | `isEligible` | 複合系 | 対象FLGの値がタブを含む「\t1\t」の場合、trim() で処理されて true を返す | `対象FLG: "\t1\t"` | `true` |
| **UT-E26** | `isEligible` | 複合系 | 対象FLGの値が改行を含む「\n1」の場合、trim() で処理されて true を返す | `対象FLG: "\n1"` | `true` |
| **UT-E27** | `isEligible` | 複合系 | 複数の工番を持つレコードでも、対象FLG フィールドだけが検査される | `record: { 工番: "W001", 社員番号: "E001", 対象FLG: "1" }` | `true` |

---

## 5. createTargetJudge() テストケース

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-C01** | `createTargetJudge` | 正常系 | 正常な unifiedStore で、3つのメソッドを持つオブジェクトが返される | `unifiedStore: { masters: { targetFlags: {} }, overrides: { projects: {} } }` | `isEmployeeTarget`, `isWorkTarget`, `getManagerBonus` メソッドを持つオブジェクト |
| **UT-C02** | `createTargetJudge` | 異常系 | unifiedStore が null の場合、エラーが発生する | `unifiedStore: null` | `Error: createTargetJudge: unifiedStore structure is invalid` |
| **UT-C03** | `createTargetJudge` | 異常系 | unifiedStore が undefined の場合、エラーが発生する | `unifiedStore: undefined` | `Error: createTargetJudge: unifiedStore structure is invalid` |
| **UT-C04** | `createTargetJudge` | 異常系 | unifiedStore.masters が undefined の場合、エラーが発生する | `unifiedStore: { masters: undefined, overrides: {} }` | `Error: createTargetJudge: unifiedStore structure is invalid` |
| **UT-C05** | `createTargetJudge` | 異常系 | unifiedStore.overrides が undefined の場合、エラーが発生する | `unifiedStore: { masters: {}, overrides: undefined }` | `Error: createTargetJudge: unifiedStore structure is invalid` |
| **UT-C06** | `createTargetJudge` | フォールバック | unifiedStore.masters.targetFlags が undefined の場合、空オブジェクトで初期化される | `targetFlags: undefined` | 社員が存在しないため isEmployeeTarget() でデフォルト true を返す |
| **UT-C07** | `createTargetJudge` | フォールバック | unifiedStore.overrides.projects が undefined の場合、空オブジェクトで初期化される | `projects: undefined` | CSV値で isWorkTarget() を判定 |
| **UT-C08** | `createTargetJudge` | 正常系 | unifiedStore.masters が空オブジェクト {} の場合、エラーなく初期化される | `masters: {}` | 3つのメソッドを持つオブジェクトが返される |

### 5-1. isEmployeeTarget() メソッドのテストケース

| ケースID | 対象メソッド | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-E01** | `isEmployeeTarget` | 正常系 | targetFlags に該当社員が存在し、isTarget が true の場合、true を返す | `targetFlags: { E001: { isTarget: true } }`, `empNo: "E001"` | `true` |
| **UT-E02** | `isEmployeeTarget` | 正常系 | targetFlags に該当社員が存在し、isTarget が false の場合、false を返す | `targetFlags: { E002: { isTarget: false } }`, `empNo: "E002"` | `false` |
| **UT-E03** | `isEmployeeTarget` | 正常系 | targetFlags に該当社員が存在しない場合、デフォルト true を返す | `targetFlags: { E001: {...} }`, `empNo: "E999"`（存在しない） | `true` |
| **UT-E04** | `isEmployeeTarget` | エッジケース | targetFlags が空オブジェクト {} の場合、デフォルト true を返す | `targetFlags: {}`, `empNo: "E001"` | `true` |
| **UT-E05** | `isEmployeeTarget` | エッジケース | targetFlags に社員がありますが、isTarget が undefined の場合、true を返す（!== false） | `isTarget: undefined` | `true` |
| **UT-E06** | `isEmployeeTarget` | エッジケース | targetFlags に社員がありますが、isTarget が null の場合、true を返す（!== false） | `isTarget: null` | `true` |
| **UT-E07** | `isEmployeeTarget` | エッジケース | targetFlags に社員がありますが、isTarget が 0 の場合、true を返す（0 !== false） | `isTarget: 0` | `true` |
| **UT-E08** | `isEmployeeTarget` | 複合系 | 複数の社員が targetFlags に登録されている場合、各々を正確に判定できる | `targetFlags: { E001: { isTarget: true }, E002: { isTarget: false }, E003: {...} }` | 各社員ごとに正確に true/false を返す |

### 5-2. isWorkTarget() メソッドのテストケース

| ケースID | 対象メソッド | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-W01** | `isWorkTarget` | 正常系 | projectOverrides に設定があり、isTarget が true の場合、true を返す（overrides 優先） | `projectOverrides: { W001: { E001: { isTarget: true } } }`, `csvIsEligible: "0"` | `true`（overrides が優先） |
| **UT-W02** | `isWorkTarget` | 正常系 | projectOverrides に設定があり、isTarget が false の場合、false を返す（overrides 優先） | `projectOverrides: { W001: { E002: { isTarget: false } } }`, `csvIsEligible: "1"` | `false`（overrides が優先） |
| **UT-W03** | `isWorkTarget` | 正常系 | projectOverrides に設定がなく、csvIsEligible が "1" の場合、true を返す | `projectOverrides: {}`, `csvIsEligible: "1"` | `true` |
| **UT-W04** | `isWorkTarget` | 正常系 | projectOverrides に設定がなく、csvIsEligible が "0" の場合、false を返す | `projectOverrides: {}`, `csvIsEligible: "0"` | `false` |
| **UT-W05** | `isWorkTarget` | 正常系 | projectOverrides に該当社員がなく、csvIsEligible が "1" の場合、true を返す | `projectOverrides: { W001: { E999: {...} } }`, `empNo: "E001"` | `true`（CSV値で判定） |
| **UT-W06** | `isWorkTarget` | 正常系 | projectOverrides の projects に該当工番がない場合、CSV値で判定する | `projectOverrides: { W001: { E001: { isTarget: false } } }`, `workNo: "W002"` | `true`（異なる工番なので CSV値） |
| **UT-W07** | `isWorkTarget` | 正常系 | projectOverrides が空の場合、CSV値で判定する | `projectOverrides: {}` | CSV値（csvIsEligible === "1"）に従う |
| **UT-W08** | `isWorkTarget` | エッジケース | csvIsEligible が null の場合、false を返す | `csvIsEligible: null` | `false` |
| **UT-W09** | `isWorkTarget` | エッジケース | csvIsEligible が undefined の場合、false を返す | `csvIsEligible: undefined` | `false` |
| **UT-W10** | `isWorkTarget` | エッジケース | projectOverrides の isTarget が undefined の場合、true を返す（undefined !== false） | `isTarget: undefined` | `true` |
| **UT-W11** | `isWorkTarget` | エッジケース | projectOverrides の isTarget が null の場合、true を返す（null !== false） | `isTarget: null` | `true` |
| **UT-W12** | `isWorkTarget` | 異常系 | projectOverrides の projects プロパティがない場合、CSV値で判定する | `projectOverrides: { W001: { E001: {} } }` | CSV値で判定 |
| **UT-W13** | `isWorkTarget` | 異常系 | csvIsEligible が "1" 以外（"2", "yes" など）の場合、false を返す | `csvIsEligible: "2"` / `"yes"` / `""` | `false` |

### 5-3. createTargetJudge 内の getManagerBonus() メソッドのテストケース

| ケースID | 対象メソッド | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-MB01** | `getManagerBonus` | 正常系 | targetFlags に該当社員がいて、johoKaten が設定されている場合、その値を返す | `targetFlags: { E001: { johoKaten: 10 } }`, `empNo: "E001"` | `10` |
| **UT-MB02** | `getManagerBonus` | 正常系 | targetFlags に該当社員がいるが、johoKaten が未設定の場合、0 を返す | `targetFlags: { E002: { isTarget: true } }` | `0` |
| **UT-MB03** | `getManagerBonus` | 正常系 | targetFlags に該当社員がいない場合、0 を返す | `targetFlags: { E001: { johoKaten: 5 } }`, `empNo: "E999"` | `0` |
| **UT-MB04** | `getManagerBonus` | エッジケース | targetFlags が空の場合、0 を返す | `targetFlags: {}` | `0` |
| **UT-MB05** | `getManagerBonus` | 異常系 | targetFlags の社員データが null の場合、0 を返す | `targetFlags: { E005: null }` | `0` |
| **UT-MB06** | `getManagerBonus` | エッジケース | johoKaten が 0 の場合、0 を返す（truthy チェックで 0 は false） | `johoKaten: 0` | `0` |
| **UT-MB07** | `getManagerBonus` | 正常系 | johoKaten が負の値の場合、その値を返す | `johoKaten: -15` | `-15` |
| **UT-MB08** | `getManagerBonus` | 異常系 | johoKaten が空文字列の場合、0 を返す（truthy チェック） | `johoKaten: ""` | `0` |
| **UT-MB09** | `getManagerBonus` | 複合系 | 複数の社員の上長加点を各々取得できる | `targetFlags: { E001: { johoKaten: 10 }, E002: { johoKaten: 20 }, E003: {...} }` | 各社員ごとの上長加点を返す |

### 5-4. クロスファンクショナルテスト

| ケースID | 対象 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-CF01** | 複数メソッド | 複合系 | createTargetJudge で生成された judge オブジェクトの各メソッドが独立して動作する | `isEmployeeTarget: true`, `isWorkTarget（projectOverrides）: false`, `getManagerBonus: 5` | 各メソッドが独立して正確に動作 |
| **UT-CF02** | 複数インスタンス | 複合系 | 異なる unifiedStore で複数の judge インスタンスを生成しても、相互に干渉しない | `judge1.isEmployeeTarget('E001'): true`, `judge2.isEmployeeTarget('E001'): false` | 各インスタンスが独立した状態を保持 |

---

## 6. buildRanking() テストケース

| ケースID | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- |
| **UT-BR-01** | 正常系 | 対象工番のみの社員1名でランキング計算 | records: [{社員番号: "E001", 工番: "W001", 対象FLG: "1", 対工期: "80", 総労働時間: 100, ...}], employeeMaster: {employees: {E001: {emp_name: "太郎", dept_cd: "D001", target_type: "対象"}}} | 順位1、社員名「太郎」、品質pt>0、生産性=100、不備=false |
| **UT-BR-02** | 正常系 | 対象外工番のみの社員でランキング計算 | records: [{社員番号: "E002", 工番: "W002", 対象FLG: "0", 総労働時間: 50, ...}] | 不備: true、品質: 0、生産性: 0、収益力: 0 |
| **UT-BR-03** | 正常系 | 対象工番と対象外工番の混在 | records: [{E001, W001, 対象FLG: "1", 総労働時間: 100}, {E001, W002, 対象FLG: "0", 総労働時間: 50}] | E001の生産性 = (100 / 150) * 100 = 66.67、不備=false |
| **UT-BR-04** | 正常系 | 複数社員のランキング計算＋同点処理 | records: 2社員で同じ合計pt、employeeMaster: {employees: {E001: {...}, E002: {...}}} | 両社員の順位が同じ値、次の社員の順位がスキップ |
| **UT-BR-05** | 正常系 | 上長加点の加算 | records: [{E001, ...}], employeeOverrides: {E001: {johoKaten: 10}}, employeeMaster: {employees: {E001: {...}}} | E001の合計 = 品質 + 生産性 + 収益力 + 10 |
| **UT-BR-06** | 正常系 | 賞判定の付与 | ranking: [1位から150位の社員データ] | 1位: トップ賞、20位: 金賞、50位: 銀賞、100位: 銅賞、150位: 期待賞 |
| **UT-BR-07** | エッジケース | 空のレコード配列 | records: [], masters: {quality: [], scale: [], awards: []} | [] が返ること |
| **UT-BR-08** | エッジケース | 社員マスタに存在しない社員 | records: [{社員番号: "E999", ...}], employeeMaster: {...}（E999なし） | E999が処理対象外となるか、空文字列で処理 |
| **UT-BR-09** | エッジケース | 対工期が空欄・非数値 | records: [{対工期: "", ...}, {対工期: "#DIV/0!", ...}] | 対工期を 0 として計算、またはスキップ |
| **UT-BR-10** | 正常系 | 生産性計算（対象時間/全時間）| records: [{E001, W001, 対象FLG: "1", 総労働時間: 100}, {E001, W002, 対象FLG: "0", 総労働時間: 50}] | 生産性 = (100 / 150) * 100 = 66.67% |
| **UT-BR-11** | 正常系 | 品質ポイント計算（平均対工期からマスタ参照） | records: [{対工期: "60%"}, {対工期: "80%"}], masters: {quality: [...]} | 平均対工期 = 70%、該当する品質ptを取得 |
| **UT-BR-12** | 正常系 | 収益力計算（収益金額の合計からマスタ参照） | records: [{収益金額: 100000}, {収益金額: 150000}], masters: {scale: [...]} | 合計 250000円、該当する収益力ptを取得 |
| **UT-BR-13** | 正常系 | 後方互換性：旧形式の引数で呼び出し | buildRanking(records, masters, excludedIds, allWorks, ..., 13個の引数) | 新形式と同じ結果が返ること |
| **UT-BR-14** | 正常系 | allWorksWithHours ベースの処理フロー | allWorksWithHoursMap: Map<empId, Map<workNo, {工番名, 時間}>> | 対象工番の計算が正確に行われること |
| **UT-BR-15** | エッジケース | allWorksWithHours が空 Map | allWorksWithHoursMap: Map() （空） | フォールバック：records ベースの処理 |
| **UT-BR-16** | 正常系 | projectOverrides による対象/対象外上書き | projectOverridesMap: Map<workNo, {empId: {isTarget: false}}} | overridesが優先され、CSVの対象FLGを上書き |
| **UT-BR-17** | 正常系 | projectOverrides による対工期上書き | projectOverridesMap: Map<workNo, {empId: {progress: 75}}} | 対工期が75%に変更、品質ptが再計算 |
| **UT-BR-18** | 正常系 | 部署マスタから部署名を参照 | departmentMaster: {items: [{deptCd: "D001", deptName: "営業部"}]}, records: [{部署コード: "D001"}] | 部署名「営業部」がランキングに含まれること |
| **UT-BR-19** | 正常系 | ツールチップ用の targetDetails 統計値計算 | records: [対象工番データ] | targetDetails.items、targetDetails.avgProgress、targetDetails.qualityPoints が計算される |
| **UT-BR-20** | 正常系 | 小数2桁丸め（round2）の正確性 | 品質: 66.667、生産性: 83.334、収益力: 44.445 | 品質: 66.67、生産性: 83.33、収益力: 44.45 に丸められること |

---

## テスト実行方法

```bash
# 全テスト実行
npm test

# aggregate.js のテストのみ実行
npm test tests/unit/aggregate.test.js

# 特定のテストケース実行（例：getDepartmentName のテストのみ）
npm test -- --testNamePattern="getDepartmentName"

# カバレッジ確認
npm test -- --coverage
```

---

## 更新履歴

| バージョン | 更新日 | 内容 |
| :--- | :--- | :--- |
| v3.0 | 2026-10-05 | createTargetJudge（47件：初期化8件 + isEmployeeTarget 8件 + isWorkTarget 13件 + getManagerBonus 9件 + クロス2件）のテストケースを追加（計 128件） |
| v2.0 | 2026-10-05 | getManagerBonus（27件）+ isEligible（27件）のテストケースを追加（計 81件） |
| v1.0 | 2026-10-05 | 初版作成（awardForRank 15件 + getDepartmentName 18件 = 計 33件のテストケースを網羅） |
