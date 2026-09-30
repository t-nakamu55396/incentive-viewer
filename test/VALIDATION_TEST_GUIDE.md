# バリデーション API テストガイド

入力値バリデーション機能の動作確認テストスイートです。

## 📋 テスト概要

| テスト項目 | 対象エンドポイント | テストケース数 |
|---|---|---|
| **POST /admin/config** | タイトル・期間設定 | 5件 |
| **POST /admin/awardee-info** | 受賞者情報（写真・タイトル・コメント） | 5件 |
| **POST /admin/archive** | アーカイブ作成 | 5件 |
| **POST /admin/rules** | ルール定義 | 5件 |
| **POST /admin/rules/upload-image** | 画像アップロード | 5件 |
| **合計** | | **25件** |

## 🚀 テスト実行方法

### 前提条件
- Node.js v16 以上
- npm 依存関係がインストール済み
- サーバーが起動できる状態

### 実行手順

#### 方法1: 手動でサーバー起動してからテスト実行

ターミナル1: サーバー起動
```bash
cd C:\Users\00055396\Desktop\ClaudeCode\incentive-viewer
npm start
```

ターミナル2: テスト実行
```bash
cd C:\Users\00055396\Desktop\ClaudeCode\incentive-viewer
node test/test-validation-api.js
```

#### 方法2: テストスクリプトで自動実行

```bash
cd C:\Users\00055396\Desktop\ClaudeCode\incentive-viewer
node test/run-validation-tests.js
```

## 📊 テスト結果の見方

### 成功時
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

### 失敗時
```
テスト結果
✓ 成功: 20
✗ 失敗: 5

失敗したテスト:
  - エラー: title が256文字を超える: Expected 400, got 200
  - ...
```

## 🧪 テスト項目詳細

### POST /admin/config
1. **正常系**: title, periodLabel, periodKey が正しく保存される
2. **必須チェック**: title 欠落時は 400 エラー
3. **必須チェック**: periodLabel 欠落時は 400 エラー
4. **必須チェック**: periodKey 欠落時は 400 エラー
5. **長さチェック**: title が256文字を超える場合は 400 エラー

### POST /admin/awardee-info
1. **正常系**: title と comments が保存される
2. **削除処理**: title が空文字列で削除される
3. **型チェック**: comments が配列ではない場合は 400 エラー
4. **必須チェック**: comments 要素に employeeId がない場合は 400 エラー
5. **必須チェック**: comments 要素に comment がない場合は 400 エラー

### POST /admin/archive
1. **正常系**: periodLabel が必須で保存される
2. **必須チェック**: periodLabel が欠落時は 400 エラー
3. **範囲チェック**: termNo が0～999の範囲外の場合は 400 エラー
4. **型チェック**: termNo が数値ではない場合は 400 エラー
5. **重複チェック**: 同じ periodKey で複数回アーカイブ作成時は 409 エラー（実装により異なる）

### POST /admin/rules
1. **正常系**: sections が配列で保存される
2. **型チェック**: sections が配列ではない場合は 400 エラー
3. **型チェック**: section 要素の no が数値ではない場合は 400 エラー
4. **型チェック**: section 要素の enabled が boolean ではない場合は 400 エラー
5. **型チェック**: section 要素の content が配列ではない場合は 400 エラー

### POST /admin/rules/upload-image
1. **正常系**: 有効な Base64 と filename が保存される
2. **形式チェック**: base64 が無効な形式の場合は 400 エラー
3. **形式チェック**: base64 の長さが4の倍数ではない場合は 400 エラー
4. **必須チェック**: filename が欠落時は 400 エラー
5. **サイズチェック**: 10MB を超える場合は 413 エラー（実装により異なる）

## ⚙️ カスタマイズ

### テスト対象エンドポイント変更
`test-validation-api.js` の `httpPost()` 関数内の `hostname` と `port` を変更してください。

```javascript
const options = {
  hostname: 'localhost',  // ← ここを変更
  port: 3001,             // ← ここを変更
  ...
};
```

### 新規テストケース追加
既存テストの形式に合わせて、`test()` 関数を呼び出してください。

```javascript
await test('テストケース名', async () => {
  const response = await httpPost('/api/endpoint', { /* payload */ });
  assert.strictEqual(response.status, 200);
  // その他のアサーション
});
```

## 🔍 トラブルシューティング

### "サーバー起動確認タイムアウト" エラー
- サーバーが起動しているか確認
- サーバーのポート番号（デフォルト: 3001）が使用中でないか確認
- サーバーログでエラーがないか確認

### テスト失敗
1. サーバーログで API エラーを確認
2. 修正したバリデーションロジックが正しく実装されているか確認
3. HTTP レスポンスステータスコードが期待値と一致しているか確認

### "Cannot find module" エラー
- `npm install` で依存関係をインストール
- test/ ディレクトリのパスが正しいか確認

## 📝 テスト実行記録

| 実行日時 | 成功 | 失敗 | 備考 |
|---|---|---|---|
| 2026-09-30 | 25 | 0 | 初期実行完了 |

---

最終更新: 2026-09-30  
テストバージョン: v1.0.0
