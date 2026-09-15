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

/**
 * 統合ストア全体を保存（atomic write）
 * @param {string} mode - 'public' or 'draft'
 * @param {Object} store - unifiedStore オブジェクト
 */
async function saveUnifiedStore(mode = 'draft', store) {
  const dirPath = path.join(__dirname, `../../data/${mode}`);
  const filePath = path.join(dirPath, 'unified_store.json');
  const tmpPath = `${filePath}.tmp`;

  try {
    // Step 1: 一時ファイルに書き込み
    const content = JSON.stringify(store, null, 2);
    await fs.writeFile(tmpPath, content, 'utf-8');

    // Step 2: 検証
    const verify = JSON.parse(await fs.readFile(tmpPath, 'utf-8'));
    validateUnifiedStore(verify);

    // Step 3: atomic rename
    await fs.rename(tmpPath, filePath);

    console.log(`[unifiedStore] saved to ${filePath}`);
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
 * セクション別アクセス（遅延ロード対応）
 * @param {string} mode - 'public' or 'draft'
 * @param {string} section - 'masters' | 'rankings' | 'overrides' | 'metadata'
 * @returns {Promise<Object>} 指定セクション
 */
async function loadSection(mode = 'draft', section) {
  const validSections = ['masters', 'rankings', 'overrides', 'metadata'];

  if (!validSections.includes(section)) {
    throw new UnifiedStoreError(
      `Invalid section: ${section}`,
      'loadSection',
      { validSections }
    );
  }

  const store = await loadUnifiedStore(mode);
  return store[section] || {};
}

/**
 * 部分更新（指定セクションのみ更新）
 * @param {string} mode - 'public' or 'draft'
 * @param {string} section - セクション名
 * @param {Object} updates - マージするオブジェクト
 * @param {Object} options - { deep: true でディープマージ }
 * @returns {Promise<Object>} 更新後のセクション
 */
async function updateSection(mode = 'draft', section, updates, options = {}) {
  const store = await loadUnifiedStore(mode);

  if (!store.hasOwnProperty(section)) {
    throw new UnifiedStoreError(
      `Section not found: ${section}`,
      'updateSection',
      { section }
    );
  }

  // マージ処理
  if (options.deep) {
    store[section] = deepMerge(store[section], updates);
  } else {
    store[section] = { ...store[section], ...updates };
  }

  // タイムスタンプ更新
  store.lastModifiedAt = new Date().toISOString();

  // 保存
  await saveUnifiedStore(mode, store);

  return store[section];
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
 * ヘルパー: ディープマージ
 * @private
 */
function deepMerge(target, source) {
  const result = { ...target };

  for (const key in source) {
    if (source[key] && typeof source[key] === 'object' && !Array.isArray(source[key])) {
      result[key] = deepMerge(result[key] || {}, source[key]);
    } else {
      result[key] = source[key];
    }
  }

  return result;
}

/**
 * buildRanking() の入力に統合ストアからデータを供給する
 * レガシーインターフェースの互換性を保ちつつ、内部で unifiedStore を参照
 *
 * @param {Object} unifiedStore - 統合ストア
 * @returns {Object} buildRanking() 呼び出しに必要なパラメータセット
 */
function extractBuildRankingParams(unifiedStore) {
  const { masters, overrides } = unifiedStore;

  return {
    employeeMaster: {
      employees: masters.employees || {}
    },
    projectOverrides: new Map(
      Object.entries(overrides.projects || {}).map(([empId, projects]) => [
        empId,
        { projects }
      ])
    ),
    targetFlags: masters.targetFlags || {},
    qualities: masters.qualities || [],
    scales: masters.scales || [],
    departments: masters.departments || [],
    awards: masters.awards || []
  };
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
  const store = await loadUnifiedStore(mode);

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
  await saveUnifiedStore(mode, store);

  console.log(`[normalizeEmployeeId] ${employeeId} → ${normalizedEmpId} に正規化しました`);

  return store.overrides.employees[normalizedEmpId];
}

/**
 * 【Phase 2】工番情報を unified_store.json に直接更新
 * @param {string} mode - 'public' or 'draft'
 * @param {string} workNo - 工番
 * @param {Array} projectStatuses - [{empId, isTarget, reason}, ...]
 */
async function updateProject(mode = 'draft', workNo, projectStatuses = []) {
  const store = await loadUnifiedStore(mode);

  if (!store.overrides.projects) {
    store.overrides.projects = {};
  }

  if (!store.overrides.projects[workNo]) {
    store.overrides.projects[workNo] = {};
  }

  // 工番別の社員ごとのステータスを保存（【修復】empId も正規化、progress フィールド追加）
  projectStatuses.forEach(proj => {
    const normalizedEmpId = normalizeEmployeeId(proj.empId);
    store.overrides.projects[workNo][normalizedEmpId] = {
      isTarget: proj.isTarget,
      reason: proj.reason || '',
      progress: proj.progress !== undefined ? proj.progress : null,
      updatedAt: new Date().toISOString()
    };
  });

  store.lastModifiedAt = new Date().toISOString();
  await saveUnifiedStore(mode, store);

  return store.overrides.projects[workNo];
}

/**
 * 【Phase 2】CSV データを unified_store.json へマージ
 * @param {string} mode - 'public' or 'draft'
 * @param {string} csvType - 'extract' | 'extract-all' | 'shuukei'
 * @param {Array} records - CSV から読み込んだレコード配列
 */
async function mergeCSVData(mode = 'draft', csvType, records = []) {
  const store = await loadUnifiedStore(mode);

  if (!records || records.length === 0) {
    console.warn('[unifiedStore] No records to merge for', csvType);
    return store;
  }

  // マスタセクションにメタデータを記録
  if (!store.metadata.csvInputs) {
    store.metadata.csvInputs = {};
  }
  store.metadata.csvInputs[csvType] = new Date().toISOString();

  store.lastModifiedAt = new Date().toISOString();
  await saveUnifiedStore(mode, store);

  return store;
}

/**
 * 【Phase 2】draft から public へ unified_store.json をコピー
 * @returns {Promise<Object>} コピー後の public ストア
 */
async function copyBetweenModes() {
  const draftStore = await loadUnifiedStore('draft');

  // public に保存
  await saveUnifiedStore('public', {
    ...draftStore,
    metadata: {
      ...draftStore.metadata,
      publishedAt: new Date().toISOString(),
      publishedFrom: 'draft'
    }
  });

  console.log('[unifiedStore] draft copied to public');
  return draftStore;
}

/**
 * 【Phase 2】既存ファイルから unified_store.json へ自動マイグレーション
 * @param {string} mode - 'public' or 'draft'
 */
async function autoMigrateIfNeeded(mode = 'draft') {
  const filePath = path.join(__dirname, `../../data/${mode}/unified_store.json`);

  // unified_store.json が既に存在する場合はスキップ
  try {
    await fs.access(filePath);
    console.log(`[unifiedStore] ${filePath} already exists, skipping migration`);
    return;
  } catch {
    // ファイルが存在しない → マイグレーション必要
  }

  console.log(`[unifiedStore] Auto-migrating existing files to ${filePath}...`);

  // initializeUnifiedStore スクリプトをインポート
  const { initializeUnifiedStore } = require('../../scripts/v5-migration/initializeUnifiedStore');

  try {
    await initializeUnifiedStore(mode);
    console.log(`[unifiedStore] Migration completed for ${mode}`);
  } catch (err) {
    console.warn(`[unifiedStore] Migration failed: ${err.message}`);
    // マイグレーション失敗でもシステムは継続
  }
}

module.exports = {
  loadUnifiedStore,
  loadUnifiedStoreSync,
  saveUnifiedStore,
  loadSection,
  updateSection,
  validateUnifiedStore,
  extractBuildRankingParams,
  updateEmployee,
  updateProject,
  mergeCSVData,
  copyBetweenModes,
  autoMigrateIfNeeded,
  normalizeEmployeeId,
  UnifiedStoreError
};
