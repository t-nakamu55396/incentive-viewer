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
| v1.0 | 2026-10-05 | 初版作成（awardForRank 15件 + getDepartmentName 18件 = 計 33件のテストケースを網羅） |
