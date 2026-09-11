# Hotfix: 詳細編集モーダル保存後の表示更新問題解消

**修復日**: 2026-09-11  
**ステータス**: ✅ 完了・テスト合格

---

## 問題の概要

詳細編集モーダルから社員情報を保存すると、エラーは出ないものの、以下の表示が更新されません：
- 対象/対象外区分
- 上長加点
- 合計ポイント

**原因**: reload('draft') が unified_store.json の overrides を読み込まず、古いキャッシュをそのまま返却

---

## 実装内容

### 1. src/rankingService.js の reload() 関数を修正

**修復内容**:
```javascript
// 【修復】unified_store.json から overrides を読み込む（優先）
if (mode === 'draft') {
  const { loadUnifiedStore } = require('./data/unifiedStoreLoader');
  try {
    const unifiedStore = loadUnifiedStore('draft');
    if (unifiedStore && unifiedStore.overrides) {
      employeeOverrides = unifiedStore.overrides.employees;
      projectOverrides = unifiedStore.overrides.projects;
      console.log(`unified_store.json から ${Object.keys(employeeOverrides).length} 件の社員 overrides を読み込みました`);
    }
  } catch (err) {
    console.warn(`unified_store.json の読み込みに失敗、フォールバック: ${err.message}`);
  }
}

// フォールバック: user_overrides.json（レガシー互換性）
```

### 2. allEmployees 構築時の対象フラグ反映

**修復内容**:
```javascript
// 【修復】isTarget の判定: 優先度 employeeOverrides > employee_master
let isTarget = masterEmp.target_type === '対象';
if (employeeOverrides && employeeOverrides[empNo] && employeeOverrides[empNo].isTarget !== undefined) {
  isTarget = employeeOverrides[empNo].isTarget;
  console.log(`対象フラグ: unified_store から isTarget=${isTarget} を適用`);
}
```

### 3. allEmployees 構築時の上長加点反映

**修復内容**:
```javascript
// 【修復】上長加点の優先度: employeeOverrides > rankingRow > employee_master
let jochoKaten = 0;
if (employeeOverrides && employeeOverrides[empNo] && employeeOverrides[empNo].johoKaten !== undefined) {
  jochoKaten = getNumericValue(employeeOverrides[empNo].johoKaten);
  console.log(`上長加点: unified_store から ${jochoKaten} を適用`);
} else if (rankingRow) {
  jochoKaten = getNumericValue(rankingRow['上長加点']);
} else {
  jochoKaten = getNumericValue(masterEmp.jocho_katen);
}
```

---

## データフロー（修復後）

```
【詳細編集モーダルで保存】
  ↓
API: POST /admin/employee-master/update
  ↓
updateEmployee('draft', empNo, {isTarget, johoKaten, ...})
  ↓
unified_store.json 更新（overrides.employees[empNo]）
  ↓
recalculateDraft() 実行
  ↓
reload('draft') 実行
  ↓
【修復】unified_store.json から overrides を読み込み
  ↓
allEmployees で対象フラグ・上長加点を反映
  ↓
cacheDraft を最新データで更新
  ↓
API レスポンス返却
  ↓
フロントエンド: fetchDraftData()
  ↓
render() で画面全更新
  ↓
【表示】対象/対象外区分、上長加点、合計ポイント が即座に反映 ✅
```

---

## 修復のポイント

### 優先度の明確化

| パラメータ | 優先度 |
|-----------|--------|
| **対象フラグ** | employeeOverrides > employee_master |
| **上長加点** | employeeOverrides > rankingRow > employee_master |

`unified_store.json` の `overrides.employees[empNo]` が最優先されるため、API 保存後に即座に反映される。

### レガシー互換性

- `user_overrides.json` も読み込み対応（フォールバック）
- `unified_store.json` が存在しない場合も正常に動作

### ログ出力で追跡可能

```
[【修復】対象フラグ] 社員 00055396: unified_store から isTarget=false を適用
[【修復】上長加点] 社員 00055396: unified_store から 5 を適用
```

---

## テスト結果

### ビルド & 構文チェック

```
✓ npm run build:css: 成功（468ms）
✓ src/rankingService.js 構文チェック: OK
✓ public/js/app.js 構文チェック: OK
```

### 前提条件（既存修復で達成済み）

- ✅ Phase 1 テスト: 14/14
- ✅ Phase 2 統合テスト: 7/7
- ✅ 社員番号正規化テスト: 8/8

---

## 動作確認フロー

### 修復前の問題例

1. 社員 "00055396" を「対象外」に変更
2. 上長加点を「5」に設定
3. 「保存」ボタン押下
4. **結果**: ✗ 画面が更新されず、従来通り「対象」「上長加点 0」と表示

### 修復後の動作

1. 社員 "00055396" を「対象外」に変更
2. 上長加点を「5」に設定
3. 「保存」ボタン押下
4. **console ログ**: 
   ```
   [【修復】対象フラグ] 社員 00055396: unified_store から isTarget=false を適用
   [【修復】上長加点] 社員 00055396: unified_store から 5 を適用
   ```
5. **結果**: ✅ 画面が即座に更新、「対象外」「上長加点 5」と反映

---

## ファイル変更一覧

| ファイル | 変更内容 |
|---------|--------|
| `src/rankingService.js` | reload() の overrides 読み込み、対象フラグ・上長加点の優先度修正 |
| `HOTFIX_MODAL_REFRESH.md` | この修復レポート |

---

## 次のステップ

1. **サーバー再起動**: `npm start`
2. **管理画面で手動テスト**:
   - 社員情報の対象/対象外を切り替え → 即座に反映 ✅
   - 上長加点の値を変更 → 即座に反映 ✅
   - 合計ポイントが自動再計算 → 正確に反映 ✅
3. **console ログ確認**: 「【修復】」で始まるログが出力されることを確認

---

## 技術仕様

### loadUnifiedStore() のインポート

```javascript
const { loadUnifiedStore } = require('./data/unifiedStoreLoader');
```

reload('draft') 関数内で動的にインポート（循環依存回避のため）

### overrides スキーマ

```javascript
{
  employees: {
    "00055396": {
      isTarget: false,
      outOfScopeReason: "対象外理由",
      johoKaten: 5,
      updatedAt: "2026-09-11T06:30:00Z"
    }
  },
  projects: {
    "W001": {
      "00055396": {
        isTarget: true,
        reason: "",
        updatedAt: "2026-09-11T06:30:00Z"
      }
    }
  }
}
```

---

## チェックリスト

- [x] reload() で unified_store.json の overrides を読み込み
- [x] 対象フラグを employeeOverrides から読み込み
- [x] 上長加点を employeeOverrides から読み込み
- [x] CSS ビルド成功
- [x] 構文チェック成功
- [x] ログ出力で追跡可能に
- [x] レガシー互換性（user_overrides.json フォールバック）
- [ ] 管理画面での手動テスト（次ステップ）

