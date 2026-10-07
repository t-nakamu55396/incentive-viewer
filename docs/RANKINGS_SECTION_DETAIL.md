# rankings セクション 詳細仕様書

**バージョン**: v7.3.8+  
**作成日**: 2026-10-07  
**対象ファイル**: `unified_store.json` / `rankings` セクション

---

## 📋 目次

1. [概要](#概要)
2. [ランキング配列の構造](#ランキング配列の構造)
3. [各フィールドの詳細](#各フィールドの詳細)
4. [targetDetails（ツールチップ用統計値）](#targetdetailsツールチップ用統計値)
5. [生成フロー](#生成フロー)
6. [API レスポンスでの使用](#api-レスポンスでの使用)
7. [計算式](#計算式)

---

## 概要

### 役割
`rankings` セクションは、ランキング計算結果のキャッシュです。以下の用途で使用されます：

| 用途 | 詳細 |
|------|------|
| **管理画面表示** | `/api/admin/draft-data` で返されるランキング一覧 |
| **ツールチップ表示** | 社員カード上のツールチップで詳細統計値を表示 |
| **パフォーマンス最適化** | ランキング再計算後にキャッシュして再利用 |

### 更新タイミング
```
以下の場合にランキングが再計算され、rankings が更新されます：

1. CSV アップロード時
   → buildRanking() で全体再計算
   
2. 管理画面で社員編集時
   → recalculateDraft() で部分更新
   
3. 管理画面で工番編集時
   → recalculateDraft() で部分更新
   
4. サーバー再起動時
   → reload() で全体初期化
```

**実装**: `src/rankingService.js` の `buildRanking()` 出力

---

## ランキング配列の構造

### 完全な1件のスキーマ

```json
{
  "部署CD": "GB20",
  "部署名": "営業部",
  "社員番号": "00056437",
  "社員名": "田中太郎",
  "スキルポジション": "アソシエイト",
  
  "品質": 18.5,
  "生産性": 12.3,
  "収益力": 42,
  "収益力合計": 42,
  "収益上限": 70,
  "上長加点": 5,
  "合計": 77.8,
  
  "平均対工期": 85.5,
  "品質範囲": { "min": 15, "max": 22 },
  
  "順位": 1,
  "賞": "トップ賞",
  "賞キー": "top",
  
  "不備": false,
  "aiEvaluation": "優秀",
  
  "totalEmployeeHours": 1850,
  
  "targetDetails": {
    "avgProgress": 85.5,
    "qualityPoints": [18, 19, 20],
    "targetHours": 1650,
    "allHours": 1850,
    "totalRevenueAmount": 42,
    "totalRevenueAmountValue": 3500000,
    "revenueDetails": [
      { "workNo": "428734-00", "projectName": "プロジェクトA", "amount": 1500000 },
      { "workNo": "450145-00", "projectName": "プロジェクトB", "amount": 2000000 }
    ],
    "items": [
      {
        "workNo": "428734-00",
        "projectName": "プロジェクトA",
        "progress": 90,
        "qualityPt": 18,
        "calcHours": 800,
        "revenue": 1500000
      }
    ],
    "outOfScopeItems": [
      {
        "workNo": "009999-04",
        "projectName": "テスト工番",
        "totalHours": 100,
        "reason": "テスト用"
      }
    ]
  },
  
  "details": [
    {
      "工番": "428734-00",
      "案件名": "プロジェクトA",
      "対象FLG": "1",
      "対工期": 90,
      "品質pt": 18,
      "生産性%": 95,
      "算出対象時間": 800,
      "総労働時間": 820,
      "規模": "M",
      "スケールpt": 20,
      "収益金額": 1500000
    },
    {
      "工番": "450145-00",
      "案件名": "プロジェクトB",
      "対象FLG": "1",
      "対工期": 82,
      "品質pt": 19,
      "生産性%": 88,
      "算出対象時間": 850,
      "総労働時間": 880,
      "規模": "L",
      "スケールpt": 22,
      "収益金額": 2000000
    },
    {
      "工番": "009999-04",
      "案件名": "テスト工番",
      "対象FLG": "0",
      "対工期": null,
      "品質pt": null,
      "生産性%": null,
      "算出対象時間": null,
      "総労働時間": 100,
      "規模": null,
      "スケールpt": null,
      "収益金額": 0,
      "対象外理由": "テスト用"
    }
  ]
}
```

---

## 各フィールドの詳細

### 基本情報

| フィールド | データ型 | 説明 |
|-----------|---------|------|
| `部署CD` | string | 部署コード（GB20 等） |
| `部署名` | string | 部署名（営業部 等） |
| `社員番号` | string | 社員番号（8桁） |
| `社員名` | string | 社員名 |
| `スキルポジション` | string | スキルポジション |

### スコア計算結果

| フィールド | データ型 | 役割 | 計算式 |
|-----------|---------|------|--------|
| `品質` | number | 品質ポイント平均 | 対象FLG=1 の品質pt の平均 |
| `生産性` | number | 生産性ポイント平均 | 対象FLG=1 の生産性% の平均 |
| `収益力` | number | 規模ポイント合計 | スケールpt の合計（上限70） |
| `収益力合計` | number | 収益力の確定値 | 対象工番から計算 |
| `収益上限` | number | 収益力の上限値 | システム設定値（70） |
| `上長加点` | number | 上長による加点 | -30～+30 |
| `合計` | number | **総合スコア** | 品質 + 生産性 + 収益力 + 上長加点 |

**計算の詳細**: [calcScore() 実装を参照](#計算式)

### ランキング情報

| フィールド | データ型 | 説明 | 生成タイミング |
|-----------|---------|------|-----------|
| `順位` | number | 最終順位（1から連番） | ソート後に付与 |
| `賞` | string | 賞名（"トップ賞", "金賞", "銀賞" 等） | 順位に応じて決定 |
| `賞キー` | string | 賞の識別キー（"top", "gold", "silver" 等） | API/UI で使用 |

**実装**: `src/scoring/aggregate.js:728-743`

### 状態フラグ

| フィールド | データ型 | 説明 |
|-----------|---------|------|
| `不備` | boolean | true = 対象工番なし（インセンティブ対象外） |
| `aiEvaluation` | string | AI 評価（オプション、AIRatingsMap から取得） |

### 時間・統計値

| フィールド | データ型 | 説明 |
|-----------|---------|------|
| `totalEmployeeHours` | number | **社員の総労働時間グランド合計**（対象+対象外） |
| `平均対工期` | number | 対象工番の対工期（%）の平均値 |
| `品質範囲` | Object | `{ min, max }` 対象工番の品質ポイント範囲 |

---

## targetDetails（ツールチップ用統計値）

### 用途
ランキング画面で社員カードをホバーした際に表示するツールチップの統計データです。

### 構造

```json
{
  "avgProgress": 85.5,
  "qualityPoints": [18, 19, 20],
  "targetHours": 1650,
  "allHours": 1850,
  "totalRevenueAmount": 42,
  "totalRevenueAmountValue": 3500000,
  "revenueDetails": [...],
  "items": [...],
  "outOfScopeItems": [...]
}
```

### 各フィールドの役割

#### 1. avgProgress（対工期平均）
```json
"avgProgress": 85.5
```
- **役割**: 対象工番の対工期（%）の平均
- **計算**: 対象FLG=1 の対工期を平均
- **用途**: ツールチップで「平均対工期: XX%」と表示

#### 2. qualityPoints（品質ポイント一覧）
```json
"qualityPoints": [18, 19, 20]
```
- **役割**: 対象工番ごとの品質ポイント
- **計算**: 対象FLG=1 の details から品質pt を抽出
- **用途**: ツールチップで品質分布を表示

#### 3. targetHours & allHours（時間関連）
```json
"targetHours": 1650,
"allHours": 1850
```
- **targetHours**: 対象工番の算出対象時間合計
- **allHours**: 社員の総労働時間グランド合計（対象＋対象外）
- **用途**: ツールチップで「対象工番: 1650h / 全工番: 1850h」と表示

#### 4. totalRevenueAmount & totalRevenueAmountValue（収益関連）
```json
"totalRevenueAmount": 42,
"totalRevenueAmountValue": 3500000
```
- **totalRevenueAmount**: 規模ポイント合計（42pt）
- **totalRevenueAmountValue**: 収益金額合計（¥3,500,000）
- **用途**: ツールチップで収益情報を表示

#### 5. revenueDetails（収益工番一覧）
```json
"revenueDetails": [
  {
    "workNo": "428734-00",
    "projectName": "プロジェクトA",
    "amount": 1500000
  },
  {
    "workNo": "450145-00",
    "projectName": "プロジェクトB",
    "amount": 2000000
  }
]
```
- **役割**: 対象工番の工番別収益情報
- **用途**: ツールチップで収入源となった工番を列挙

#### 6. items（対象工番の詳細）
```json
"items": [
  {
    "workNo": "428734-00",
    "projectName": "プロジェクトA",
    "progress": 90,
    "qualityPt": 18,
    "calcHours": 800,
    "revenue": 1500000
  }
]
```
- **役割**: 対象工番（対象FLG=1）のみの詳細データ
- **構成フィールド**:
  - `workNo`: 工番
  - `projectName`: 案件名
  - `progress`: 対工期（%）
  - `qualityPt`: 品質ポイント
  - `calcHours`: 算出対象時間
  - `revenue`: 収益金額
- **用途**: ツールチップで対象工番のテーブルを表示

#### 7. outOfScopeItems（対象外工番の詳細）
```json
"outOfScopeItems": [
  {
    "workNo": "009999-04",
    "projectName": "テスト工番",
    "totalHours": 100,
    "reason": "テスト用"
  }
]
```
- **役割**: 対象外工番（対象FLG=0）のみの詳細データ
- **構成フィールド**:
  - `workNo`: 工番
  - `projectName`: 案件名
  - `totalHours`: 総労働時間
  - `reason`: 対象外理由
- **用途**: ツールチップで対象外工番をセクション分けして表示

**実装**: `src/scoring/aggregate.js:249-288` (buildTargetDetailStats)

---

## 生成フロー

### buildRanking() の処理フロー

```
入力: records[], masters, unifiedStore, employeeMaster
      ↓
【Step 1】社員ごとに工番を集計
  ├─ 対象FLG=1 の工番: スコア計算
  └─ 対象FLG=0 の工番: 情報保持のみ
      ↓
【Step 2】社員別スコア計算
  ├─ 品質 = 対象工番の品質pt平均
  ├─ 生産性 = 対象工番の生産性%平均
  ├─ 収益力 = スケールpt合計（≤70）
  └─ 合計 = 品質 + 生産性 + 収益力 + 上長加点
      ↓
【Step 3】ランキング配列を構築（targetDetails含む）
  └─ buildTargetDetailStats() で統計値を計算
      ↓
【Step 4】合計スコアで降順ソート
      ↓
【Step 5】順位と賞名を付与
  ├─ 同点の場合は同じ順位
  └─ 賞定義マスター（masters.awards）から決定
      ↓
出力: ranking[] (順位付き、targetDetails含む)
      ↓
unified_store.rankings に保存
```

**実装**: `src/scoring/aggregate.js:308-746`

---

## API レスポンスでの使用

### `/api/admin/draft-data` エンドポイント

管理画面で下書きランキングを取得する際のレスポンス構造：

```json
{
  "ok": true,
  "ranking": [
    { /* 1件のランキングオブジェクト */ },
    { /* 2件目 */ }
  ],
  "allEmployees": [
    { /* すべての社員（対象＋対象外） */ }
  ],
  "totalEmployees": 153,
  "generatedAt": "2026-10-07T12:00:00.000Z",
  "warning": false
}
```

### `/api/ranking` エンドポイント（public）

本番環境でのレスポンス。user_overrides は適用されない（データ保全）：

```json
{
  "ok": true,
  "ranking": [
    { /* public 公開済みランキング */ }
  ],
  "totalEmployees": 153
}
```

**重要**: public ランキングには、draft で設定された手修正（overrides）が**含まれません**。

---

## 計算式

### 総合スコア計算

```
合計 = 品質 + 生産性 + 収益力 + 上長加点
```

#### 品質（質 Ave）
```
品質 = 対象工番の品質pt の平均
    = SUM(対象工番の品質pt) / 対象工番数
    
例）品質pt が [18, 20, 19] の場合
    = (18 + 20 + 19) / 3 = 19.0
```

#### 生産性（生産性 Ave %）
```
生産性 = 対象工番の生産性(%) の平均
      = SUM(対象工番の生産性%) / 対象工番数

例）生産性% が [95%, 88%, 90%] の場合
    = (95 + 88 + 90) / 3 = 91.0
```

#### 収益力（規模 Add、上限70）
```
収益力 = MIN( SUM(対象工番のスケールpt), 70 )

例）スケールpt が [20, 22, 25] の場合（合計67）
    = MIN(67, 70) = 67
    
例）スケールpt が [20, 22, 30] の場合（合計72）
    = MIN(72, 70) = 70（キャップ）
```

#### 上長加点
```
上長加点 = overrides.employees[emp_no].jocho_katen
        or masters.employees[emp_no].jocho_katen
        
範囲: -30 ～ +30
```

### 対象外判定

```
不備 = true の条件:
  ├─ 対象FLG=1 の工番が0件（インセンティブ対象外）
  └─ 社員が employee_master.json で target_type = "対象外"

不備 = false の条件:
  └─ 対象FLG=1 の工番が1件以上ある
```

---

## トラブルシューティング

### Q: targetDetails が空またはデータがない

**A**: 以下を確認

1. 対象FLG=1 の工番が存在するか
   ```
   details 配列で対象FLG=1 のレコード数を確認
   ```

2. 品質pt・生産性%・スケールpt が正しく入力されているか
   ```
   抽出データ(ALL).csv の品質・生産性・規模列をチェック
   ```

3. ランキングが再計算されているか
   ```
   lastModifiedAt が最新か確認
   buildRanking() が実行されたか確認
   ```

### Q: 順位がズレている

**A**: 以下の原因が考えられます

1. **同点判定の誤解**
   - 合計が同じ場合は同じ順位が付与される
   - 例）1位が2名の場合、次は3位（2位はなし）

2. **不備フラグが正しく付いているか**
   ```
   不備=true の社員は順位なしで末尾に集約される
   ```

3. **上長加点が反映されているか**
   ```
   overrides.employees で最新値が保存されているか確認
   ```

---

## 参考ファイル

- **実装**: `src/scoring/aggregate.js:249-746`
- **API**: `routes/api.js:984-1020` (getDraftRanking)
- **ランキング管理**: `src/rankingService.js`

---

## 変更履歴

| 版 | 日付 | 内容 |
|----|------|------|
| 1.0 | 2026-10-07 | 初版作成（rankings セクション詳細化） |

**作成者**: Claude Code (実装ベース調査)  
**最終確認**: 2026-10-07
