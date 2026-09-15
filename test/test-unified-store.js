#!/usr/bin/env node

/**
 * test/test-unified-store.js
 *
 * Phase 1 統合データストア自動テストスイート
 *
 * 実行: npm test
 *
 * テスト内容:
 * 1. unifiedStoreLoader の基本動作
 * 2. createTargetJudge の判定ロジック
 * 3. buildRanking の下位互換性
 * 4. unified_store.json のスキーマ検証
 */

'use strict';

const path = require('path');
const fs = require('fs').promises;

// カラー出力用
const colors = {
  reset: '\x1b[0m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
  bold: '\x1b[1m'
};

// テスト結果を格納
let testResults = {
  passed: 0,
  failed: 0,
  skipped: 0,
  errors: []
};

/**
 * テスト関数実行ラッパー
 */
async function test(name, fn) {
  try {
    process.stdout.write(`  ⏳ ${name}... `);
    await fn();
    process.stdout.write(`${colors.green}✓${colors.reset}\n`);
    testResults.passed++;
  } catch (err) {
    process.stdout.write(`${colors.red}✗${colors.reset}\n`);
    console.log(`     ${colors.red}${err.message}${colors.reset}`);
    testResults.failed++;
    testResults.errors.push({ name, error: err.message });
  }
}

/**
 * アサーション関数群
 */
const assert = {
  ok: (value, message) => {
    if (!value) throw new Error(message || 'Assertion failed');
  },
  strictEqual: (actual, expected, message) => {
    if (actual !== expected) {
      throw new Error(message || `Expected ${expected}, got ${actual}`);
    }
  },
  deepEqual: (actual, expected, message) => {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new Error(message || `Objects are not deeply equal`);
    }
  },
  throws: (fn, message) => {
    try {
      fn();
      throw new Error(message || 'Expected function to throw');
    } catch (err) {
      // 正常系
    }
  }
};

/**
 * テストスイート実行
 */
async function runTests() {
  console.log(`\n${colors.cyan}${colors.bold}=== Phase 1 統合データストア テストスイート ===${colors.reset}\n`);

  // ===== Group 1: unifiedStoreLoader =====
  console.log(`${colors.bold}1. unifiedStoreLoader${colors.reset}`);

  await test('モジュール読み込み', async () => {
    const loader = require('../src/data/unifiedStoreLoader');
    assert.ok(typeof loader.loadUnifiedStore === 'function', 'loadUnifiedStore が関数');
    assert.ok(typeof loader.validateUnifiedStore === 'function', 'validateUnifiedStore が関数');
    assert.ok(typeof loader.UnifiedStoreError === 'function', 'UnifiedStoreError が関数');
  });

  await test('unified_store.json を draft から読み込み', async () => {
    try {
      const { loadUnifiedStore } = require('../src/data/unifiedStoreLoader');
      const store = await loadUnifiedStore('draft');
      assert.ok(store, 'ストアが存在');
      assert.ok(store.version, 'version が存在');
      assert.ok(store.masters, 'masters が存在');
    } catch (err) {
      if (err.message.includes('ENOENT')) {
        throw new Error('unified_store.json が見つかりません。initializeUnifiedStore.js を実行してください。');
      }
      throw err;
    }
  });

  await test('ストアスキーマを検証', async () => {
    try {
      const { loadUnifiedStore, validateUnifiedStore } = require('../src/data/unifiedStoreLoader');
      const store = await loadUnifiedStore('draft');

      // 必須セクション確認
      assert.ok(store.version, 'version フィールド');
      assert.ok(store.masters, 'masters セクション');
      assert.ok(store.rankings, 'rankings セクション');
      assert.ok(store.overrides, 'overrides セクション');
      assert.ok(store.metadata, 'metadata セクション');

      // masters 内の必須マスタ
      assert.ok(store.masters.employees !== undefined, 'employees マスタ');
      assert.ok(store.masters.targetFlags !== undefined, 'targetFlags マスタ');
      assert.ok(Array.isArray(store.masters.qualities), 'qualities が配列');
      assert.ok(Array.isArray(store.masters.scales), 'scales が配列');
      assert.ok(Array.isArray(store.masters.departments), 'departments が配列');
      assert.ok(Array.isArray(store.masters.awards), 'awards が配列');

      // 検証関数実行
      validateUnifiedStore(store);
    } catch (err) {
      if (err.message.includes('ENOENT')) {
        throw new Error('unified_store.json が見つかりません。');
      }
      throw err;
    }
  });

  await test('セクション読み込み', async () => {
    try {
      const { loadSection } = require('../src/data/unifiedStoreLoader');
      const masters = await loadSection('draft', 'masters');
      assert.ok(masters.employees !== undefined, 'masters.employees が取得可能');
    } catch (err) {
      if (err.message.includes('ENOENT')) {
        throw new Error('unified_store.json が見つかりません。');
      }
      throw err;
    }
  });

  // ===== Group 2: createTargetJudge =====
  console.log(`\n${colors.bold}2. createTargetJudge（判定ロジック）${colors.reset}`);

  await test('createTargetJudge 関数をインポート', async () => {
    const { createTargetJudge } = require('../src/scoring/aggregate');
    assert.ok(typeof createTargetJudge === 'function', 'createTargetJudge が関数');
  });

  await test('judge インスタンスを生成', async () => {
    try {
      const { createTargetJudge } = require('../src/scoring/aggregate');
      const { loadUnifiedStore } = require('../src/data/unifiedStoreLoader');

      const store = await loadUnifiedStore('draft');
      const judge = createTargetJudge(store);

      assert.ok(judge, 'judge オブジェクト生成');
      assert.ok(typeof judge.isEmployeeTarget === 'function', 'isEmployeeTarget メソッド');
      assert.ok(typeof judge.isWorkTarget === 'function', 'isWorkTarget メソッド');
      assert.ok(typeof judge.getManagerBonus === 'function', 'getManagerBonus メソッド');
    } catch (err) {
      if (err.message.includes('ENOENT')) {
        throw new Error('unified_store.json が見つかりません。');
      }
      throw err;
    }
  });

  await test('社員対象判定: デフォルト（対象）', async () => {
    try {
      const { createTargetJudge } = require('../src/scoring/aggregate');
      const { loadUnifiedStore } = require('../src/data/unifiedStoreLoader');

      const store = await loadUnifiedStore('draft');
      const judge = createTargetJudge(store);

      // 未登録社員 → デフォルト対象
      const result = judge.isEmployeeTarget('99999999');
      assert.strictEqual(result, true, '未登録社員はデフォルト対象');
    } catch (err) {
      if (err.message.includes('ENOENT')) {
        throw new Error('unified_store.json が見つかりません。');
      }
      throw err;
    }
  });

  await test('工番対象判定: CSV基本値を参照', async () => {
    try {
      const { createTargetJudge } = require('../src/scoring/aggregate');
      const { loadUnifiedStore } = require('../src/data/unifiedStoreLoader');

      const store = await loadUnifiedStore('draft');
      const judge = createTargetJudge(store);

      // CSV対象FLG=1 → 対象
      const result1 = judge.isWorkTarget('00000000', '999999-99', '1');
      assert.strictEqual(result1, true, 'CSV対象FLG=1 の工番は対象');

      // CSV対象FLG=0 → 対象外
      const result2 = judge.isWorkTarget('00000000', '999999-99', '0');
      assert.strictEqual(result2, false, 'CSV対象FLG=0 の工番は対象外');
    } catch (err) {
      if (err.message.includes('ENOENT')) {
        throw new Error('unified_store.json が見つかりません。');
      }
      throw err;
    }
  });

  await test('上長加点: デフォルト 0', async () => {
    try {
      const { createTargetJudge } = require('../src/scoring/aggregate');
      const { loadUnifiedStore } = require('../src/data/unifiedStoreLoader');

      const store = await loadUnifiedStore('draft');
      const judge = createTargetJudge(store);

      const bonus = judge.getManagerBonus('99999999');
      assert.strictEqual(bonus, 0, '未登録社員の上長加点は 0');
    } catch (err) {
      if (err.message.includes('ENOENT')) {
        throw new Error('unified_store.json が見つかりません。');
      }
      throw err;
    }
  });

  // ===== Group 3: buildRanking 互換性 =====
  console.log(`\n${colors.bold}3. buildRanking 下位互換性${colors.reset}`);

  await test('buildRanking を既存シグネチャで呼び出し', async () => {
    const { buildRanking } = require('../src/scoring/aggregate');

    const testRecords = [
      {
        '社員番号': '00052852',
        '社員名': 'テスト太郎',
        '部署コード': 'GB20',
        'スキルポジション': 'アソシエイト',
        '工番': '428734-00',
        '工番名': '案件A',
        '対象FLG': '1',
        '対工期（入力）': '100',
        '生産性(%)': '105',
        '算出対象時間': '160',
        '総労働時間': '160',
        '収益対応時間': '100',
        '収益金額': '5000000'
      }
    ];

    const testMasters = {
      quality: [
        { lowerBound: 120, pt: 100, label: '120%以上' },
        { lowerBound: 100, pt: 95, label: '100-120%' },
        { lowerBound: 0, pt: 0, label: '0-100%' }
      ],
      scale: [
        { lowerBound: 10000000, pt: 70, label: '1000万以上' },
        { lowerBound: 0, pt: 0, label: '1000万未満' }
      ],
      departments: new Map([['GB20', 'デジ開・プロ・プロ']])
    };

    // 既存シグネチャで呼び出し（11パラメータ）
    // 正しいパラメータ型:
    // 1. records (Array), 2. masters (Object), 3. excludedIds (Set), 4. allWorks (Map),
    // 5. aiRatings (Map), 6. validEmployeeIds (Set), 7. outOfScopeReasons (Map),
    // 8. employeeMaster (Object), 9. projectOverrides (Object), 10. allWorksWithHours (Object),
    // 11. employeeOverrides (Object)
    const ranking = buildRanking(
      testRecords,
      testMasters,
      new Set(),        // excludedIds
      new Map(),        // allWorks
      new Map(),        // aiRatings
      new Set(),        // validEmployeeIds
      new Map(),        // outOfScopeReasons
      null,             // employeeMaster
      null,             // projectOverrides
      null,             // allWorksWithHours
      {}                // employeeOverrides
    );

    assert.ok(Array.isArray(ranking), 'ランキング配列が返却');
    assert.strictEqual(ranking.length, 1, 'ランキング件数が 1');
    assert.strictEqual(ranking[0].社員名, 'テスト太郎', '社員名が一致');
    assert.strictEqual(ranking[0].品質, 95, '品質 Pt が計算');
    assert.strictEqual(ranking[0].生産性, 105, '生産性が計算');
  });

  await test('createTargetJudge が exports されている', () => {
    const { createTargetJudge } = require('../src/scoring/aggregate');
    assert.ok(typeof createTargetJudge === 'function', 'createTargetJudge がexport');
  });

  // ===== Group 4: ファイルシステム =====
  console.log(`\n${colors.bold}4. ファイルシステム検証${colors.reset}`);

  await test('data/draft/unified_store.json が存在', async () => {
    const filePath = path.join(__dirname, '../data/draft/unified_store.json');
    try {
      await fs.access(filePath);
    } catch (err) {
      throw new Error(`ファイルが見つかりません: ${filePath}`);
    }
  });

  await test('data/public/unified_store.json が存在', async () => {
    const filePath = path.join(__dirname, '../data/public/unified_store.json');
    try {
      await fs.access(filePath);
    } catch (err) {
      throw new Error(`ファイルが見つかりません: ${filePath}`);
    }
  });

  await test('scripts/v5-migration/initializeUnifiedStore.js が存在', async () => {
    const filePath = path.join(__dirname, '../scripts/v5-migration/initializeUnifiedStore.js');
    try {
      await fs.access(filePath);
    } catch (err) {
      throw new Error(`ファイルが見つかりません: ${filePath}`);
    }
  });

  // ===== テスト結果サマリー =====
  console.log(`\n${colors.cyan}${colors.bold}=== テスト結果 ===${colors.reset}\n`);
  console.log(`${colors.green}✓ 成功: ${testResults.passed}${colors.reset}`);
  if (testResults.failed > 0) {
    console.log(`${colors.red}✗ 失敗: ${testResults.failed}${colors.reset}`);
  }
  if (testResults.skipped > 0) {
    console.log(`${colors.yellow}⊘ スキップ: ${testResults.skipped}${colors.reset}`);
  }

  if (testResults.failed > 0) {
    console.log(`\n${colors.red}${colors.bold}失敗したテスト:${colors.reset}`);
    testResults.errors.forEach(error => {
      console.log(`  • ${error.name}`);
      console.log(`    ${error.error}`);
    });
    process.exit(1);
  } else {
    console.log(`\n${colors.green}${colors.bold}✅ すべてのテストが成功しました！${colors.reset}\n`);
    process.exit(0);
  }
}

// テスト実行
runTests().catch(err => {
  console.error(`${colors.red}テスト実行エラー:${colors.reset}`, err.message);
  process.exit(1);
});
