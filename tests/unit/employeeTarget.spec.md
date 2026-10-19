# employeeTarget.js 単体テスト仕様書

対象: `src/scoring/employeeTarget.js` の `isEmployeeTargetEffective()`（掲載・表示で共通に使う社員の対象判定）

判定の優先順位（業務確定 2026-10-19）:
1. 社員マスタに無い社員（削除された社員）は対象外
2. 画面入力（`overrides.employees[社員].isTarget`）があれば、その値
3. 無ければ社員マスタの対象区分（`target_type === '対象'`）

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-01** | `isEmployeeTargetEffective` | 正常系 | 社員マスタが対象で、画面入力が無ければ対象 | 社員 E001（対象）、画面入力なし | `true` |
| **UT-02** | `isEmployeeTargetEffective` | 正常系 | 社員マスタが対象外で、画面入力が無ければ対象外 | 社員 E002（対象外）、画面入力なし | `false` |
| **UT-03** | `isEmployeeTargetEffective` | 正常系 | 社員マスタが対象外でも、画面入力が対象なら対象（画面入力優先） | E002（対象外）、画面入力 isTarget = true | `true` |
| **UT-04** | `isEmployeeTargetEffective` | 正常系 | 社員マスタが対象でも、画面入力が対象外なら対象外（画面入力優先） | E001（対象）、画面入力 isTarget = false | `false` |
| **UT-05** | `isEmployeeTargetEffective` | 異常系 | 社員マスタに無い社員（削除された社員）は、画面入力が対象でも対象外 | E999（マスタに無し）、画面入力 isTarget = true | `false` |
| **UT-06** | `isEmployeeTargetEffective` | 異常系 | 社員マスタにも画面入力にも無い社員は対象外 | E999、画面入力なし | `false` |
| **UT-07** | `isEmployeeTargetEffective` | エッジケース | 社員番号は素の番号でも 8 桁ゼロ埋めでも、同じ社員として判定する | 番号 `3` と `00000003`（マスタは 8 桁） | 対象（`true`）。画面入力 false の場合は `false` |
| **UT-08** | `isEmployeeTargetEffective` | 仕様確認 | 画面入力に isTarget が無い場合は、社員マスタの対象区分に従う | E002（対象外）・E001（対象）、画面入力は johoKaten のみ | E002 は `false`、E001 は `true` |
