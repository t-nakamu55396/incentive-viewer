# aggregate.js テストケース仕様書

## 1. awardForRank() テストケース

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-A01** | `awardForRank` | 正常系 | デフォルトマスターで1位を判定 | `rank: 1`、`awardMaster: 未定義（undefined）` | `{ 賞: 'トップ賞', 賞キー: 'top' }` |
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
| **UT-A13** | `awardForRank` | フォールバック | 空配列が渡された場合、デフォルトマスターにフォールバック（フォールバック処理） | `rank: 1`, `awardMaster: []` | `{ 賞: 'トップ賞', 賞キー: 'top' }` |
| **UT-A14** | `awardForRank` | フォールバック | 未設定（null）が渡された場合、デフォルトマスターにフォールバック（フォールバック処理） | `rank: 1`, `awardMaster: 未設定（null）` | `{ 賞: 'トップ賞', 賞キー: 'top' }` |
| **UT-A15** | `awardForRank` | フォールバック | 不正な値（文字列等）が渡された場合、デフォルトマスターにフォールバック（フォールバック処理） | `rank: 1`, `awardMaster: "invalid"` | `{ 賞: 'トップ賞', 賞キー: 'top' }` |

---

## 2. getDepartmentName() テストケース

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-01** | `getDepartmentName` | 正常系 | 有効な部署コード（deptCd）を渡した場合、部署名を返す | `deptCd: 'D001'`（部署コード）、`departmentMaster.items: [{ deptCd: 'D001', deptName: '営業部' }, ...]` | `'営業部'` |
| **UT-02** | `getDepartmentName` | 正常系 | 複数の有効な部署コード（deptCd）に対応する部署名を返す | `deptCd: 'D002'`（部署コード）、マスター同上 | `'企画部'` |
| **UT-03** | `getDepartmentName` | 正常系 | 最後の項目も正確に取得できる | `deptCd: 'D003'`（部署コード）、マスター同上 | `'技術部'` |
| **UT-04** | `getDepartmentName` | エッジケース | 部署コード（deptCd）が空文字列の場合、プレースホルダー「？」を返す | `deptCd: ''`（空文字列）、有効なマスター | `'？'` ＋ コンソール警告ログ（[WARNING]） |
| **UT-05** | `getDepartmentName` | エッジケース | 部署コード（deptCd）が未設定（null）の場合、プレースホルダー「？」を返す | `deptCd: 未設定（null）` | `'？'` ＋ コンソール警告ログ（[WARNING]） |
| **UT-06** | `getDepartmentName` | エッジケース | 部署コード（deptCd）が未定義（undefined）の場合、プレースホルダー「？」を返す | `deptCd: 未定義（undefined）` | `'？'` ＋ コンソール警告ログ（[WARNING]） |
| **UT-07** | `getDepartmentName` | エッジケース | 部署コード（deptCd）がスペースのみの場合、「部署マスタ未登録」を返す（スペースは有効な文字として扱われるため） | `deptCd: '   '`（スペース）、有効なマスター | `'部署マスタ未登録'` |
| **UT-08** | `getDepartmentName` | 異常系 | 部署マスタが未設定（null）の場合、「部署マスタ未登録」を返す | `deptCd: 'D001'`、`departmentMaster: 未設定（null）` | `'部署マスタ未登録'` |
| **UT-09** | `getDepartmentName` | 異常系 | 部署マスタが未定義（undefined）の場合、「部署マスタ未登録」を返す | `deptCd: 'D001'`、`departmentMaster: 未定義（undefined）` | `'部署マスタ未登録'` |
| **UT-10** | `getDepartmentName` | 異常系 | 部署マスタが空オブジェクト（{}）の場合、「部署マスタ未登録」を返す | `departmentMaster: {}`（空オブジェクト） | `'部署マスタ未登録'` |
| **UT-11** | `getDepartmentName` | 異常系 | 部署マスタの items が未定義（undefined）の場合、「部署マスタ未登録」を返す | `departmentMaster: { items: 未定義（undefined） }` | `'部署マスタ未登録'` |
| **UT-12** | `getDepartmentName` | 異常系 | 部署マスタの items が未設定（null）の場合、「部署マスタ未登録」を返す | `departmentMaster: { items: 未設定（null） }` | `'部署マスタ未登録'` |
| **UT-13** | `getDepartmentName` | 異常系 | 部署マスタの items が空配列の場合、「部署マスタ未登録」を返す | `departmentMaster: { items: []}`（空配列） | `'部署マスタ未登録'` |
| **UT-14** | `getDepartmentName` | 異常系 | 登録されていない部署コード（deptCd）を検索した場合、「部署マスタ未登録」を返す | `deptCd: 'D999'`（部署コード、未登録）、items 内に存在しない | `'部署マスタ未登録'` ＋ コンソール情報ログ（[INFO]）出力 |
| **UT-15** | `getDepartmentName` | エッジケース | 部署コード（deptCd）の大文字・小文字は区別される | `deptCd: 'd001'` vs `'D001'`（部署コード） | `'部署マスタ未登録'` vs `'営業部'` |
| **UT-16** | `getDepartmentName` | エッジケース | 部署コード（deptCd）の先頭末尾スペースは含まれて検索される（完全一致のため） | `deptCd: ' D001 '`（部署コード、スペース付き）、マスター内は `'D001'` | `'部署マスタ未登録'`（スペース付きで検索、完全一致しないため） |
| **UT-17** | `getDepartmentName` | 異常系 | マスター内の部署名が未定義（undefined）の場合、「部署マスタ未登録」を返す | `items: [{ deptCd: 'D001', deptName: 未定義（undefined） }]` | `'部署マスタ未登録'` |
| **UT-18** | `getDepartmentName` | 異常系 | マスター内の部署名が未設定（null）の場合、「部署マスタ未登録」を返す | `items: [{ deptCd: 'D001', deptName: 未設定（null） }]` | `'部署マスタ未登録'` |
| **UT-19** | `getDepartmentName` | 異常系 | マスター内の部署名が空文字列の場合、「部署マスタ未登録」を返す | `items: [{ deptCd: 'D001', deptName: ''`（空文字列）`}]` | `'部署マスタ未登録'` |
| **UT-29** | `getDepartmentName` | 複合系 | 大量の項目を含むマスターでも正確に検索できる | `items: 100件の部署定義`、`deptCd: 'D050'`（部署コード） | `'部署50'` |
| **UT-20** | `getDepartmentName` | 複合系 | 大量マスターで最初の項目を検索 | `deptCd: 'D001'`（部署コード） | `'部署1'` |
| **UT-21** | `getDepartmentName` | 複合系 | 大量マスターで最後の項目を検索 | `deptCd: 'D100'`（部署コード） | `'部署100'` |
| **UT-22** | `getDepartmentName` | 複合系 | 大量マスターで範囲外の項目を検索 | `deptCd: 'D101'`（部署コード、未登録） | `'部署マスタ未登録'` |
| **UT-23** | `getDepartmentName` | 複合系 | 部署名に特殊文字や日本語を含む場合、正確に返す | `deptName: '営業部 東京'`（部署名） | `'営業部 東京'` |
| **UT-24** | `getDepartmentName` | 複合系 | 部署名に記号を含む場合、正確に返す | `deptName: 'R&D（研究開発）'`（部署名） | `'R&D（研究開発）'` |
| **UT-25** | `getDepartmentName` | 複合系 | 部署名にスラッシュを含む場合、正確に返す | `deptName: '顧客サポート/カスタマーサクセス'`（部署名） | `'顧客サポート/カスタマーサクセス'` |
| **UT-26** | `getDepartmentName` | ログ検証 | 部署コード（deptCd）が空の場合、警告ログが出力される | `deptCd: ''`（空文字列） | コンソール出力：`[WARNING] 部署コードが空です` |
| **UT-27** | `getDepartmentName` | ログ検証 | 部署コード（deptCd）が未登録の場合、情報ログが出力される | `deptCd: 'D999'`（部署コード、未登録） | コンソール出力：`[INFO] 部署コード D999 が department_master.json に存在しません → "部署マスタ未登録" を使用` |
| **UT-28** | `getDepartmentName` | ログ検証 | 複数回呼び出した場合でも各回ログが出力される | `getDepartmentName('D999', master1)`、`getDepartmentName('D888', master2)`（複数の部署コード） | コンソール情報ログ（[INFO]）が2回出力される |

---

## 3. getManagerBonus() テストケース

**注記**: getManagerBonus() は以下のフィールド名の両方をサポートしています
- 画面入力（overrides）: `jocho_katen`（中点あり、unified_store 実装形式）および `johoKaten`（中点なし、テスト互換性形式）
- 社員マスタ（employee_master.json）: `jocho_katen`（中点あり）

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-G01** | `getManagerBonus` | 正常系 | 画面入力（overrides）に上長加点がある場合、画面入力から取得 | `empId: "E001"`（社員番号）、`employeeOverrides: { E001: { jocho_katen: 10 } }`（画面入力、実装形式）、または `johoKaten: 10`（テスト形式） | `10` |
| **UT-G02** | `getManagerBonus` | 正常系 | 社員マスタに上長加点がある場合（画面入力にない） | `empId: "E002"`（社員番号）、`employeeMaster: { employees: { E002: { jocho_katen: 15 } } }`（社員マスタ形式） | `15` |
| **UT-G03** | `getManagerBonus` | 正常系 | 画面入力（overrides）と社員マスタ両方にある場合、画面入力を優先 | `empId: "E003"`（社員番号）、`employeeOverrides: { E003: { johoKaten: 20 } }`（画面入力、優先）、`employeeMaster: { employees: { E003: { jocho_katen: 5 } } }` | `20`（画面入力優先） |
| **UT-G04** | `getManagerBonus` | 正常系 | 正の上長加点（上限値 30）を返す | `empId: "E004"`（社員番号）、`employeeOverrides: { E004: { johoKaten: 30 } }`（画面入力） | `30` |
| **UT-G05** | `getManagerBonus` | 正常系 | 負の上長加点（下限値 -30）を返す | `empId: "E005"`（社員番号）、`employeeOverrides: { E005: { johoKaten: -30 } }`（画面入力） | `-30` |
| **UT-G06** | `getManagerBonus` | 正常系 | 0 を上長加点として返す | `empId: "E006"`（社員番号）、`employeeOverrides: { E006: { johoKaten: 0 } }`（画面入力） | `0` |
| **UT-G07** | `getManagerBonus` | エッジケース | 社員番号（empId）が空文字列の場合、0 を返す | `empId: ""`（空文字列） | `0` |
| **UT-G08** | `getManagerBonus` | エッジケース | 社員番号（empId）が未設定（null）の場合、0 を返す | `empId: 未設定（null）` | `0` |
| **UT-G09** | `getManagerBonus` | エッジケース | 社員番号（empId）が未定義（undefined）の場合、0 を返す | `empId: 未定義（undefined）` | `0` |
| **UT-G10** | `getManagerBonus` | 異常系 | 画面入力の上長加点が NaN の場合、0 を返す | `johoKaten: NaN`（画面入力） | `0`（Number.isFinite チェック） |
| **UT-G11** | `getManagerBonus` | 異常系 | 画面入力の上長加点が Infinity の場合、0 を返す | `johoKaten: Infinity`（画面入力） | `0` |
| **UT-G28** | `getManagerBonus` | 正常系 | 画面入力に johoKaten と jocho_katen が両方ある場合、johoKaten を優先する | `{ johoKaten: 7, jocho_katen: 3 }` | `7` |
| **UT-G29** | `getManagerBonus` | 正常系 | 画面入力が旧キー jocho_katen のみの場合、その値を返す | `{ jocho_katen: -4 }` | `-4` |
| **UT-G12** | `getManagerBonus` | 異常系 | 画面入力の上長加点が -Infinity の場合、0 を返す | `johoKaten: -Infinity`（画面入力） | `0` |
| **UT-G13** | `getManagerBonus` | 異常系 | 社員マスタの上長加点が NaN の場合、0 を返す | `jocho_katen: NaN` | `0` |
| **UT-G14** | `getManagerBonus` | 異常系 | 画面入力の上長加点が未定義（undefined）の場合、デフォルト 0 を使用 | `johoKaten: 未定義（undefined）`（画面入力） | `0` |
| **UT-G15** | `getManagerBonus` | 異常系 | 画面入力に上長加点プロパティが存在しない場合、デフォルト 0 を使用 | `employeeOverrides: { E012: {}}`（画面入力、プロパティなし） | `0` |
| **UT-G16** | `getManagerBonus` | フォールバック | 画面入力（employeeOverrides）が未設定（null）の場合、社員マスタを参照 | `employeeOverrides: 未設定（null）`（フォールバック）、`employeeMaster: { employees: { E013: { jocho_katen: 5 } } }` | `5`（社員マスタ参照） |
| **UT-G17** | `getManagerBonus` | フォールバック | 画面入力（employeeOverrides）が未定義（undefined）の場合、社員マスタを参照 | `employeeOverrides: 未定義（undefined）`（フォールバック） | `5`（社員マスタから参照） |
| **UT-G18** | `getManagerBonus` | フォールバック | 画面入力（employeeOverrides）が空オブジェクト（{}）の場合、社員マスタを参照 | `employeeOverrides: {}`（空、フォールバック） | `12`（社員マスタから参照） |
| **UT-G19** | `getManagerBonus` | フォールバック | 画面入力に該当社員番号（empId）がない場合、社員マスタを参照 | `empId: "E016"`（社員番号）、`employeeOverrides: { E999: {...} }`（画面入力、該当なし、フォールバック） | `3`（社員マスタから参照） |
| **UT-G20** | `getManagerBonus` | 異常系 | 社員マスタが未設定（null）の場合、0 を返す | `employeeMaster: 未設定（null）` | `0` |
| **UT-G21** | `getManagerBonus` | 異常系 | 社員マスタが未定義（undefined）の場合、0 を返す | `employeeMaster: 未定義（undefined）` | `0` |
| **UT-G22** | `getManagerBonus` | 異常系 | 社員マスタが空オブジェクト（{}）の場合、0 を返す | `employeeMaster: {}`（空オブジェクト） | `0` |
| **UT-G23** | `getManagerBonus` | 異常系 | 社員マスタの employees が未定義（undefined）の場合、0 を返す | `employeeMaster: { employees: 未定義（undefined） }` | `0` |
| **UT-G24** | `getManagerBonus` | 異常系 | 社員マスタの employees が未設定（null）の場合、0 を返す | `employeeMaster: { employees: 未設定（null） }` | `0` |
| **UT-G25** | `getManagerBonus` | 異常系 | 社員マスタの employees に該当社員番号がない場合、0 を返す | `empId: "E022"`（社員番号）、`employeeMaster: { employees: { E999: {...} } }`（マスタに該当なし） | `0` |
| **UT-G26** | `getManagerBonus` | デフォルト | 引数が社員番号（empId）のみの場合、デフォルト {} で動作 | `getManagerBonus("E023")`（社員番号のみ） | `0` |
| **UT-G27** | `getManagerBonus` | デフォルト | 引数が社員番号（empId）と画面入力（employeeOverrides）のみの場合 | `getManagerBonus("E024", { E024: { johoKaten: 7 } })`（社員番号と画面入力） | `7` |

---

## 4. isEligible() テストケース

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-E01** | `isEligible` | 正常系 | 対象フラグが「1」の場合、true を返す | `record: { 対象FLG: "1" }`（対象フラグ） | `true` |
| **UT-E02** | `isEligible` | 正常系 | 対象フラグが先頭スペース付き「 1」の場合、trim() で処理されて true を返す | `対象FLG: " 1"`（対象フラグ、スペース付き、trim処理） | `true` |
| **UT-E03** | `isEligible` | 正常系 | 対象フラグが末尾スペース付き「1 」の場合、trim() で処理されて true を返す | `対象FLG: "1 "`（対象フラグ、スペース付き、trim処理） | `true` |
| **UT-E04** | `isEligible` | 正常系 | 対象フラグが両側スペース付き「 1 」の場合、trim() で処理されて true を返す | `対象FLG: "  1  "`（対象フラグ、両側スペース、trim処理） | `true` |
| **UT-E05** | `isEligible` | 正常系 | 対象フラグが数値 1 の場合、String() で文字列化されて true を返す | `対象FLG: 1`（対象フラグ、数値） | `true` |
| **UT-E06** | `isEligible` | 正常系 | 対象フラグが「0」の場合、false を返す | `対象FLG: "0"`（対象フラグ） | `false` |
| **UT-E07** | `isEligible` | 正常系 | 対象フラグが「0 」（スペース付き）の場合、false を返す | `対象FLG: "0 "`（対象フラグ、スペース付き） | `false` |
| **UT-E08** | `isEligible` | 正常系 | 対象フラグが数値 0 の場合、false を返す | `対象FLG: 0`（対象フラグ、数値） | `false` |
| **UT-E09** | `isEligible` | エッジケース | 対象フラグが未設定（null）の場合、false を返す | `対象FLG: 未設定（null）` | `false` |
| **UT-E10** | `isEligible` | エッジケース | 対象フラグが未定義（undefined）の場合、false を返す | `対象FLG: 未定義（undefined）` | `false` |
| **UT-E11** | `isEligible` | エッジケース | 対象フラグが空文字列の場合、false を返す | `対象FLG: ""`（空文字列） | `false` |
| **UT-E12** | `isEligible` | 異常系 | 対象フラグが「11」の場合、正確に「1」のみという条件に不一致のため false を返す | `対象FLG: "11"`（対象フラグ） | `false`（正規表現 /^1$/ で不一致） |
| **UT-E13** | `isEligible` | 異常系 | 対象フラグが「1.0」の場合、false を返す | `対象FLG: "1.0"`（対象フラグ） | `false` |
| **UT-E14** | `isEligible` | 異常系 | 対象フラグが「 10 」の場合、false を返す | `対象FLG: " 10 "`（対象フラグ、スペース付き） | `false` |
| **UT-E15** | `isEligible` | 異常系 | 対象フラグが「yes」の場合、false を返す | `対象FLG: "yes"`（対象フラグ） | `false` |
| **UT-E16** | `isEligible` | 異常系 | 対象フラグが「true」の場合、false を返す | `対象FLG: "true"`（対象フラグ） | `false` |
| **UT-E17** | `isEligible` | 異常系 | 対象フラグが 2 以上の数値の場合、false を返す | `対象FLG: 2`（対象フラグ、数値） | `false` |
| **UT-E18** | `isEligible` | 異常系 | レコードが未設定（null）の場合、エラーが発生する | `record: 未設定（null）` | エラー（TypeError） |
| **UT-E19** | `isEligible` | 異常系 | レコードが未定義（undefined）の場合、エラーが発生する | `record: 未定義（undefined）` | エラー（TypeError） |
| **UT-E20** | `isEligible` | エッジケース | レコードが空オブジェクト（{}）で、対象フラグキーが存在しない場合、false を返す | `record: {}`（空オブジェクト） | `false` |
| **UT-E21** | `isEligible` | エッジケース | レコードが { 対象FLG: undefined } の場合、false を返す | `対象FLG: 未定義（undefined）` | `false` |
| **UT-E22** | `isEligible` | 正常系 | COL.targetFlg キー（「対象FLG」）で正確にアクセスされる | `{ "対象FLG": "1" }`（対象フラグキー） | `true` |
| **UT-E23** | `isEligible` | エッジケース | 誤ったキー名（例：「対象フラグ」）では認識されない場合、false を返す | `{ "対象フラグ": "1" }`（誤ったキー名） | `false` |
| **UT-E24** | `isEligible` | 複合系 | 対象フラグの値が多くのスペース「   1   」の場合、true を返す | `対象FLG: "   1   "`（対象フラグ、多くのスペース） | `true` |
| **UT-E25** | `isEligible` | 複合系 | 対象フラグの値がタブを含む場合、trim() で処理されて true を返す | `対象FLG: "\t1\t"`（対象フラグ、タブ含む、trim処理） | `true` |
| **UT-E26** | `isEligible` | 複合系 | 対象フラグの値が改行を含む場合、trim() で処理されて true を返す | `対象FLG: "\n1"`（対象フラグ、改行含む、trim処理） | `true` |
| **UT-E27** | `isEligible` | 複合系 | 複数の工番を持つレコードでも、対象フラグフィールドだけが検査される | `record: { 工番: "W001", 社員番号: "E001", 対象FLG: "1" }`（複数フィールド） | `true` |

---

## 5. createTargetJudge() テストケース

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-C01** | `createTargetJudge` | 正常系 | 正常なデータストア（unifiedStore）で、3つのメソッドを持つオブジェクトが返される | `unifiedStore: { masters: { targetFlags: {} }, overrides: { projects: {} } }`（データストア） | `isEmployeeTarget`、`isWorkTarget`、`getManagerBonus` メソッドを持つオブジェクト |
| **UT-C02** | `createTargetJudge` | 異常系 | データストア（unifiedStore）が未設定（null）の場合、エラーが発生する | `unifiedStore: 未設定（null）` | `Error: createTargetJudge: unifiedStore structure is invalid` |
| **UT-C03** | `createTargetJudge` | 異常系 | データストア（unifiedStore）が未定義（undefined）の場合、エラーが発生する | `unifiedStore: 未定義（undefined）` | `Error: createTargetJudge: unifiedStore structure is invalid` |
| **UT-C04** | `createTargetJudge` | 異常系 | データストアのマスタ定義が未定義（undefined）の場合、エラーが発生する | `unifiedStore: { masters: 未定義（undefined）、overrides: {} }` | `Error: createTargetJudge: unifiedStore structure is invalid` |
| **UT-C05** | `createTargetJudge` | 異常系 | データストアの画面入力（overrides）が未定義（undefined）の場合、エラーが発生する | `unifiedStore: { masters: {}, overrides: 未定義（undefined） }`（画面入力） | `Error: createTargetJudge: unifiedStore structure is invalid` |
| **UT-C06** | `createTargetJudge` | フォールバック | データストアのターゲットフラグが未定義（undefined）の場合、空オブジェクトで初期化される（フォールバック処理） | `targetFlags: 未定義（undefined）` | 社員が存在しないため isEmployeeTarget() でデフォルト true を返す |
| **UT-C07** | `createTargetJudge` | フォールバック | データストアの工番オーバーライドが未定義（undefined）の場合、空オブジェクトで初期化される（フォールバック処理） | `projects: 未定義（undefined）`（画面入力） | CSV値で isWorkTarget() を判定 |
| **UT-C08** | `createTargetJudge` | 正常系 | データストアのマスタ定義が空オブジェクト（{}）の場合、エラーなく初期化される | `masters: {}`（空オブジェクト） | 3つのメソッドを持つオブジェクトが返される |

### 5-1. isEmployeeTarget() メソッドのテストケース

| ケースID | 対象メソッド | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-C09** | `isEmployeeTarget` | 正常系 | ターゲットフラグに該当社員が存在し、対象フラグが true の場合、true を返す | `targetFlags: { E001: { isTarget: true } }`（ターゲットフラグ）、`empNo: "E001"`（社員番号） | `true` |
| **UT-C10** | `isEmployeeTarget` | 正常系 | ターゲットフラグに該当社員が存在し、対象フラグが false の場合、false を返す | `targetFlags: { E002: { isTarget: false } }`（ターゲットフラグ）、`empNo: "E002"`（社員番号） | `false` |
| **UT-C11** | `isEmployeeTarget` | 正常系 | ターゲットフラグに該当社員が存在しない場合、デフォルト true を返す | `targetFlags: { E001: {...} }`（ターゲットフラグ）、`empNo: "E999"`（社員番号、未登録） | `true` |
| **UT-C12** | `isEmployeeTarget` | エッジケース | ターゲットフラグが空オブジェクト（{}）の場合、デフォルト true を返す | `targetFlags: {}`（ターゲットフラグ、空）、`empNo: "E001"`（社員番号） | `true` |
| **UT-C13** | `isEmployeeTarget` | エッジケース | ターゲットフラグに社員がありますが、対象フラグが未定義（undefined）の場合、true を返す（!== false） | `isTarget: 未定義（undefined）` | `true` |
| **UT-C14** | `isEmployeeTarget` | エッジケース | ターゲットフラグに社員がありますが、対象フラグが未設定（null）の場合、true を返す（!== false） | `isTarget: 未設定（null）` | `true` |
| **UT-C15** | `isEmployeeTarget` | エッジケース | ターゲットフラグに社員がありますが、対象フラグが 0 の場合、true を返す（0 !== false） | `isTarget: 0` | `true` |
| **UT-C16** | `isEmployeeTarget` | 複合系 | 複数の社員がターゲットフラグに登録されている場合、各々を正確に判定できる | `targetFlags: { E001: { isTarget: true }, E002: { isTarget: false }, E003: {...} }`（複数社員）| 各社員ごとに正確に true/false を返す |

### 5-2. isWorkTarget() メソッドのテストケース

| ケースID | 対象メソッド | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-W01** | `isWorkTarget` | 正常系 | 工番オーバーライドに設定があり、対象フラグが true の場合、true を返す（画面入力優先） | `projectOverrides: { W001: { E001: { isTarget: true } } }`（工番オーバーライド、画面入力優先）、`csvIsEligible: "0"` | `true`（画面入力優先） |
| **UT-W02** | `isWorkTarget` | 正常系 | 工番オーバーライドに設定があり、対象フラグが false の場合、false を返す（画面入力優先） | `projectOverrides: { W001: { E002: { isTarget: false } } }`（工番オーバーライド、画面入力優先）、`csvIsEligible: "1"` | `false`（画面入力優先） |
| **UT-W03** | `isWorkTarget` | 正常系 | 工番オーバーライドに設定がなく、CSV対象フラグが "1" の場合、true を返す | `projectOverrides: {}`（工番オーバーライド、空）、`csvIsEligible: "1"`（CSV対象フラグ） | `true` |
| **UT-W04** | `isWorkTarget` | 正常系 | 工番オーバーライドに設定がなく、CSV対象フラグが "0" の場合、false を返す | `projectOverrides: {}`（工番オーバーライド、空）、`csvIsEligible: "0"`（CSV対象フラグ） | `false` |
| **UT-W05** | `isWorkTarget` | 正常系 | 工番オーバーライドに該当社員がなく、CSV対象フラグが "1" の場合、true を返す | `projectOverrides: { W001: { E999: {...} } }`（工番オーバーライド、該当なし）、`empNo: "E001"`（社員番号） | `true`（CSV値で判定） |
| **UT-W06** | `isWorkTarget` | 正常系 | 工番オーバーライドの projects に該当工番がない場合、CSV値で判定する | `projectOverrides: { W001: { E001: { isTarget: false } } }`（工番オーバーライド）、`workNo: "W002"`（工番） | `true`（異なる工番なので CSV値） |
| **UT-W07** | `isWorkTarget` | 正常系 | 工番オーバーライドが空の場合、CSV値で判定する | `projectOverrides: {}`（工番オーバーライド、空） | CSV値（csvIsEligible === "1"）に従う |
| **UT-W08** | `isWorkTarget` | エッジケース | CSV対象フラグが未設定（null）の場合、false を返す | `csvIsEligible: 未設定（null）` | `false` |
| **UT-W09** | `isWorkTarget` | エッジケース | CSV対象フラグが未定義（undefined）の場合、false を返す | `csvIsEligible: 未定義（undefined）` | `false` |
| **UT-W10** | `isWorkTarget` | エッジケース | 工番オーバーライドの対象フラグが未定義（undefined）の場合、true を返す（undefined !== false） | `isTarget: 未定義（undefined）`（工番オーバーライド） | `true` |
| **UT-W11** | `isWorkTarget` | エッジケース | 工番オーバーライドの対象フラグが未設定（null）の場合、true を返す（null !== false） | `isTarget: 未設定（null）`（工番オーバーライド） | `true` |
| **UT-W12** | `isWorkTarget` | 異常系 | 工番オーバーライドの projects プロパティがない場合、CSV値で判定する | `projectOverrides: { W001: { E001: {} } }`（工番オーバーライド、projects なし） | CSV値で判定 |
| **UT-W13** | `isWorkTarget` | 異常系 | CSV対象フラグが "1" 以外（"2", "yes" など）の場合、false を返す | `csvIsEligible: "2"` / `"yes"` / `""`（CSV対象フラグ、不正値） | `false` |

### 5-3. createTargetJudge 内の getManagerBonus() メソッドのテストケース

| ケースID | 対象メソッド | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-MB01** | `getManagerBonus` | 正常系 | ターゲットフラグに該当社員がいて、上長加点が設定されている場合、その値を返す | `targetFlags: { E001: { johoKaten: 10 } }`（ターゲットフラグ、上長加点）、`empNo: "E001"`（社員番号） | `10` |
| **UT-MB02** | `getManagerBonus` | 正常系 | ターゲットフラグに該当社員がいるが、上長加点が未設定の場合、0 を返す | `targetFlags: { E002: { isTarget: true } }`（ターゲットフラグ、上長加点なし） | `0` |
| **UT-MB03** | `getManagerBonus` | 正常系 | ターゲットフラグに該当社員がいない場合、0 を返す | `targetFlags: { E001: { johoKaten: 5 } }`（ターゲットフラグ）、`empNo: "E999"`（社員番号、未登録） | `0` |
| **UT-MB04** | `getManagerBonus` | エッジケース | ターゲットフラグが空の場合、0 を返す | `targetFlags: {}`（ターゲットフラグ、空） | `0` |
| **UT-MB05** | `getManagerBonus` | 異常系 | ターゲットフラグの社員データが未設定（null）の場合、0 を返す | `targetFlags: { E005: 未設定（null） }`（ターゲットフラグ） | `0` |
| **UT-MB06** | `getManagerBonus` | エッジケース | 上長加点が 0 の場合、0 を返す（truthy チェックで 0 は false） | `johoKaten: 0`（上長加点） | `0` |
| **UT-MB07** | `getManagerBonus` | 正常系 | 上長加点が負の値の場合、その値を返す | `johoKaten: -15`（上長加点、負値） | `-15` |
| **UT-MB08** | `getManagerBonus` | 異常系 | 上長加点が空文字列の場合、0 を返す（truthy チェック） | `johoKaten: ""`（上長加点、空文字列） | `0` |
| **UT-MB09** | `getManagerBonus` | 複合系 | 複数の社員の上長加点を各々取得できる | `targetFlags: { E001: { johoKaten: 10 }, E002: { johoKaten: 20 }, E003: {...} }`（複数社員の上長加点）| 各社員ごとの上長加点を返す |

### 5-4. クロスファンクショナルテスト

| ケースID | 対象 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-CF01** | 複数メソッド | 複合系 | createTargetJudge で生成された judge オブジェクトの各メソッドが独立して動作する | `isEmployeeTarget: true`、`isWorkTarget（工番オーバーライド）: false`、`getManagerBonus: 5` | 各メソッドが独立して正確に動作 |
| **UT-CF02** | 複数インスタンス | 複合系 | 異なるデータストア（unifiedStore）で複数の judge インスタンスを生成しても、相互に干渉しない | `judge1.isEmployeeTarget('E001'): true`、`judge2.isEmployeeTarget('E001'): false`（複数インスタンス） | 各インスタンスが独立した状態を保持 |

---

## 6. buildRanking() テストケース

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-BR-01** | `buildRanking` | 正常系 | 対象工番のみの社員1名でランキング計算（新形式） | records: [{E001, W001, targetFlg: "1", progress: 80, totalHours: 100}]、unifiedStore.allWorksWithHours: Map([["E001", Map([["W001", {工番名: "案件A", 時間: "100"}]])]])、employeeMaster: {employees: {E001: {emp_name: "太郎", dept_cd: "D001", target_type: "対象"}}} | 順位1、社員名「太郎」、品質pt>0、生産性=100、不備=false |
| **UT-BR-02** | `buildRanking` | 正常系 | 対象外工番のみの社員でランキング計算（新形式） | records: [{E002, W002, targetFlg: "0", totalHours: 50}]、unifiedStore.allWorksWithHours: Map([["E002", Map([["W002", {工番名: "案件B", 時間: "50"}]])]])、新形式で呼び出し | 不備: true、品質: 0、生産性: 0、収益力: 0 |
| **UT-BR-03** | `buildRanking` | 正常系 | 対象工番と対象外工番の混在（新形式）| records: [{E001, W001, targetFlg: "1", totalHours: 100}, {E001, W002, targetFlg: "0", totalHours: 50}]、unifiedStore.allWorksWithHours: Map([["E001", Map([["W001", {...}], ["W002", {...}]])]])、新形式で呼び出し | E001の生産性 = (100 / 150) * 100 = 66.67、不備=false、totalEmployeeHours=150 |
| **UT-BR-04** | `buildRanking` | 正常系 | 複数社員のランキング計算＋同点処理（新形式） | records: [E001+W001+100時間, E002+W002+100時間]、unifiedStore.allWorksWithHours: Map([["E001", Map([...])], ["E002", Map([...])]])、両社員が同じ合計pt | 両社員の順位が同じ値、次の社員の順位がスキップ |
| **UT-BR-05** | `buildRanking` | 正常系 | 上長加点の加算（新形式、overrides経由） | records: [{E001, W001, ...}]、unifiedStore: {overrides: {employees: {E001: {jocho_katen: 10}}}}、allWorksWithHours: Map([["E001", Map([...])]])、新形式で呼び出し | E001の上長加点=10、合計 = 品質 + 生産性 + 収益力 + 10（上長加点）、旧形式の二重呼び出しは削除 |
| **UT-BR-06** | `buildRanking` | 正常系 | 賞判定の付与（新形式） | records: [{E001, W001, ...}]、unifiedStore.allWorksWithHours: Map([["E001", Map([...])]])、新形式で呼び出し | 順位1位が「トップ賞」（賞キー: "top"）を持つ |
| **UT-BR-07** | `buildRanking` | エッジケース | 空のレコード配列（新形式） | records: []（空）、unifiedStore.allWorksWithHours: Map([])（空Map）、新形式で呼び出し | [] が返ること |
| **UT-BR-08** | `buildRanking` | エッジケース | 社員マスタに存在しない社員 | records: [{社員番号: "E999", ...}]、employeeMaster: {...}（社員番号E999なし） | E999 はランキングから除外される（社員マスタに無い社員は対象外） |
| **UT-BR-09** | `buildRanking` | エッジケース | 対工期が空欄・非数値（新形式） | records: [{E001, W001, progress: "", ...}]、unifiedStore.allWorksWithHours: Map([["E001", Map([...])]])、新形式で呼び出し | 対工期を 0% として計算、平均対工期=0、不備=false |
| **UT-BR-10** | `buildRanking` | 正常系 | 生産性計算（対象時間/全時間）（新形式）| records: [{E001, W001, targetFlg: "1", totalHours: 100}, {E001, W002, targetFlg: "0", totalHours: 50}]、unifiedStore.allWorksWithHours: Map([["E001", Map([["W001", {...}], ["W002", {...}]])]])、新形式で呼び出し | 生産性 = (100 / 150) * 100 = 66.67% |
| **UT-BR-11** | `buildRanking` | 正常系 | 品質ポイント計算（平均進捗率からマスタ参照） | records: [{進捗率（対工期）: "60%"}, {進捗率: "80%"}]、masters: {quality: [...]} | 品質pt = 工番ごとの品質ptの平均（60%→10pt、80%→15pt、平均 12.5）。平均進捗率は 70% |
| **UT-BR-12** | `buildRanking` | 正常系 | 収益力計算（売上高の合計からマスタ参照） | records: [{売上高: 100000}, {売上高: 150000}]、masters: {scale: [...]}（マスタ） | 合計 250000円に対応する収益力pt（15）。上限 maxPoints.revenue でクリップ |
| **UT-BR-13** | `buildRanking` | 正常系 | 新形式引数での呼び出し（unifiedStore） | buildRanking(records, masters, unifiedStore, employeeMaster, departmentMaster)（新形式、5引数）、unifiedStore に overrides と allWorksWithHours を含む | ランキングが正確に計算されること（overrides 情報が反映）、旧形式との判別が正確（'overrides' プロパティで判別） |
| **UT-BR-14** | `buildRanking` | 正常系 | 工番時間情報ベースの処理フロー | allWorksWithHours: Map<社員番号, Map<工番, {工番名, 時間}>>（unifiedStore から抽出）、新形式で呼び出し | 対象外工番を含む全工番時間が生産性の分母になる（対象 100 ÷ 全体 200 × 100 = 50） |
| **UT-BR-15** | `buildRanking` | 正常系 | unifiedStore 内の overrides.projects で工番制御 | unifiedStore.overrides.projects: {工番: {社員番号: {isTarget: true/false}}}（overrides 形式）、新形式で呼び出し | 画面入力による対象/対象外の上書きが正確に反映される |
| **UT-BR-16** | `buildRanking` | 正常系 | 工番オーバーライド（画面入力）による対象/対象外上書き | overrides.projects から抽出された projectOverridesMap: Map<工番, Object>（画面入力）、新形式で呼び出し | 画面入力が優先され、CSVの対象フラグを上書き |
| **UT-BR-17** | `buildRanking` | 正常系 | 工番オーバーライド（画面入力）による進捗率上書き | overrides.projects: {工番: {社員番号: {progress: 75}}}（画面入力、進捗率）、新形式で呼び出し | 進捗率が75%に変更、品質ptが再計算 |
| **UT-BR-18** | `buildRanking` | 正常系 | 部署マスタから部署名を参照 | departmentMaster: {items: [{deptCd: "D001", deptName: "営業部"}]}（部署マスタ）、records: [{dept_cd: "D001"}]、新形式で呼び出し | 部署名「営業部」がランキングに含まれること |
| **UT-BR-19** | `buildRanking` | 正常系 | ツールチップ用の targetDetails 統計値計算 | records: [対象工番データ]、unifiedStore から allWorksWithHours を抽出、新形式で呼び出し | targetDetails.items、targetDetails.avgProgress（平均進捗率）、targetDetails.qualityPoints（品質pt）が計算される |
| **UT-BR-20** | `buildRanking` | 正常系 | 小数2桁丸め（round2）の正確性（新形式） | records: [{E001, W001, progress: 66.667, totalHours: 83.334}]、unifiedStore.allWorksWithHours: Map([["E001", Map([["W001", {工番名: "案件A", 時間: "83.334"}]])]])、新形式で呼び出し | 平均対工期: 66.67、合計値も小数2桁に丸められること |
| **UT-BR-21** | `buildRanking` | 正常系 | 旧形式（13引数）で呼び出し、基本項目を出力 | 本番と同じ 13 引数（E001: 対象W001 100h、対象外W002 50h） | 1件、社員番号E001、順位1、不備false、生産性66.67 |
| **UT-BR-22** | `buildRanking` | 正常系 | 9番目 projectOverrides で対象外工番を対象に上書き | projectOverrides: W002 → {E001: isTarget true} | 生産性100 |
| **UT-BR-23** | `buildRanking` | 正常系 | 10番目 allWorksWithHours の時間が生産性の分母に使われる | W002 の時間を 0 | 生産性100 |
| **UT-BR-24** | `buildRanking` | 正常系 | 8番目 employeeMaster の上長加点が合計に加算 | jocho_katen 3 | 上長加点3、合計 約99.67 |
| **UT-BR-25** | `buildRanking` | 正常系 | 11番目 employeeOverrides の jocho_katen は社員マスタより優先 | employeeOverrides: E001 jocho_katen 10 | 上長加点10 |
| **UT-BR-26** | `buildRanking` | 正常系 | 手修正の別名 johoKaten でも上長加点に反映 | employeeOverrides: E001 johoKaten 10 | 上長加点10 |
| **UT-BR-27** | `buildRanking` | 正常系 | 7番目 outOfScopeReasons の理由を対象外工番に出力 | W002 の理由「休職」 | outOfScopeItems[0].reason = 休職 |
| **UT-BR-28** | `buildRanking` | 正常系 | 13番目 workDetails の工番別合計時間を詳細に出力 | W001 の工番別合計時間 300 | details の W001 工番別合計時間 300 |
| **UT-BR-29** | `buildRanking` | 正常系 | 5番目 aiRatings の値を aiEvaluation に出力 | E001 → A | aiEvaluation = A |
| **UT-BR-30** | `buildRanking` | 正常系 | 6番目 validEmployeeIds が空でなければ、含まれない社員は除外 | 社員 E001・E002、validEmployeeIds = {E001} | E001 のみ |
| **UT-BR-31** | `buildRanking` | 正常系 | validEmployeeIds が空なら絞り込まない | 社員 E001・E002、validEmployeeIds = {} | E001・E002 の両方 |
| **UT-BR-32** | `buildRanking` | 仕様確認 | 3番目 excluded は使われず、結果に影響しない | excluded = {E001} | 空の場合と同じ結果 |
| **UT-BR-33** | `buildRanking` | 仕様確認 | 4番目 allWorks は使われず、結果に影響しない | allWorks に任意の値 | 空の場合と同じ結果 |
| **UT-BR-34** | `buildRanking` | 正常系 | 部署名は masters.departments（部署マスタ）から引く | masters.departments: D001 → 営業部 | 部署名「営業部」 |
| **UT-BR-35** | `buildRanking` | エッジケース | 後ろの引数を省略（9個まで）しても動く | 9 引数のみ | 例外なし、配列を返す |
| **UT-BR-36** | `buildRanking` | 仕様確認 | 3番目が統合ストア形式（overrides を持つ）なら新形式として扱う | 3番目に overrides を持つ統合ストア、旧形式の 9 番目以降は指定 | 結果は空配列（旧形式の引数は読まれない） |
| **UT-BR-37** | `buildRanking` | エッジケース | レコードと社員マスタ・時間が空なら空配列 | records: [], employeeMaster: 空、allWorksWithHours: 空 | [] |
| **UT-BR-38** | `buildRanking` | 仕様確認 | 画面の部署名は masters.departments で決まり、12 番目の departmentMaster は影響しない | masters.departments: 空、departmentMaster: D001 → 12番目の部署名 | 部署名は空欄 |
| **UT-BR-39** | `buildRanking` | 正常系 | 画面入力で対象にした社員は、社員マスタが対象外でも掲載される（掲載判定は画面入力を優先） | 社員マスタ E001 = 対象外、画面入力 E001 isTarget = true | E001 が掲載される |
| **UT-BR-40** | `buildRanking` | 異常系 | 社員マスタに無い社員（削除された社員）は、画面入力が対象でも掲載されない | 社員マスタに E001 のみ、画面入力に E999 isTarget = true | E999 は掲載されない（E001 のみ） |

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
| v7.3.20 | 2026-10-16 | buildRanking テストの品質・規模マスタの fixture を本番と同じ形式（lowerBound、降順）に修正。従来は minProgress/maxProgress 形式で、区分が一致せず最下位区分に固定されていた。UT-BR-24 の期待値を実際の内訳（収益金額なし＝最下位の規模区分 5pt）に合わせて修正 |
| v7.3.19 | 2026-10-16 | 仕様書とテストの ID を 1:1 に整合（計 178 件）。UT-A01〜A15 を実テストに対応付け、getDepartmentName を UT-01〜28 に整理（重複していた UT-19 の大量マスター検索は UT-29 に振り直し）。UT-E01〜E08（createTargetJudge の isEmployeeTarget）は UT-C09〜C16 に振り直し（isEligible の UT-E01〜E08 と重複していたため）。getManagerBonus で重複していた UT-G12・G13（今回追加分）は UT-G28・G29 に振り直し。UT-BR-08・11〜19 を追加。UT-BR-11・14 の期待値の説明を実装に合わせて修正 |
| v7.3.8 | 2026-10-07 | buildRanking() テストケース修復・仕様更新：UT-BR-01～UT-BR-20 を新形式（unifiedStore）に統一、allWorksWithHours データ構造を明確化、UT-BR-05 上長加点処理を overrides.employees 経由に統一、getManagerBonus() フィールド名互換性（jocho_katen ＆ johoKaten）を記載、旧形式二重呼び出し削除を反映 |
| v3.0 | 2026-10-05 | createTargetJudge（47件：初期化8件 + isEmployeeTarget 8件 + isWorkTarget 13件 + getManagerBonus 9件 + クロス2件）のテストケースを追加（計 128件） |
| v2.0 | 2026-10-05 | getManagerBonus（27件）+ isEligible（27件）のテストケースを追加（計 81件） |
| v1.0 | 2026-10-05 | 初版作成（awardForRank 15件 + getDepartmentName 18件 = 計 33件のテストケースを網羅） |
