# 開発インセンティブランキング - Node.js環境移行手順

本ドキュメントは、Incentive-Viewerアプリケーションを別のPC上のNode.js環境で稼働させるための手順です。

> **参考**: 基本的な移行手順は [DEPLOY.md](../DEPLOY.md) に記載されています。本ドキュメントでは、プログラム入れ替え（アップデート）手順も含めて説明します。

---

## 目次

1. [初回セットアップ](#初回セットアップ)
2. [アプリケーション起動](#アプリケーション起動)
3. [プログラム入れ替え手順](#プログラム入れ替え手順)
4. [CSV データ管理](#csvデータ管理)
5. [管理者モード（下書き/本番分離）](#管理者モード下書き本番分離)
6. [トラブルシューティング](#トラブルシューティング)

---

## 初回セットアップ

### 前提条件

| 項目 | 要件 |
|------|------|
| OS | Windows 10 以上、macOS 10.15 以上、Linux（Ubuntu 18.04以上推奨） |
| Node.js | v24.x LTS（または開発環境と同じメジャーバージョン） |
| npm | v11.x 以上（Node.jsに付属） |
| ディスク容量 | 500MB 以上（node_modules含む） |
| ネットワーク | 初回セットアップ時のみ必要（npm install） |

### ステップ1: Node.js のインストール

#### Windows の場合

1. [Node.js公式サイト](https://nodejs.org/ja) から **LTS版**（v24.x 推奨）をダウンロード
2. インストーラを実行し、以下の設定で進める：
   - ✅ **「Add to PATH」はチェックを入れたままに**
   - その他の設定はデフォルトのままでOK

3. インストール完了後、**新しいPowerShell/コマンドプロンプト**を開いて確認：
   ```powershell
   node --version
   npm --version
   ```
   
   出力例：
   ```
   v24.15.0
   11.12.1
   ```

#### macOS / Linux の場合

Homebrew を使用する場合：

```bash
brew install node
node --version
npm --version
```

### ステップ2: プロジェクトファイルの移行

#### コピーするファイル・フォルダ

以下をUSBメモリ、共有フォルダ、またはクラウドストレージで移行先PCにコピー：

```
Incentive-Viewer/
├── server.js                 ✅ 必須
├── package.json              ✅ 必須（依存パッケージ定義）
├── package-lock.json         ✅ 必須（バージョン固定用）
├── DEPLOY.md                 📄 参考資料
├── CLAUDE.md                 📄 開発者向けドキュメント
├── public/                   ✅ 必須
│   ├── index.html
│   ├── js/
│   ├── css/
│   └── data/
├── src/                       ✅ 必須
│   ├── data/
│   ├── scoring/
│   └── config.js
├── routes/                    ✅ 必須
├── scripts/                   📄 運用ツール（任意）
└── data/                      ⚠️ 重要：CSVファイル
    ├── public/               ✅ 本番用データ
    │   ├── 抽出データ.csv
    │   ├── 抽出データ(ALL).csv
    │   ├── 集計.csv
    │   └── 基準pt.csv
    └── draft/                📄 管理者用下書き（任意）
        ├── 抽出データ.csv
        ├── 抽出データ(ALL).csv
        ├── 集計.csv
        └── 基準pt.csv
```

**【v2.15.0 以降の変更】本番用・下書き用データが分離されています：**
- `data/public/` : 一般ユーザーに表示される本番データ（必須）
- `data/draft/` : 管理者が編集・検証する下書きデータ（初期化時に自動作成）

#### コピーから除外してよいもの

- `node_modules/` → 移行先で再生成します
- `.git/`, `.gitignore` → 開発管理用（不要な場合）
- `docker_backups/` → Docker未使用時は不要

### ステップ3: 依存パッケージのインストール

移行先PCで、コピーしたプロジェクトフォルダ内でターミナルを開きます：

#### Windows（PowerShell）

```powershell
cd <Incentive-Viewerをコピーした場所>
npm ci
```

#### macOS / Linux

```bash
cd <Incentive-Viewerをコピーした場所>
npm ci
```

> `npm ci`（Clean Install）は `package-lock.json` に基づいて**正確にバージョン固定**してインストールします。
> 
> `package-lock.json` が無い場合のみ `npm install` を使用してください。

**インストール完了の確認:**

```powershell
ls node_modules  # Windows
ls node_modules  # macOS/Linux
```

`node_modules` フォルダが生成され、中に `express` など複数パッケージが含まれていればOK。

---

## アプリケーション起動

### 通常起動

```powershell
npm start
```

**起動成功時の出力:**

```
サーバー起動: http://localhost:3000 (待ち受け: 0.0.0.0:3000)
```

ブラウザで **http://localhost:3000** にアクセスしてアプリが表示されることを確認。

### 停止

ターミナルで `Ctrl + C` を押してサーバーを停止。

### 開発モード（ファイル変更時に自動リロード）

```powershell
npm run dev
```

`src/` や `public/` 内のファイルを編集すると、自動的にサーバーが再起動します（開発時のみ推奨）。

### ポート番号を変更する場合

```powershell
# Windows
$env:PORT = 8080
npm start

# macOS/Linux
PORT=8080 npm start
```

---

## プログラム入れ替え手順

### パターン1: 新しいバージョンに完全置き換える場合

**使用シーン**: 新機能追加やバグ修正版へのアップデート

#### 手順

1. **実行中のアプリケーションを停止**
   ```powershell
   Ctrl + C  # ターミナルでサーバーを停止
   ```

2. **既存フォルダをバックアップ**（重要）
   ```powershell
   # Windows
   Rename-Item -Path "Incentive-Viewer" -NewName "Incentive-Viewer.bak"
   ```
   
   または、エクスプローラーで右クリック → 名前変更（`Incentive-Viewer.bak` に変更）

3. **新しいバージョンのプロジェクトをコピー**
   - USBメモリ・共有フォルダから新しい `Incentive-Viewer` フォルダをコピー

4. **依存パッケージを再インストール**
   ```powershell
   cd Incentive-Viewer
   npm ci
   ```

5. **CSVデータ・設定ファイルを復元**
   
   旧バージョンの `data/public/` フォルダから以下をコピー：
   ```
   - 抽出データ.csv
   - 抽出データ(ALL).csv
   - 集計.csv
   - 基準pt.csv
   ```
   
   新しい `Incentive-Viewer/data/public/` に貼り付け。
   
   **【v2.15.0 以降】下書きデータも復元する場合（任意）:**
   
   旧バージョンの `data/draft/` フォルダ内容も新しいバージョンの `data/draft/` にコピー。
   （初回起動時に自動作成されるため、必須ではありません）

6. **アプリケーションを起動してテスト**
   ```powershell
   npm start
   ```
   
   ブラウザで正常に表示されることを確認。

7. **旧バージョンの削除（テスト完了後）**
   ```powershell
   Remove-Item -Recurse -Force "Incentive-Viewer.bak"
   ```
   
   または、エクスプローラーで右クリック → 削除

### パターン2: ファイルの一部だけ更新する場合

**使用シーン**: UI改善のみ、特定ファイルの修正など

#### 手順

1. **更新対象ファイルを確認**
   
   新バージョンの変更箇所（例：`public/js/app.js`, `src/rankingService.js`など）

2. **該当ファイルのみを上書き**
   ```powershell
   # 例：JavaScriptファイルの更新
   Copy-Item -Path "新_Incentive-Viewer\public\js\app.js" -Destination "Incentive-Viewer\public\js\app.js" -Force
   Copy-Item -Path "新_Incentive-Viewer\public\css\tailwind.css" -Destination "Incentive-Viewer\public\css\tailwind.css" -Force
   ```

3. **サーバーを再起動（または再起動不要）**
   
   - **静的ファイル**（HTML, CSS, JavaScript）の変更のみ → ブラウザをリロードするだけでOK
   - **サーバーコード**（routes, server.js）の変更 → サーバー再起動必須

### パターン3: 設定ファイル（config.js）のみ更新する場合

**使用シーン**: 表示タイトル、集計期間、評価基準の更新など

#### 手順

1. **ファイルのみをコピー**
   ```powershell
   Copy-Item -Path "新_Incentive-Viewer\src\config.js" -Destination "Incentive-Viewer\src\config.js" -Force
   ```

2. **サーバーを再起動**
   ```powershell
   Ctrl + C  # サーバー停止
   npm start  # サーバー再起動
   ```

3. ブラウザをリロード

### パターン4: ルール定義（rules.json）のみ更新する場合

**使用シーン**: ルール画面のテキスト更新、計算例の変更など

#### 手順

1. **ファイルのみをコピー**
   ```powershell
   Copy-Item -Path "新_Incentive-Viewer\src\data\rules.json" -Destination "Incentive-Viewer\src\data\rules.json" -Force
   ```

2. **サーバーの再起動は不要**（JSONは動的に読み込まれるため）

3. ブラウザをリロードして確認

---

## CSV データ管理

### 初回起動後の データ設定（公開データ）

一般ユーザーが見るランキングは `data/public/` のデータから自動読み込みされます。

1. サーバーを起動する前に、`data/public/` フォルダに以下のCSVを配置：
   - **抽出データ.csv** → 社員基本データ
   - **抽出データ(ALL).csv** → 対象外判定用
   - **集計.csv** → 対象外理由・有効社員フィルタ・AI評価含む
   - **基準pt.csv** → 判定基準マスタ

2. ブラウザで http://localhost:3000 にアクセスするとランキングが表示されます

> **注意**: CSVは `Shift_JIS` または `UTF-8` エンコーディングを使用してください。

### データ更新時の手順（公開データ）

新しい期間のランキング集計データが届いた場合：

**【非管理者用】一般表示の更新：**
1. ブラウザで http://localhost:3000 にアクセス
2. 画面下部の「**データ管理**」セクションを開く（管理者モード時のみ）
3. 新しいCSVをドラッグ&ドロップで投入
4. 「本番公開」ボタンをクリック
5. 即座に公開データが更新され、一般ユーザーが見るランキングが最新データに更新されます

### CSV ファイルの置き場所

運用を効率化するため、`data/public/` フォルダに常に最新のCSVを配置することを推奨：

```
Incentive-Viewer/data/public/
├── 抽出データ.csv
├── 抽出データ(ALL).csv
├── 集計.csv
└── 基準pt.csv
```

サーバー起動時に自動的にこれらを検知して読み込みます（UIでのドラッグ&ドロップなしで自動読み込み）。

### 【v2.15.0 以降】下書き用データ（管理者用）

管理者が編集・検証するための下書きデータは `data/draft/` に保管されます。

```
Incentive-Viewer/data/draft/
├── 抽出データ.csv
├── 抽出データ(ALL).csv
├── 集計.csv
└── 基準pt.csv
```

- 初回起動時に自動作成（`data/public/` からコピー）
- 管理者が「データ管理」セクションでCSVをアップロード → `data/draft/` に保存
- 「本番公開」ボタン → `data/draft/` が `data/public/` へコピーされ、一般ユーザーに反映

---

## 管理者モード（下書き/本番分離）

### 管理者モードの有効化（v2.15.0 以降）

管理者が新しいデータを編集・検証してから公開するための機能です。

#### アクセス方法

ブラウザで以下のURLでアクセス：

```
http://localhost:3000?mode=admin&key=ADMIN_KEY
```

`ADMIN_KEY` は `public/js/app.js` と `routes/api.js` に定義されています：

```javascript
// デフォルト値
ADMIN_KEY = "Incentive2026"
```

> **セキュリティ**: 本番運用時は安全な値に変更を推奨。URL からキーは自動削除されます（ブラウザ履歴に秘密鍵が残りません）。

### 管理者画面の機能

管理者モードでアクセスすると、以下の機能が追加されます：

#### 1. 「管理」タブ
- **CSV アップロード**: 新しい `抽出データ.csv`, `集計.csv` などをドラッグ&ドロップ
- **表示設定**: ランキングのタイトル・集計期間を変更
- **本番公開**: 下書きデータを本番環境に反映

#### 2. 「ランキング」タブ・「部署集計」タブ
- 下書きデータでの表示（公開前に確認可能）
- 数値・設定を検証してから公開

#### 3. 工番明細の対象/対象外制御（v3.0.0 以降）
- 社員をクリック → 詳細編集モーダルを開く
- 工番単位で「対象」「対象外」を切替
- 対象外理由を入力
- 保存 → 自動的に再集計

### 公開ワークフロー

```
【ステップ1】下書きを編集
  ↓
管理画面で CSV アップロード・マスタ変更・工番別対象外設定
  ↓
【ステップ2】下書きで確認
  ↓
「ランキング」「部署集計」タブで下書きデータを検証
  ↓
【ステップ3】本番公開
  ↓
「管理」タブの「本番公開」ボタンをクリック
  ↓
【ステップ4】一般ユーザーに反映
  ↓
一般ユーザーがアクセス（http://localhost:3000）→ 最新データ表示
```

### セッション有効期限

- 管理者トークンは sessionStorage に保存（ブラウザセッション中は有効）
- ブラウザを閉じるとセッション終了
- 再度 `?mode=admin&key=ADMIN_KEY` で認証

---

### ランキング一覧のCSVエクスポート

ランキングデータをCSV形式で出力する場合：

```powershell
node scripts/exportRankingCsv.js [出力パス]
```

デフォルト出力先（指定なし）：

```powershell
node scripts/exportRankingCsv.js
# → docs/ランキング一覧.csv に出力
```

カスタム出力先：

```powershell
node scripts/exportRankingCsv.js C:\Users\username\Desktop\ranking.csv
```

---

## トラブルシューティング

### サーバーが起動しない

| エラーメッセージ | 原因 | 対処 |
|---|---|---|
| `'node' は認識されません` | Node.js がインストールされていない、または PATH に追加されていない | ターミナルを開き直す、またはNode.jsを再インストール |
| `Error: listen EADDRINUSE :::3000` | ポート 3000 が別のアプリケーションで使用中 | ポート番号を変更（`$env:PORT = 8080; npm start`） |
| `Cannot find module 'express'` | `npm ci` または `npm install` がまだ実行されていない | `npm ci` を実行して依存パッケージをインストール |
| `Error: ENOENT: no such file or directory` | `package.json` が見つからない | プロジェクトフォルダの位置を確認 |

### ブラウザで表示されない

| 症状 | 原因 | 対処 |
|---|---|---|
| 真っ白な画面 | CSV データが読み込まれていない | 「データ管理」セクションで CSV ファイルをドラッグ&ドロップして投入 |
| `Cannot GET /` | サーバーが起動していない | ターミナルで `npm start` を実行 |
| `localhost:3000 に接続できない` | サーバーが起動していないか、ポート番号が異なっている | ターミナルの出力を確認（`http://localhost:3000` と表示されているか） |

### 他端末からアクセスできない

移行先PCのIPアドレスを確認：

```powershell
ipconfig
```

出力から「IPv4 アドレス」（例：`192.168.1.100`）を確認し、他端末のブラウザで以下にアクセス：

```
http://192.168.1.100:3000
```

つながらない場合は、ファイアウォールでポート3000を許可（管理者権限のターミナル）：

```powershell
New-NetFirewallRule -DisplayName "Node Incentive-Viewer 3000" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow
```

### CSV データが更新されない

1. ブラウザをリロード（`F5` キー）
2. コンソールでエラーを確認（`F12` キー → 「コンソール」タブ）
3. CSVファイル形式を確認（文字エンコーディング、カラム数など）

### パフォーマンスが低下している

- `node_modules` フォルダが大きすぎないか確認
- メモリ使用量を確認（タスクマネージャー → Node.js プロセス）
- サーバーを再起動（`Ctrl + C` → `npm start`）

### 管理者モードに関連するトラブル

| 症状 | 原因 | 対処 |
|---|---|---|
| 管理画面が表示されない | 秘密鍵が不正、または URL が間違っている | `?mode=admin&key=Incentive2026` を確認（デフォルト値） |
| 「本番公開」ボタンが反応しない | sessionStorage のトークンが無効になった | ブラウザをリロード、または管理者 URL で再認証 |
| 下書きデータが公開されない | `data/draft/` → `data/public/` へのコピーが失敗している可能性 | サーバーを再起動（`Ctrl + C` → `npm start`） |
| CSV アップロードできない | ファイルエンコーディングが Shift_JIS/UTF-8 でない | Excel で CSV を再保存（Shift_JIS 推奨） |

### 工番明細の対象/対象外制御に関連するトラブル（v3.0.0以降）

| 症状 | 原因 | 対処 |
|---|---|---|
| 工番を対象外に設定しても反映されない | 詳細編集モーダルで保存が完了していない | 保存ボタンをクリック、コンソールでエラー確認（F12） |
| ツールチップに対象外案件が表示されない | ランキング再集計がまだ完了していない | ページをリロード（F5） |
| 詳細編集モーダルを再度開くと初期状態に戻っている | 前回の保存が反映されていない | サーバーを再起動、または再度修正して保存

---

## 付録：ファイル構成リファレンス

```
Incentive-Viewer/
├── server.js                          # Express サーバーメインファイル
├── package.json                       # 依存パッケージ定義
├── package-lock.json                  # バージョンロック（必ず保持）
├── DEPLOY.md                          # 基本的な移行手順
├── CLAUDE.md                          # 開発者向けドキュメント
│
├── public/                            # フロントエンド（静的ファイル）
│   ├── index.html                     # メインHTML
│   ├── js/
│   │   └── app.js                     # UI 描画・ロジック
│   ├── css/
│   │   └── tailwind.css               # スタイルシート
│   └── data/
│       └── （CSV投入時のテンポラリ）
│
├── src/                               # バックエンド（Node.js コード）
│   ├── config.js                      # 設定・表示オプション
│   ├── rankingService.js              # ランキング集計サービス
│   ├── data/
│   │   ├── csvLoader.js               # CSV 読み込み
│   │   ├── masters.js                 # マスタデータ処理
│   │   ├── shuukei.js                 # 集計.csv 処理
│   │   ├── extractAll.js              # 抽出データ(ALL).csv 処理
│   │   ├── validation.js              # データバリデーション
│   │   ├── rules.json                 # ルール画面定義
│   │   └── bk_rules.json              # ルール定義バックアップ
│   └── scoring/
│       ├── aggregate.js               # ランキング集計エンジン
│       └── departmentSummary.js       # 部署別集計エンジン
│
├── routes/                            # API エンドポイント
│   └── api.js
│
├── scripts/                           # 運用ツール
│   └── exportRankingCsv.js            # ランキング出力ツール
│
├── data/                              # CSV ファイル保管場所（v2.15.0以降）
│   ├── public/                        # 本番用データ（一般ユーザーに表示）
│   │   ├── 抽出データ.csv
│   │   ├── 抽出データ(ALL).csv
│   │   ├── 集計.csv
│   │   └── 基準pt.csv
│   └── draft/                         # 管理者用下書き（初回起動時に自動作成）
│       ├── 抽出データ.csv
│       ├── 抽出データ(ALL).csv
│       ├── 集計.csv
│       └── 基準pt.csv
│
└── node_modules/                      # インストール済みパッケージ
    ├── express/
    ├── csv-parse/
    ├── iconv-lite/
    └── ... その他
```

---

## 参考資料

- [Node.js 公式ドキュメント](https://nodejs.org/docs/)
- [Express.js ガイド](https://expressjs.com/ja/)
- [npm 公式ガイド](https://docs.npmjs.com/)
- 本プロジェクトの [DEPLOY.md](../DEPLOY.md)

---

**最終更新**: 2026年9月4日  
**対応バージョン**: v3.0.7 以降

### 主な変更点（v3.0.0以降）

- **v2.15.0**: 管理者モード・下書き/本番分離機能を実装
- **v3.0.0～v3.0.7**: 工番明細の対象/対象外切替機能、複数のバグ修復
  - v3.0.0: Step 2 実装（工番単位の対象/対象外制御）
  - v3.0.1～v3.0.7: 各種整合性修復・最適化
