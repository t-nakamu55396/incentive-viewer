'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { loadMasters } = require('../src/data/masters');

/**
 * CSV (基準pt.csv) から各マスタ JSON を生成するツール
 *
 * Usage:
 *   node scripts/generate-master-json.js              # public 用を生成
 *   node scripts/generate-master-json.js draft        # draft 用を生成
 *   node scripts/generate-master-json.js public draft # 両方生成
 */

function generateChecksum(data) {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(data))
    .digest('hex');
}

/**
 * 品質マスタJSONを生成
 */
function generateQualityMaster(qualityMaster) {
  return {
    version: '1.0',
    section_name: '品質（対工期進捗率）',
    items: qualityMaster.map((q, i) => ({
      id: `quality_tier_${i}`,
      label: q.label,
      lowerBound: q.lowerBound,
      point: q.pt,
      description: q.label,
    })),
  };
}

/**
 * 規模マスタJSONを生成
 */
function generateScaleMaster(scaleMaster) {
  return {
    version: '1.0',
    section_name: '規模（収益金額）',
    items: scaleMaster.map((s, i) => ({
      id: `scale_tier_${i}`,
      label: s.label,
      lowerBound: s.lowerBound,
      point: s.pt,
      description: s.label,
    })),
  };
}

/**
 * 部署マスタJSONを生成
 */
function generateDepartmentMaster(departmentMap) {
  const items = Array.from(departmentMap.entries()).map(([deptCd, deptName], i) => ({
    id: `dept_${deptCd}`,
    deptCd,
    deptName,
    displayOrder: i,
    isActive: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }));

  return {
    version: '1.0',
    section_name: '部署マスタ',
    items,
  };
}

/**
 * 賞判定マスタJSONを生成
 */
function generateAwardMaster(awardMaster) {
  return {
    version: '1.0',
    section_name: '賞判定',
    items: awardMaster.map((award, i) => ({
      id: `award_tier_${i}`,
      maxRank: award.maxRank === Infinity ? null : award.maxRank, // null は JSON で Infinity を表現
      awardName: award.賞,
      awardKey: award.賞キー,
      description: `${award.賞}（順位上限: ${award.maxRank === Infinity ? '以上' : award.maxRank}）`,
    })),
  };
}

/**
 * マスタメタデータ（index.json）を生成
 */
function generateManifest(mode = 'public') {
  return {
    version: '1.0',
    generated_at: new Date().toISOString(),
    mode,
    files: {
      quality: 'quality_point_master.json',
      scale: 'scale_point_master.json',
      department: 'department_master.json',
      award: 'award_master.json',
    },
  };
}

/**
 * 指定モード（public/draft）のマスタJSONを生成
 */
function generateMastersForMode(mode) {
  const csvPath = path.join(__dirname, `../data/${mode}/基準pt.csv`);
  const outDir = path.join(__dirname, `../data/${mode}/master`);

  // CSV が存在しない場合はスキップ
  if (!fs.existsSync(csvPath)) {
    console.warn(`⚠️  スキップ: ${csvPath} が見つかりません`);
    return false;
  }

  console.log(`\n📂 ${mode} モードのマスタを生成中...`);
  console.log(`   入力: ${csvPath}`);
  console.log(`   出力: ${outDir}`);

  // 1. CSV をパース
  let masters;
  try {
    masters = loadMasters(csvPath);
  } catch (err) {
    console.error(`❌ CSV解析エラー (${mode}):`, err.message);
    return false;
  }

  // 2. 出力ディレクトリを作成
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
    console.log(`✓ ディレクトリ作成: ${outDir}`);
  }

  // 3. 各マスタJSONを生成
  try {
    const quality = generateQualityMaster(masters.quality);
    fs.writeFileSync(
      path.join(outDir, 'quality_point_master.json'),
      JSON.stringify(quality, null, 2),
      'utf8'
    );
    console.log(`✓ quality_point_master.json (${quality.items.length} 件)`);

    const scale = generateScaleMaster(masters.scale);
    fs.writeFileSync(
      path.join(outDir, 'scale_point_master.json'),
      JSON.stringify(scale, null, 2),
      'utf8'
    );
    console.log(`✓ scale_point_master.json (${scale.items.length} 件)`);

    const department = generateDepartmentMaster(masters.departments);
    fs.writeFileSync(
      path.join(outDir, 'department_master.json'),
      JSON.stringify(department, null, 2),
      'utf8'
    );
    console.log(`✓ department_master.json (${department.items.length} 件)`);

    const award = generateAwardMaster(masters.awards);
    fs.writeFileSync(
      path.join(outDir, 'award_master.json'),
      JSON.stringify(award, null, 2),
      'utf8'
    );
    console.log(`✓ award_master.json (${award.items.length} 件)`);

    // 4. マニフェスト（index.json）を生成
    const manifest = generateManifest(mode);
    fs.writeFileSync(
      path.join(outDir, 'index.json'),
      JSON.stringify(manifest, null, 2),
      'utf8'
    );
    console.log(`✓ index.json (マニフェスト)`);

    return true;
  } catch (err) {
    console.error(`❌ JSON生成エラー (${mode}):`, err.message);
    return false;
  }
}

/**
 * メイン処理
 */
async function main() {
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('  マスタJSON生成ツール');
  console.log('  基準pt.csv → JSON マスタファイル');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

  const args = process.argv.slice(2);
  const modes = args.length === 0 ? ['public'] : args.filter(arg => ['public', 'draft'].includes(arg));

  if (modes.length === 0) {
    console.log('\n📖 使用方法:');
    console.log('  node scripts/generate-master-json.js              # public用を生成');
    console.log('  node scripts/generate-master-json.js draft        # draft用を生成');
    console.log('  node scripts/generate-master-json.js public draft # 両方生成\n');
    process.exit(0);
  }

  let allSuccess = true;
  for (const mode of modes) {
    const success = generateMastersForMode(mode);
    allSuccess = allSuccess && success;
  }

  console.log('\n' + '━'.repeat(60));
  if (allSuccess) {
    console.log('✅ マスタJSON生成完了！');
    console.log('\n📋 次のステップ:');
    console.log('  1. 動作確認: node test/validate-masters.js');
    console.log('  2. サーバー再起動: npm start');
    console.log('  3. 管理画面でマスタ変更機能を確認\n');
  } else {
    console.log('❌ マスタJSON生成に失敗しました。上記のエラーを確認してください。\n');
    process.exit(1);
  }
}

main().catch(err => {
  console.error('🔥 予期しないエラー:', err);
  process.exit(1);
});
