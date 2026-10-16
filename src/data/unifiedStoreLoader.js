'use strict';

const fs = require('fs').promises;
const path = require('path');

/**
 * src/data/unifiedStoreLoader.js
 * 【新規】統合データストア ローダー（Phase 1）
 *
 * 責務:
 * - unified_store.json の読み込み・検証
 * - セクション別のアクセス最適化
 * - 部分更新時の安全性確保（atomic write）
 */

class UnifiedStoreError extends Error {
  constructor(message, section = '', details = {}) {
    super(message);
    this.name = 'UnifiedStoreError';
    this.section = section;
    this.details = details;
  }
}

/**
 * 統合ストア全体を読み込む（同期版）
 * 【修復】reload() が同期関数のため、同期版ローダーを提供
 * @param {string} mode - 'public' or 'draft'
 * @returns {Object} unifiedStore オブジェクト
 */
function loadUnifiedStoreSync(mode = 'draft') {
  const filePath = path.join(__dirname, `../../data/${mode}/unified_store.json`);

  try {
    const content = require('fs').readFileSync(filePath, 'utf-8');
    const store = JSON.parse(content);

    validateUnifiedStore(store);
    return store;
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw new UnifiedStoreError(
        `unified_store.json not found: ${filePath}`,
        'load',
        { mode, filePath }
      );
    }
    if (err instanceof SyntaxError) {
      throw new UnifiedStoreError(
        `Invalid JSON syntax: ${err.message}`,
        'parse',
        { filePath }
      );
    }
    throw err;
  }
}

/**
 * 統合ストア全体を読み込む（非同期版）
 * @param {string} mode - 'public' or 'draft'
 * @returns {Promise<Object>} unifiedStore オブジェクト
 */
async function loadUnifiedStore(mode = 'draft') {
  const filePath = path.join(__dirname, `../../data/${mode}/unified_store.json`);

  try {
    const content = await fs.readFile(filePath, 'utf-8');
    const store = JSON.parse(content);

    validateUnifiedStore(store);
    return store;
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw new UnifiedStoreError(
        `unified_store.json not found: ${filePath}`,
        'load',
        { mode, filePath }
      );
    }
    if (err instanceof SyntaxError) {
      throw new UnifiedStoreError(
        `Invalid JSON syntax: ${err.message}`,
        'parse',
        { filePath }
      );
    }
    throw err;
  }
}

// ===== 書き込みの直列化（D-6: 同時更新で変更が消えるのを防ぐ） =====
// モードごとに書き込み処理を 1 本の列に並べる。「読む → 変える → 書く」の途中で
// 別の書き込みが割り込まないようにする。単一プロセス前提（複数プロセスでは効かない）。
const storeQueues = new Map();

/**
 * 指定モードの書き込み列に task を追加し、その結果を返す
 * @param {string} mode - 'public' or 'draft'
 * @param {Function} task - 非同期処理
 * @returns {Promise<*>} task の結果
 */
function withStoreLock(mode, task) {
  const prev = storeQueues.get(mode) || Promise.resolve();
  const run = prev.then(task);
  // 失敗しても後続の書き込みを止めないよう、列には失敗を握りつぶした版を残す
  storeQueues.set(mode, run.catch(() => {}));
  return run;
}

/**
 * 統合ストアを「読む → 変更 → 書く」を直列化して行う。
 * mutator は store を直接変更する。戻り値は呼び出し元に返す。
 * @param {string} mode - 'public' or 'draft'
 * @param {Function} mutator - (store) => any
 * @returns {Promise<*>} mutator の戻り値
 */
function mutateUnifiedStore(mode, mutator) {
  return withStoreLock(mode, async () => {
    const store = await loadUnifiedStore(mode);
    const result = await mutator(store);
    await writeUnifiedStoreFile(mode, store);
    return result;
  });
}

/**
 * 統合ストア全体を保存（atomic write、直列化あり）
 * @param {string} mode - 'public' or 'draft'
 * @param {Object} store - unifiedStore オブジェクト
 */
function saveUnifiedStore(mode = 'draft', store) {
  return withStoreLock(mode, () => writeUnifiedStoreFile(mode, store));
}

/**
 * 統合ストアを一時ファイル経由で書く（直列化は呼び出し側で行うこと）
 * @param {string} mode - 'public' or 'draft'
 * @param {Object} store - unifiedStore オブジェクト
 */
async function writeUnifiedStoreFile(mode, store) {
  const dirPath = path.join(__dirname, `../../data/${mode}`);
  const filePath = path.join(dirPath, 'unified_store.json');
  // 一時ファイル名は一意にする（同時に書いても同じ一時ファイルを壊さないため）
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;

  try {
    // Step 1: 一時ファイルに書き込み
    const content = JSON.stringify(store, null, 2);
    await fs.writeFile(tmpPath, content, 'utf-8');

    // Step 2: 検証
    const verify = JSON.parse(await fs.readFile(tmpPath, 'utf-8'));
    validateUnifiedStore(verify);

    // Step 3: atomic rename
    await fs.rename(tmpPath, filePath);

  } catch (err) {
    // クリーンアップ
    try {
      await fs.unlink(tmpPath);
    } catch {}
    throw new UnifiedStoreError(
      `Failed to save unified_store.json: ${err.message}`,
      'save',
      { filePath, tmpPath }
    );
  }
}

/**
 * 統合ストア検証
 * @param {Object} store
 * @returns {boolean} 検証結果
 */
function validateUnifiedStore(store) {
  const requiredSections = ['version', 'masters', 'rankings', 'overrides', 'metadata'];

  for (const section of requiredSections) {
    if (!store.hasOwnProperty(section)) {
      throw new UnifiedStoreError(
        `Missing required section: ${section}`,
        'validate',
        { store: Object.keys(store) }
      );
    }
  }

  // 【v5.0.3修復】マスタセクションの検証：employees は削除（employee_master.json が真実のソース）
  const requiredMasters = ['targetFlags', 'qualities', 'scales', 'departments', 'awards'];
  for (const master of requiredMasters) {
    if (!store.masters.hasOwnProperty(master)) {
      throw new UnifiedStoreError(
        `Missing master: ${master}`,
        'validate.masters',
        { masters: Object.keys(store.masters) }
      );
    }
  }

  return true;
}

/**
 * ヘルパー: 社員番号を正規化（8桁ゼロパディング）
 * @param {string|number} empId - 社員番号
 * @returns {string} 正規化された社員番号（8桁）
 */
function normalizeEmployeeId(empId) {
  const str = String(empId).trim();
  // 数値に変換して再度文字列化（先頭ゼロを除去）
  const num = parseInt(str, 10);
  if (isNaN(num)) {
    return str; // 数値でない場合は そのまま返す
  }
  // 8桁ゼロパディング
  return String(num).padStart(8, '0');
}

/**
 * 【Phase 2】社員情報を unified_store.json に直接更新
 * @param {string} mode - 'public' or 'draft'
 * @param {string} employeeId - 社員番号
 * @param {Object} updates - { isTarget, johoKaten, outOfScopeReason, ... }
 */
async function updateEmployee(mode = 'draft', employeeId, updates) {
  return mutateUnifiedStore(mode, (store) => {
    // 【修復】社員番号を正規化
    const normalizedEmpId = normalizeEmployeeId(employeeId);

    // overrides.employees[normalizedEmpId] を更新
    if (!store.overrides.employees) {
      store.overrides.employees = {};
    }

    // 【修復】新規要素の自動作成（キーが存在しない場合）
    store.overrides.employees[normalizedEmpId] = {
      ...store.overrides.employees[normalizedEmpId],
      ...updates,
      updatedAt: new Date().toISOString()
    };

    store.lastModifiedAt = new Date().toISOString();
    return store.overrides.employees[normalizedEmpId];
  });
}

/**
 * 【Phase 2】工番情報を unified_store.json に直接更新
 * @param {string} mode - 'public' or 'draft'
 * @param {string} workNo - 工番
 * @param {Array} projectStatuses - [{empId, isTarget, reason}, ...]
 */
async function updateProject(mode = 'draft', workNo, projectStatuses = []) {
  return mutateUnifiedStore(mode, (store) => {
    if (!store.overrides.projects) {
      store.overrides.projects = {};
    }

    if (!store.overrides.projects[workNo]) {
      store.overrides.projects[workNo] = {};
    }

    // 工番別の社員ごとのステータスを保存（【修復】empId も正規化、progress フィールド追加）
    // 【v7.3.9】該当社員のみをピンポイント更新、他社員のデータには干渉しない
    projectStatuses.forEach(proj => {
      const normalizedEmpId = normalizeEmployeeId(proj.empId);
      store.overrides.projects[workNo][normalizedEmpId] = {
        isTarget: proj.isTarget,
        reason: proj.reason || '',
        progress: proj.progress !== undefined ? proj.progress : null,
        // 【v7.3.9】isFromAllData: isTarget=true の場合は false（集計対象扱い）
        isFromAllData: proj.isFromAllData !== undefined ? proj.isFromAllData : true,
        updatedAt: new Date().toISOString()
      };
    });

    store.lastModifiedAt = new Date().toISOString();
    return store.overrides.projects[workNo];
  });
}

/**
 * 【Phase 2】draft から public へ unified_store.json をコピー
 * @returns {Promise<Object>} コピー後の public ストア
 */
async function copyBetweenModes() {
  const draftStore = await withStoreLock('draft', () => loadUnifiedStore('draft'));

  // public に保存
  await saveUnifiedStore('public', {
    ...draftStore,
    metadata: {
      ...draftStore.metadata,
      publishedAt: new Date().toISOString(),
      publishedFrom: 'draft'
    }
  });

  return draftStore;
}

module.exports = {
  loadUnifiedStore,
  loadUnifiedStoreSync,
  saveUnifiedStore,
  mutateUnifiedStore,
  validateUnifiedStore,
  updateEmployee,
  updateProject,
  copyBetweenModes,
  normalizeEmployeeId,
  UnifiedStoreError
};
