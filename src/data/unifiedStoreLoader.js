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
 * 統合ストア全体を読み込む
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

  // マスタセクションの検証
  const requiredMasters = ['employees', 'targetFlags', 'qualities', 'scales', 'departments', 'awards'];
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

module.exports = {
  loadUnifiedStore,
  saveUnifiedStore,
  loadSection,
  updateSection,
  validateUnifiedStore,
  extractBuildRankingParams,
  UnifiedStoreError
};
