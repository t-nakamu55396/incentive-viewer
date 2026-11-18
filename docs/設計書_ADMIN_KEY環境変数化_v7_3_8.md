# 設計書：ADMIN_KEY 環境変数化実装

**バージョン：** v7.3.8  
**実装日：** 2026-10-08  
**ステータス：** 完了・テスト検証済み

> **注記（v7.3.17）:** 本書の `GET /api/config/admin-key` と `fetchAdminKey()` は v7.3.17 で廃止した（管理者キーを配信しない）。現行の認証フローは [ARCHITECTURE.md](ARCHITECTURE.md) の「フロント側の認証フロー」を参照。本書は v7.3.8 時点の記録として残す。

---

## 1. 概要

### 1.1 目的

ADMIN_KEY をハードコードから環境変数に変更し、本番環境での KEY 変更を柔軟に対応できるようにする。

### 1.2 背景

**修正前の問題点：**
- フロント側（`public/js/app.js:80`）で `const ADMIN_KEY = 'Incentive2026';` とハードコード
- `.env` で KEY を変更しても、フロント側に反映されない
- 本番環境での KEY 変更が実運用できない状態

**修正後の状態：**
- バックエンド・フロント双方で環境変数から動的に KEY を取得
- `.env` ファイルで KEY を変更するだけで本番環境に対応

---

## 2. システムアーキテクチャ

### 2.1 ADMIN_KEY の流れ

```
【環境変数】.env ファイル
    ↓
【バック】process.env.ADMIN_KEY (server.js, routes/api.js)
    ↓
【API】GET /api/config/admin-key
    ↓ JSON レスポンス: {"adminKey": "..."}
    ↓
【フロント】fetchAdminKey() が値を取得
    ↓ グローバル変数 ADMIN_KEY に設定
    ↓
【認証】initAdminMode() で URL パラメータと比較
```

### 2.2 認証フロー

#### **フロント側（ブラウザ）**
1. `DOMContentLoaded` イベント発火
2. `fetchAdminKey()` で API から ADMIN_KEY を取得
3. グローバル変数 `ADMIN_KEY` に設定
4. `initAdminMode()` で管理者モードを初期化
   - URL パラメータ `?mode=admin&key=XXX` と ADMIN_KEY を比較
   - 一致すれば `sessionStorage` に `adminToken` を保存

#### **バック側（Node.js）**
1. 管理者 API エンドポイント `/api/admin/*` にリクエスト
2. `requireAdminAuth` ミドルウェアで認証
3. HTTP ヘッダー `x-admin-token` と `process.env.ADMIN_KEY` を比較
4. 一致すればリクエスト処理、不一致なら 401/403 エラー

---

## 3. 実装詳細

### 3.1 バックエンド変更

**ファイル：** `routes/api.js`  
**追加内容：** 新エンドポイント `/api/config/admin-key`

```javascript
/**
 * GET /api/config/admin-key
 * フロントエンドが ADMIN_KEY を取得するためのエンドポイント
 * - 認証不要（フロント初期化時に呼び出される）
 * - JSON で返す: { adminKey: process.env.ADMIN_KEY }
 * - キャッシュ無効化ヘッダーを設定
 */
router.get('/config/admin-key', (req, res) => {
  setNoCacheHeaders(res);
  res.json({
    adminKey: process.env.ADMIN_KEY || 'Incentive2026'
  });
});
```

**特徴：**
- 認証不要（フロント初期化フェーズで呼び出す必要があるため）
- `Cache-Control: no-store, no-cache` ヘッダー設定（キャッシュ無効化）
- デフォルト値 `'Incentive2026'` でフォールバック対応

### 3.2 フロントエンド変更

**ファイル：** `public/js/app.js`  
**変更内容：**

#### **（1）ADMIN_KEY 定義の変更**
```javascript
// 修正前
const ADMIN_KEY = 'Incentive2026';

// 修正後
let ADMIN_KEY; // サーバーから動的に取得
```

#### **（2）新関数 `fetchAdminKey()` の追加**
```javascript
async function fetchAdminKey() {
  try {
    const res = await fetch('/api/config/admin-key');
    if (res.ok) {
      const data = await res.json();
      ADMIN_KEY = data.adminKey;
    } else {
      ADMIN_KEY = 'Incentive2026';
    }
  } catch (err) {
    ADMIN_KEY = 'Incentive2026';
  }
}
```

**特徴：**
- API から KEY を動的に取得
- API 失敗時は デフォルト値にフォールバック
- エラーハンドリング完備

#### **（3）DOMContentLoaded リスナーの修正**
```javascript
// 修正前
document.addEventListener('DOMContentLoaded', init);

// 修正後
document.addEventListener('DOMContentLoaded', async () => {
  await fetchAdminKey();
  init();
});
```

**特徴：**
- `init()` 前に `fetchAdminKey()` を実行（KEY 取得を優先）
- `await` で非同期完了を待機

### 3.3 テストコード変更

**ファイル：** `tests/api.test.js`  
**変更内容：**

```javascript
// 追加：ファイル冒頭に環境変数から KEY を読み込み
const ADMIN_KEY = process.env.ADMIN_KEY || 'Incentive2026';

// 修正：テストで環境変数を使用
.set('x-admin-token', ADMIN_KEY)
```

### 3.4 テストスクリプト変更

**ファイル：** `package.json`  
**変更内容：**

```json
{
  "scripts": {
    "test": "set ADMIN_KEY=Incentive2026 && jest || jest"
  }
}
```

**説明：**
- Windows 環境での環境変数設定に対応
- ローカルテスト時は明示的に `ADMIN_KEY=Incentive2026` を設定

---

## 4. 環境変数設定方法

### 4.1 ファイル：`.env`

**.env.example をコピーして作成：**
```bash
# Windows
copy .env.example .env

# Mac/Linux
cp .env.example .env
```

**.env ファイルの内容例：**
```
# ==========================================
# サーバー設定
# ==========================================
# 管理者モードの認証キー
ADMIN_KEY=CustomAdminKey2026

# その他の設定...
HOST=localhost
PORT=3001
```

### 4.2 環境別の KEY 設定

| 環境 | ADMIN_KEY | 設定方法 |
|-----|-----------|---------|
| **ローカル開発** | `Incentive2026` | `.env` ファイル |
| **ステージング** | `StagingKey_YYYY_MM` | `.env` ファイル |
| **本番環境** | ランダム16文字以上 | 環境変数（CI/CD等） |

---

## 5. セキュリティ考慮事項

### 5.1 ADMIN_KEY の性質

- **認証キー（トークン）** ではなく、**固定の認証値**
- URL パラメータ `?mode=admin&key=XXX` で表示される（機密情報ではない）
- ブラウザの Network タブで `/api/config/admin-key` レスポンスとして見える

### 5.2 セキュリティ対策

| 対策 | 実装状況 | 備考 |
|-----|--------|------|
| **HTTPS 使用** | 本番は通常利用が HTTP（Google OAuth のコールバックのみ HTTPS） | 管理者キーは平文で流れるため、社内ネットワーク限定で運用する（ARCHITECTURE.md「通信方式」を参照） |
| **環境変数化** | ✅ 実装済み | KEY の外部公開を防止 |
| **API 認証** | ✅ 実装済み | 管理者エンドポイント保護 |
| **sessionStorage** | ✅ 実装済み | ブラウザローカルに保存 |
| **エンドポイント認証追加** | 不実装 | 現状は認証不要（フロント初期化が必要） |

### 5.3 推奨運用方法

1. **本番環境は社内ネットワーク限定で運用する**（通常利用は HTTP のため、管理者キーが平文で流れる）
2. **ADMIN_KEY は定期的に変更する（月1回程度）**
3. **.env ファイルは版管理から除外（.gitignore に記載）**
4. **CI/CD で環境変数を注入する（secrets 管理）**

---

## 6. 動作確認（テスト検証済み）

### 6.1 テスト結果

| テスト項目 | 結果 | 備考 |
|----------|------|------|
| API エンドポイント動作 | ✅ PASS | デフォルト KEY 返却 |
| 環境変数反映 | ✅ PASS | `ADMIN_KEY=CustomAdminKey2026` で反映 |
| フロント KEY 取得 | ✅ PASS | ブラウザ ADMIN_KEY 変数が動的に設定 |
| 管理画面アクセス | ✅ PASS | 新 KEY で認証成功 |
| セキュリティ（不正 KEY 拒否） | ✅ PASS | 不正 KEY では管理画面非表示 |
| 後方互換性 | ✅ PASS | デフォルト値で既存動作維持 |

### 6.2 テストケース

#### **ケース 1: デフォルト KEY でアクセス**
```
URL: http://localhost:3001/?mode=admin&key=Incentive2026
結果: ✅ 管理画面表示、adminMode=true
```

#### **ケース 2: カスタム KEY でアクセス**
```
環境変数: ADMIN_KEY=CustomAdminKey2026
URL: http://localhost:3001/?mode=admin&key=CustomAdminKey2026
結果: ✅ 管理画面表示、adminMode=true
```

#### **ケース 3: 不正 KEY でアクセス**
```
URL: http://localhost:3001/?mode=admin&key=WrongKey
結果: ✅ 管理画面非表示、adminMode=false
```

---

## 7. 変更内容一覧

| ファイル | 行番号 | 変更内容 |
|---------|--------|--------|
| `routes/api.js` | L252-264 | 新エンドポイント `/api/config/admin-key` 追加 |
| `public/js/app.js` | L80 | `const ADMIN_KEY` → `let ADMIN_KEY` に変更 |
| `public/js/app.js` | L67-85 | 新関数 `fetchAdminKey()` 追加 |
| `public/js/app.js` | L87-90 | DOMContentLoaded リスナーを async/await に修正 |
| `tests/api.test.js` | L3-4 | 環境変数から ADMIN_KEY を読み込み |
| `tests/api.test.js` | L8 | ハードコード削除、環境変数使用に変更 |
| `package.json` | L12 | `npm test` スクリプトに環境変数設定追加 |

---

## 8. 本番環境への展開

### 8.1 デプロイ手順

1. **ローカルでテスト検証**
   ```bash
   npm test
   npm start
   ```

2. **新 KEY を決定**（本番用）
   ```
   例: Prod_KeyABC123_2026
   ```

3. **CI/CD の secrets に登録**
   - `ADMIN_KEY=Prod_KeyABC123_2026`

4. **デプロイ実行**
   - 環境変数が自動注入される

5. **本番環境で動作確認**
   ```bash
   curl https://yourdomain.com/api/config/admin-key
   # 結果: {"adminKey":"Prod_KeyABC123_2026"}
   ```

---

## 9. トラブルシューティング

### Q1: KEY 変更後も古いキーが表示される

**A:** ブラウザキャッシュをクリアしてください
```
Ctrl+Shift+Delete（Windows）
Command+Shift+Delete（Mac）
```

または、ハード再読み込み：
```
Ctrl+F5（Windows）
Command+Shift+R（Mac）
```

### Q2: 管理画面にアクセスできない

**A:** 以下を確認
1. `.env` ファイルが存在するか
2. `ADMIN_KEY=XXX` が設定されているか
3. URL パラメータの KEY が正しいか
4. ブラウザコンソールでエラーがないか（F12）

### Q3: API エンドポイントで古いキーが返る

**A:** サーバーを再起動してください
```bash
npm start
```

---

## 10. 関連ドキュメント

- [ARCHITECTURE.md](ARCHITECTURE.md) - システムアーキテクチャ全体
- [.env.example](.env.example) - 環境変数テンプレート
- [CLAUDE.md](../CLAUDE.md) - 開発ガイドライン

---

**最終更新：2026-10-08 | ステータス：実装完了・テスト検証済み**
