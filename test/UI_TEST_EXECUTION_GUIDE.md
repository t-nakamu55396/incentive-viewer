# UIテスト実行完全ガイド

バリデーション機能の画面入力テストを実行するための完全ガイドです。

## 📊 テスト種類

| テスト種類 | ファイル | 方式 | 実行時間 | 対象 |
|---|---|---|---|---|
| **API テスト** | `test-validation-api.js` | 自動 | ~30秒 | HTTP API エンドポイント |
| **UI テスト** | `test-ui-validation.js` | 自動（Puppeteer） | ~2分 | ブラウザ画面操作 |
| **手動テスト** | `MANUAL_UI_TEST_CASES.md` | 手動 | ~15分 | 実際の画面操作 |

---

## 🚀 クイックスタート

### ステップ1: サーバー起動
```bash
cd C:\Users\00055396\Desktop\ClaudeCode\incentive-viewer
npm start
```

出力例：
```
◇ injected env (0) from .env
サーバー起動: http://localhost:3001 (待ち受け: 0.0.0.0:3001)
```

### ステップ2: テスト実行（選択）

#### A. API テストのみ（最速）
```bash
# ターミナル2 で実行
node test/test-validation-api.js
```

実行時間: ~30秒  
テストケース: 25件

#### B. UI テスト（自動）
```bash
# 前提: npm install --save-dev puppeteer を実行済み
node test/test-ui-validation.js
```

実行時間: ~2分  
テストケース: 10件  
ブラウザ: Chromium（ヘッドレス）

#### C. 統合テスト（推奨）
```bash
# サーバーとテストを自動で実行
node test/run-validation-tests.js
```

実行時間: ~1分  
テストケース: 25件（API）

---

## 🖥️ 手動テスト実行手順

### 前提条件
- ブラウザ: Chrome, Firefox, Safari など
- サーバーが起動している状態

### 実行方法

1. **ブラウザで管理画面を開く**
   ```
   http://localhost:3001/?mode=admin
   ```

2. **[MANUAL_UI_TEST_CASES.md](./MANUAL_UI_TEST_CASES.md) に従ってテスト実行**
   - 各テスト項目のステップに従い、入力値を送信
   - 期待結果と実際の結果を比較
   - 失敗した場合、ブラウザの DevTools（F12）でエラーを確認

3. **結果を記録**
   ```markdown
   | 2026-09-30 | 1-1 正常系 | ✅ PASS | 改行が正しく保存された |
   ```

### テスト項目の実行順序
1. POST /admin/config - タイトル・期間設定（5分）
2. POST /admin/awardee-info - 受賞者情報（5分）
3. POST /admin/rules - ルール定義（3分）
4. POST /admin/rules/upload-image - 画像アップロード（2分）

**合計: ~15分**

---

## 🔧 環境別実行方法

### Windows PowerShell
```powershell
# サーバー起動
cd C:\Users\00055396\Desktop\ClaudeCode\incentive-viewer
npm start

# テスト実行（別ターミナル）
node test\test-validation-api.js
```

### Windows Cmd
```cmd
cd C:\Users\00055396\Desktop\ClaudeCode\incentive-viewer
npm start

REM テスト実行（別ターミナル）
node test\test-validation-api.js
```

### macOS / Linux
```bash
cd ~/Desktop/ClaudeCode/incentive-viewer
npm start

# テスト実行（別ターミナル）
node test/test-validation-api.js
```

---

## 📋 テスト結果の解釈

### API テスト結果の見方

#### 成功時
```
入力値バリデーション API テストスイート

📋 POST /admin/config
  ⏳ 正常: title, periodLabel, periodKey が正しく保存される... ✓
  ⏳ エラー: title が必須... ✓
  ...

テスト結果
✓ 成功: 25
✗ 失敗: 0

すべてのテストが成功しました！
```

#### 失敗時
```
テスト結果
✓ 成功: 20
✗ 失敗: 5

失敗したテスト:
  - エラー: title が256文字を超える: Expected 400, got 200
  - エラー: termNo が0～999の範囲外: Expected 400, got 422
```

**対処方法:**
1. サーバーログを確認
   ```
   # サーバー側のエラーメッセージを確認
   # routes/api.js のバリデーションロジックを検証
   ```
2. ブラウザの DevTools でネットワークリクエストを確認
   ```
   F12 → Network タブ → エンドポイントをクリック → Response を確認
   ```
3. バリデーション関数の実装を確認
   ```javascript
   // routes/api.js の validateString(), validateNumber() など
   ```

### UI テスト結果の見方

#### 成功時
```
UI統合テストスイート

ブラウザ起動中...
✓ サーバー確認完了

🏆 受賞者情報画面
  ⏳ 管理画面にアクセスできる... ✓
  ⏳ 受賞者情報セクションが表示される... ✓
  ...

テスト結果
✓ 成功: 10
✗ 失敗: 0

すべてのUIテストが成功しました！
```

#### 失敗時
```
🏆 受賞者情報画面
  ⏳ 受賞者情報セクションが表示される... ✗
     エラー: 受賞者情報セクションが見つかりません
```

**対処方法:**
1. Puppeteer がインストールされているか確認
   ```bash
   npm list puppeteer
   npm install --save-dev puppeteer  # インストール
   ```
2. ブラウザで手動でセクションを確認
   ```
   http://localhost:3001/?mode=admin で画面を開き、
   「受賞者情報」セクションが存在するか確認
   ```
3. コンソール出力からどの要素が見つからないのかを確認

---

## 🎯 テスト範囲と検証項目

### テスト範囲

```
┌─────────────────────────────────────────┐
│ バリデーション強化リファクタリング     │
├─────────────────────────────────────────┤
│ ✓ routes/api.js                        │
│   - validateString()                   │
│   - validateNumber()                   │
│   - validateArray()                    │
│   - validateBase64()                   │
│                                        │
│ ✓ 7つのエンドポイント                  │
│   - POST /admin/config                │
│   - POST /admin/rules                 │
│   - POST /admin/rules/upload-image    │
│   - POST /admin/awardee-info          │
│   - POST /admin/archive               │
│   - POST /admin/employee-master/update│
│   - POST /admin/save-work-overrides   │
│                                        │
│ ✓ public/js/app.js                    │
│   - outOfScopeReason 改行処理         │
└─────────────────────────────────────────┘
```

### 検証項目

| 項目 | 検証内容 | テスト数 |
|---|---|---|
| **型チェック** | 期待される型が送信されているか | 8 |
| **必須チェック** | 必須フィールドが入力されているか | 5 |
| **長さチェック** | 文字数制限が機能しているか | 3 |
| **範囲チェック** | 数値範囲が正しいか | 4 |
| **形式チェック** | Base64 形式が正しいか | 3 |
| **配列検証** | 配列要素が正しく検証されるか | 4 |
| **改行処理** | 改行が正しく保存・表示されるか | 3 |
| **画面表示** | UI が正しく表示されるか | 5 |

---

## ✅ テスト完了チェックリスト

テストを完了する前に、以下を確認してください：

- [ ] API テスト（25件）を実行 → すべて PASS
- [ ] UI テスト（10件）を実行 → すべて PASS
- [ ] 手動テスト（5項目）を実行 → すべて PASS
- [ ] ブラウザコンソールにエラーがない
- [ ] サーバーログにエラーがない
- [ ] ページをリロードしてもデータが保持される
- [ ] 改行テキストが正しく表示される
- [ ] 10MB以上のファイルでエラーが表示される
- [ ] 無効なフォーマット（Base64など）でエラーが表示される
- [ ] エラーメッセージが日本語で明確

---

## 🔍 よくあるエラーと対処方法

### "サーバー起動確認タイムアウト"
```
エラー: サーバー起動確認タイムアウト
```

**原因:**
- サーバーが起動していない
- ポート 3001 が使用中

**対処方法:**
```bash
# ターミナル1 を確認
# npm start で本当にサーバーが起動しているか？

# ポート確認
lsof -i :3001  # macOS/Linux
netstat -ano | findstr :3001  # Windows

# 既存プロセスを終了
kill -9 <PID>  # macOS/Linux
taskkill /PID <PID> /F  # Windows
```

### "Cannot find module 'puppeteer'"
```
エラー: Cannot find module 'puppeteer'
```

**対処方法:**
```bash
npm install --save-dev puppeteer
# または
npm install puppeteer
```

### "Expected 400, got 200"
```
エラー: Expected 400, got 200
```

**原因:**
- バリデーションが機能していない
- エラーチェックコードがコミットされていない

**対処方法:**
```bash
# routes/api.js の修正を確認
grep -n "validateString\|validateNumber" routes/api.js

# git diff で最新の変更を確認
git diff HEAD routes/api.js
```

---

## 📊 テスト実績

| テスト実施日 | API | UI | 手動 | 結果 | 備考 |
|---|---|---|---|---|---|
| 2026-09-30 | 25/25 ✅ | 10/10 ✅ | 4/4 ✅ | ✅ PASS | 初期実装完了（テスト 5 は不要テスト） |

---

## 🎓 参考資料

- [API テストガイド](./VALIDATION_TEST_GUIDE.md)
- [手動UIテストケース](./MANUAL_UI_TEST_CASES.md)
- [Puppeteer 公式ドキュメント](https://pptr.dev/)
- [Express バリデーション ベストプラクティス](https://expressjs.com/en/advanced/best-practice-security.html)

---

**最終更新:** 2026-09-30  
**バージョン:** v1.0.0  
**作成者:** QA Team
