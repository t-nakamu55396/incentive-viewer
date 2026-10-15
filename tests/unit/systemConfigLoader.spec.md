# systemConfigLoader.js テスト仕様書

- **対象ファイル**: `src/data/systemConfigLoader.js`
- **テストコード**: `tests/unit/systemConfigLoader.test.js`
- **役割**: システム設定（`system_config.json`）を読み込み、検証する。設定ファイルが無ければ既定値（`DEFAULTS`）を使う。設定ファイルがあるのに読めない・不正な場合はエラーにする。
- **利用元**: `src/scoring/aggregate.js`（`sysCfg`）、`src/scoring/rules.js`（`getREVENUE_CAP`）、`routes/api.js`（社内投資の計算）
- **総ケース数**: 22（うち廃止 0）

> 補足: 「investment」は社内投資（収支区分 = 25 の工番）の設定で、「unitPrice」は時間あたりの単価（円/時間）、「profitMargin」は粗利率の逆数（原価率 20% なら 0.8）です。「maxPoints」はポイントの上限で、「revenue」は収益力（規模Pt）の上限値です。「既定値」は単価 3600、粗利率 0.8、収益上限 70 です。

## 動作の方針（承認済み・案B）

| 状態 | 動作 |
| :--- | :--- |
| 設定ファイルが無い | 既定値のコピーを返す（エラーにしない。`DEFAULTS` 自体は書き換えられない） |
| 設定ファイルがあり、正しい | 検証済みの値（`investment`、`maxPoints` のみ）を返す |
| 設定ファイルがあるが、読めない（JSON として不正） | エラー |
| 設定ファイルがあるが、項目が無い・数値でない・範囲外 | エラー（不正な項目をまとめて 1 つのエラーにする） |

**検証ルール**
- `investment.unitPrice`: 0 より大きい数値
- `investment.profitMargin`: 0 より大きく 1 以下の数値（0 は割り算ができないため不可）
- `maxPoints.revenue`: 0 以上の数値

**呼び出し時の影響**: エラーは `server.js` の起動時には捕まえられ、サーバーは起動し続けます。その後、設定を読む API は 500 エラーを返します。設定ファイルを直せば、再度読み込まれます。

---

## 1. 既定値

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-01** | `DEFAULTS` | 正常系 | 既定値は単価 3600、粗利率 0.8、収益上限 70 | 定数の参照 | `{investment:{unitPrice:3600, profitMargin:0.8}, maxPoints:{revenue:70}}` |

## 2. 設定ファイルが無い場合（既定値を使用）

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-02** | `loadSystemConfig` | 正常系 | 設定ファイルが無ければ既定値を返す（エラーにしない） | draft に設定ファイル無し | `DEFAULTS` と同じ値 |
| **UT-03** | `loadSystemConfig` | エッジケース | フォルダが無いモード名（archives）でも既定値を返す | `archives` | `DEFAULTS` と同じ値 |
| **UT-04** | `loadSystemConfig` | 正常系 | mode を省略すると public を読み、無ければ既定値 | 引数なし | `DEFAULTS` と同じ値 |

## 3. 正しい設定ファイルの読み込み

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-05** | `loadSystemConfig` | 正常系 | investment と maxPoints を設定ファイルの値で返す | 単価 4000、粗利率 0.75、上限 80 | 設定ファイルの値と一致 |
| **UT-06** | `loadSystemConfig` | 正常系 | mode に `draft` を指定すると draft を読む | draft 単価 1000、上限 60 | 上限 `60`、単価 `1000` |
| **UT-07** | `loadSystemConfig` | 正常系 | mode を省略すると public を読む | public 上限 80、draft 上限 1 | 上限 `80` |
| **UT-08** | `loadSystemConfig` | 正常系 | 余分なキー（version・extra など）は返さない | 余分なキーを含む | キーは investment と maxPoints のみ。investment は unitPrice と profitMargin のみ |
| **UT-09** | `loadSystemConfig` | 境界値 | 境界値（粗利率 = 1、収益上限 = 0）は有効 | 粗利率 1、上限 0 | 両方とも設定値のまま |

## 4. 設定ファイルが不完全・不正な場合（エラー）

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-10** | `loadSystemConfig` | 異常系 | investment が無い場合はエラー（既定値では補わない） | maxPoints のみ | 「investment.unitPrice は 0 より大きい数値」等を含むエラー |
| **UT-11** | `loadSystemConfig` | 異常系 | maxPoints が無い場合はエラー | investment のみ | 「maxPoints.revenue は 0 以上の数値」を含むエラー |
| **UT-12** | `loadSystemConfig` | 異常系 | 粗利率（profitMargin）が無い場合はエラー（項目単位の補完をしない） | unitPrice のみ | 「investment.profitMargin は 0 より大きく 1 以下の数値」を含むエラー |
| **UT-13** | `loadSystemConfig` | 異常系 | maxPoints が空オブジェクトの場合（revenue 欠落）はエラー | `maxPoints: {}` | 「maxPoints.revenue」を含むエラー |
| **UT-14** | `loadSystemConfig` | 異常系 | 数値でない値（文字列・null）はエラー | unitPrice `'abc'`、revenue `null` | 値（got）を含むエラー |
| **UT-15** | `loadSystemConfig` | 異常系 | 単価が 0 以下はエラー | unitPrice `0`、`-100` | 「investment.unitPrice は 0 より大きい数値」 |
| **UT-16** | `loadSystemConfig` | 異常系 | 粗利率が 0 または 1 を超える場合はエラー | profitMargin `0`、`1.5` | 「investment.profitMargin」を含むエラー |
| **UT-17** | `loadSystemConfig` | 異常系 | 収益上限が負の場合はエラー | revenue `-1` | 「maxPoints.revenue は 0 以上の数値」 |
| **UT-18** | `loadSystemConfig` | 異常系 | 不正な項目が複数ある場合は、すべてをまとめた 1 つのエラーにする | 単価 0、粗利率 2、上限 `'x'` | 3 項目すべてと `(public)` を含むエラー |
| **UT-19** | `loadSystemConfig` | 異常系 | JSON の解析に失敗した場合はエラー（既定値は使わない） | 壊れた JSON | 「system_config.json の読み込みに失敗しました (public)」 |
| **UT-20** | `loadSystemConfig` | 異常系 | 中身が JSON の null や配列の場合はエラー | `null`、`[1, 2]` | 「形式が不正です (draft)」 |

## 5. 既定値の参照（共有しない）

| ケースID | 対象関数 | 分類 | テスト概要 | 入力条件・事前状態 | 期待される挙動・戻り値 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UT-21** | `loadSystemConfig` | 正常系 | 設定ファイルが無い場合は DEFAULTS のコピーを返す（参照は別。投資・上限の各オブジェクトも別） | public に設定無し | `not.toBe(DEFAULTS)` |
| **UT-22** | `loadSystemConfig` | 正常系 | 返された既定値を書き換えても DEFAULTS と後続の呼び出しに影響しない | 返り値の上限を 999、単価を 1 に変更 | DEFAULTS は 70 / 3600 のまま。次の呼び出しは元の値 |

---

## 補足: 実データの確認

- `data/draft/system_config.json` と `data/public/system_config.json` は、いずれも上記の検証を通ります（単価 3600、粗利率 0.8、収益上限 70）。

## 補足: テスト実行結果

- 実行コマンド: `npx jest tests/unit/systemConfigLoader.test.js`
- 結果: 22 件 PASS / 0 件 FAIL / 0 件 SKIP
- `tests/unit` 全体: 10 スイート・438 件 PASS
