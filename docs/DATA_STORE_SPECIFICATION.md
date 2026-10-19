# データストア仕様書 - unified_store.json & user_overrides.json

**バージョン**: v7.3.8+  
**作成日**: 2026-10-07  
**最終更新**: 2026-10-07  
**ステータス**: 実装ベース確認済み

---

## 📋 目次

1. [概要](#概要)
2. [unified_store.json](#unified_storejson)
3. [user_overrides.json](#user_overridesjson-廃止予定)
4. [値の優先順位（実装ベース真実）](#値の優先順位実装ベース真実)
5. [データフロー](#データフロー)
6. [CSV取込時の動作](#csv取込時の動作)
7. [管理画面編集時の動作](#管理画面編集時の動作)
8. [注意事項](#注意事項)

---

## 概要

このドキュメントは、インセンティブビューアーのデータ管理構造について、**実装コードを正規情報源**として記載したものです。設計書との不一致がある場合は、このドキュメントが優先します。

### SSOT（Single Source of Truth）原則

各データは以下の場所を唯一の真実のソースとしています：

| データ | SSOT | 用途 | 更新契機 |
|--------|------|------|--------|
| 社員マスタ | `data/draft/employee_master.json` | CSV ベースの社員属性 | CSV アップロード |
| 社員対象判定 | `data/draft/unified_store.json`/`masters.employees` | ランキング計算の対象判定 | CSV アップロード時に同期 |
| 社員対象/対象外手修正 | `data/draft/unified_store.json`/`overrides.employees` | 画面での対象/対象外変更 | 管理画面編集 |
| 工番別対象判定 | `data/draft/unified_store.json`/`overrides.projects` | 上長ごとの工番別制御 | 管理画面編集 |
| マスタ定義 | `data/draft/quality_master.json` 等 | ランク・部署・賞定義 | マスタ管理画面 |

---

## unified_store.json

### ファイル位置
- **Draft**: `data/draft/unified_store.json`
- **Public**: `data/public/unified_store.json`

### ファイルサイズ
約 1.5 MB（社員数により変動）

### 構造概要

```json
{
  "version": "1.0",
  "generatedAt": "2026-09-11T05:40:30.082Z",
  "lastModifiedAt": "2026-10-06T02:38:35.550Z",
  "masters": {
    "targetFlags": {},
    "qualities": [],
    "scales": [],
    "departments": [],
    "awards": [],
    "employees": {}
  },
  "overrides": {
    "employees": {},
    "projects": {}
  },
  "rankings": [],
  "metadata": {
    "source": {},
    "mode": "draft",
    "csvInputs": {},
    "statistics": {}
  }
}
```

### セクション詳細

#### 1. メタデータ（トップレベル）

| 項目 | データ型 | 役割 | 設定元 | 更新タイミング |
|------|---------|------|--------|-----------|
| `version` | string | スキーマバージョン（"1.0"） | 初期化時 | 固定（変更なし） |
| `generatedAt` | ISO 8601 | ストア初期生成日時 | 初回生成 | 固定（変更なし） |
| `lastModifiedAt` | ISO 8601 | 最終更新日時 | `new Date().toISOString()` | 毎回の保存時 |

**実装**: `src/data/unifiedStoreLoader.js:175`

```javascript
store.lastModifiedAt = new Date().toISOString();
```

---

#### 2. masters セクション

##### 2.1 targetFlags

```json
{
  "targetFlags": {}
}
```

**役割**: 対象/対象外フラグ定義（予約用）  
**現在**: 未使用（v7.2.0+ で追加、実装待ち）  
**構造**: 将来的に `{ [emp_no]: { isTarget, johoKaten } }` 想定

---

##### 2.2 qualities（品質ランク）

```json
{
  "qualities": [
    { "id": "S", "name": "秀", "points": 30, "description": "..." },
    { "id": "A", "name": "優", "points": 20, "description": "..." }
  ]
}
```

**役割**: 品質ランク定義  
**設定元**: `quality_master.json`  
**更新**: 管理画面「マスタ管理」

---

##### 2.3 scales（スケール・規模）

```json
{
  "scales": [
    { "id": "L", "name": "大規模", "factor": 1.5, "description": "..." },
    { "id": "M", "name": "中規模", "factor": 1.0, "description": "..." }
  ]
}
```

**役割**: 規模係数定義  
**設定元**: `scale_master.json`  
**更新**: 管理画面「マスタ管理」

---

##### 2.4 departments（部署）

```json
{
  "departments": [
    { "dept_cd": "GB20", "dept_name": "営業部" },
    { "dept_cd": "KB10", "dept_name": "企画室" }
  ]
}
```

**役割**: 部署マスタ  
**設定元**: `department_master.json`  
**更新**: 管理画面「マスタ管理」

---

##### 2.5 awards（賞定義）

```json
{
  "awards": [
    { "id": "top", "name": "トップ賞", "maxRank": 1 },
    { "id": "gold", "name": "金賞", "maxRank": 20 }
  ]
}
```

**役割**: 賞判定定義  
**設定元**: `award_master.json`  
**更新**: 管理画面「マスタ管理」

---

##### 2.6 employees（社員マスタ）

```json
{
  "employees": {
    "00056437": {
      "emp_no": "00056437",
      "emp_name": "田中太郎",
      "dept_cd": "GB20",
      "skill_position": "アソシエイト",
      "target_type": "対象",
      "out_of_scope_reason": "",
      "jocho_katen": 0
    },
    "00052852": {
      "emp_no": "00052852",
      "emp_name": "山田花子",
      "dept_cd": "HC10",
      "skill_position": "PM",
      "target_type": "対象外",
      "out_of_scope_reason": "維持メンテ要員のため",
      "jocho_katen": 0
    }
  }
}
```

**役割**: 社員マスタ（対象/対象外判定を含む）  
**設定元**: `employee_master.json`（CSV アップロード時に同期）

| フィールド | データ型 | 説明 |
|-----------|---------|------|
| `emp_no` | string | 社員番号（8桁、ゼロパディング） |
| `emp_name` | string | 社員名 |
| `dept_cd` | string | 部署コード（GB20 等） |
| `skill_position` | string | スキルポジション |
| `target_type` | string | "対象" または "対象外" |
| `out_of_scope_reason` | string | 対象外の理由 |
| `jocho_katen` | number | 上長加点（初期値 0、-30～+30） |

**更新タイミング**:
- CSV アップロード時に全体が置き換わる
- 管理画面での個別編集時も更新される

**実装**: `src/data/employeeMasterBuilder.js:394-402`

---

#### 3. overrides セクション

##### 3.1 overrides.employees（社員レベル手修正）

```json
{
  "employees": {
    "00056437": {
      "isTarget": true,
      "johoKaten": 5,
      "updatedAt": "2026-10-06T14:30:00.000Z"
    },
    "00055396": {
      "isTarget": false,
      "outOfScopeReason": "一時出向のため",
      "updatedAt": "2026-10-05T10:15:00.000Z"
    }
  }
}
```

**役割**: 社員全体の手修正データ（対象/対象外、上長加点の上書き）

| フィールド | データ型 | 役割 | 注釈 |
|-----------|---------|------|------|
| `isTarget` | boolean | 対象/対象外フラグ | **使用されない**（補助的） |
| `johoKaten` | number | 上長加点（-30～+30） | ✅ ランキング計算で使用 |
| `outOfScopeReason` | string | 対象外理由 | 補足情報 |
| `updatedAt` | ISO 8601 | 更新日時 | JST タイムスタンプ |

**⚠️ 重要**: `isTarget` は保存されていますが、**ランキング計算では使用されません**。社員レベルの対象/対象外判定は常に `masters.employees.target_type`（CSV由来）を参照します。

**設定元**: 管理画面「社員編集」フォーム  
**更新API**: `/api/admin/save-employee-overrides` or `/api/admin/employee-master/update`

**実装**:
- 保存: `src/data/unifiedStoreLoader.js:284-307` (updateEmployee)
- 参照: `src/scoring/aggregate.js:113-129` (getManagerBonus)

---

##### 3.2 overrides.projects（工番別対象判定）

```json
{
  "projects": {
    "428734-00": {
      "00055775": {
        "isTarget": false,
        "reason": "テスト用に対象外に設定",
        "progress": 85,
        "updatedAt": "2026-09-03T07:17:46.520Z"
      },
      "00055396": {
        "isTarget": true,
        "reason": "",
        "progress": null,
        "updatedAt": "2026-09-11T05:49:24.853Z"
      }
    },
    "450145-00": { ... }
  }
}
```

**役割**: 工番別・社員別の対象/対象外制御（上長ごとに工番を制御可能）

**構造**: `{ [work_no]: { [emp_no]: {...} } }`

| フィールド | データ型 | 役割 | 注釈 |
|-----------|---------|------|------|
| `isTarget` | boolean | 工番の対象/対象外 | ✅ ランキング計算で使用 |
| `reason` | string | 対象外の理由 | オプション |
| `progress` | number \| null | 対工期（%） | オプション（0～999） |
| `updatedAt` | ISO 8601 | 更新日時 | JST タイムスタンプ |

**設定元**: 管理画面「工番詳細編集」モーダル  
**更新API**: `/api/admin/employee-master/update`

**実装**:
- 保存: `src/data/unifiedStoreLoader.js:315-341` (updateProject)
- 参照: `src/scoring/aggregate.js:199-210` (isWorkTarget)

---

#### 4. rankings セクション

> **注（2026-10-19）**: この項目は更新しない（空の状態で保持。書き戻しは廃止）。CSV 出力は下書きのキャッシュから作る（設計書 D-7）。以下は旧仕様の参考。

```json
{
  "rankings": [
    {
      "rank": 1,
      "emp_no": "00056437",
      "emp_name": "田中太郎",
      "score": 85.5,
      "incentive_amount": 150000,
      "award": "トップ賞",
      "targetDetails": { ... }
    }
  ]
}
```

**役割**: ランキング計算結果のキャッシュ（パフォーマンス最適化用）  
**更新タイミング**: ランキング再計算時（CSV 取込、手修正後）  
**設定元**: `buildRanking()` 関数の出力

---

#### 5. metadata セクション

```json
{
  "metadata": {
    "source": {
      "extractDataCsv": "a3b4c5d6",
      "shuukeiCsv": "e7f8g9h0"
    },
    "mode": "draft",
    "csvInputs": {
      "extract": "2026-10-06T12:00:00.000Z",
      "extract-all": "2026-10-06T12:00:00.000Z"
    },
    "statistics": {
      "targetCount": 125,
      "outOfScopeCount": 28,
      "totalEmployees": 153
    }
  }
}
```

| フィールド | データ型 | 役割 |
|-----------|---------|------|
| `source` | Object | ソースファイルのハッシュ値（変更検知用） |
| `mode` | string | "draft" or "public" |
| `csvInputs` | Object | CSV インポート履歴（{csvType: 日時}） |
| `statistics` | Object | 統計情報（対象者数等） |

---

## user_overrides.json（廃止予定）

### ⚠️ ステータス
**廃止予定**: v5 互換性のため残存。新規実装では `unified_store.json` に統合。

### ファイル位置
`data/draft/user_overrides.json`

### 構造

```json
{
  "employees": {
    "00056437": { "isTarget": true, "johoKaten": 0 },
    "00056887": { "isTarget": false, "johoKaten": 0 }
  },
  "works": {},
  "00055775": {
    "projects": {
      "428734-00": {
        "isTarget": false,
        "reason": "テスト用に対象外に設定",
        "updatedAt": "2026-09-03T07:17:46.520Z"
      }
    }
  },
  "00055396": {
    "projects": { ... }
  }
}
```

### セクション

| キー | 役割 | 現在の使用状況 |
|------|------|-----------|
| `employees` | 社員全体の対象/対象外フラグと上長加点 | 読み込み互換（新規保存は unified_store に） |
| `works` | 予約用 | 未使用 |
| `[emp_no].projects` | 上長社員番号をキーにした工番別対象/対象外設定 | 読み込み互換 |

### 廃止理由

- unified_store.json への統合で、データ構造の単一化
- 2重管理の廃止（SSOT 原則）
- 将来的には完全削除予定

---

## 値の優先順位（実装ベース真実）

### パターン1️⃣: 社員レベルの対象/対象外判定

```
優先度1（必須）: masters.employees.target_type
└─ employee_master.json 由来
└─ buildRanking() 内で参照（src/scoring/aggregate.js:421）

⚠️ overrides.employees.isTarget は使用されない
└─ 保存されているが、ランキング計算では参照されない
```

**実装**: `src/scoring/aggregate.js:418-423`

```javascript
if (employeeMasterObj && employeeMasterObj.employees && employeeMasterObj.employees[empId]) {
  const masterEmp = employeeMasterObj.employees[empId];
  if (masterEmp.target_type === '対象外') {
    isExcluded = true;
  }
}
```

**理由**: 社員マスタ（CSV）を最優先として、データの信頼性を確保。

---

### パターン2️⃣: 工番別対象/対象外判定

```
優先度1（最優先）: overrides.projects[work_no][emp_no].isTarget
└─ 管理画面「工番詳細編集」で設定

優先度2: CSV の対象FLG列
└─ 抽出データ(ALL).csv
```

**実装**: `src/scoring/aggregate.js:469-474`

```javascript
if (projectOverridesMap && projectOverridesMap instanceof Map) {
  const empDict = projectOverridesMap.get(workNo_str);
  if (empDict && empDict[empId]) {
    finalIsTarget = empDict[empId].isTarget !== false;
  }
}
// Step 2: CSV基本値
return csvIsEligible === '1';
```

**理由**: 上長が個別の工番ごとに制御できる柔軟性を提供。

---

### パターン3️⃣: 上長加点（jocho_katen）

```
優先度1（最優先）: overrides.employees[emp_no].jocho_katen
└─ 管理画面で手修正

優先度2: masters.employees[emp_no].jocho_katen
└─ employee_master.json
```

**実装**: `src/scoring/aggregate.js:113-129`

```javascript
function getManagerBonus(empId, employeeOverrides = {}, employeeMaster = {}) {
  // 優先度1: overrides（unified_store）から取得
  if (employeeOverrides && employeeOverrides[empId]) {
    const bonus = employeeOverrides[empId].jocho_katen ?? employeeOverrides[empId].johoKaten ?? 0;
    if (Number.isFinite(bonus)) return bonus;
  }
  // 優先度2: employee_master から取得
  if (employeeMaster?.employees?.[empId]) {
    const bonus = employeeMaster.employees[empId].jocho_katen ?? 0;
    if (Number.isFinite(bonus)) return bonus;
  }
  return 0;
}
```

---

## データフロー

### 1. CSV アップロード時のデータフロー

```
抽出データ(ALL).csv
      ↓
  loadCsvObjects()
      ↓
  buildRanking()
      ↓
unified_store.rankings に格納していた（2026-10-19 に書き戻しを廃止し、空にした）
      ↓
ランキング計算結果
```

**重要**: CSV 取込時は `masters.employees` が更新されます。既に設定されている `overrides` 設定は**変更されません**。

**実装**: `routes/api.js:825` → `src/data/employeeMasterBuilder.js:281-442`

### 2. 管理画面で社員編集時のデータフロー

```
管理画面「社員編集」フォーム
      ↓
POST /api/admin/employee-master/update
      ↓
【同時実行】
  ├─ employee_master.json を更新
  └─ unified_store.overrides.employees を更新
      ↓
  recalculateDraft()
      ↓
ランキング再計算
```

**実装**: `routes/api.js:1267-1450`

```javascript
// Step 1: unified_store.overrides.employees を更新
await updateEmployee('draft', normalizedEmpNo, updates);  // L1369

// Step 2: employee_master.json も直接更新
fs.writeFileSync(masterPath, JSON.stringify(master, null, 2), 'utf-8');  // L1410
```

### 3. 本番公開時のデータフロー

```
draft の unified_store.json
      ↓
unifiedStoreLoader.copyBetweenModes()
      ↓
public の unified_store.json にコピー
      ↓
publishedAt メタデータを追加
      ↓
本番環境で使用可能
```

**実装**: `src/data/unifiedStoreLoader.js:373-387`

---

## CSV取込時の動作

### ✅ 更新される

| ファイル | 更新内容 | 理由 |
|---------|---------|------|
| `employee_master.json` | 社員属性・対象/対象外 | CSV データを反映 |
| `unified_store.json`/`masters.employees` | employee_master.json と同期 | 統合ストア更新 |

### ❌ 更新されない

| ファイル | 理由 |
|---------|------|
| `unified_store.json`/`overrides.employees` | CSV 処理は overrides に触れない |
| `unified_store.json`/`overrides.projects` | CSV 処理は overrides に触れない |

### 結論

```
既存の overrides 設定
  ├─ 初期値だろうが
  ├─ 設定済みだろうが
  └─ CSV 取込によって変更されない（保持される）
```

**実装**: `src/data/employeeMasterBuilder.js` 内で unified_store は参照されない

---

## 管理画面編集時の動作

### 社員情報編集時（/api/admin/employee-master/update）

```
入力: { empNo, targetType, outOfScopeReason, jochoKaten, projectStatuses[] }
  ↓
【Step 1】unified_store.overrides.employees を更新（L1369）
  └─ isTarget, outOfScopeReason, johoKaten
  ↓
【Step 2】employee_master.json を直接更新（L1410）
  └─ target_type, out_of_scope_reason
  ↓
【Step 3】工番別ステータスを overrides.projects に保存（L1383）
  └─ projectStatuses がある場合
  ↓
【Step 4】recalculateDraft()
  └─ ランキング再計算
```

**実装**: `routes/api.js:1267-1450`

### 画面入力（overrides）と CSV の関係

| 修正箇所 | 更新対象 | CSV 上書き影響 |
|---------|---------|-----------|
| 対象/対象外 | employee_master.json | 次の CSV 取込で上書きされる |
| 上長加点 | overrides.employees | CSV 取込では変更なし |
| 工番別対象 | overrides.projects | CSV 取込では変更なし |

---

## 注意事項

### 🔴 禁止事項

1. ❌ `user_overrides.json` を直接操作
   - 互換性レイヤーのため、読み込み止まり
   - 新規保存は `unified_store.json` に自動統合

2. ❌ `masters.employees` を手修正して保存
   - CSV アップロード時に上書きされる
   - 管理画面経由でのみ修正

3. ❌ 2重データ管理
   - unified_store と別ファイルで並行管理禁止
   - SSOT 原則に違反

4. ❌ overrides.employees.isTarget を対象/対象外判定に使用
   - 社員レベルの判定には masters.employees.target_type のみ
   - overrides は上長加点のみで使用

### ✅ 必須事項

1. ✅ 値を修正する場合は必ず API を経由
   - `updateEmployee()` / `updateProject()` 関数を使用
   - atomic write で一貫性を保証

2. ✅ タイムスタンプは JST（日本時間 UTC+9）
   - `new Date().toISOString()` で統一
   - ログ出力・API レスポンスすべて JST

3. ✅ CSV 取込後は overrides が保持される
   - overrides 設定が一度設定されたら、CSV 取込では変更されない
   - 手修正が恒久的に機能する設計

4. ✅ データ保全のため ディープコピーを使用
   - JSON.parse(JSON.stringify(...)) で元データを保護
   - null/undefined チェックで破損防止

### 📊 データ検証チェックリスト

修正・機能追加時に確認してください：

- [ ] unified_store.json の構造は有効か（validateUnifiedStore()）
- [ ] 社員番号は正規化（8桁ゼロパディング）されているか
- [ ] overrides.employees への保存は updateEmployee() 経由か
- [ ] overrides.projects への保存は updateProject() 経由か
- [ ] タイムスタンプは ISO 8601 形式か
- [ ] 社員レベル対象判定は masters.employees.target_type から取得か
- [ ] CSV 取込時に overrides が上書きされていないか
- [ ] draft → public 公開時に metadata.publishedAt が更新されているか

---

## 関連ドキュメント

- [ARCHITECTURE.md](./ARCHITECTURE.md) - 全体アーキテクチャ
- [CLAUDE.md](../CLAUDE.md) - 開発ガイドライン
- routes/api.js - API エンドポイント実装
- src/data/unifiedStoreLoader.js - ストア操作関数
- src/scoring/aggregate.js - ランキング計算エンジン

---

## 変更履歴

| 版 | 日付 | 内容 |
|----|------|------|
| 1.0 | 2026-10-07 | 初版作成（実装ベース調査） |

**作成者**: Claude Code (実装ベース調査)  
**最終確認**: 2026-10-07
