# 開発インセンティブ ランキング - システム全体資産一覧

**作成日時**: 2026-09-16  
**対象**: 検証環境へのファイル入れ替え用

---

## 【★ 本日更新ファイル - 最優先でコピー対象】

### 🔴 【フロントエンド UI修正】- 社員詳細編集モーダルのレイアウト刷新

| ファイルパス | 最終更新 | 修正内容 |
|---|---|---|
| `public/index.html` | 2026-09-16 17:19:38 | ✅ モーダル横幅: max-w-4xl → max-w-6xl |
| | | ✅ 基本情報を2行構成に集約 |
| | | ✅ 区切り線（border-t）を追加 |
| | | ✅ 余白を最適化（p-6 → p-4） |
| `public/css/tailwind.css` | 2026-09-16 17:17:51 | ✅ CSS ビルド済み（本体反映） |

### 🟠 【バックエンド・API】

| ファイルパス | 最終更新 | 用途 |
|---|---|---|
| `routes/api.js` | 2026-09-16 17:01:17 | API エンドポイント実装 |
| `server.js` | 2026-08-25 | サーバー本体 |

### 🟡 【フロントエンド JavaScript】

| ファイルパス | 最終更新 | 用途 |
|---|---|---|
| `public/js/app.js` | 2026-09-16 16:25:13 | UI ロジック、モーダル処理、ツールチップ |

### 🟡 【集計・ランキングロジック】

| ファイルパス | 最終更新 | 用途 |
|---|---|---|
| `src/rankingService.js` | 2026-09-16 12:38:47 | ランキング集計、キャッシュ管理、再集計 |
| `src/scoring/aggregate.js` | 2026-09-16 15:20:58 | ランキング計算エンジン、ポイント集計 |
| `src/data/extractAll.js` | 2026-09-16 10:01:38 | 抽出データ(ALL).csv処理 |

### 🟡 【プロジェクト設計書】

| ファイルパス | 最終更新 | 用途 |
|---|---|---|
| `CLAUDE.md` | 2026-09-16 16:25:57 | システム全体の設計・実装ガイド（★重要） |

---

## 【全体ファイル構成】

### 📂 ソースコード（src/）

```
src/
├── config.js                           2026-06-29
├── rankingService.js                   ⭐ 2026-09-16 (最新)
├── data/
│   ├── csvLoader.js                    2026-06-25
│   ├── shuukei.js                      2026-08-28 (集計.csv処理)
│   ├── extractAll.js                   ⭐ 2026-09-16 (最新)
│   ├── validation.js                   2026-08-27
│   ├── masters.js                      2026-09-09
│   ├── masterValidation.js             2026-09-02
│   ├── employeeMasterBuilder.js        2026-09-01
│   ├── unifiedStoreLoader.js           2026-09-15 (統合ストア)
│   ├── rules.json                      2026-09-03 (ルール定義)
│   └── bk_rules.json                   2026-07-10 (バックアップ)
├── scoring/
│   ├── aggregate.js                    ⭐ 2026-09-16 (最新)
│   ├── departmentSummary.js            2026-07-06
│   └── rules.js                        2026-06-26
└── styles/
    └── input.css                       2026-09-04 (Tailwind source)
```

### 📂 バックエンド（ルーティング・スクリプト）

```
├── server.js                           2026-08-25
├── routes/
│   └── api.js                          ⭐ 2026-09-16 (最新)
├── scripts/
│   ├── exportRankingCsv.js             2026-07-10
│   ├── generate-master-json.js         2026-08-27
│   └── v5-migration/
│       └── initializeUnifiedStore.js   2026-09-11
└── package.json                        ⭐ 2026-09-11 (最新)
```

### 📂 フロントエンド（public/）

```
public/
├── index.html                          ⭐ 2026-09-16 (最新・本日修正)
├── hello.html                          2026-06-25
├── js/
│   └── app.js                          ⭐ 2026-09-16 (最新)
├── css/
│   └── tailwind.css                    ⭐ 2026-09-16 (最新・ビルド済み)
└── img/
    ├── cat-paw.png                     2026-06-26
    ├── YSD_B_カラー_白.png             2026-06-26
    ├── 本番_掲載写真.jpg               2026-08-28
    ├── 掲載写真.jpg                    2026-06-26
    ├── 印鑑.jpg                        2026-09-02
    ├── rule-quality-example.png        2026-09-02
    ├── rule-productivity-example.png   2026-09-02
    ├── rule-productivity-calc.png      2026-09-02
    └── rule-revenue-example.png        2026-08-06
```

### 📂 データファイル（data/）

#### 本番公開用（data/public/）

```
data/public/
├── employee_master.json                2026-08-28 (社員マスタ)
├── unified_store.json                  2026-09-15 (統合ストア)
├── 抽出データ.csv                      2026-08-28
├── 抽出データ(ALL).csv                 2026-08-28
├── 集計.csv                            2026-08-28
├── 基準pt.csv                          2026-09-09
└── master/
    ├── index.json                      2026-08-27
    ├── quality_point_master.json       2026-08-27
    ├── scale_point_master.json         2026-08-27
    ├── department_master.json          2026-08-27
    ├── award_master.json               2026-09-02
    └── awardee_info.json               2026-09-11
```

#### 下書き・編集用（data/draft/）

```
data/draft/
├── employee_master.json                ⭐ 2026-09-15 (最新)
├── unified_store.json                  ⭐ 2026-09-16 (最新)
├── user_overrides.json                 2026-09-11 (社員・工番オーバーライド)
├── 抽出データ.csv                      ⭐ 2026-09-15 (最新)
├── 抽出データ(ALL).csv                 2026-09-11
├── 集計.csv                            ⭐ 2026-09-16 (最新・自動生成)
├── 基準pt.csv                          2026-09-09
└── master/
    ├── index.json                      2026-08-27
    ├── quality_point_master.json       2026-09-09
    ├── scale_point_master.json         2026-09-09
    ├── department_master.json          2026-09-10
    ├── award_master.json               2026-09-09
    └── awardee_info.json               2026-09-11
```

#### アーカイブ・バックアップ

```
data/archive/                           2026-08-03 ～ 2026-09-09
data/backup/                            2026-09-03 (ルール定義バックアップ)
.backup/                                2026-09-09 (基準pt.csv バックアップ)
```

### 📂 テスト・検証

```
test/
├── test-unified-store.js               2026-09-15
├── phase1-validation.js                2026-09-09
├── phase3-validation.js                2026-09-09
├── validate-masters.js                 2026-08-27
└── investigate-test2-diff.js           2026-08-26

TEST_SETUP_GUIDE.md                     2026-09-15
```

### 📂 設定ファイル

```
package.json                            ⭐ 2026-09-11 (最新)
package-lock.json                       2026-07-31
tailwind.config.js                      2026-07-06
.gitignore                              2026-07-09
```

### 📂 ドキュメント

```
CLAUDE.md                               ⭐ 2026-09-16 (最新・本日更新)
DEPLOY.md                               2026-09-04
PHASE2_COMPLETION_REPORT.md             2026-09-11
HOTFIX_*.md                             2026-09-11 (複数)
DIAGNOSTIC_REPORT.md                    2026-09-11
TEST_SETUP_GUIDE.md                     2026-09-15

docs/
├── マスタメンテ関連ドキュメント（複数） 2026-08-31 ～ 2026-09-01
├── バグフィックスドキュメント（複数）   2026-09-10 ～ 2026-09-11
├── マスタルール_ポイント算出基準.md     2026-07-03
├── 設計書_開発インセンティブランキング.md 2026-07-16
├── 移行手順書_Node.js.md               2026-09-04
├── 社員マスタ.csv                      2026-08-28
├── 社員マスタ_20260831.csv             2026-08-31
└── 素材/
    ├── 5.品質（質）評価について_算出例.png
    ├── 6.品質（量）について_算出例.png
    └── 7.収益力について_算出例.png
```

---

## 【検証環境へのコピー優先順序】

### **優先度 1 - 本日更新（2026-09-16）- 【必須・最優先】**

```bash
# フロントエンド UI修正（本日の修正対象）
cp public/index.html         [検証環境]/public/index.html
cp public/css/tailwind.css   [検証環境]/public/css/tailwind.css

# フロントエンド JavaScript
cp public/js/app.js          [検証環境]/public/js/app.js

# バックエンド
cp routes/api.js             [検証環境]/routes/api.js
cp src/rankingService.js     [検証環境]/src/rankingService.js
cp src/scoring/aggregate.js  [検証環境]/src/scoring/aggregate.js
cp src/data/extractAll.js    [検証環境]/src/data/extractAll.js

# プロジェクト設計書
cp CLAUDE.md                 [検証環境]/CLAUDE.md
```

### **優先度 2 - 最近更新（2026-09-15） - 【重要】**

```bash
# マスタデータ・統合ストア
cp data/public/unified_store.json           [検証環境]/data/public/unified_store.json
cp data/draft/unified_store.json            [検証環境]/data/draft/unified_store.json
cp data/draft/employee_master.json          [検証環境]/data/draft/employee_master.json
cp data/public/employee_master.json         [検証環境]/data/public/employee_master.json

# CSV データ
cp data/draft/抽出データ.csv               [検証環境]/data/draft/抽出データ.csv
cp data/draft/集計.csv                     [検証環境]/data/draft/集計.csv

# ソースコード
cp src/data/unifiedStoreLoader.js          [検証環境]/src/data/unifiedStoreLoader.js

# 設定・パッケージ
cp package.json                             [検証環境]/package.json
```

### **優先度 3 - 月次更新（2026-09-11以降） - 【必要に応じて】**

```bash
# オーバーライド・ユーザー設定
cp data/draft/user_overrides.json          [検証環境]/data/draft/user_overrides.json

# マスタ JSON
cp data/draft/master/*.json                [検証環境]/data/draft/master/
cp data/public/master/*.json               [検証環境]/data/public/master/

# テスト・ドキュメント
cp test/test-unified-store.js              [検証環境]/test/
cp TEST_SETUP_GUIDE.md                     [検証環境]/
```

### **優先度 4 - その他定期ファイル - 【必要に応じて】**

```bash
# 全ソースコード
cp -r src/                                 [検証環境]/src/
cp -r public/                              [検証環境]/public/
cp -r routes/                              [検証環境]/routes/
cp -r scripts/                             [検証環境]/scripts/
cp -r data/                                [検証環境]/data/

# 設定ファイル
cp tailwind.config.js                      [検証環境]/
cp package-lock.json                       [検証環境]/
cp .gitignore                              [検証環境]/

# ドキュメント
cp DEPLOY.md                               [検証環境]/
cp -r docs/                                [検証環境]/docs/
```

---

## 【検証環境セットアップ手順】

### 1️⃣ ファイルコピー

上記の優先度順にファイルをコピーします。

### 2️⃣ 依存パッケージ更新

```bash
cd [検証環境]
npm install
```

### 3️⃣ CSS ビルド（Tailwind）

```bash
npm run build:css
```

### 4️⃣ サーバー再起動

```bash
npm start
```

### 5️⃣ ブラウザキャッシュクリア＆確認

- **Windows/Linux**: `Ctrl + F5`
- **Mac**: `Command + Shift + R`

### 6️⃣ 管理画面にアクセス

```
http://localhost:3000?mode=admin&key=Incentive2026
```

### 7️⃣ 社員詳細編集モーダルで修正内容を確認

任意の社員を選択してモーダルを開き、以下を確認：
- ✅ モーダル横幅が広がっている（max-w-6xl適用）
- ✅ 基本情報が2行にコンパクト化
- ✅ 1行目と2行目の間に区切り線が表示
- ✅ 工番明細テーブルの表示行数が増加

---

## 【ファイル サイズ一覧】

| ファイル | サイズ（参考） |
|---|---|
| `public/index.html` | ~140KB |
| `public/js/app.js` | ~250KB |
| `routes/api.js` | ~95KB |
| `src/rankingService.js` | ~35KB |
| `src/scoring/aggregate.js` | ~60KB |
| `public/css/tailwind.css` | ~400KB (ビルド済み最小化) |
| `CLAUDE.md` | ~350KB (ドキュメント) |

---

## 【差分確認方法】

検証環境のファイルとの差分を確認するには：

```bash
# 本環境のファイルリストを出力
git ls-files | sort > current-files.txt

# 検証環境のファイルリストと比較
diff current-files.txt [検証環境]/file-list.txt

# 特定ファイルの差分確認
diff -u [検証環境]/public/index.html public/index.html
```

---

**最終チェック日**: 2026-09-16 17:30  
**作成者**: Claude Haiku 4.5  
**ステータス**: ✅ 検証環境コピー準備完了
