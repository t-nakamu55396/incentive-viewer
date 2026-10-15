#!/usr/bin/env node

/**
 * scripts/v5-migration/initializeUnifiedStore.js
 *
 * 既存ファイル群から unified_store.json を初期化
 * 用途: Phase 1 開始時に draft/public/unified_store.json を生成
 *
 * 実行:
 *   node scripts/v5-migration/initializeUnifiedStore.js [mode]
 *   例: node scripts/v5-migration/initializeUnifiedStore.js draft
 *
 * 【手動実行専用】v5.0.0 の初期移行用。通常運用の本番処理からは呼び出されません
 *   （unifiedStoreLoader.autoMigrateIfNeeded() は定義のみで未使用）。
 *   unified_store.json が無い場合に rankingService.js が手動実行を案内します。
 */

'use strict';

const fs = require('fs').promises;
const path = require('path');

// ローダー群をインポート
const { loadEmployeeMaster } = require('../../src/data/employeeMasterBuilder');
const { loadMastersAuto } = require('../../src/data/masters');
const { loadDeficiencyReasons, loadValidEmployeeIds, loadAiEvaluations } = require('../../src/data/shuukei');
const { loadAllExtract } = require('../../src/data/extractAll');
const { saveUnifiedStore } = require('../../src/data/unifiedStoreLoader');

async function initializeUnifiedStore(mode = 'draft') {
  console.log(`[init] Initializing unified_store.json for ${mode} mode...`);

  const dataPath = (filename) => path.join(__dirname, `../../data/${mode}/${filename}`);

  try {
    // Step 1: マスタデータ読み込み
    console.log('[init] Loading masters...');
    let employeeMaster = null;
    try {
      employeeMaster = await loadEmployeeMaster(mode);
    } catch (err) {
      console.warn('[init] ⚠ employee_master.json not found, continuing...');
      employeeMaster = { employees: {} };
    }

    let masters = null;
    try {
      masters = await loadMastersAuto(mode);
    } catch (err) {
      console.warn('[init] ⚠ JSON マスタ読み込みエラー:', err.message);
      masters = { quality: { items: [] }, scale: { items: [] }, department: { items: [] }, award: { items: [] } };
    }

    // Step 2: 不備理由・有効社員・AI評価を読み込み
    console.log('[init] Loading shuukei data...');
    let deficiencyReasons = new Map();
    let validEmployeeIds = new Set();
    let aiEvaluations = new Map();

    try {
      deficiencyReasons = await loadDeficiencyReasons(dataPath('集計.csv'));
    } catch (err) {
      console.warn('[init] ⚠ 不備理由読み込みエラー:', err.message);
    }

    try {
      validEmployeeIds = await loadValidEmployeeIds(dataPath('集計.csv'));
    } catch (err) {
      console.warn('[init] ⚠ 有効社員読み込みエラー:', err.message);
    }

    try {
      aiEvaluations = await loadAiEvaluations(dataPath('集計.csv'));
    } catch (err) {
      console.warn('[init] ⚠ AI評価読み込みエラー:', err.message);
    }

    // Step 3: 全工番（ALL.csv）を読み込み
    console.log('[init] Loading allWorks...');
    let allWorks = new Map();
    try {
      allWorks = await loadAllExtract(dataPath('抽出データ(ALL).csv'));
    } catch (err) {
      console.warn('[init] ⚠ 抽出データ(ALL).csv 読み込みエラー:', err.message);
    }

    // Step 4: user_overrides.json を読み込み
    console.log('[init] Loading user_overrides...');
    let userOverrides = { employees: {}, projects: {} };
    try {
      const overridesPath = path.join(__dirname, `../../data/${mode}/master/user_overrides.json`);
      const content = await fs.readFile(overridesPath, 'utf-8');
      const parsed = JSON.parse(content);

      // user_overrides.json の構造を正規化
      userOverrides.employees = parsed.employees || {};
      userOverrides.projects = {};

      // トップレベルのキー（社員ID）をプロジェクト別にマップ
      for (const [key, value] of Object.entries(parsed)) {
        if (key === 'employees' || key === 'works') continue;
        if (value && typeof value === 'object' && value.projects) {
          userOverrides.projects[key] = value.projects;
        }
      }
    } catch (err) {
      if (err.code !== 'ENOENT') {
        console.warn('[init] ⚠ user_overrides.json 読み込みエラー:', err.message);
      }
    }

    // Step 5: 対象フラグを構築（employee_master から）
    console.log('[init] Building target flags...');
    const targetFlags = {};
    if (employeeMaster && employeeMaster.employees) {
      for (const [empNo, emp] of Object.entries(employeeMaster.employees)) {
        if (emp.target_type === '対象外') {
          targetFlags[empNo] = {
            empNo,
            isTarget: false,
            reason: emp.out_of_scope_reason || '',
            johoKaten: emp.jocho_katen || 0,
            updatedAt: new Date().toISOString()
          };
        }
      }
    }

    // Step 6: 統合ストア構築
    console.log('[init] Building unified_store...');
    const unifiedStore = {
      version: '1.0',
      generatedAt: new Date().toISOString(),
      lastModifiedAt: new Date().toISOString(),

      masters: {
        employees: employeeMaster?.employees || {},
        targetFlags: targetFlags,
        qualities: masters.quality?.items || [],
        scales: masters.scale?.items || [],
        departments: masters.department?.items || [],
        awards: masters.award?.items || []
      },

      rankings: {
        byEmpNo: {}
        // ← buildRanking() の実行後に填入
      },

      overrides: userOverrides,

      metadata: {
        source: 'initializeUnifiedStore()',
        mode: mode,
        csvInputs: {
          extractData: new Date().toISOString(),
          extractAll: new Date().toISOString()
        },
        statistics: {
          totalEmployees: Object.keys(employeeMaster?.employees || {}).length,
          targetEmployees: Object.keys(employeeMaster?.employees || {}).filter(
            empNo => !targetFlags[empNo]
          ).length,
          totalWorks: allWorks.size,
          targetWorks: 0,
          outOfScopeWorks: 0,
          processTimeMs: 0
        }
      }
    };

    // Step 7: 保存
    await saveUnifiedStore(mode, unifiedStore);

    console.log(`[init] ✓ unified_store.json created successfully`);
    console.log(`[init]   - Employees: ${unifiedStore.metadata.statistics.totalEmployees}`);
    console.log(`[init]   - Target Employees: ${unifiedStore.metadata.statistics.targetEmployees}`);
    console.log(`[init]   - Masters: Q=${unifiedStore.masters.qualities.length}, S=${unifiedStore.masters.scales.length}, D=${unifiedStore.masters.departments.length}, A=${unifiedStore.masters.awards.length}`);

    return unifiedStore;
  } catch (err) {
    console.error(`[ERROR] ${err.message}`);
    console.error(err.stack);
    process.exit(1);
  }
}

// CLI実行
if (require.main === module) {
  const mode = process.argv[2] || 'draft';
  initializeUnifiedStore(mode);
}

module.exports = { initializeUnifiedStore };
