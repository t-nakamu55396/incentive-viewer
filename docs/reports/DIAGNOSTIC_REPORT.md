# 診断レポート：上長加点表示バグの根本原因

**日時**: 2026-09-11  
**状態**: 🔴 **ユーザーのデータは保存されているが、フロントエンド側で表示されない**

---

## 問題の症状

1. 詳細編集モーダルで社員 00055396 の上長加点を **10** に設定
2. unified_store.json には正しく保存される ✅
3. **しかし、画面には「0」のままで表示される** ❌

---

## 根本原因の特定

### ✅ unified_store.json の状態（正常）

```json
{
  "overrides": {
    "employees": {
      "00055396": {
        "isTarget": false,
        "outOfScopeReason": "テストのため",
        "johoKaten": 10,        ← 正しく保存！
        "updatedAt": "2026-09-11T06:27:09.053Z"
      }
    }
  }
}
```

### ❌ rankings.byEmpNo の状態（問題あり）

```json
{
  "rankings": {
    "byEmpNo": {
      "00055396": {
        "上長加点": 0    ← 古いデータのままで未更新！
      }
    }
  }
}
```

---

## 問題の流れ

```
1. API: POST /admin/employee-master/update 呼び出し
   ↓
2. updateEmployee() で unified_store.json に上長加点: 10 を保存 ✅
   ↓
3. recalculateDraft() → reload('draft') 実行
   ↓
4. reload() で unified_store.json から overrides を読み込み
   ↓
5. allEmployees 構築時に overrides が適用されるはず
   ↓
6. バックグラウンド async 処理で rankings.byEmpNo を更新するはず
   ❌ しかし、rankings.byEmpNo['00055396'].上長加点 は 0 のまま！
```

---

## 原因の仮説

### 仮説A: allEmployees 構築時の overrides が空

reload() の 363行目で unified_store.json から employeeOverrides を読み込んでいますが、その時点で空の {} になっている可能性。

### 仮説B: バックグラウンド処理が完全に実行されていない

rankingService.js の 662-691行目のバックグラウンド async 処理が：
- 非同期なため、完全に完了する前にレスポンスが返されている
- エラーが出ているが、console.warn で吸収されている

### 仮説C: getAllEmployees() が overrides を適用していない

561-611行目で employeeOverrides が確認されていない、または空である

---

## 次のステップ

### Step 1: ログを追加してデバッグ

reload() の以下の箇所にログを追加：
- 383行目: `unifiedStore.overrides.employees` が正しく読み込まれたか
- 563行目: `employeeOverrides[empNo]` が存在するか
- 605行目: `jochoKaten` が正しく取得されたか

### Step 2: バックグラウンド処理を確認

662-691行目のバックグラウンド処理が実際に実行されているかを、console.log で追跡。

### Step 3: rebuild() + reload() の非同期待機

API レスポンス時点で、バックグラウンド処理が完全に完了しているかを確認。

---

## 修復案

### パターン A: allEmployees 構築ロジックを確認

reload() で overrides が正しく読み込まれ、allEmployees に適用されているかを console.log で確認。

### パターン B: バックグラウンド処理を await 化

現在、バックグラウンド async 処理は非同期で実行されていますが、API レスポンスの直前に完了を待つ必要があるのかもしれません。

### パターン C: getDraftRanking() で allEmployees を 直接返す

rankings.byEmpNo ではなく、allEmployees を直接キャッシュから返すようにする。

---

## 確認コマンド

```bash
# 修復前
node -e "const s=require('fs').readFileSync('./data/draft/unified_store.json'); const j=JSON.parse(s); console.log('overrides:', j.overrides.employees['00055396']?.johoKaten); console.log('rankings:', j.rankings.byEmpNo['00055396']?.['上長加点']);"

# 修復後（期待値）
# overrides: 10
# rankings: 10
```

---

## まとめ

ユーザーが入力したデータは **正しく unified_store.json に保存されている**。

問題は、その overrides データが allEmployees に反映される際に、アプリケーションロジック内で「古いランキングデータ」（rankings.byEmpNo）が返されてしまい、フロントエンドに表示されないこと。

修復ポイント：
- reload() の overrides 読み込みと allEmployees 構築を確認
- または rankings.byEmpNo の更新ロジックを確認

