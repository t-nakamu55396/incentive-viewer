# 開発インセンティブ ランキング - AI ガイドライン

> 詳細な設計書・バージョン履歴・アーキテクチャは **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** を参照してください。
> ここは AI がコード修正・提案を行うための簡潔なガイドラインです。

---

## 🚫 絶対禁止事項

1. **集計.csv を生成・参照・更新しないこと（v7.2.0 以降）**
   - 廃止済みファイル。自動生成キャッシュではなく、unified_store.json ベースに統一
   - CSV 参照が必要な場合は、docs/ARCHITECTURE.md の「データソース」テーブルで確認

2. **user_overrides.json を直接操作しないこと**
   - unifiedStoreLoader.js の `updateProject()` / `updateEmployee()` 関数を経由のみ
   - routes/api.js で unified_store を読み込み・操作する処理を参照

3. **DOM を丸ごと再生成しないこと（innerHTML 全体置換禁止）**
   - document.createElement() + insertBefore() で局所更新のみ
   - 既存入力フォーム・テーブル行構造を破壊しない

4. **2重データ管理を避けること**
   - CSV と JSON の並行参照禁止
   - unified_store.json が唯一の真実のソース（SSOT）

---

## 📍 SSOT（Single Source of Truth）

| データ | ファイル | 用途 |
|---|---|---|
| **社員マスタ** | employee_master.json | 対象/対象外判定（最優先） |
| **手修正・オーバーライド** | unified_store.json | 上長加点・工番別対象制御 |
| **工番実績・工番参考** | 抽出データ(ALL).csv | ランキング計算基本データ（v7.2.0以降のみ有効） |
| **マスタ** | quality_master.json, scale_master.json, department_master.json, award_master.json | ランク・部署・賞判定定義 |

**廃止ファイル（アップロード対象外）:**
- ❌ **抽出データ.csv** （v7.2.0 以降）→ 抽出データ(ALL).csv で統一
- ❌ **集計.csv** （v7.2.0 以降）→ 自動生成キャッシュ（手動アップロード禁止）
- ❌ **基準pt.csv** → JSON マスタ化
- ❌ **user_overrides.json** → unified_store.overrides に統合

**ファイルを読む順序:** `employee_master.json` → `unified_store.json` → `抽出データ(ALL).csv`

---

## ✅ 行動規則

### コード変更・提案の前に必ず実施すること

1. **対象ファイルを直接確認**
   - 修正対象の実ソース（`.js`, `.json`）を Read で確認
   - Grep で既存実装・呼び出し元を把握
   - 古い仕様（廃止済み集計.csv等）に混乱しないこと

2. **ビルド・構文チェック**
   - 修正後、`node -c` で SyntaxError 確認
   - `npm start` でサーバー起動確認
   - ブラウザ F12 DevTools で API レスポンス確認

3. **API 仕様の確認**
   - /api/ranking vs /api/admin/draft-data の違いを理解
   - x-admin-token ヘッダー要件の確認
   - targetDetails（ツールチップ統計値）が API に含まれるか確認

### コード修正時の注意

- buildRanking() は 13パラメータ形式（旧互換性維持）
- unified_store から読み込んだオーバーライドは unifiedStoreLoader 経由のみ
- 対象/対象外の優先度：employee_master > unified_store > CSV値
- DOM 修正時は既存要素の ID/クラスを破壊しないこと
- **タイムスタンプは常に JST（日本時間 UTC+9）で表示する**
  - ログ出力時：`new Date().toISOString()` ではなく `getNowJst()` を使用（routes/api.js の実装を参照）
  - API レスポンス：unified_store.json のメタデータ等も JST で統一
  - ログフォーマッタ：server.js のラッパー処理を参照し、JST 時刻を使用
  - 理由：運用・障害解析時に日本のビジネス時間帯（JST）での時刻が読みやすい

### 🛑 不具合防止の必須ルール

1. **フロントエンド修正後の必須ビルド**
   - `public/js/app.js` などのフロントエンド修正後は、必ず `npm run build:css` を実行
   - ビルド漏れ = 修正が反映されない状態で報告される（ユーザーが自分で気づく必要なし）
   - 変更後は自動的にビルド→動作確認のセットを実施

2. **一般ユーザー画面でのアクセス制御（403エラー防止）**
   - 一般ユーザー初期化フロー（`init()` など）で `/api/admin/*` API を呼び出さないこと
   - 管理者機能の前には必ず `if (!isAdminMode) return;` ガードを設置
   - `isAdminMode === false` 時に adminFetch() を呼び出すと 401 Unauthorized や 403 Forbidden が発生
   - API 呼び出し前に必ず管理者フラグをチェックしてから分岐処理

3. **unified_store.json データ保全（破損防止）**
   - `reload()` / `publishDraft()` 修正時、`masters` 内の配列（quality, scale, departments）が空 `[]` で上書き保存されないよう必須チェック
   - `public` モード再初期化時（サーバー再起動）に `data/public/unified_store.json` の `overrides`（手修正データ）が正しく読み込まれる構造を維持
   - ディープコピー（`JSON.parse(JSON.stringify(...))` など）で元データを保護
   - publishDraft() で draft → public へコピー時、null/undefined チェックで不完全なデータが混入しないこと

4. **マルチディレクトリデータ構造の影響調査（v7.2.9 以降）**
   - データは **3つのディレクトリ** に分かれている：`data/draft/`, `data/public/`, `data/archives/`
   - **修正の影響範囲調査時は、全 3 ディレクトリを確認する**
     - 単にコード検索だけでなく、実際のファイルシステムも確認
     - `grep -r` で複数の `.json` ファイルに同じパターンが存在しないか確認
   - **フロントエンド修正後の検証:**
     - ✅ 管理画面（draft データ使用）で動作確認
     - ✅ 一般ユーザー画面（public データ使用）で動作確認
     - ✅ アーカイブ表示（archives データ使用）で動作確認
   - **マスタデータ修正の場合は公開処理が必須:**
     - draft で修正後、必ず管理画面の「本番公開」ボタンを押す
     - draft → public へコピーされることで、修正が全画面に反映される
     - 公開前と公開後の両方で動作確認する

---

## 🧪 テスト作成

### ユニットテスト作成の自動ルール

**単体テスト（Unit Test）の作成指示を受けた場合は、`/unit-test-generator` スキルを使用してください。**

#### スキル使用時のルール

1. **スキル適用対象**
   - JavaScript/Node.js の関数のユニットテスト（Jest）作成
   - テスト仕様書（Markdown）と Jest テストコードの自動生成
   - 指示例：「rankingService.js のテスト作成」、「aggregate.js の関数 XX のテスト」

2. **出力ファイル構成**
   - **テストコード**: `tests/unit/{ソースファイル名}.test.js`
   - **仕様書**: `tests/unit/{ソースファイル名}.spec.md`
   - 既存テストファイルがあれば、新規ケースを追記・統合

3. **テストケース ID の命名規則**
   - 仕様書と Jest テストコードで `UT-01`, `UT-02`, ... の形式で統一
   - ケース ID と テスト数が 1:1 で一致すること
   - 廃止ケースは削除せず、テスト結果に「廃止/スキップ」と明示

4. **スキル実行後の確認作業**
   - `npm test -- {ソースファイル名}.test.js` でテスト実行
   - すべてのテストが PASS または SKIP（廃止）になっていることを確認
   - テスト仕様書（.spec.md）のケース数と Jest テスト数が一致していることを確認

5. **今後のスキル追加**
   - `.claude/skills/` に新しいスキルが追加される予定
   - スキル追加後、関連する指示があれば自動的に対応スキルを使用

---

## 📚 参照ドキュメント

- **詳細設計**: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- **マスタ分離方式**: docs/ARCHITECTURE.md の「アーキテクチャ」セクション
- **バージョン履歴**: docs/ARCHITECTURE.md の「バージョン履歴」セクション
- **セキュリティ**: docs/ARCHITECTURE.md の「セキュリティ・認証」セクション
- **API**: docs/ARCHITECTURE.md の「API エンドポイント」セクション

---

## 🔍 よくある問題と解決策

### 「アップロードできない」エラー
→ v7.2.0 以降は有効なアップロードファイルは：
  - **抽出データ(ALL).csv** ランキング計算用（必須）
  - **社員マスタ.csv** 社員属性更新用（オプション）
  - ❌ 抽出データ.csv（廃止）❌ 集計.csv（自動生成、手動禁止）

### ツールチップに「対象案件」が表示されない
→ buildRanking() で targetDetails が構築されているか確認。API レスポンスに targetDetails.items が含まれるか確認。

### モーダルで対工期が初回表示で「—」
→ /api/admin/work-detail が row.対工期 フィールドを返しているか確認。unified_store.overrides.projects から取得ロジックをチェック。

### 新期開始後、過去期データが見えない
→ /api/archives で過去期がアーカイブされているか確認。?period=[periodKey] URL パラメータで過去期表示可能。

---

**最終更新**: 2026-10-01 | **バージョン**: v7.3.8
