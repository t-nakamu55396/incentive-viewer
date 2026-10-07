---
name: unit-test-generator
description: JavaScript/Node.js の関数のユニットテスト（Jest）とテスト仕様書（MD）を作成する。必要に応じて module.exports の更新、tests/unit/ 配下へのファイル保存を行う。テスト作成、UT作成、Jestコード作成を頼まれたときに使う。
---

# Unit Test Generator

指定された関数またはソースファイルから、テスト仕様書（Markdown）と Jest テストコードを生成・配置します。

## 実行ルール

### 1. 本番コードの export 確認と更新
- テスト対象の関数がソースファイル（例: `aggregate.js`）の最下部 `module.exports` に含まれていない場合は、既存の記述を維持しながら対象関数を追記・更新すること。

### 2. ファイルの出力先と命名ルール
関数単位で個別にファイルを分割せず、**対象の `.js` ソースファイル単位**でファイルをまとめて配置してください。

- **テストコード (`.test.js`)**:
  - 配置先: `tests/unit/` フォルダ配下
  - ファイル名: `{ソースファイル名}.test.js`（例: `aggregate.js` の場合は `tests/unit/aggregate.test.js`）
  - 既存のテストファイルが存在する場合は、新規ケースを追記・統合すること。

- **テストケース仕様書 (`.md`)**:
  - 配置先: `tests/unit/` フォルダ配下
  - ファイル名: `{ソースファイル名}.spec.md`（例: `tests/unit/aggregate.spec.md`）

### 3. テストケース仕様書（.md）のフォーマット
`tests/unit/{ソースファイル名}.spec.md` には、レビュー者が直感的に理解できるよう、専門用語や英語表記に適切な日本語補足（例: `overrides` → 画面入力、`deptCd` → 部署コード、`null`/`undefined` → 未設定/未定義 など）を添えて出力すること。

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-01** | `getEmployeeAttribute` | 正常系 | 存在する社員の属性取得 | 社員番号 `empId: "E001"`, 属性名 `attrName: "emp_name"` | `"山田 太郎"` が返ること |
| **UT-02** | `getManagerBonus` | 正常系 | 画面入力（overrides）に上長加点がある場合、優先して取得 | 社員番号 `empId: "E001"`, 画面入力 `employeeOverrides: { E001: { johoKaten: 10 } }` | `10`（画面入力を優先） |
| **UT-03** | `getDepartmentName` | エッジケース | 部署コード（deptCd）が未設定（null）の場合、プレースホルダー「？」を返す | 部署コード `deptCd: null` | `'？'` ＋ 警告ログを出力 |

### 4. Jest テストコード（.test.js）の記述ルール
- `describe('{ソースファイル名} ユニットテスト', ...)` の配下に関数ごとの `describe('{関数名}', ...)` ブロックを作成すること。
- 仕様書のケースID（`UT-01` 等）と対応させた `test('UT-01: ...')` を記述すること。
- オブジェクト/配列の検証には `toEqual`、プリミティブ値には `toBe` を使用すること。
- 境界値および未設定（`null`）/ 未定義（`undefined`）等のフォールバック処理を網羅すること。