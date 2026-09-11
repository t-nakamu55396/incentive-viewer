# 調査報告: 社員情報検索の保存内容が画面に反映されない

- 調査日: 2026-09-11
- 対象機能: 管理画面「社員情報検索」の詳細編集モーダル（対象/対象外・上長加点・工番別ステータス）保存

## 症状
社員情報検索で社員情報を修正し、保存ボタンをクリックしても、保存直後の画面（検索結果一覧・ランキング・部署別集計）に更新内容が反映されない。

## 原因

### 主原因: `reload()` 内で `loadUnifiedStore()` の await 漏れ
[src/rankingService.js](../src/rankingService.js) の `reload(mode)` 関数は **同期関数**（`async` が付いていない）だが、内部で `unified_store.json` を読み込む際に非同期関数 `loadUnifiedStore()`（[src/data/unifiedStoreLoader.js](../src/data/unifiedStoreLoader.js)）を `await` せずに呼び出している。

```js
// src/rankingService.js reload() 内（抜粋）
if (mode === 'draft') {
  const { loadUnifiedStore } = require('./data/unifiedStoreLoader');
  try {
    const unifiedStore = loadUnifiedStore('draft');   // await していない
    if (unifiedStore && unifiedStore.overrides) {      // Promise には .overrides が無く常に false
      employeeOverrides = unifiedStore.overrides.employees;
      ...
    }
  } catch (err) { ... }
}
```

`loadUnifiedStore()` は `Promise` を返す関数のため、`await` せずに受け取った `unifiedStore` は未解決の `Promise` オブジェクトそのものであり、`.overrides` プロパティは存在しない（常に `undefined`）。そのため、この分岐は実質的に**常に無効**で、`employeeOverrides`（社員個別の対象/対象外・上長加点の上書き情報）はキャッシュ再構築のたびに空 `{}` のまま扱われる。

`POST /api/admin/employee-master/update`（[routes/api.js](../routes/api.js)）自体は `updateEmployee()` を正しく `await` しており、`data/draft/unified_store.json` の `overrides.employees` への書き込みは成功している。しかし、保存直後に呼ばれる `recalculateDraft()` → `reload('draft')` が上記バグにより保存内容を読み込めず、画面に返すキャッシュ（`allEmployees` / `ranking`）が更新前の状態のまま再生成されてしまう。

### 副次的な原因: `applyUserOverrides()` が unified_store の overrides を未参照
`applyUserOverrides(ranking, employeeMaster, targetFlags)`（[src/rankingService.js](../src/rankingService.js)）は、ランキング表・部署別集計に使う `ranking` 配列の対象/対象外判定を `employeeMaster.employees[empNo].target_type`（`employee_master.json`）のみで行っており、`employeeOverrides`（unified_store 由来の最新の手修正内容）を引数として受け取っていない。

そのため、主原因の await 漏れを修正しても、**検索結果一覧（`allEmployees`）以外の画面（ランキング表・部署別集計ダッシュボード）には社員情報検索での変更が反映されない**。

## 影響範囲
- 対象/対象外の切替が保存後に検索結果一覧へ反映されない
- 上長加点の変更が保存後に反映されない
- 工番別ステータス（`projectOverrides`）も同様の理由でキャッシュに反映されない可能性がある（`user_overrides.json` へのレガシーフォールバックが機能する場合を除く）
- ランキング表・部署別集計は、そもそも `employeeOverrides` を見ない設計のため、await 漏れを直しても引き続き未反映

## 対応方針（未実施・提案）

1. **`reload()` を `async function` に変更し、`loadUnifiedStore('draft')` を `await` する**
   - `reload()` を呼び出している全箇所（`recalculateDraft()`、`server.js` の起動処理、`routes/api.js` 内の複数の呼び出し、`publishDraft()` など）を洗い出し、`async/await` チェーンに対応させる必要がある。
   - `recalculateDraft()` も同期関数のため、併せて `async` 化が必要。
2. **`applyUserOverrides()` に `employeeOverrides` を渡し、優先順位を統一する**
   - 優先度: `employeeOverrides`（unified_store の手修正） > `employeeMaster.target_type` > `targetFlags`（集計.csv）
   - これにより `allEmployees` 構築ロジックと判定基準を一致させ、ランキング表・部署別集計にも手修正内容が反映されるようにする。
3. **修正後の検証項目**
   - 社員情報検索で対象/対象外・上長加点を変更 → 保存 → 検索結果一覧に即座に反映されること
   - 同様の変更がランキング表・部署別集計ダッシュボードにも反映されること
   - `reload()`/`recalculateDraft()` の `async` 化に伴うデグレ（呼び出し元での `await` 漏れ、レスポンスタイミングのズレ）が無いこと
   - サーバー起動時の初期化処理（`reload('public')` / `reload('draft')` の初回呼び出し）が問題なく完了すること
