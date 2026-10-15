# 機能設計書：開発インセンティブデータ CSV出力機能

## 1. 機能概要

### 1.1 機能の目的と提供する価値

本機能は、開発インセンティブランキングシステムで管理・集計されたすべてのデータ（社員マスタ、手修正データ、ランキング集計結果）を、統合された CSV 形式で管理者に提供します。

**提供者（ユーザー）:** 管理者（管理画面にアクセス可能な者）

**利用場面:**
- 月次集計データの経営層への報告資料作成
- 外部システムへのデータ連携・I/F
- 給与システムやBIツールへのデータインポート
- 履歴管理・監査ログとしての原本保管

**提供する価値:**
- 社員マスタ（対象/対象外判定、上長加点）と実績データを一元化して出力
- ランキング計算過程の可視化（各工番の対象フラグ、時間計算、収益金額等）
- 手修正データ（overrides）と自動計算結果の比較による品質確保

### 1.2 処理の全体像（概要レベル）

```
【フロント】管理者がボタンをクリック
    ↓
【バック】/api/admin/export/incentive-csv を呼び出し
    ↓
【データ抽出・結合】
  1. 抽出データ(ALL).csv（実績ベース） から19項目を取得
  2. unified_store.json の masters.employees から7項目を取得
  3. unified_store.json の overrides.employees から5項目を取得
  4. unified_store.json の overrides.projects から5項目を取得
  5. unified_store.json の rankings.byEmpNo[].details から6項目を取得
    ↓
【CSV生成】
  - 全42項目をダブルクォートで囲んで統一
  - BOM付き UTF-8 で出力（Excel での文字化け防止）
    ↓
【ダウンロード】
  - ブラウザの File System Access API（モダンブラウザ）で保存ダイアログ表示
  - 非対応環境では従来の <a download> で自動ダウンロード
  - ファイル名：インセンティブデータ_[YYYY-MM-DD].csv
```

---

## 2. 画面・UI仕様

### 2.1 ボタンの配置場所

**配置場所:** 管理画面 → 「データ管理」タブ → 「データ出力」エリア

**具体的な位置:**
- 画面ID: `view-admin`（管理ビューコンテナ）
- タブ: 「データ管理」（adminサブタブ）
- セクション: CSV 出力ボタングループ
- ボタンID: `btn-export-incentive-csv`

**ボタン表示テキスト:** 「インセンティブデータをCSV出力」

### 2.2 ボタンの表示条件・アクセス権限

| 条件 | 詳細 |
|---|---|
| **管理者モード** | `isAdminMode === true` の場合のみボタンが有効化される |
| **認証方式** | 管理画面アクセス時に `?mode=admin&key=Incentive2026` で初期化 ※セッションストレージに保存後、URLパラメータはクリア |
| **API認証** | バックエンド：`/api/admin/*` パスに `requireAdminAuth` ミドルウェア（server.js）が設定 / HTTP ヘッダー `x-admin-token: [admin_key]` で再検証 |
| **データ依存** | 抽出データ(ALL).csv が存在しない場合、API は 400 エラーを返す（ボタンは有効だが出力に失敗） |

### 2.3 ユーザー操作時の画面挙動

#### 2.3.1 ボタン押下時の流れ

| 段階 | 表示 | 状態 |
|---|---|---|
| **初期** | 通常の灰色ボタン | ボタン有効 |
| **押下直後** | ボタングレーアウト + 警告アラート「CSVを生成中…」 | ボタン `disabled=true` |
| **生成完了** | 成功アラート「✨ CSVファイルを出力しました」 + ファイル名表示 | ボタン再度有効化 |
| **エラー発生** | エラーアラート「❌ エラーが発生しました」 + エラー詳細 | ボタン再度有効化 |

#### 2.3.2 アラート通知

- **警告（生成中）**: `showAlert(alertBox, 'warn', ...)` → 黄色背景、「お待ちください」メッセージ
- **成功**: `showAlert(alertBox, 'success', ...)` → 緑色背景、ファイル名を表示
- **エラー**: `showAlert(alertBox, 'error', ...)` → 赤色背景、HTTP ステータスコードやサーバーエラーメッセージを表示

#### 2.3.3 ダウンロード挙動

**モダンブラウザ（File System Access API対応）:**
- ブラウザのファイルセーブダイアログが表示される
- ユーザーが保存先と名前を指定可能
- デフォルトファイル名: `インセンティブデータ_YYYY-MM-DD.csv`

**従来のブラウザ（非対応環境）:**
- 自動ダウンロード処理（フォールバック）
- `<a download>` 要素を動的作成してクリック
- 同じファイル名で `Downloads` フォルダへ自動ダウンロード

---

## 3. システム・処理方式（アーキテクチャ）

### 3.1 フロントエンド（画面）とバックエンド（サーバー）の役割分担

| 処理層 | 責務 | ファイル |
|---|---|---|
| **フロント** | ボタン UI の管理 / ユーザーイベント捕捉 / 通信実行 / ダウンロード処理 | `public/js/app.js` 内 `handleExportIncentiveCsv()` |
| **バック** | データ抽出 / CSV 生成 / BOM付与 / HTTP レスポンス送信 | `routes/api.js`内 `GET /api/admin/export/incentive-csv` + `src/utils/exportIncentiveCsv.js` |
| **ユーティリティ** | CSV 形式生成の詳細実装（42項目定義、データ整形、エスケープ処理） | `src/utils/exportIncentiveCsv.js` |

### 3.2 処理シーケンス（データの流れ）

```
┌─────────────────────────────────────────────────────────┐
│ フロントエンド（ブラウザ）                                │
│                                                         │
│ 1. ユーザーがボタンをクリック                            │
│    → handleExportIncentiveCsv() 実行                    │
│    → 警告アラート「CSVを生成中…」表示                  │
│    → ボタンを disabled に                             │
│                                                         │
│ 2. adminFetch('/api/admin/export/incentive-csv') 実行  │
│    → x-admin-token ヘッダーを自動付与                  │
│    → GET リクエスト送信                                 │
└──────────────────────────────────┬──────────────────────┘
                                   ↓
┌──────────────────────────────────────────────────────────┐
│ バックエンド（Node.js）                                  │
│                                                          │
│ 3. API エンドポイント： /api/admin/export/incentive-csv │
│    → requireAdminAuth ミドルウェア実行（認証チェック）    │
│    → x-admin-token ヘッダーを検証                        │
│                                                          │
│ 4. データ読み込み（DRAFT モード）                        │
│    ├─ DRAFT_EXTRACT_ALL_CSV から実績データを読み込み    │
│    │  （loadCsvObjects() で文字コード自動判定）           │
│    └─ unified_store.json から統合データを読み込み       │
│       （await loadUnifiedStore('draft')）               │
│                                                          │
│ 5. CSV 生成（exportIncentiveDataCsv()）                 │
│    ├─ getCsvHeaders()：42項目のヘッダー定義              │
│    ├─ generateCsvRows()：データ行を構築                  │
│    │  （社員ごと、工番ごとに異なるデータソースをマッチ）  │
│    └─ generateCsvString()：BOM付与・エスケープ処理       │
│                                                          │
│ 6. HTTP レスポンス送信                                   │
│    ├─ Content-Type: text/csv;charset=utf-8              │
│    ├─ Content-Disposition: inline                       │
│    ├─ キャッシュ制御ヘッダー（no-cache 等）              │
│    └─ ボディ：BOM付きCSV文字列を送信                    │
└──────────────────────────────┬──────────────────────────┘
                               ↓
┌──────────────────────────────────────────────────────────┐
│ フロントエンド（ブラウザ）                                │
│                                                          │
│ 7. レスポンス受け取り                                     │
│    → res.text() で CSV 文字列を取得                      │
│    → Blob 化（text/csv;charset=utf-8）                  │
│                                                          │
│ 8. ファイル保存処理                                       │
│    【モダンブラウザ】                                     │
│    → showSaveFilePicker() で保存ダイアログ表示           │
│    → ユーザーが保存先を選択                              │
│    → Writable Stream で書き込み                         │
│    【従来ブラウザ】                                       │
│    → <a download> で自動ダウンロード                     │
│                                                          │
│ 9. 成功通知                                              │
│    → 成功アラート表示                                     │
│    → ボタンを再度有効化                                   │
│    → ファイル名を表示（例：インセンティブデータ_2026-10-08.csv）
└──────────────────────────────────────────────────────────┘
```

### 3.3 セキュリティ・認証方式

| 項目 | 実装詳細 |
|---|---|
| **認証トークン** | クライアント側：`sessionStorage.getItem('adminToken')` → サーバー側で `requireAdminAuth` ミドルウェアで検証（server.js） |
| **トークン送信** | HTTP ヘッダー `x-admin-token: [token]` で送信（自動付与は `adminFetch()` wrapper で実装） |
| **トークン初期化** | URL パラメータ `?mode=admin&key=Incentive2026` で初期化 ⇒ セッションストレージに保存 ⇒ URL から消去（セキュリティ） |
| **データの隔離** | CSV 出力は常に `DRAFT` モード データを参照（管理者が編集中のデータ） ※ `public` 本番データとは隔離 |
| **通信暗号化** | HTTPS (本番環境必須) ※HTTP でも動作するが、トークン盗聴リスクあり |
| **CORS対策** | backend が本番環境では `Access-Control-Allow-Origin` を明示的に設定（必要に応じて） |

---

## 4. データ出力仕様（42項目）

### 4.1 データ抽出元の優先順位（SSOT ルール）

CSV 出力の42項目は、以下の優先順位でデータソースを決定します：

```
【優先度1】 employee_master.json（社員マスタ）
        ↓ 社員が存在しない場合のみ
【優先度2】 unified_store.json / overrides.employees（手修正データ）
        ↓ 手修正がない場合
【優先度3】 抽出データ(ALL).csv（実績データ）
        ↓ 工番別データは
【優先度4】 unified_store.json / overrides.projects（工番別手修正）
        ↓ 工番別集計は
【優先度5】 unified_store.json / rankings.byEmpNo[].details（計算結果）
```

**具体例:**
- 社員が「対象外」に設定済み：unified_store.overrides が優先（CSV実績には含まれていても対象外として出力）
- 上長加点を管理画面で修正済み：unified_store.overrides.employees.johoKaten を出力
- 工番別対象フラグを修正済み：unified_store.overrides.projects[workNo][empNo].isTarget を出力

### 4.2 出力ファイル形式

| 項目 | 仕様 |
|---|---|
| **文字コード** | UTF-8（BOM付き） ※ Excel での自動判定・文字化け防止 |
| **改行コード** | LF（`\n`） ※ Unix/Linux/Mac/Git 標準 |
| **囲み文字** | ダブルクォート（`"`）：全項目統一で囲む ※ Excel互換性・特殊文字エスケープ対応 |
| **区切り文字** | カンマ（`,`） ※ CSV 標準 |
| **BOM** | `﻿`（U+FEFF） / Excel で自動判定されて表示されない |
| **エスケープ処理** | 項目内ダブルクォートを `""` に置換（CSV 標準） ※ 例：`"ABC"DEF"` → `"""ABC"""DEF"""` |
| **空値表現** | 空文字列 `""` ※「—」記号や NULL は使用しない |

**ファイル例：**
```csv
"部署CD","社員番号","社員名",...,"総労働時間(集計)","工番別合計時間(集計)"
"CD001","00012345","山田太郎",...,"160.50","120.00"
```

### 4.3 出力項目一覧（No.1～42）

#### グループ A: 抽出データ(ALL).csv の19項目（実績基本情報）

| No. | 項目名 | 説明 | データ型 | 空値時 | 出典 |
|---|---|---|---|---|---|
| 1 | 部署CD | 工事部門・技術部等 | 文字列 | `""` | CSV カラム `部署CD` |
| 2 | 社員番号 | 従業員ID（8桁ゼロパディング） | 文字列 | `""` | CSV カラム `社員番号` |
| 3 | 社員名 | 従業員氏名 | 文字列 | `""` | CSV カラム `社員名` |
| 4 | スキルポジション区分 | スキルレベル区分（例：SE、PL等） | 文字列 | `""` | CSV カラム `スキルポジション区分` |
| 5 | スキルポジション | スキルポジション詳細 | 文字列 | `""` | CSV カラム `スキルポジション` |
| 6 | 工番 | プロジェクト ID（通常 8 桁） | 文字列 | `""` | CSV カラム `工番` |
| 7 | 工番名 | プロジェクト名称 | 文字列 | `""` | CSV カラム `工番名` |
| 8 | 工番収支区分 | 自社内製 / 外注委託等の区分 | 文字列 | `""` | CSV カラム `工番収支区分` |
| 9 | 工番収支区分名 | 収支区分の表示名 | 文字列 | `""` | CSV カラム `工番収支区分名` |
| 10 | 10扱い | マルチプロジェクト対応フラグ（1 or 0） | 文字列 | `""` | CSV カラム `10扱い` |
| 11 | 10扱い区分名 | マルチプロ区分の表示名 | 文字列 | `""` | CSV カラム `10扱い区分名` |
| 12 | 時間 | その社員・工番の実績時間 | 数値文字列 | `""` | CSV カラム `時間` |
| 13 | 単価 | 工番の単価（円/時間） | 数値文字列 | `""` | CSV カラム `単価` |
| 14 | 合計金額（単価×時間） | 実績金額：単価 × 時間 | 数値文字列 | `""` | CSV カラム `合計金額（単価×時間）` |
| 15 | 工番別合計時間 | その工番に従事した全社員の合計時間 | 数値文字列 | `""` | CSV カラム `工番別合計時間` |
| 16 | 工番別合計金額 | その工番の合計売上金額 | 数値文字列 | `""` | CSV カラム `工番別合計金額` |
| 17 | 作業時間比率 | 時間 / 工番別合計時間 の比率（%） | 数値文字列 | `""` | CSV カラム `作業時間比率` |
| 18 | 合計金額×作業時間比率 | 工番別合計金額 × 作業時間比率 | 数値文字列 | `""` | CSV カラム `合計金額×作業時間比率` |
| 19 | 売上(進行基準収益含む) | 売上認識額（進行基準収益を含む） | 数値文字列 | `""` | CSV カラム `売上(進行基準収益含む)` |

#### グループ B: 社員マスタ(unified_store.masters.employees)の7項目

| No. | 項目名 | 説明 | データ型 | 空値時 | マッピング |
|---|---|---|---|---|---|
| 20 | 社員番号(社員マスタ) | マスタ上の社員番号 | 文字列 | `""` | `masters.employees[empNo].emp_no` |
| 21 | 社員名(社員マスタ) | マスタ上の社員氏名 | 文字列 | `""` | `masters.employees[empNo].emp_name` |
| 22 | 部署CD(社員マスタ) | マスタ上の部署CD | 文字列 | `""` | `masters.employees[empNo].dept_cd` |
| 23 | スキルポジション(社員マスタ) | マスタ上のスキルポジション | 文字列 | `""` | `masters.employees[empNo].skill_position` |
| 24 | 集計対象(社員マスタ) | 集計対象フラグ（「対象」or「対象外」） | 文字列 | `""` | `masters.employees[empNo].target_type` |
| 25 | 対象外理由(社員マスタ) | 対象外が選択された場合の理由テキスト | 文字列 | `""` | `masters.employees[empNo].out_of_scope_reason` |
| 26 | 上長加点(社員マスタ) | マスタ上の初期上長加点値 | 数値文字列 | `""` | `masters.employees[empNo].jocho_katen` |

#### グループ C: 画面手修正データ(unified_store.overrides.employees)の5項目

| No. | 項目名 | 説明 | データ型 | 空値時 | マッピング |
|---|---|---|---|---|---|
| 27 | 社員番号(画面入力) | 管理画面で修正対象の社員番号 | 文字列 | `""` | CSV行の `社員番号` がそのまま出力 |
| 28 | 集計対象(画面入力) | 管理画面で修正した対象フラグ（「対象」or「対象外」) | 文字列 | `""` | `overrides.employees[empNo].isTarget` ? `"対象"` : `"対象外"` ※isTarget undefined の場合は空 |
| 29 | 社員対象外理由(画面入力) | 管理画面で入力した対象外理由（自由記述） | 文字列 | `""` | `overrides.employees[empNo].outOfScopeReason` |
| 30 | 上長加減点(画面入力) | 管理画面で修正した上長加点値（-30～+30） | 数値文字列 | `""` | `overrides.employees[empNo].johoKaten` |
| 31 | 更新日時(社員) | 社員情報の最終更新タイムスタンプ（JST ISO形式） | 文字列 | `""` | `overrides.employees[empNo].updatedAt` |

#### グループ D: 工番別手修正データ(unified_store.overrides.projects)の5項目

| No. | 項目名 | 説明 | データ型 | 空値時 | マッピング |
|---|---|---|---|---|---|
| 32 | 工番(画面入力) | 管理画面で修正対象の工番 | 文字列 | `""` | CSV行の `工番` がそのまま出力 |
| 33 | 対象/対象外(画面入力) | この社員・工番の対象フラグ（「対象」or「対象外」） | 文字列 | `""` | `overrides.projects[workNo][empNo].isTarget` ? `"対象"` : `"対象外"` ※isTarget undefined の場合は空 |
| 34 | 工番対象外理由(画面入力) | この工番が対象外である理由（自由記述） | 文字列 | `""` | `overrides.projects[workNo][empNo].reason` |
| 35 | 対工期(画面入力) | 工期短縮の度合い（数値、単位は期間） | 数値文字列 | `""` | `overrides.projects[workNo][empNo].progress` |
| 36 | 更新日時(工番) | 工番別ステータスの最終更新タイムスタンプ | 文字列 | `""` | `overrides.projects[workNo][empNo].updatedAt` |

#### グループ E: ランキング集計結果(unified_store.rankings.byEmpNo[].details)の6項目

| No. | 項目名 | 説明 | データ型 | 空値時 | マッピング |
|---|---|---|---|---|---|
| 37 | 総労働時間(集計) | この社員の全工番における合計労働時間 | 数値文字列 | `""` | `rankings.byEmpNo[empNo].details[].総労働時間` ※マッチングディテールが見つかった場合のみ |
| 38 | 工番別合計時間(集計) | 集計結果上の工番別合計時間 | 数値文字列 | `""` | `rankings.byEmpNo[empNo].details[].工番別合計時間` |
| 39 | 収益対応時間(集計) | 集計対象の工番における労働時間 | 数値文字列 | `""` | `rankings.byEmpNo[empNo].details[].収益対応時間` |
| 40 | 収益金額(集計) | 集計対象工番の実績金額 | 数値文字列 | `""` | `rankings.byEmpNo[empNo].details[].収益金額` |
| 41 | 集計対象工番(集計) | この工番がランキング集計に含まれたか（「対象」or「対象外」） | 文字列 | `""` | `rankings.byEmpNo[empNo].details[].isIncludedInScoring` ? `"対象"` : `"対象外"` |
| 42 | 開発外工番(集計) | この実績がデータソース全体から抽出されたか（「はい」or「いいえ」） | 文字列 | `""` | `rankings.byEmpNo[empNo].details[].isFromAllData` ? `"はい"` : `"いいえ"` |

### 4.4 マッチングルール

**社員・工番の一致判定:**

```javascript
// CSV 各行について
const empNo = CSV行の[社員番号].trim();
const workNo = CSV行の[工番].trim();

// グループBの社員マスタマッピング
const masterEmp = unified_store.masters.employees[empNo] || {};

// グループCの手修正データマッピング
const overrideEmp = unified_store.overrides.employees[empNo] || {};

// グループDの工番別手修正マッピング
const projectOverride = 
  (unified_store.overrides.projects[workNo] &&
   unified_store.overrides.projects[workNo][empNo]) || {};

// グループEのランキング詳細マッピング
const empRanking = unified_store.rankings.byEmpNo[empNo] || {};
const matchingDetail = empRanking.details.find(d =>
  (d.工番 || '').trim() === workNo
);
```

**優先度の動作:**
- 同一社員・工番がすべてのデータソースに存在する場合、各列は異なるソースから取得
- 例：社員番号1001の工番ABCDで、マスタではX、手修正ではYとなっていても、両方をそれぞれの列に出力
- 手修正の「対象外」判定が有効になるのは、後段のランキング計算処理（buildRanking内）での フィルタリング

---

## 5. 例外処理・エラーハンドリング

### 5.1 データ不在時の挙動

| エラー内容 | HTTP ステータス | レスポンス | ユーザーへの表示 |
|---|---|---|---|
| **抽出データ(ALL).csv が見つからない** | 400 Bad Request | `{ ok: false, error: "抽出データ(ALL).csv が見つかりません。" }` | アラート「❌ エラーが発生しました: 抽出データ(ALL).csv が見つかりません。」 |
| **unified_store.json が見つからない** | 400 Bad Request | `{ ok: false, error: "unified_store.json が見つかりません。" }` | アラート「❌ エラーが発生しました: unified_store.json が見つかりません。」 |
| **CSV 行データが空配列** | 200 OK + 空の CSV（ヘッダーのみ） | ヘッダー行のみのCSV文字列 | 成功通知（ただしファイルにはデータなし） |
| **データ型エラー（JSON パース失敗）** | 500 Internal Server Error | `{ ok: false, error: "CSV エクスポートに失敗しました: [詳細]" }` | アラート「❌ エラーが発生しました: [詳細]」 |

### 5.2 サーバー通信エラー・認証エラー

| エラー内容 | HTTP ステータス | レスポンス | ユーザーへの表示 |
|---|---|---|---|
| **認証トークン無効** | 401 Unauthorized | セッションストレージのトークンなし or 不正 | 管理画面へアクセス不可（リダイレクト） |
| **管理者権限がない** | 403 Forbidden | `requireAdminAuth` ミドルウェアで遮断 | 一般ユーザー画面へリダイレクト |
| **ネットワークエラー** | — | ブラウザの fetch 例外 | アラート「❌ エラーが発生しました: Failed to fetch」 |
| **タイムアウト（30秒）** | — | ブラウザの fetch 例外 | アラート「❌ エラーが発生しました: timeout」 |
| **サーバー側の予期しないエラー** | 500 Internal Server Error | `{ ok: false, error: "CSV エクスポートに失敗しました: [スタックトレース]" }` | アラート「❌ エラーが発生しました: [スタックトレース]」 |

### 5.3 リトライ・エラー復旧戦略

**フロント側（adminFetch wrapper）:**
- ネットワークエラー（ERR_CONNECTION_RESET, ERR_NETWORK 等）の場合、最大3回まで自動リトライ
- 指数バックオフ：1秒 → 2秒 → 4秒の待機後に再試行
- ユーザーへは「リトライ中…」という標準エラーメッセージで通知 ※実装の詳細内容は非表示

**バック側:**
- 同期的に処理（await なし）のため、リトライ機構なし
- エラー発生時は即座に500エラーを返す
- ログ出力（server.js側）で管理者が後で確認可能

### 5.4 ユーザー操作のガイドライン

**CSV 出力に失敗したときの対応:**

1. **抽出データ(ALL).csv がない** → 管理画面の「データ取込」タブで抽出データ(ALL).csv をアップロード
2. **unified_store.json がない** → サーバーの再起動または管理者に連絡
3. **ネットワークエラー** → インターネット接続を確認して再試行
4. **それ以外のエラー** → ブラウザコンソール（F12 → Console）でエラーメッセージを確認、管理者に報告

---

## 補足：実装参照

| 項目 | ファイル | 行番号・備考 |
|---|---|---|
| **ユーティリティ** | `src/utils/exportIncentiveCsv.js` | getCsvHeaders()、generateCsvRows()、generateCsvString()、exportIncentiveDataCsv() |
| **API エンドポイント** | `routes/api.js` | L2998-L3038：GET /api/admin/export/incentive-csv |
| **フロント処理** | `public/js/app.js` | L2843-L2876：handleExportIncentiveCsv()、L2881-L2911：saveCsvFile() |
| **ボタン初期化** | `public/js/app.js` | L2460-L2465：ボタンイベントハンドラー登録 |
| **管理者認証** | `server.js` | requireAdminAuth ミドルウェア（/api/admin パス全体に適用） |

---

**最終更新:** 2026年10月8日 | **バージョン:** v7.3.8対応
