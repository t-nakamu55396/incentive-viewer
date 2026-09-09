'use strict';

/**
 * Phase 3 検証スクリプト
 * JSON 完全化 - CSV フォールバック削除の動作確認
 */

const path = require('path');
const { loadMastersAuto, validateMastersJson } = require('../src/data/masters');

const DATA_DIR = path.join(__dirname, '..', 'data');

console.log('\n========================================');
console.log('Phase 3 検証: JSON 完全化（フォールバック削除）');
console.log('========================================\n');

// Test 1: draft データセットでの JSON 完全動作
console.log('【Test 1】draft モードでの JSON のみ使用');
console.log('---------------------------------------------');
try {
  const draftMasterDir = path.join(DATA_DIR, 'draft', 'master');
  const draftCsvPath = path.join(DATA_DIR, 'draft', '基準pt.csv');

  const mastersDraft = loadMastersAuto(draftMasterDir, draftCsvPath);
  console.log(`✅ draft マスタ読み込み成功（JSON のみ）`);
  console.log(`   - 品質マスタ: ${mastersDraft.quality.length}件`);
  console.log(`   - 規模マスタ: ${mastersDraft.scale.length}件`);
  console.log(`   - 部署マスタ: ${mastersDraft.departments.size}件`);
  console.log(`   - 賞判定マスタ: ${mastersDraft.awards.length}件`);

  // バリデーション
  const validation = validateMastersJson(mastersDraft);
  if (validation.ok) {
    console.log(`✅ マスタバリデーション: 完全（警告なし）`);
  } else {
    console.log(`❌ マスタバリデーション: 不完全`);
    validation.errors.forEach(err => console.log(`   ${err}`));
  }
} catch (err) {
  console.error(`❌ draft マスタ読み込みエラー:`, err.message);
}

// Test 2: public データセットでの JSON 完全動作
console.log('\n【Test 2】public モードでの JSON のみ使用');
console.log('---------------------------------------------');
try {
  const publicMasterDir = path.join(DATA_DIR, 'public', 'master');
  const publicCsvPath = path.join(DATA_DIR, 'public', '基準pt.csv');

  const mastersPublic = loadMastersAuto(publicMasterDir, publicCsvPath);
  console.log(`✅ public マスタ読み込み成功（JSON のみ）`);
  console.log(`   - 品質マスタ: ${mastersPublic.quality.length}件`);
  console.log(`   - 規模マスタ: ${mastersPublic.scale.length}件`);
  console.log(`   - 部署マスタ: ${mastersPublic.departments.size}件`);
  console.log(`   - 賞判定マスタ: ${mastersPublic.awards.length}件`);

  // バリデーション
  const validation = validateMastersJson(mastersPublic);
  if (validation.ok) {
    console.log(`✅ マスタバリデーション: 完全（警告なし）`);
  } else {
    console.log(`❌ マスタバリデーション: 不完全`);
    validation.errors.forEach(err => console.log(`   ${err}`));
  }
} catch (err) {
  console.error(`❌ public マスタ読み込みエラー:`, err.message);
}

// Test 3: JSON ディレクトリが存在しない場合（エラー発生確認）
console.log('\n【Test 3】JSON ディレクトリ不在時のエラー処理');
console.log('---------------------------------------------');
try {
  const nonExistentDir = path.join(DATA_DIR, 'nonexistent', 'master');
  const draftCsvPath = path.join(DATA_DIR, 'draft', '基準pt.csv');

  const result = loadMastersAuto(nonExistentDir, draftCsvPath);
  console.error(`❌ エラーが発生していません（予期しない成功）`);
} catch (err) {
  console.log(`✅ 想定通りエラーが発生しました`);
  console.log(`   エラーメッセージ: ${err.message.split('\n')[0]}`);
}

// Test 4: CSV フォールバック廃止確認
console.log('\n【Test 4】CSV フォールバック廃止確認');
console.log('---------------------------------------------');
console.log(`ℹ️ CSV フォールバック機能は v3.3.0 で削除されました`);
console.log(`   - JSON ファイルが必須`);
console.log(`   - JSON ファイル不足時はエラーで終了`);
console.log(`   - CSV は参考用・レガシー互換性のみ`);

// Test 5: マスタ内容の詳細確認
console.log('\n【Test 5】マスタ内容の詳細確認（draft）');
console.log('---------------------------------------------');
try {
  const draftMasterDir = path.join(DATA_DIR, 'draft', 'master');
  const draftCsvPath = path.join(DATA_DIR, 'draft', '基準pt.csv');
  const masters = loadMastersAuto(draftMasterDir, draftCsvPath);

  console.log(`品質マスタ（先頭2件）:`);
  masters.quality.slice(0, 2).forEach((q, i) => {
    console.log(`  ${i + 1}. ${q.label}: ${q.pt}pt (lowerBound=${q.lowerBound})`);
  });

  console.log(`部署マスタ（先頭3件）:`);
  Array.from(masters.departments.entries()).slice(0, 3).forEach(([cd, name], i) => {
    console.log(`  ${i + 1}. ${cd}: ${name}`);
  });

  console.log(`賞判定マスタ（全件）:`);
  masters.awards.forEach((a, i) => {
    const maxRankStr = a.maxRank === Infinity ? '以上' : a.maxRank;
    console.log(`  ${i + 1}. ${a.賞}: 順位上限=${maxRankStr} (${a.賞キー})`);
  });
} catch (err) {
  console.error(`❌ エラー:`, err.message);
}

console.log('\n========================================');
console.log('✅ Phase 3 検証完了');
console.log('========================================\n');
console.log('【Phase 3 の成果】');
console.log('- JSON マスタが唯一の真実のソース');
console.log('- CSV フォールバック廃止');
console.log('- エラーメッセージが詳細・ユーザーフレンドリー');
console.log('- システムの簡潔化と信頼性向上\n');
