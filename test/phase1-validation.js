'use strict';

/**
 * Phase 1 検証スクリプト
 * loadMastersAuto() と validateMastersJson() の動作確認
 */

const path = require('path');
const { loadMastersAuto, validateMastersJson } = require('../src/data/masters');

const DATA_DIR = path.join(__dirname, '..', 'data');

console.log('\n========================================');
console.log('Phase 1 検証: JSON マスタ読み込みロジック');
console.log('========================================\n');

// Test 1: draft データセットでの JSON 優先読み込み
console.log('【Test 1】draft モードでの JSON 優先読み込み');
console.log('---------------------------------------------');
try {
  const draftMasterDir = path.join(DATA_DIR, 'draft', 'master');
  const draftCsvPath = path.join(DATA_DIR, 'draft', '基準pt.csv');

  const mastersDraft = loadMastersAuto(draftMasterDir, draftCsvPath);
  console.log(`✅ draft マスタ読み込み成功`);
  console.log(`   - 品質マスタ: ${mastersDraft.quality.length}件`);
  console.log(`   - 規模マスタ: ${mastersDraft.scale.length}件`);
  console.log(`   - 部署マスタ: ${mastersDraft.departments.size}件`);
  console.log(`   - 賞判定マスタ: ${mastersDraft.awards.length}件`);

  // バリデーション
  const validation = validateMastersJson(mastersDraft);
  if (validation.ok) {
    console.log(`✅ マスタバリデーション: OK（全て完全）`);
  } else {
    console.log(`⚠️ マスタバリデーション: 警告`);
    validation.errors.forEach(err => console.log(`   ${err}`));
  }
} catch (err) {
  console.error(`❌ draft マスタ読み込みエラー:`, err.message);
}

// Test 2: public データセットでの JSON 優先読み込み
console.log('\n【Test 2】public モードでの JSON 優先読み込み');
console.log('---------------------------------------------');
try {
  const publicMasterDir = path.join(DATA_DIR, 'public', 'master');
  const publicCsvPath = path.join(DATA_DIR, 'public', '基準pt.csv');

  const mastersPublic = loadMastersAuto(publicMasterDir, publicCsvPath);
  console.log(`✅ public マスタ読み込み成功`);
  console.log(`   - 品質マスタ: ${mastersPublic.quality.length}件`);
  console.log(`   - 規模マスタ: ${mastersPublic.scale.length}件`);
  console.log(`   - 部署マスタ: ${mastersPublic.departments.size}件`);
  console.log(`   - 賞判定マスタ: ${mastersPublic.awards.length}件`);

  // バリデーション
  const validation = validateMastersJson(mastersPublic);
  if (validation.ok) {
    console.log(`✅ マスタバリデーション: OK（全て完全）`);
  } else {
    console.log(`⚠️ マスタバリデーション: 警告`);
    validation.errors.forEach(err => console.log(`   ${err}`));
  }
} catch (err) {
  console.error(`❌ public マスタ読み込みエラー:`, err.message);
}

// Test 3: 品質マスタの詳細確認
console.log('\n【Test 3】品質マスタの詳細（先頭3件）');
console.log('---------------------------------------------');
try {
  const draftMasterDir = path.join(DATA_DIR, 'draft', 'master');
  const draftCsvPath = path.join(DATA_DIR, 'draft', '基準pt.csv');
  const masters = loadMastersAuto(draftMasterDir, draftCsvPath);

  masters.quality.slice(0, 3).forEach((q, i) => {
    console.log(`  ${i + 1}. lowerBound=${q.lowerBound}, pt=${q.pt}, label="${q.label}"`);
  });
} catch (err) {
  console.error(`❌ エラー:`, err.message);
}

// Test 4: 賞判定マスタの詳細確認
console.log('\n【Test 4】賞判定マスタの詳細');
console.log('---------------------------------------------');
try {
  const draftMasterDir = path.join(DATA_DIR, 'draft', 'master');
  const draftCsvPath = path.join(DATA_DIR, 'draft', '基準pt.csv');
  const masters = loadMastersAuto(draftMasterDir, draftCsvPath);

  masters.awards.forEach((a, i) => {
    console.log(`  ${i + 1}. maxRank=${a.maxRank}, 賞="${a.賞}", 賞キー="${a.賞キー}"`);
  });
} catch (err) {
  console.error(`❌ エラー:`, err.message);
}

console.log('\n========================================');
console.log('✅ Phase 1 検証完了');
console.log('========================================\n');
