# 開発インセンティブ ランキング - アーキテクチャ & 設計書

> このファイルは詳細な設計書・アーキテクチャ・バージョン履歴を記載しています。
> AI 向けの簡潔なガイドラインは [CLAUDE.md](CLAUDE.md) を参照してください。

---

## プロジェクト概要

システム開発部の開発インセンティブ制度に基づく、社員のランキング・部署別集計・評価基準を表示するWebアプリケーション。

- **起動方法**: `npm start` または `npm run dev`
- **URL**: http://localhost:3001
- **技術スタック**: Node.js + Express + バニラ JavaScript + Tailwind CSS
- **最新バージョン**: v7.3.25

---

## データソース（SSOT - Single Source of Truth）

### v7.3.25：本番公開前の公開データ自動退避
- **【機能追加】本番公開時、上書き前の public データを退避**
  - 変更内容: 「本番公開」実行時、公開側の現在のファイルを `data/backup/publish/<公開時刻yyyyMMddHHmmssSSS>/` へコピーし、`manifest.json`（公開日時・公開元・退避ファイル一覧）を書き出す
  - 対象: 公開側に存在する unified_store.json、employee_master.json、抽出データ(ALL).csv、display-config.json、master/ 配下の JSON（公開側に無い初回公開はコピーなし）
  - 失敗時: 退避に失敗したら公開を中止（公開側は未変更）
  - 保持: 最新30世代。古いものは公開成功後に削除（17桁以外の名前は対象外。ルール用 `data/backup/rules_*.json` は影響なし）
  - API 応答: `POST /api/admin/publish` の応答に `backupDir` を追加
  - 修正ファイル: src/rankingService.js（publishDraft / backupPublishedData / pruneOldPublishBackups）、routes/api.js、.gitignore（data/backup/publish/ を Git 管理外に）、tests/unit/rankingService.test.js（UT-51〜57）

### v7.3.15 現在（最新）

| データ種別 | ファイル | パス | 用途 |
|---|---|---|---|
| 社員マスタ | employee_master.json | data/draft/master/ | 対象/対象外判定、社員属性 |
| 工番実績 | 抽出データ(ALL).csv | data/draft/ | ランキング計算の基本データ（工番・工番名・社員別時間） |
| **統合ストア** | **unified_store.json** | **data/draft/** | **オーバーライド・ランキング・マスタ集約** |
| マスタ | quality_master.json | data/draft/master/ | 品質評価ランク |
| マスタ | scale_master.json | data/draft/master/ | 規模評価ランク |
| マスタ | department_master.json | data/draft/master/ | 部署マスタ |
| マスタ | award_master.json | data/draft/master/ | 賞判定条件 |
| **システム設定** | **system_config.json** | **data/draft/** | **ハードコーディング定数の一元管理（v7.3.x）** |
| 表示設定 | display-config.json | data/draft/ | タイトル・集計期間 |
| 受賞者情報 | awardee_info.json | data/draft/master/ | 写真・コメント・タイトル |
| 社員マスタ（CSV形式） | 社員マスタ.csv | data/draft/ | 社員属性アップロード（補足用） |

**廃止ファイル:**
- ❌ 抽出データ.csv（v7.2.0 以降）：抽出データ(ALL).csv へ統一。アップロード対象から削除
- ❌ 集計.csv（v7.2.0 以降）：自動生成キャッシュから unified_store ベースへ移行。手動アップロード禁止
- ❌ 基準pt.csv：JSON マスタへ一本化
- ❌ user_overrides.json（v5.0.0 以降）：unified_store.overrides に統合

---

## アーキテクチャ（v7.2.0 以降）

### system_config.json システム設定（v7.3.x）

**ハードコーディング定数を一元管理。ビジネスロジック内の定数値を外出し化した設定ファイル。**

```json
{
  "version": "1.0",
  "investment": {
    "unitPrice": 3600,
    "profitMargin": 0.8
  },
  "maxPoints": {
    "revenue": 70
  }
}
```

**設定値の用途:**

| 設定 | 値 | 用途 | 設計書参照 |
|---|---|---|---|
| `investment.unitPrice` | 3600 | 社内投資工番（収支区分=25）の時間当たり単価（円/時間） | rules.json 第7章「収益力について」 |
| `investment.profitMargin` | 0.8 | 社内投資の粗利率の逆数（原価率 20%） | 社内投資計算: 時間×3600÷0.8 |
| `maxPoints.revenue` | 70 | 収益力（規模Pt）の上限値 | rules.json 第3章「インセンティブ算出基準」 |

**参照箇所:**
- `routes/api.js`: 工番詳細・工番リストの社内投資計算
- `src/scoring/aggregate.js`: buildRanking() 内の社内投資計算・収益力上限クリップ
- `src/scoring/rules.js`: REVENUE_CAP（後方互換性のためキャッシュ値として残す）

**アーカイブスナップショット化:**
- アーカイブ保存時: 現在の system_config.json 値をスナップショット化
- アーカイブ表示時: スナップショット値が responseData に含まれる
- 効果: 過去期データが最新設定で再計算されることを防止

---

### unified_store.json 統合ストア

```json
{
  "version": "2.0",
  "masters": {
    "employees": { "id": {...} },
    "targetFlags": { "empId": "対象" | "対象外" },
    "qualities": [{ "id", "label", "lowerBound", "point" }],
    "scales": [{ "id", "label", "lowerBound", "point" }],
    "departments": [{ "id", "name", "display_order" }],
    "awards": [{ "key", "name", "maxRank", "amount" }]
  },
  "overrides": {
    "employees": {
      "empId": {
        "johoKaten": -30～+30,
        "out_of_scope_reason": "..."
      }
    },
    "projects": {
      "workNo": {
        "empId": {
          "isTarget": true | false,
          "reason": "...",
          "progress": 0～100
        }
      }
    }
  },
  "rankings": {
    "data": [{ ...employee ranking... }],
    "summary": { "awardSummary": {}, "departmentSummary": {} }
  },
  "metadata": {
    "generatedAt": "2026-09-11T12:00:00Z",
    "recordsCount": 123
  }
}
```

### ランキング計算フロー

```
CSV読込（社員・工番実績）
  ↓
employee_master.json 読込（対象者判定）
  ↓
validEmployeeIds 構築（191人対象者）
  ↓
buildRanking() 実行
  - 優先度: employee_master > unified_store.overrides > CSV値
  - 対象工番のみ品質・生産性・収益力を計算
  - 対象外工番は別途リスト化
  ↓
applyUserOverrides() で手修正適用
  ↓
recalculateRanks() で順位採番
  ↓
ランキング確定
  → ツールチップ情報（targetDetails）も含む
  → API レスポンスに統一データを返却
```

---

## ランキング計算ロジック（v7.2.0 以降）

### buildRanking() シグネチャ（旧形式・互換性維持 v7.2.0以降）

```javascript
buildRanking(
  records,                // 抽出データ(ALL).csv レコード配列
  masters,                // JSON マスタ（quality/scale/department/award）
  excluded,               // 対象外社員ID Set（廃止予定）
  allWorks,               // 抽出データ(ALL) Map（工番→工番名マッピング）
  aiEvaluations,          // AI評価 Map（【廃止】集計.csvは自動生成キャッシュ化）
  validEmployeeIds,       // 有効社員ID Set（employee_master.json から構築）
  outOfScopeReasons,      // 対象外理由 Map（廃止予定）
  employeeMaster,         // employee_master.json
  projectOverrides,       // 工番別オーバーライド（unified_store.overrides.projects）
  allWorksWithHours,      // 工番別時間情報（抽出データ(ALL).csv の累積）
  employeeOverrides,      // 社員別オーバーライド（unified_store.overrides.employees.johoKaten）
  departmentMaster,       // department_master.json
  workDetails             // 社員別工番詳細（unified_store.overrides.projects）
)
```

**工番対象判定の優先度と判定基準（v7.3.8以降）:**

工番が集計対象かどうかは以下の優先度で判定：

1. **自動フィルタリング** (loadFilteredRecordsFromAll):
   - 工番収支区分: `"00"` (収支対応工番) **OR** `"25"` (ソフトウェア仮勘定工番)
   - **かつ** 10扱い: `"07"` (システム開発)
   - **かつ** 時間: **>= 20時間**
   - これを満たさないレコードは集計対象外

2. **対象FLG自動生成** (aggregate.js):
   - 上記フィルタを通ったレコードのみで対象FLG が生成される
   - 対象FLG = `"1"` (対象) または `"0"` (20時間未満の場合)

3. **上長による手修正** (unified_store.overrides.projects):
   - projectOverrides で社員・工番ごとに isTarget の上書き可能

4. **社員対象判定**: employee_master.json（target_type） > unified_store.targetFlags
5. **上長加点**: unified_store.overrides.employees[empId].johoKaten

### 集計対象者

- **全対象者**: employee_master.json で target_type=「対象」の社員（191人）
- **フィルタ**: 対象工番（isTarget=true）のみランキング掲載
- **スコア**: 品質pt + 生産性pt + 収益力pt + 上長加点

### 対象外理由（ツールチップ表示）

- 20時間未満の工番: 「20時間未満のため」（自動判定）
- 手修正対象外: unified_store.overrides.projects[workNo][empId].reason
- 社員対象外: unified_store.overrides.employees[empId].out_of_scope_reason

---

## ファイル構成

```
src/
├── config.js                           # 設定・表示オプション管理
├── rankingService.js                   # ランキング集計サービス（メインロジック）
├── data/
│   ├── csvLoader.js                   # CSV 読み込み（Shift_JIS/UTF-8対応）
│   ├── masters.js                     # マスタデータ処理（JSON優先）
│   ├── unifiedStoreLoader.js          # unified_store.json I/O
│   ├── extractAll.js                  # 抽出データ(ALL).csv 処理
│   ├── validation.js                  # データバリデーション
│   ├── rules.json                     # ルール画面定義（10セクション）
│   └── googleSheetsLoader.js          # Google Sheets OAuth 2.0（v7.0.0～）
├── scoring/
│   ├── aggregate.js                   # ランキング集計エンジン
│   ├── departmentSummary.js           # 部署別集計エンジン
│   └── rules.js                       # スコアリング・ユーティリティ
└── styles/
    └── input.css                      # CSS 原本（Tailwind ビルド対象）

public/
├── index.html                         # フロント HTML
├── js/app.js                          # UI描画・管理画面
└── css/tailwind.css                   # ビルド済み CSS

data/
├── public/                            # 本番公開用データ
├── draft/                             # 管理者下書きデータ
├── draft/master/                      # JSON マスタ
└── backup/publish/<公開時刻>/          # 本番公開前の公開データ退避（最新30世代・v7.3.25）

routes/
├── api.js                             # API エンドポイント
└── admin.js                           # 管理者ルート（v7.0.0～）

scripts/
├── exportRankingCsv.js                # ランキングエクスポート
└── v5-migration/                      # v5.0.0 マイグレーション
    └── initializeUnifiedStore.js      # unified_store 初期化
```

---

## ログ仕様（v7.3.8 以降）

### ログレベルと形式

サーバー起動時に `console.log()` / `console.warn()` / `console.error()` をラッパー化し、全ログに統一フォーマットを適用。

| レベル | 関数 | 用途 | タグ |
|---|---|---|---|
| INFO | console.log | 通常の情報・初期化完了 | `[INFO]` |
| WARN | console.warn | 警告・ファイル不在・検証警告 | `[WARN]` |
| ERROR | console.error | エラー・初期化失敗 | `[ERROR]` |

### ログ出力形式

```
[2026-10-01T08:56:11.015+09:00] [INFO] サーバー起動: http://localhost:3001
[2026-10-01T08:56:11.052+09:00] [INFO] [public] 抽出データ(ALL).csv 読み込み: 572 件
[2026-10-01T08:56:11.146+09:00] [WARN] ⚠️ [draft] 抽出データ(ALL).csv が見つかりません...
[2026-10-01T08:56:11.146+09:00] [ERROR] キャッシュ初期化エラー: ファイルが見つかりません
```

### タイムスタンプ形式

- **ISO 8601 形式（JST）**: `YYYY-MM-DDTHH:mm:ss.sss+09:00` （日本時間。`getNowJst()` で生成）
- 例: `2026-10-01T08:56:11.015+09:00`
- 改行を含むメッセージ：各行の先頭にタイムスタンプ + ログレベルを付与

### サーバー起動ログ

```
[2026-10-01T08:56:11.015+09:00] [INFO] サーバー起動: http://localhost:3001
[2026-10-01T08:56:11.019+09:00] [INFO] ネットワークアクセス: http://172.30.156.15:3001
[2026-10-01T08:56:11.019+09:00] [INFO] ネットワークアクセス: http://172.30.224.1:3001
```

### データ読み込みログ

```
[2026-10-01T08:56:11.052+09:00] [INFO] [public] 抽出データ(ALL).csv 読み込み: 572 件
[2026-10-01T08:56:11.146+09:00] [INFO] [public] データ初期化完了: 対象者 96 人, 受賞者 96 人
[2026-10-01T08:56:11.146+09:00] [WARN] ⚠️ [draft] 抽出データ(ALL).csv が見つかりません...
[2026-10-01T08:56:11.153+09:00] [INFO] [draft] データ初期化完了: 対象者 0 人, 受賞者 0 人
```

### API 成功ログ

```
[2026-10-01T09:15:30.123+09:00] [INFO] [Upload] 社員マスタ.csv アップロード完了: 更新 5 件, 削除 2 件
[2026-10-01T09:16:45.456+09:00] [INFO] [Upload] 抽出データ(ALL).csv アップロード完了: 572 人
[2026-10-01T09:17:10.789+09:00] [INFO] [Publish] 本番公開完了: 96 人
```

---

## バージョン履歴（v2.2.0～v7.2.10）

### v2.2.0～v2.16.0
- UI 刷新（表彰台・サマリーバッジ・グラフ）
- ツールチップマルチウィンドウ化
- ルール画面 JSON 外部化
- CSS パフォーマンス最適化

### v2.17.0：集計.csv 自動生成キャッシュ化
- ファイルサイズ 40~50KB → 5~10KB
- 手動編集廃止

### v2.18.0～v2.21.0：マスタ分離方式確立
- employee_master.json 優先判定
- CSV フォールバック廃止（v3.3.0）

### v3.0.0～v3.4.0：工番別制御
- 工番ごとの対象/対象外切替
- 20時間未満自動対象外
- ALL由来工番の識別

### v4.2.0～v5.0.0：統合ストア基盤・受賞者情報管理
- unified_store.json 導入
- awardee_info.json（写真・コメント）
- user_overrides.json 廃止

### v5.0.6～v5.0.13：ツールチップ統計値一元化
- API ベース統計値（targetDetails）
- 対工期・上長加点フィールド追加

### v5.4.0～v5.5.2：アーカイブ・表示設定 draft/public 分離
- 過去期スナップショット機能
- period URL パラメータ

### v6.0.0：社員情報検索タブ保持
- sessionStorage でソート・検索条件保存

### v7.0.0：Google OAuth 2.0 連携
- スプレッドシート直接取込
- `.env` 環境変数管理

### v7.2.0：unified_store 主導・集計.csv 廃止
- buildRanking() 13パラメータ統一
- 判定ロジック完全整合化

### v7.2.1～v7.2.7：サーバー再起動時データ同期・キャッシュ安定化
- 本番公開後 reload('public') で unified_store.json 再読み込み
- ツールチップ統計値・対象外案件表示修復

### v7.2.8：賞判定ロジック修復
- 【修復】116位以降が誤って期待賞になる問題を完全修復
- 原因：recalculateRanks() で masters.awards が undefined → DEFAULT_AWARD_TIERS（150位）が使用
- 解決：rankingService.js の reload() で newCache.masters に awards を追加

### v7.2.9：新期処理後の画面遷移最適化 & アーカイブ表示時のデータ一貫性修復
- 【改善】新期処理完了後にCSVデータ取込タブへ自動切り替え
- **sessionStorage タブ復元機能の拡張:**
  - `activeTab`：メインタブ（'admin' など）の保存・復元
  - `activeSubTab`（新規）：管理画面内のサブタブ（'admin-tab-import' など）の保存・復元
- **新規関数 activateAdminSubTab()：**
  - 指定されたサブタブをアクティブ化（initAdminSubNav と同じスタイル・表示ロジック）
  - ページリロード後にサブタブを自動選択する際の処理を整理
- 【修復】**アーカイブ表示時のデータ一貫性問題を解決:**
  - **バックエンド**: `/api/summary` に `period` パラメータのサポートを追加
    - `period` 指定時：アーカイブから部署集計を取得
    - 通常：最新の public データを返す
  - **フロントエンド**: グローバル変数 `currentPeriodKey` でperiod を保持
    - 初期化時に URL から `period` パラメータを取得・保存
    - タブ切り替え時に `refreshData()` が `currentPeriodKey` を含めた URL で API 呼び出し
  - **効果**: アーカイブ表示中のタブ切り替え時、ランキングと部署集計が同じタイミングのデータで統一
- 【改善】**アーカイブ表示時のビジュアル表示:**
  - **新規関数 showArchiveViewBadge()：**
    - ヘッダーの `archive-menu-container` に「📜 [期名] のアーカイブを表示中」バッジを表示
    - period パラメータが指定された場合のみアクティブ化
  - **効果**: ユーザーが一目でアーカイブ表示中であることを認識可能
- **効果：**
  - 新期開始後、管理画面 → CSVデータ取込タブが自動表示
  - ユーザーが次のステップ（データ取込）へスムーズに遷移
  - award_master.json の正確な賞判定（115位）が recalculateRanks() でも正しく反映
  - ユーザーが過去期データを表示中であることを視覚的に認識可能

### v7.2.10：入力値バリデーション強化 & データ形式統一
- **【修復】Data URL 形式統一（awardeeInfo.photo）**
  - 問題：uploadAwardeePhoto() は純粋な Base64 を保存、表示時も Base64 をそのまま img.src に設定
  - 結果：ブラウザが Data URL として解析できず 404 エラー
  - 解決：表示時に `'data:image/png;base64,' + base64` 形式に統一（app.js: 3箇所）
    - 337行：ランキング画面背景表示
    - 6267行：管理画面プレビュー表示
  - 【重要】公開処理（draft → public）で修正が反映されることを確認

- **【修復】コメント操作時の null チェック漏れ**
  - 問題：既存 awardee_info.json に `comments` フィールドがない場合、undefined エラー
  - 解決：3関数で comments フィールド初期化チェック追加
    - addAwardeeComment()（6633行）
    - editAwardedComment()（6686行）
    - deleteAwardeeComment()（6731行）

- **【修復】API リクエスト形式統一**
  - 問題：editAwardedComment() と deleteAwardeeComment() が全体の awardeeInfo を送信
  - 期待：API は `{ comments: [...] }` の形式を期待
  - 結果：400 Bad Request エラー
  - 解決：`{ comments: awardeeInfo.comments }` に統一

- **【改善】POST エンドポイントのバリデーション補強**
  - **POST /admin/rules - header フィールドバリデーション追加**
    - header.title：必須 + 最大256文字
    - header.date：文字列形式（オプション）
    - header.department：文字列形式（オプション）
    - header.pillars：配列型チェック
  - **POST /admin/employee-master/update - targetType 必須チェック追加**
    - 防御的プログラミング：空値チェック + ホワイトリスト維持

- **【改善】CLAUDE.md にマルチディレクトリ検証ルール追加**
  - draft/public/archives の3ディレクトリすべてで影響範囲を確認する必要性を記載
  - マスタデータ修正時は公開処理が必須であることを明記

- **【廃止】不要なテストケース削除**
  - テスト 5-1, 5-2（対象外ツールチップ）：対象外社員がランキング一覧に表示されないため実施不可
  - 対象外理由は管理画面の社員情報で確認する仕様

- **バージョン**: v7.2.10（バリデーション・形式統一リリース）

### v7.3.0：新期モーダルバリデーション修復
- **【修復】新期モーダルで期を3桁入力した際のエラーメッセージ表示位置**
  - 問題：新期モーダルで期に3桁の数字を入力してOKボタンを押すと、エラーメッセージがモーダル内ではなく背後の管理画面メッセージエリアに表示されていた
  - 原因：モーダルのバリデーション処理に「期は1～99の数値」チェック（`!/^\d{1,2}$/.test(term)`）が足りず、メインフォームの `validateInputs()` でエラーが引っかかっていた
  - 解決：initNewPeriodModal() 内の OK ボタンイベント処理（app.js: 2462-2463行）に「期は1～99の数値」バリデーション条件を追加
    - `else if (!/^\d{1,2}$/.test(term)) { errors.push('期は1～99の数値で入力してください'); }`
  - 効果：3桁入力時にモーダル内の errorMsg（new-period-error）に正しくエラーが表示される

- **バージョン**: v7.3.0（UI フロー修復リリース）

---

### v7.3.1：賞判定マスタの金額機能拡張
- **【機能拡張】賞判定マスタの「対象人数」「金額」「金額合計」自動計算およびサマリー表示の追加**
  - テーブルに3つの新しい列を追加:
    - 対象人数（読み取り専用、差分値で自動計算: maxRank - prevMaxRank）
    - 金額（円）（数値入力可能）
    - 金額合計（読み取り専用、対象人数 × 金額で自動計算）
  - テーブル下部にサマリーエリア:
    - 対象人数合計（全賞の合計）
    - 対象金額合計（全賞の合計、カンマ区切り表示）
  - リアルタイム計算: 対象順位または金額の入力値が変更されると即座に自動再計算
  - support無し行の特別処理: 対象順位・金額入力を disabled、対象人数・金額合計を空白表示
  - データ永続化: `amount` プロパティを award_master.json に保存

- **修正内容**:
  - award_master.json にスキーマに `amount` フィールドを追加（null可）
  - app.js: `showMasterTable('award')` の HTML 生成に新しい3列と計算ロジックを追加
  - app.js: `updateAwardCalculations()` 関数でリアルタイム計算を実装
  - routes/api.js: `POST /api/admin/masters/award` で `amount` フィールドを保存
  - UI 調整: 文字化けを修復、支給無し行のスタイルを統一、行高さを min-height で調整

- **バージョン**: v7.3.1（賞判定マスタ機能拡張リリース）

---

### v7.3.2：対工期テーブル・モーダルに「10扱い」「10扱い区分名」列を追加
- **【UI拡張】対工期入力テーブルおよび工番詳細モーダルに「10扱い」「10扱い区分名」を追加表示**
  - 対工期入力テーブル（検索結果）に新しい2列を追加:
    - 「10扱い」（中央揃え、ソート対応）
    - 「10扱い区分名」（左揃え、ソート対応）
    - 配置: 「区分名」の右隣に並べて配置
  - 工番詳細モーダルの基本情報レイアウトを再配置:
    - 上段（4項目）: 工番収支区分 | 区分名 | 10扱い | 10扱い区分名
    - 下段（3項目）: 進行基準収益 | 社内投資 | 社員数
    - グリッドレイアウトを grid-cols-4 で統一し、項目位置を左揃え
  - データ表示: 値が null/存在しない場合は「—」（ハイフン）を表示

- **修正内容**:
  - public/index.html: テーブルヘッダーとモーダルレイアウトを修正
  - public/js/app.js: renderWorkSearchResults()、openWorkEditModal() にデータ設定ロジックを追加
  - routes/api.js: `/api/admin/works-list` の workNoMap に「10扱い」「10扱い区分名」を追加

- **バージョン**: v7.3.2（対工期UI拡張リリース）

### v7.3.3：詳細モーダル保存後のタブ状態・検索条件保持
- **【UX改善】モーダル保存後にタブが初期化されない設計に改善**
  - 社員詳細編集モーダル保存後：
    - アクティブなサブタブを判定して保持
    - 「社員情報更新」タブ：performSearch() 再呼び出し → 検索結果更新（検索条件保持）
    - 「対工期入力」タブ：何もしない（状態保持）
    - 「明細検証一覧」タブ：searchInspectionDetails() 再呼び出し
  - 工番詳細編集モーダル保存後：
    - 「対工期入力」タブ：searchWorkNo() 再呼び出し → 工番リスト更新
    - 「明細検証一覧」タブ：searchInspectionDetails() 再呼び出し
    - その他：init() でランキング一覧をリロード

- **修正内容**:
  - public/js/app.js: 
    - saveEmployeeOverrides() の location.reload() を部分更新に変更（3258-3299行）
    - saveWorkEditModal() の init() を部分更新に変更（7179-7214行）
    - タブ別に適切な再表示処理を実装

- **スクロール位置も復元**: 
  - 保存前のスクロール位置を記憶して、再表示後に復元

- **バージョン**: v7.3.3（モーダル保存後UX改善リリース）

### v7.3.4：新期開始時の上長加点リセット
- **【修復】全社員の jocho_katen をリセット**
  - 新期開始時に draft/employee_master.json の上長加点（jocho_katen）を 0 にリセット
  - 前期の加点が新期に持ち越されないように修正

- **バージョン**: v7.3.4（新期リセット修復リリース）

### v7.3.5：保存済みアーカイブ一覧の表示フォーマット変更
- **【UI改善】アーカイブ一覧に「期・四半期」を明示的に表示**
  - 表示形式の変更：`集計期間（2026/07～2026/09）` → `55期 第2四半期（取得日：2026/10/1） 接続URL[...]`
  - 既存アーカイブ（termNo/quarter なし）： `periodKey` から自動解析
    - "55_2" → "55期 第2四半期"
    - "55_1" → "55期 第1四半期"
  - 新しく作成されるアーカイブ： `termNo` と `quarter` を保存・表示
  - 接続URL を動的に生成： `window.location.origin` を使用して本番/ローカルに対応

- **修正内容**:
  - **public/js/app.js** (2229-2253行):
    - `archive.term` または `archive.termNo` が存在する場合：そのまま使用
    - 存在しない場合：`periodKey` を分解して「期・四半期」に変換
    - `window.location.origin` を使用した動的URL生成
  - **routes/api.js**:
    - `/api/admin/archive` (2727-2728行)：`termNo` と `quarter` をアーカイブデータに保存
    - `/api/admin/start-new-period` (2824, 2864-2865行)：リクエストから `termNo` と `quarter` を取得して保存
    - `GET /api/archives` (2765-2766行)：APIレスポンスに `termNo` と `quarter` を含める

- **バージョン**: v7.3.5（アーカイブ表示UX改善リリース）

### v7.3.6：管理画面UI改善・レイアウト最適化
- **【UI改善】表示設定セクションのメッセージエリア位置変更**
  - 変更前：メッセージエリアが表示設定セクションの最下部に配置されていた
  - 変更後：表示設定タイトル直後（最上部）に移動
  - 効果：スクロールなしにメッセージが見える、ユーザビリティ向上

- **【UI改善】CSVアップロード領域の2カラムレイアウト化**
  - 変更前：「抽出データ(ALL).csv」は2カラムグリッド内、「社員マスタ.csv」は全幅
  - 変更後：両セクションを同じ2カラムグリッド（`sm:grid-cols-2`）に統合
  - 修正ファイル: `public/index.html` (行679-707)
  - 効果：スペース効率化、画面の見やすさ向上

- **バージョン**: v7.3.6（管理画面レイアウトUX改善リリース）

### v7.3.7：合計ポイント内訳モーダルに上長加減点を追加
- **【UI改善】「合計ポイントの内訳」モーダルに【上長加減点】行を追記**
  - 修正対象：ランキング一覧の「評価ポイント合計」をクリック時に表示されるモーダル
  - 追加位置：【品質】【生産性】【収益力】の下に【上長加減点】の行を追加
  - 表示形式：
    - 加点（> 0）：`・【上長加減点】調整加減点 ⇒ +30pt` のように + 符号を付加
    - 減点（< 0）：`・【上長加減点】調整加減点 ⇒ -15pt` のようにマイナス符号を表示
    - 0 の場合：`・【上長加減点】調整加減点 ⇒ 0pt`
  - 修正ファイル：public/js/app.js: tipTotal() 関数（1304-1317行）
    - managerBonusValue を取得、符号判定後に managerBonusText を生成
    - rationale セクションに managerBonusText の <p> 要素を追加（1316行）
  - 影響範囲：【上長加減点】個別モーダル、ポイント計算ロジックに変更なし

- **バージョン**: v7.3.7（合計ポイント内訳UI改善リリース）

### v7.3.8：本番リリース準備・デバッグログ削除およびログ整形統一化

- **【本番準備】デバッグログ削除およびコードクリーンアップ**
  - console.log(), console.debug(), console.dir() を 190 行削除
  - console.error(), console.warn() は保持（本番での障害解析に必要）
  - 対象ファイル：public/js/app.js(66), routes/api.js(48), server.js(2), src/ 配下11ファイル
  - 検証：npm run build:css, node -c で構文チェック完了

- **【ログ出力フォーマッタの実装】全ログにタイムスタンプとレベル識別子を自動付与**
  - server.js でコンソール出力をラッパー化
  - ISO 8601 形式（JST）のタイムスタンプ `[YYYY-MM-DDTHH:mm:ss.sss+09:00]` を自動挿入
  - ログレベル識別子 `[INFO]` / `[WARN]` / `[ERROR]` を自動付加
  - 改行を含むメッセージの各行にタイムスタンプ + ログレベルを付与

- **【運用ログの復元】重要な情報ログを復元**
  - サーバー起動ログ：ポート・接続URL情報、同一ネットワークアクセスURL
  - CSV 読み込み件数：`[public] 抽出データ(ALL).csv 読み込み: 572 件`
  - データ初期化完了：`[public] データ初期化完了: 対象者 96 人, 受賞者 96 人`
  - API 成功ログ：CSVアップロード、データアップロード、本番公開完了

- **ログ仕様の設計書反映**
  - ARCHITECTURE.md に「ログ仕様（v7.3.8 以降）」セクションを追加
  - ログレベル・形式・タイムスタンプ・ログ例を詳細記載
  - 運用・障害解析時の参照資料として機能

- **バージョン**: v7.3.8（本番リリース準備完了）

---

### v7.3.9：ハードコーディング定数の外出し化・アーカイブスナップショット化

- **【定数外出し】system_config.json でハードコーディング定数を一元管理**
  - 新設ファイル: `data/draft/system_config.json`, `data/public/system_config.json`
  - 外出し対象（3つの定数）:
    - `investment.unitPrice: 3600` → 社内投資工番の時給単価（円/時間）
    - `investment.profitMargin: 0.8` → 粗利率の逆数（原価率20%）
    - `maxPoints.revenue: 70` → 収益力（規模Pt）の上限値
  - ローダー作成: `src/data/systemConfigLoader.js`
  - 参照変更対象: routes/api.js (2箇所), src/scoring/aggregate.js (4箇所), src/scoring/rules.js (REVENUE_CAP)
  - フォールバック: ファイル未取得時はデフォルト値（3600, 0.8, 70）を使用
  - 計算結果は修正前と完全一致（数値に変化なし）

- **【アーカイブスナップショット化】過去期データが最新設定で再計算される問題を解決**
  - アーカイブ保存時 (POST /api/admin/archive): `systemConfig` をスナップショット化して保存
  - アーカイブ読み込み時 (GET /api/ranking?period=...): スナップショット値を responseData に含める
  - 効果: 過去期のアーカイブが常に過去設定で表示される（最新設定の影響を受けない）
  - 後方互換性: 既存アーカイブがない新機能のため影響なし

- **【設計書反映】ARCHITECTURE.md に system_config.json 仕様を追加**
  - データソーステーブルに system_config.json を記載
  - system_config.json の説明セクションを新規追加（用途・参照箇所・アーカイブスナップショット化について記載）

- **修正範囲**:
  - ファイル修正: routes/api.js (+4行: アーカイブ保存時にsystemConfig読込＆返却時に追加)
  - 新規ファイル: data/draft/system_config.json, data/public/system_config.json, src/data/systemConfigLoader.js
  - 既存コード破壊: なし（全て追加のみ）

- **バージョン**: v7.3.9

---

### v7.3.10：対工期入力・部署CD検索修復 & 未登録社員の可視化

- **【修復】部署CD検索での列名エラー（v5.3.0以降のバグ）**
  - 問題: `/api/admin/works-list` で `row.部署コード` を参照していたが、CSV列名は `部署CD`
    - 結果: 部署CDでの検索がヒットしない、モーダル内の社員が検索部署でソートされない
  - 修正: routes/api.js:2546 で `row.部署CD` に統一
  - 影響: 部署CD検索での工番フィルタリングが正常に動作

- **【改善】未登録社員（employee_master.json にない社員）の可視化**
  - 背景: CSV には実績がある（PA社員など）が、employee_master.json に登録されていない社員が存在
  - 機能: 工番詳細モーダルの上部に警告メッセージを表示
    - 形式: `⚠️ 未登録社員: PA552217(KB30), PA558378(KB30), PA561861(KB30)`
    - API側で計算: routes/api.js で `unmanagedEmpWithDept` 配列を計算・返却
    - フロント側で表示: public/js/app.js の `openWorkEditModal()` で警告を挿入
  - 効果:
    - 「なぜこの工番が検索結果に出たのか」の理由が明確化
    - 社員マスタ登録漏れの可能性を示唆
    - 運用で CSV と employee_master.json の整合性を確認可能

- **仕様：データ整合性の運用判断**
  - 警告が表示された場合、以下のいずれかを実施:
    1. CSV から未登録社員を除外してアップロード
    2. employee_master.json に未登録社員を追加登録
  - 警告表示なし = 全社員が employee_master.json に登録済み

- **修正ファイル**:
  - routes/api.js: 未登録社員の計算・返却ロジック追加（+15行）
  - public/js/app.js: 警告メッセージ表示・モーダル再開時の重複削除処理（+20行）

- **バージョン**: v7.3.10

---

### v7.3.11：対工期検証範囲拡張（0～999に対応）

- **【修復】対工期の検証範囲制限が厳しすぎる**
  - 問題: 対工期（進捗率）の検証ルールが 0～100 に固定されていた
    - 結果: 100% を超える進捗率（例: 120%, 150%）がエラーで入力できない
    - ビジネス影響: rules.json には既に「対工期進捗率120%以上で100pt」などの規準が定義されているのに対応不可
  - 根本原因: routes/api.js の検証ロジックで `elem.progress > 100` に固定
  - 修正: `elem.progress > 999` に拡張（3桁で桁数に影響なし）
    - routes/api.js:1327 行目（工番情報検索での projectStatuses バリデーション）
    - routes/api.js:2198 行目（工番詳細編集での updates バリデーション）
  - 影響: 工番詳細モーダルで 100% 超の対工期を入力・保存可能に

- **後方互換性**: 既存の 0～100 データは影響なし、新規に 100 超の値を入力可能

- **テスト項目**:
  - ✅ 管理画面で 120, 150 など 100 超の対工期を入力 → 保存成功
  - ✅ API `/api/admin/work-detail` で 100 超の値が正確に返却される
  - ✅ ランキング再計算で 120% 以上の案件が正しく高評価される

- **修正ファイル**:
  - routes/api.js: 検証ルール 2箇所 `> 100` → `> 999`, エラーメッセージ更新

- **バージョン**: v7.3.11

---

### v7.3.12：本番公開後に管理画面の設定表示を自動更新

- **【機能追加】本番公開後の管理画面リアルタイム更新**
  - 変更内容: 管理画面で draft データを本番公開後、管理画面の表示設定（display-config.json）を自動的に再読み込み
  - ビジネス影響: 管理画面を画面リロードすることなく最新の公開設定を即座に反映
  - 修正ファイル: routes/api.js（publishDraft エンドポイント）

- **バージョン**: v7.3.12

---

### v7.3.13：非推奨警告の解消 & API削除漏れ修復

- **【修復】fs.existsSync()への無効な型渡し警告**
  - 問題: Node.js の非推奨警告「fs.existsSync() に無効な型が渡された」
  - 原因: fs.existsSync() に null/undefined を渡していた
  - 修正: 型チェックを追加

- **【修復】/admin/work-detail API削除漏れ**
  - 問題: v7.3.11 で削除予定だった /admin/work-detail が残存していた
  - 修正: API エンドポイントを完全削除
  - 修正ファイル: routes/api.js

- **バージョン**: v7.3.13

---

### v7.3.14：isEligible()の対象フラグ判定を厳格化

- **【修復】対象FLG判定ロジックの不正値混入**
  - 問題: 対象FLGが「1」で**始まる**ルール（`/^1/`）により、「10」「11」など不正値も対象に含まれた
  - 根本原因: 正規表現で終端チェック(`$`)を忘れていた
  - 修正: 正規表現を `/^1/` → `/^1$/` に変更（「1」という正確な値のみを対象に）
  - 修正ファイル: src/scoring/aggregate.js（isEligible 関数）

- **テスト項目**:
  - ✅ `"1"` → true（対象）
  - ✅ `"10"` → false（対象外）
  - ✅ `"11"` → false（対象外）
  - ✅ 未定義 → false（対象外）
  - ✅ テストスイート 9 件全て合格

- **影響範囲**: ランキング計算の対象/対象外判定ロジック

- **修正ファイル**:
  - src/scoring/aggregate.js: isEligible() 関数の正規表現修正
  - test/aggregate.test.js: 検証テストスイート追加（新規）

- **バージョン**: v7.3.14

---

### v7.3.15：未使用関数への明示的なコメント追加

- **【ドキュメント改善】rankingToCsv() と csvRowsToText() に「未使用」マーク**
  - 背景: v7.2.0 で集計.csv が自動生成キャッシュから廃止されたため、これら2つの関数は呼び出し元がない状態が続いていた
  - 改善: 各関数のコメント（JSDoc）に「【v7.2.0 以降 未使用】」マークを追加し、廃止理由と復活時の用途想定を明記
  - 効果: 将来の保守者が関数の状態を即座に理解可能。CSV エクスポート機能の復活時に参照しやすい設計

- **修正ファイル**:
  - src/scoring/aggregate.js: rankingToCsv()、csvRowsToText() の JSDoc コメント拡張

- **バージョン**: v7.3.15

---

### v7.3.16：詳細編集モーダル工番明細の初期表示改善＆ソート機能追加

- **【UI改善】詳細編集モーダルの工番明細を初期表示時に全件表示**
  - 修正内容: 「開発作業外の工番を表示」チェックボックスの初期状態を ON に変更
  - 修正前: チェック OFF（ALL由来工番非表示）→ ユーザーがチェック ON/OFF 切り替え時に表示更新
  - 修正後: 初期状態から ALL由来工番を表示 → change イベントを手動発火させて即時反映
  - 修正ファイル: public/js/app.js
    - 行 3512-3521: 工番明細ソート処理を追加
    - 行 3678-3680: チェックボックス初期状態 ON + change イベント手動発火

- **【機能追加】工番明細表示の第1ソートキー追加**
  - ソート基準（優先度順）:
    1. **第1キー: isFromAllData** (false 上) → CSV登録工番を上部に集約
    2. **第2以降: CSV元の行順保持** → JavaScriptの安定ソート利用で同一グループ内の相対順序を保持
  - 効果: ユーザーがモーダルを開いた時点で、集計対象工番（CSV登録）が上に表示、対象外工番（ALL由来）が下に表示
  - 修正ロジック:
    ```javascript
    emp.details.sort((a, b) => {
      if (a.isFromAllData !== b.isFromAllData) {
        return a.isFromAllData ? 1 : -1;  // false(CSV) が上
      }
      return 0;  // CSV行順を保持
    });
    ```

- **修正ファイル**: public/js/app.js のみ
  - 新規コード追加: 11行（ソート + イベント発火）
  - 既存ロジック破壊: なし

- **動作確認済み**:
  - ✅ 詳細編集モーダル初期表示時に「開発作業外の工番を表示」= ON
  - ✅ ALL由来工番が初期表示状態で表示される
  - ✅ 工番明細は CSV登録工番 → ALL由来工番の順で並ぶ
  - ✅ CSV工番内の相対順序は保持される
  - ✅ チェック OFF/ON 切り替えで表示/非表示が正常に動作

- **バージョン**: v7.3.16

### v7.3.31：データ連携タブの名称変更 & セクションナビのトップに戻るボタン配色変更

- **【変更】管理画面のタブ名「📥 CSVデータ取込」を「📥 データ連携」に変更**
  - 対象: `public/index.html`（タブボタン `#admin-tab-import`、サブビュー `#admin-view-import`、セクションナビの `aria-label`）
  - タブ ID（`admin-tab-import` / `admin-view-import`）・表示内容・動作は変更なし（表示名のみ）
  - 併せて `public/js/app.js`・`public/js/section-nav.js` のコメントを新名称に統一
- **【変更】データ連携タブのセクションナビ「↑ トップに戻る」を緑ベースに変更**
  - 対象: `public/index.html`（`#section-nav-top`）
  - 変更前: 白背景（`bg-white/90`）・グレー文字・枠線
  - 変更後: `bg-green-600` 背景・白文字・`hover:bg-green-700`・`shadow-green-900/20`
  - 動作（`#view-admin` へのスクロール）は変更なし
- **修正ファイル**: `public/index.html`、`public/js/app.js`（コメントのみ）、`public/js/section-nav.js`（コメントのみ）、`docs/ARCHITECTURE.md`
- **ビルド**: `npm run build:css` 実行（Tailwind クラス反映）

---

## 主要機能実装

### 1. ランキング表示
- 表彰台（Top 3）
- ランキング表（フルリスト）
- マルチウィンドウツールチップ（クリック表示）
- ツールチップ統計値（API一元化）

### 2. 部署別集計ダッシュボード
- 賞別・部署内訳詳細テーブル（ヒートマップ）
- 部署別バーチャート（SVG実装）
- 部署別詳細集計表

### 3. 管理画面
- **社員情報検索**: 対象/対象外切替、上長加点入力、詳細編集モーダル（タブ・検索条件保持 v7.3.3+）、検索件数表示（v7.3.20+、`search-count-employee`）
- **明細一覧**: 工番別明細の検索、検索件数表示（v7.3.20+、`search-count-inspection`）
- **工番情報検索**: 工番別対象制御、対工期変更、「10扱い」「10扱い区分名」表示（v7.3.2+）、工番編集モーダル（タブ・検索条件保持 v7.3.3+）、検索件数表示（v7.3.20+、`search-count-work`）

**検索件数表示（v7.3.20+）の仕様**
- 3 つの検索フォームの「🔍 検索」ボタン直後に表示（フォーム行は `items-end` のため、件数はボタン下端に揃う：`self-end`）
- 表示文言: `検索結果件数：N件`（N は表示している結果行数）
- 検索未実行時・検索失敗時・クリア時は空文字（`setSearchCount(id, null)`）
- 件数の設定は各検索の描画処理で行う（社員: `performSearch()`、明細: `searchInspectionDetails()`、工番: `renderWorkSearchResults()`）
- **部署マスタ**: ▲/▼ボタン移動、display_order自動採番
- **品質・規模マスタ**: インライン編集、ラベル自動計算、ソート自動挿入
- **賞判定マスタ**: 固定6行、maxRank 昇順チェック、金額×対象人数の自動計算（v7.3.1+）
- **受賞者情報**: 写真・タイトル・コメント管理
- **表示設定**: タイトル・集計期間（draft/public分離）
- **データ連携**（v7.3.31+ でタブ名を「CSVデータ取込」から変更）: 抽出データ(ALL).csv、社員マスタ.csv、Google Sheets（v7.0.0～）
  - **セクションナビ（v7.3.30+）**: データ連携タブ上部に `position: sticky` の横並びピル型ナビを配置（`#import-section-nav`）。表示設定／新規集計期間／CSV取込／Googleスプレッドシート連携／開発インセンティブデータ出力の各セクション（`#sec-*`、`scroll-mt-24`）へスムーズスクロールし、現在位置のリンクに `aria-current="true"` を付けてハイライトする。現在位置の判定は「セクション上端が基準線（`scroll-mt-24` の値 + 2px）を越えている最後のセクション」で行い、最下部では最後のセクションを強調する。クリック時は押したリンクを即時強調し、その後のスクロールで判定し直す。右端の「↑ トップに戻る」（`#section-nav-top`）は `#view-admin`（データ管理の見出し・タブ一覧）の位置へスクロールする。「↑ トップに戻る」ボタンは緑ベース（`bg-green-600`／hover `bg-green-700`、白文字）で表示する（v7.3.31+）。ロジックは `public/js/section-nav.js`（DOM は局所的に既存要素の属性のみ変更）
- **本番公開**: draft/public 同期、unified_store・awardee_info コピー

### 4. ルール画面
- JSON 外部化（10セクション、100項目以上）
- テーブル・画像・計算例ボックス対応

### 5. アーカイブ・過去期管理
- スナップショット保存（archives/ フォルダ）
- 期・四半期を明示的に表示（v7.3.5+）
  - 既存アーカイブ：`periodKey` から自動解析
  - 新規：`termNo` と `quarter` を保存
- 動的接続URL表示（本番/ローカル対応）
- period URL パラメータで表示切替

---

## API エンドポイント（v7.2.0 以降）

### 公開 API（認証不要）

| エンドポイント | 方式 | 説明 |
|---|---|---|
| `GET /api/ranking[?period=...]` | GET | 本番公開ランキングデータ（period 指定時はアーカイブ） |
| `GET /api/summary[?period=...]` | GET | 本番公開集計サマリー（period 指定時はアーカイブの部署集計） |
| `GET /api/config` | GET | 本番公開表示設定 |
| `GET /api/rules` | GET | ルール定義 JSON |
| `GET /api/awardee-info` | GET | 本番公開受賞者情報 |
| `GET /api/archives` | GET | アーカイブ一覧 |

### 管理 API（x-admin-token ヘッダー必須）

エラー文言の一覧と作り方は [設計書_エラーメッセージ一覧.md](設計書_エラーメッセージ一覧.md) を参照。

| エンドポイント | 方式 | 説明 |
|---|---|---|
| `GET /api/admin/draft-data` | GET | 下書きランキング + 全従業員 |
| `GET /api/admin/config` | GET | 下書き表示設定 |
| `POST /api/admin/config` | POST | 表示設定保存 |
| `GET /api/admin/employee-master` | GET | 社員マスタ |
| `POST /api/admin/employee-master/update` | POST | 社員情報修正 |
| `GET /api/admin/works-list` | GET | 工番情報検索 |
| `GET /api/admin/work-detail/:workNo` | GET | 工番詳細（社員別） |
| `POST /api/admin/save-work-overrides` | POST | 工番対象制御保存 |
| `POST /api/admin/masters/*` | POST | マスタ保存（品質・規模・部署・賞） |
| `POST /api/admin/awardee-info` | POST | 受賞者情報保存 |
| `POST /api/admin/upload` | POST | CSV アップロード（社員マスタ.csv の成功応答は `masterEmployeeCount`、v7.3.19〜） |
| `POST /api/admin/publish` | POST | 本番公開処理 |
| `POST /api/admin/archive` | POST | アーカイブ保存 |
| `POST /api/admin/start-new-period` | POST | 新期開始（overrides リセット） |
| `GET /api/admin/google/auth-url` | GET | Google OAuth 認証URL |
| `GET /api/admin/google/callback` | GET | OAuth コールバック |
| `GET /api/admin/google/status` | GET | Google 認証状態 |
| `POST /api/admin/google/disconnect` | POST | Google 連携の解除（権限の取り消し → トークン削除。取込元の ID・シート名は残す）。管理者交代時に別の管理者が再連携するため |
| `POST /api/admin/employee-master/sync-spreadsheet-oauth` | POST | Sheets 同期（ID 省略時は保存済みの ID を使用） |
| `GET /api/admin/employee-master/sheet-config` | GET | 社員マスタの取得元スプレッドシート ID を取得 |
| `PUT /api/admin/employee-master/sheet-config` | PUT | 社員マスタの取得元スプレッドシート ID を保存 |
| `GET /api/admin/extract-all/sheet-config` | GET | 抽出データ(ALL) の取得元スプレッドシート ID・シート名を取得 |
| `PUT /api/admin/extract-all/sheet-config` | PUT | 抽出データ(ALL) の取得元スプレッドシート ID・シート名を保存 |
| `POST /api/admin/extract-all/sync-spreadsheet-oauth` | POST | 抽出データ(ALL) をスプレッドシートから取込（CSV 取込と同じ検査・保存・再集計） |

---

## セキュリティ・認証

### 管理者モードアクセス

#### フロント側の認証フロー（管理者キーを配信しない方式）

管理者キーはブラウザに配らない。判定はすべてサーバーの `POST /api/auth/verify` で行う。
`GET /api/config/admin-key` は廃止済み（404）。

```
1. ページ読み込み (DOMContentLoaded)
     ↓
2. await initAdminMode()（起動時に 1 回のみ）
   - URL の ?mode=admin&key=XXX があれば検証 → 一致で管理者モード、sessionStorage に adminToken 保存
   - なければ sessionStorage の adminToken を検証 → 一致で管理者モードを継続
   - URL の key は検証前に replaceState で消去
   - 不一致 → 一般ユーザーモード（管理者ログイン画面は v7.3.17 で削除。入口は URL のみ）
     ↓
3. init() 実行（管理者モードの判定結果を使用）
     ↓
4. 以後、adminFetch() で x-admin-token ヘッダー付与
```

※ `?key=` の URL 方式は、アクセスログに残る既知のリスクがある（後日 `#key=` 方式へ移行予定）。

#### バック側の認証フロー

```
GET /api/admin/* へリクエスト
     ↓
requireAdminAuth ミドルウェア実行 (src/expressApp.js)
     ↓
HTTP ヘッダー x-admin-token と process.env.ADMIN_KEY を比較
     ↓
一致 → リクエスト処理 / 不一致 → 403 Forbidden（「管理者認証が必要です」）
```

**認証の例外**: `GET /api/admin/google/callback` のみ認証の対象外（v7.3.26）。Google からのブラウザ リダイレクトは `x-admin-token` ヘッダーを付けられないため。認可コードは Google 側で検証される。

#### ADMIN_KEY の配信（v7.3.8〜v7.3.16）→ 廃止（v7.3.17）

v7.3.17 で `GET /api/config/admin-key` を廃止した（404）。管理者キーはブラウザに配らない。
管理者キーの検証は `POST /api/auth/verify` のみで行う（フロント側の認証フローは上記を参照）。

### 通信方式（本番：通常は HTTP、Google OAuth コールバックのみ HTTPS）

- **通常の画面・API は HTTP（80 番）**。開発環境（`http://localhost:3001`）も HTTP
- **HTTPS（443 番）は Google OAuth のコールバック（`/api/admin/google/callback`）専用**
  - 理由: Google は、リダイレクト URI に `localhost` 以外の `http://` や IP アドレスを許可しない。リダイレクトは管理者のブラウザが行うため、そのパスだけを HTTPS で受ける
  - トークン交換・シート取得は、サーバーから Google への外向き通信（常に HTTPS。`HTTPS_PROXY` 経由）で、ブラウザの HTTP とは無関係
- 構成:
  - 通常利用: 利用者 → nginx（80、HTTPS への転送はしない）→ Node（`127.0.0.1:3001`）
  - Google 連携: Google → 管理者のブラウザ → nginx（443、コールバックのみ転送）→ Node。それ以外のパスは HTTP（80）へ 302 で戻す
- コールバック後の `/?mode=admin#import` への相対リダイレクト（[routes/api.js](../routes/api.js)）は、nginx の 302 で HTTP の管理画面へ戻る。**アプリのコード変更は不要**
- 証明書: コールバック専用。検証時は同居サイトと共用の自己署名証明書（管理者のブラウザに連携時の警告が出る。「続行」で通過できる）。社内 CA 発行へ差し替え可
- **HSTS は有効にしない**（有効にすると同じホスト名の HTTP が HTTPS へ強制され、通常利用が壊れる）
- nginx は `balance-sheet-web` と同居。80 番の `server_name` にホスト名と IP を並べ、`default_server` にはしない
- Node 側の設定は 2 案（詳細は [計画書_本番HTTPS対応.md](計画書_本番HTTPS対応.md) のフェーズ 3）
  - **案 A（併用）**: `HOST=0.0.0.0`、`TRUST_PROXY` 未設定。3001 番の直接接続も使える。80 番経由のログイン失敗の制限（15 分間に 10 回）は、送信元が `127.0.0.1` に見えるため**全員で共有される**
  - **案 B（nginx に一本化）**: `HOST=127.0.0.1`、`TRUST_PROXY=1`（v7.3.18）。`TRUST_PROXY=1` は nginx を必ず経由する構成でのみ設定する
- **管理者キーは `x-admin-token` ヘッダーで HTTP のまま送られる**ため、社内ネットワーク限定で運用する。管理者はホスト名の URL で開く（ホスト名と IP ではブラウザの保存領域が別になるため）
- nginx の `client_max_body_size` は 30m 以上（CSV アップロードは base64 で 25MB 上限。検証時は 50M）
- 手順・検証・ロールバックは [計画書_本番HTTPS対応.md](計画書_本番HTTPS対応.md) を参照

### 環境変数

```env
# ==========================================
# サーバー設定
# ==========================================
# 【オプション】管理者モードの認証キー（v7.3.8 以降環境変数化）
# - フロント側：ログイン画面、または URL パラメータ ?mode=admin&key=... を /api/auth/verify で検証（キーは配信しない。v7.3.17）
# - バック側：API ヘッダー x-admin-token で管理者エンドポイント保護
# - 環境変数化により、本番環境での KEY 変更に対応
# デフォルト値: Incentive2026
ADMIN_KEY=Incentive2026

# Google OAuth 2.0 認証情報
GOOGLE_CLIENT_ID=xxxxx              # OAuth 2.0 クライアント ID
GOOGLE_CLIENT_SECRET=xxxxx          # OAuth 2.0 クライアント秘密
GOOGLE_REDIRECT_URI=http://...      # OAuth 2.0 リダイレクト URI（開発: http://localhost:3001/...、本番: https://dev-incentive.nekonet.co.jp/api/admin/google/callback）

# サーバー設定
HOST=localhost                       # バインドホストアドレス（localhost または 0.0.0.0）
PORT=3001                            # リッスンポート番号
```

### v7.3.17：管理者キーの配信を廃止（S-1 対応）

- **【セキュリティ】`GET /api/config/admin-key` を廃止**
  - 修正前: 認証なしで管理者キーを返していたため、誰でもキーを取得して管理者になれた
  - 修正後: 404 を返す。管理者キーはブラウザに配らない
  - 修正ファイル: routes/api.js（endpoint 削除）
- **【修正】管理者モードの判定をサーバー検証に変更**
  - `initAdminMode()` を非同期化し、起動時に 1 回 `await` する（`init()` からは外す）
  - URL の `?mode=admin&key=...` と保存済みキーは、どちらも `/api/auth/verify` で検証する
  - URL の key は検証の前に消去する
  - 修正ファイル: public/js/app.js（`fetchAdminKey` 削除、`initAdminMode` 書き換え）
- **【変更】管理者ログイン画面（ボタン・入力モーダル）を削除**
  - 管理者モードへの入口は URL の `?mode=admin&key=...` のみ
  - 修正ファイル: public/index.html（ボタン・モーダル削除）、public/js/app.js（`initAdminLogin` 等を削除）
- **【テスト】** tests/api.test.js に管理者認証のテストを追加（廃止・検証・ヘッダーのみ受け付けること）
- **残課題（S-3）**: URL の `?key=` はアクセスログに残る。後日 `#key=` 方式へ移行する

### v7.3.18：リバースプロキシ対応（TRUST_PROXY）

- **【追加】環境変数 `TRUST_PROXY`（プロキシの段数、例: 1）**
  - 未設定: 従来どおり（プロキシを信頼しない）
  - 設定: `req.ip` を X-Forwarded-For から取得する。ログイン失敗の制限が利用者ごとに効く
  - 不正な値（整数でない、負の値）は起動時にエラーで停止する
  - 注意: プロキシを経由しない環境で設定すると、IP を偽装されて制限を回避されうる
  - 修正ファイル: src/expressApp.js、.env.example
  - テスト: tests/trustProxy.test.js（5 件）

### v7.3.19：社員マスタ.csv 取込の表示を「社員総数」（登録人数）に統一

- **【変更】社員マスタ.csv 取込の成功メッセージを `社員総数: N名` に変更**
  - 数値は社員マスタ（employee_master.json）の登録人数。スプレッドシート連携の表示と同じ基準
  - 理由: 抽出データ(ALL).csv 未取込の時点では、ランキング件数が 0 になり、取込した社員数と一致しなかったため
  - 応答: 社員マスタ.csv の場合は `masterEmployeeCount` を返し、`totalEmployees`（ランキング件数）は返さない。ほかの CSV は従来どおり `totalEmployees`
  - 修正ファイル: routes/api.js（`POST /api/admin/upload` の社員マスタ処理）、public/js/app.js（取込成功メッセージ）
  - ランキング対象者数はこのメッセージには表示しない（ランキング画面の件数は変更なし）
  - 抽出データ(ALL).csv などほかの CSV の成功メッセージは従来どおり `対象社員数: N 名`（`totalEmployees` を表示）

### v7.3.20：管理画面の検索3画面に検索件数を表示

- **【追加】検索件数表示（社員情報更新・明細一覧・工番情報検索）**
  - 表示文言: `検索結果件数：N件`
  - 表示位置: 各検索フォームの「🔍 検索」ボタン直後。ボタン下端に揃える（`self-end`）。フォームのレイアウトは変更なし
  - 要素 ID: `search-count-employee` / `search-count-inspection` / `search-count-work`（index.html）
  - 件数の設定: 共通関数 `setSearchCount(elementId, count)`（public/js/app.js）。null 指定で空表示にする
  - 0 件・検索失敗・クリア時の扱いは「機能説明」の仕様を参照
  - 不具合修正: 工番情報検索の件数が表示されない問題（要素 ID の不一致 `search-work-count` → `search-count-work`）を同バージョンで修正
- **テスト**: test/MANUAL_UI_TEST_CASES.md の「5. 検索件数表示（v7.3.20）」（テスト 5-1〜5-6）

### v7.3.21：抽出データ(ALL).csv 取込時にも差異レポートを出力

- **【追加】差異レポートの出力タイミングを拡張**
  - 従来: 社員マスタ.csv 取込時のみ `generateMasterDiffReport()` を実行
  - 変更後: 抽出データ(ALL).csv 取込時にも同じ判定・同じ出力先で実行（routes/api.js の抽出データ取込処理、未登録社員チェックの直後）
  - 出力: サーバにファイルは残さない。CSV（UTF-8 BOM 付き）を取込レスポンスの `diffReport.csvBase64` で返し、`public/js/app.js` の `handleUpload()` が `saveCsvFile()` で PC 側に保存させる（ファイル名 `master_diff_YYYYMMDDHHmmss.csv`、JST）
  - 【変更】`generateMasterDiffReport()` はファイルを書かず、`{ ok, csvText, filename, unregisteredCount, deptMismatchCount }` を返す。`data/draft/reports/` は作成しない
  - 出力条件（両取込で共通）: 抽出データ(ALL).csv の社員番号（重複行は初回のみ）のうち、
    - employee_master.json に存在しない社員 → 種別「未登録」
    - 存在するが マスタ.dept_cd と 抽出データの「部署CD」が不一致 → 種別「部署不一致」
  - 差異が 1 件も無い場合はファイルを作らない
  - 取込結果の警告に `📄 差異レポートをダウンロードします: master_diff_YYYYMMDDHHmmss.csv` を追加（差異時のみ）
- **注意**: 未登録社員が残っている間は、抽出データ(ALL).csv を取り込むたびに差異レポートがダウンロードされる
- **ファイル**: routes/api.js（抽出データ取込処理）
- **テスト**: tests/unit/employeeMasterBuilder.test.js（単体テスト全体 34 件合格。取込 API の動作は手動確認で確認済み）

### v7.3.22：管理画面のエラーメッセージを画面の項目名に統一

- **【変更】APIのバリデーションエラー文言から内部フィールド名（`projectStatuses[0].progress` など）と配列の添字（`配列[0]:`）を除去**
  - 文言は画面の項目名で始める（例：`工番 "W001": 対工期は0～999の数値で入力してください`）
  - 対象: 工番別の対工期・対象設定（`POST /api/admin/employee-master/update`）、工番詳細の保存（`POST /api/admin/save-work-overrides`）、受賞者情報（`POST /api/admin/awardee-info`）、ルール編集（`POST /api/admin/rules`）
  - 判定条件・戻り値の形（`ok` / `error` / `errors`）・HTTP ステータスは変更なし
- **【追加】`validateArray` に `label` オプション、`rowName()` 補助関数**（routes/api.js）
  - `label` を指定したときだけ項目名で文言を組み立て、要素エラーの `配列[N]:` 接頭辞を付けない。指定しない既存の呼び出しは従来どおり
- **【追加】設計書 [設計書_エラーメッセージ一覧.md](設計書_エラーメッセージ一覧.md)**
  - 文言の作り方（R-1～R-6）、対応済み一覧、共通文言、未対応の一覧、テストへの影響を記載
- **【追加・変更】表示設定・画像アップロード・アーカイブ・マスタ保存の文言も同じ形式に統一**（routes/api.js、src/data/masterValidation.js）
  - マスタ検証（品質・規模・部署・賞判定）は行番号（N行目）と画面の列名で文言を作る。読み込み時の区分検証（`validateTierList`）も同じ形式
  - 部署マスタの「items が配列でない」場合の詳細（型・値）は開発者向けにコンソールへ出し、利用者には項目名のみ返す
- **【修正】アーカイブ保存の表示不具合**: 検証エラーは `errors`（配列）で返るが、表示は `error` のみ参照していたため文言が出なかった（public/js/app.js。変更後 `npm run build:css`）
- **未対応（残件）**: 受賞者情報の画面はサーバー文言を表示していない（固定文言のみ）。受賞者情報の写真の Base64 文言は技術用語のまま。詳細は同設計書 §4
- **テスト**: `npx jest` 20 スイート・694 件 PASS。マスタ検証のテスト（`tests/unit/masterValidation.test.js`）と仕様書（`masterValidation.spec.md`）の期待文言を更新。手動テスト `test/MANUAL_UI_TEST_CASES.md` テスト 3-2 の期待結果も新文言に更新

### v7.3.23（未リリース）：社員マスタ取込の検証を CSV とスプレッドシートで統一

- **【変更】スプレッドシート取込（Google Sheets）の検証を社員マスタ.csv と同じにする**（src/data/employeeMasterBuilder.js）
  - 上長加点: 数値でない・範囲外（-30～+30 の外）の行はスキップしエラー。従来は 0 として取り込み、範囲外もそのまま保存していた
  - 区分・対象・必須項目・対象外理由の扱いは CSV と同じ
- **【追加】取込の警告（`warnings`）**
  - 区分が 1・2 以外（空欄を除く）の行: 「行 N: 区分の値が不正です（値）- 処理しません」を警告してスキップ
  - 対象が 0・1 以外（区分=1 の行のみ）: 「行 N: 対象の値が不正です（値）- 対象外として取り込みます」を警告。対象=0 は正常な対象外のため警告しない
  - 区分の空欄は仕様どおりスキップし、警告しない
- **【変更】取込結果の表示**（routes/api.js、public/js/app.js）
  - 社員マスタ.csv のアップロード・Google Sheets 同期（URL 方式・OAuth 方式）の成功応答に `warnings` を含める。Sheets はスキップ行のエラーも `warnings` に含めて表示する
  - Sheets 同期の成功時、警告がある場合は表示を残すため 3 秒後の自動リロードを行わない（利用者は確認後に手動で再読み込みする）
- **テスト**: `tests/unit/employeeMasterBuilder.test.js` の UT-22・UT-25・UT-40 の期待値を更新。UT-52（CSV の警告）、UT-53・UT-54（Sheets の警告）、UT-55（Sheets の上長加点範囲）を追加。仕様書 `employeeMasterBuilder.spec.md` を同期
- **確認**: Express の一時アプリで API ルーターに不正値を送信し、各文言を確認

### v7.3.24（未リリース）：社員情報詳細モーダルに上長加減点コメント欄を追加

- **【UI追加】社員情報詳細モーダルに「上長加減点コメント」欄を追加**（public/index.html、public/js/app.js）
  - 位置：基本情報カードの 3 行目（1 行・任意）。既存の 2 行とフッターの配置は変更なし
  - 最大 200 文字、未入力可。モーダルを開くと保存済みの値を表示し、保存ボタンで保存する
- **【変更】保存 API**（routes/api.js `POST /api/admin/employee-master/update`）
  - リクエストに `jochoKatenComment`（任意・文字列・200 文字以内）を追加。超過は 400 を返す
  - 値は `unified_store.json` の `overrides.employees[empNo].jochoKatenComment` に保存（上長加減点 `johoKaten` と同じ経路）
  - employee_master.json・CSV 出力（設計書_CSV出力機能仕様.md の項目）には影響しない
- **【変更】社員データ**（src/rankingService.js）：`allEmployees` の各社員に `上長加減点コメント`（未入力は空文字）を追加し、モーダルの再表示に使う
- **【削除】未使用コードの整理**
  - routes/api.js: 未使用の import を削除（`loadCsvRows`、`loadMastersAuto`、`loadUnifiedStoreSync`、`saveUnifiedStore`、`copyBetweenModes`、`UnifiedStoreError`）。関数本体は他モジュール・スクリプトで使われているため残す
  - routes/api.js: 外部・画面から呼ばれないルートを削除: `GET /api/ranking-archive`（`/api/ranking?period=` と重複）、`DELETE /api/admin/awardee-info/comment/:employeeId`（`POST /api/admin/awardee-info` で代替）、`POST /api/reload`（手運用なし）、`POST /api/admin/save-employee-overrides`（画面は `employee-master/update` を使用）
  - src/config.js: `formatFromTermQuarter` / `formatFromYearMonth` を削除（本体から未使用・テストのみの関数）。tests/unit/config.test.js の UT-08〜13 は SKIP（廃止）として残し、tests/unit/config.spec.md も廃止表記
  - 設計書を更新: 設計書_システム設計_現行実装.md（API 一覧・UC-3）、設計書_開発インセンティブランキング.md、設計書_インプットレイアウト_抽出データ.md、実装計画書_インセンティブランキング.md、マスタメンテ実装状況.md、マスタメンテ機能仕様書.md、DATA_STORE_SPECIFICATION.md
- **テスト**: 手動テスト `test/MANUAL_UI_TEST_CASES.md` テスト 16-14 を追加

### v7.3.25（未リリース）：期の入力チェックを 1～99 に修正（フロント側）

- **【修正】期に `0` や `00` を入力すると保存できた不具合を修正**（public/js/app.js）
  - 表示設定の保存（`validateInputs()`）と新期開始モーダル（OK ボタン）の両方で、判定を `/^\d{1,2}$/` から `/^[1-9]\d?$/` に変更
  - 1～99 の数値のみ受け付ける（`0`、`00`、`01`、`100` はエラー）。エラー文言「期は1～99の数値で入力してください」は変更なし
- **未対応（意図的）**: サーバー側（`POST /api/admin/config`）は期を検証していない。`POST /api/admin/archive` は 0～999 を許可している。API 直接呼び出しで 0 を保存する余地が残るため、別途対応を検討する
- **テスト**: 手動テスト `test/MANUAL_UI_TEST_CASES.md` テスト 1-2 が対象

### v7.3.26（未リリース）：Google 連携のコールバックが「管理者認証が必要です」で失敗する不具合を修正

- **【修正】Google 認証後に「管理者認証が必要です」(403) が表示され、トークンが保存されない不具合を修正**（src/expressApp.js）
  - 原因: `/api/admin/*` に `requireAdminAuth` を適用していたため、Google からのリダイレクト（`GET /api/admin/google/callback`）が `x-admin-token` なしで弾かれていた
  - 対応: `/google/callback` のパスだけ認証の対象外にした。それ以外の `/api/admin/*` は従来どおり保護
  - 安全性: 認可コードは Google 側で検証されるため、管理者キーがなくても受け付けてよい
- **設計書**: 「管理 API」の認証フロー（ミドルウェアの所在を `src/expressApp.js` に修正し、例外を追記）
- **テスト**: 管理者キーなしで `/api/admin/google/status` が 403、`/api/admin/google/callback` が認証を通過することを確認。実環境で Google 連携の成功を確認

### v7.3.27（未リリース）：スプレッドシート連携後の画面遷移を CSV 取込と同じにする

- **【変更】Sheets 同期（OAuth 方式・URL 方式）の成功後は画面をリロードしない**（public/js/app.js）
  - 従来: 成功後 3 秒で `location.reload()`。警告がある場合はリロードせず、画面データも更新しなかった
  - 変更後: 社員マスタ.csv の取込と同じく `refreshDraftData()` で下書きデータを再取得して画面を更新する。警告の有無に関わらず同じ動き
  - 成功メッセージ（更新・削除・社員総数・警告）は取込後も画面に残る
  - v7.3.23 の「警告がある場合は 3 秒後の自動リロードを行わない」は、本変更で置き換え
- **テスト**: 手動テスト `test/MANUAL_UI_TEST_CASES.md` の 20-3 の期待結果を更新（リロードされないこと、警告ありでも画面が更新されること）。ユニットテストの対象外（フロントエンドの画面遷移）
- **確認**: `node --check public/js/app.js`、`npm run build:css` 成功。ブラウザでの動作確認は未実施

### v7.3.28（未リリース）：社員マスタのスプレッドシート ID を保持する

- **【変更】取得元スプレッドシート ID を保存し、画面を開くと自動入力されるようにする**（src/data/employeeMasterSheetConfig.js、routes/api.js、public/js/app.js、public/index.html）
  - 保存先: `data/secret/employee_master_sheet.json`（`{ spreadsheetId, updatedAt }`）。期（period）に依存しない環境単位の設定のため、draft/public/archives には置かない
  - 画面: ID 欄は既定で読み取り専用。「✏️ ID を変更」で編集に入り、「💾 保存」で保存する。編集中は同期ボタンを無効にし、保存前の値で同期させない
  - 同期（`sync-spreadsheet-oauth`）: `spreadsheetId` を省略すると保存済みの ID を使う。同期の実行では保存しない（保存は「保存」操作のみ）
  - 未設定の場合は編集状態で開き、ID の入力を促す。同期は ID が未設定だと実行しない
  - 保存は一時ファイルに書いてからリネームする（途中破損の防止）
- **API**: `GET /api/admin/employee-master/sheet-config`（取得）、`PUT /api/admin/employee-master/sheet-config`（保存・ID 形式を検証）
- **【修正】`data/secret/` を Git 管理対象外にする**（.gitignore）
  - 従来は `data/*/secret/` のみで、`data/secret/`（OAuth トークン `google_tokens.json` の保存先）が除外されていなかった
- **対象外**: 公開リンク方式の同期（`sync-spreadsheet`、URL 入力）は従来どおり URL を入力する方式
- **テスト**: `tests/unit/employeeMasterSheetConfig.test.js`（UT-01〜UT-16、仕様書 `employeeMasterSheetConfig.spec.md`）。DATA_DIR を一時ディレクトリに向けて実データを触らない

### v7.3.29（未リリース）：抽出データ(ALL) のスプレッドシート連携と CSV 取込との統一

- **【追加】抽出データ(ALL) をスプレッドシートから取り込めるようにする**（src/data/sheetSourceConfig.js、src/data/extractAllSheetConfig.js、src/data/spreadsheetCsv.js、src/data/googleSheetsLoader.js、routes/api.js、public/js/app.js、public/index.html）
  - 取得: シート全体を取得する（行数・列数の上限なし。`fetchSpreadsheetRows`）。値は表示形式（FORMATTED_VALUE）で取得し、Google スプレッドシートの CSV ダウンロードと同じ値になる
  - 取込経路: 取得した行を CSV 文字列に変換（`rowsToCsvText`）し、一時ファイルに書いて CSV 取込と同じ `processUploadedFile()` に渡す。検査・未登録社員警告・差異レポート・再集計の挙動は CSV 取込と同じ
  - 保存先: `data/secret/extract_all_sheet.json`（`{ spreadsheetId, sheetName, updatedAt }`）。既定のシート名は「抽出データ(ALL)」
- **【変更】社員マスタのスプレッドシート取込も CSV 取込と同じ検査・結果表示にする**（routes/api.js）
  - 取得後の処理を `syncSpreadsheetToDraft()` 経由の CSV 取込に統一（従来の `updateEmployeeMasterFromSheetObjects` 経路は v7.3.29 で削除）
  - 保存先に `sheetName` を追加（既定は「社員マスタ」）。`data/secret/employee_master_sheet.json` は `{ spreadsheetId, sheetName, updatedAt }`
  - 旧仕様で使っていた `A1:Z1000` の範囲固定は廃止（行数が 1000 行を超えるシートも取り込める）
- **【変更】設定の共通化**: ID・シート名の保存/読込を `src/data/sheetSourceConfig.js` の `createSheetSourceConfig()` に集約。社員マスタ・抽出データ(ALL) の設定ファイルは別ファイル（互いに影響しない）
- **【変更】画面**: 「📁 CSV取込」カードと「Googleスプレッドシート連携（OAuth 2.0）」カードの内側に、それぞれ 2 カードを横並びで配置する（左: 抽出データ(ALL)、右: 社員マスタ）。2 つの枠は同じ見た目。Google 連携の 2 カードは連携済みのときのみ表示。各カードに ID・シート名（既定は読み取り専用、「✏️ 変更」で編集、「💾 保存」で保存）と「📥 スプレッドシートから取込」ボタン
  - 取込結果の表示（エラー見出し「のチェックでエラーが見つかりました。ファイルは更新されていません。」、成功、差異レポートのダウンロード、1 秒後の画面再読込）は CSV 取込と同じ（`renderUploadSuccess()` / `saveDiffReport()` を共用）
  - 取得エラー（認証・ID・シート名の誤り・シートが空）は「スプレッドシートの取得に失敗しました。」の見出しで区別して表示する（応答に `stage: 'fetch'`）
  - 「📄 シートを開く」ボタン: 保存済みのスプレッドシート ID がある場合のみ表示し、`https://docs.google.com/spreadsheets/d/{ID}/edit` を別タブで開く（`openSheetInNewTab()`。編集中の未保存値は開かない）
- **【変更】画面（新規集計期間）**: 「この期を確定し、新期集計を開始」ボタン・メッセージエリア・保存済みアーカイブ一覧を「表示設定」から分離し、「🗓️ 新規集計期間」枠に配置する（表示設定は設定項目のみ）
- **API**:
  - 追加: `GET/PUT /api/admin/extract-all/sheet-config`、`POST /api/admin/extract-all/sync-spreadsheet-oauth`
  - 変更: `POST /api/admin/employee-master/sync-spreadsheet-oauth` は保存済みの ID・シート名のみを使う（リクエストボディの `spreadsheetId` / `sheetName` 指定は廃止）
  - 変更: `PUT /api/admin/employee-master/sheet-config` はボディの `sheetName` を任意で受け付ける（省略時は「社員マスタ」）
- **削除したもの**: `fetchSpreadsheetData()` と `updateEmployeeMasterFromSheetObjects()`（画面・API から呼ばれなくなったため。対応テストも削除）
- **テスト**: `tests/unit/spreadsheetCsv.test.js`（UT-01〜06）、`tests/unit/sheetSourceConfig.test.js`（UT-01〜11）、`tests/unit/googleSheetsLoader.test.js`（UT-28〜33 を追加）、`tests/unit/employeeMasterSheetConfig.test.js`（シート名の項目を追加）。仕様書（.spec.md）は未作成

### ADMIN_KEY 設定方法（v7.3.8）

| 環境 | 設定方法 | 例 |
|-----|--------|-----|
| **ローカル開発** | `.env` ファイル | `ADMIN_KEY=Incentive2026` |
| **ステージング** | `.env` ファイル | `ADMIN_KEY=StagingKey_2026_10` |
| **本番環境** | 環境変数（CI/CD secrets） | `ADMIN_KEY=Prod_RandomKey_16chars_min` |

**本番環境での推奨事項：**
- KEY は16文字以上のランダム文字列に変更
- 本番は通常利用が HTTP のため、管理者キーは平文で流れる。**社内ネットワーク限定で運用する**（「通信方式」を参照）
- KEY は月1回程度の頻度で変更
- `.env` ファイルは版管理から除外（.gitignore に記載）

詳細は [設計書_ADMIN_KEY環境変数化_v7_3_8.md](設計書_ADMIN_KEY環境変数化_v7_3_8.md) を参照。

### v7.3.32（未リリース）：Google 連携の解除機能を追加（管理者交代に備える）

- **【追加】「連携を解除」ボタン**（public/index.html, public/js/app.js）
  - 画面: データ連携タブの「Googleスプレッドシート連携（OAuth 2.0）」セクション。連携済みのときだけ赤枠の「連携を解除」を表示し、「Google アカウントと連携」は隠す
  - 操作: 確認ダイアログ（「解除後は、再度連携するまでスプレッドシートから取り込めません」）で OK → 解除 → 画面を未連携に切り替える（取込欄は隠れるが、保存済みのスプレッドシート ID・シート名は残る）
  - 失敗時: 権限の取り消しに失敗してもトークンは削除し、Google アカウントの設定からの手動削除を案内する。サーバーエラーの場合はアラートでエラー内容を表示し、連携状態は変えない
- **【追加】`POST /api/admin/google/disconnect`**（routes/api.js）
  - 処理: `disconnectGoogle()`（src/data/googleSheetsLoader.js）で refresh_token を Google に取り消し（`revokeToken`）、`data/secret/google_tokens.json` を削除する
  - 取り消しが失敗しても削除は行う（`revoked: false` を返す）
  - 認証: `/api/admin/*` の一般的な管理者キー認証（`x-admin-token`）のみ。Google アカウントの持ち主かどうかは確認しない
- **背景**: 連携トークンは 1 つだけ保存され、どの Google アカウントで認可したかは記録しない。管理者が交代したときに、新しい管理者が自分の Google アカウントで再連携できるようにするため
- **テスト**: `tests/unit/googleSheetsLoader.test.js` の UT-34〜36（未連携時は何もしない / 取り消し後に削除 / 取り消し失敗時も削除）。仕様書 `googleSheetsLoader.spec.md` を同期
- **未確認**: ブラウザでの実操作と、実際の Google アカウントに対する取り消し通信は未検証（コード読み取りと単体テストのみ）

### v7.3.29（未リリース）：全画面共通の「トップへ戻る」ボタンを追加

- **【機能追加】ランキング・部署集計・ルール・管理の各画面で、ページ先頭へ戻れるボタンを表示**（public/index.html、public/js/back-to-top.js）
  - 表示: 画面右下に固定（`#back-to-top`、ラベル「↑ トップへ戻る」）。`window.scrollY` が 300px 未満のときは `hidden` クラスで非表示
  - 動作: クリックで `window.scrollTo({ top: 0 })` によりページ先頭へスムーズスクロール（`prefers-reduced-motion` 時は即時）
  - 対象: 4 画面は同一ページ内の `.view` 切替のため、1 つのボタンで全画面をカバーする。サイドメニュー（`#side-index`、z-30）と同じ z-index
- **【変更】データ連携タブの既存ボタン（`#section-nav-top`）の文言を「↑ データ管理へ戻る」に変更**
  - 動作（データ管理の見出し `#view-admin` へ戻る）は変更なし。新しいトップへ戻るボタンと区別するための文言変更
- **テスト**: 手動確認（各画面で 300px 以上スクロールすると表示され、押すと先頭へ戻ること）。ブラウザでの実表示は未確認

---

## トラブルシューティング

### 「集計.csv は自動生成キャッシュです」エラー
→ 集計.csv のアップロードは v7.2.0 以降禁止。抽出データ(ALL).csv、社員マスタ.csv のみが有効なアップロード対象。

### 「抽出データ.csv が見つかりません」等のアップロードエラー
→ v7.2.0 以降、抽出データ.csv は廃止。代わりに抽出データ(ALL).csv をアップロード。

### 対工期が初回表示で「—」で表示
→ API レスポンスに対工期フィールドが含まれているか確認。工番情報検索で削除された工番の可能性。

### 「対工期未入力」検索が空
→ employee_master.json で社員が対象外（target_type=「対象外」）の可能性。unified_store.overrides.projects で対象/対象外を確認。

### Google Sheets 連携できない
→ .env ファイルに GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_REDIRECT_URI が設定されているか確認。Google Cloud Console でリダイレクト URI を登録済みか確認。

### スプレッドシートの取込が「取得に失敗しました」になる（権限がない）
→ 連携した Google アカウントにそのスプレッドシートの閲覧権限がない。シートの共有設定に連携アカウントを追加するか、「連携を解除」→権限のあるアカウントで再連携する（連携はアカウント単位で、ユーザーごとには分かれていない）。

---

## 開発・テスト

### テスト実行
```bash
npm test                              # unified_store テスト（14/14 成功）
```

### CSS ビルド
```bash
npm run build:css                     # Tailwind CSS ビルド
```

### デバッグログ
- `src/rankingService.js`: reload() で「集計対象: XXX 人」ログ
- `routes/api.js`: unified_store.json I/O ログ
- `public/js/app.js`: ツールチップ統計値ログ

---

## コード安全性ガイドライン

### 禁止事項
1. **集計.csv 生成・参照禁止**: v7.2.0 以降、unified_store ベース
2. **user_overrides.json 直接操作禁止**: unifiedStoreLoader.js 経由のみ
3. **DOM 丸ごと再生成禁止**: innerHTML で親要素破棄は禁止（document.createElement 使用）
4. **2重管理禁止**: CSV と JSON の同時参照禁止（unified_store 一本化）

### 必須チェック
1. **変更前に対象ファイルを直接確認**: grep / grep -r で現状把握
2. **ビルド後の構文チェック**: node -c で SyntaxError 確認
3. **サーバー再起動テスト**: npm start でサーバー起動確認
4. **API レスポンス検証**: ブラウザの F12 DevTools で確認

