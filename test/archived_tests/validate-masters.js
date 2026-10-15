'use strict';

const fs = require('fs');
const path = require('path');
const { loadMasters } = require('../src/data/masters');
const { validateAllMasters } = require('../src/data/masterValidation');

/**
 * CSV版マスタとJSON版マスタの等価性を検証するテストスクリプト
 *
 * Usage:
 *   node test/validate-masters.js              # public用を検証
 *   node test/validate-masters.js draft        # draft用を検証
 *   node test/validate-masters.js public draft # 両方検証
 */

/**
 * JSON版マスタを読み込む
 */
function loadMastersFromJson(masterDir) {
  const quality = JSON.parse(fs.readFileSync(path.join(masterDir, 'quality_point_master.json'), 'utf8'));
  const scale = JSON.parse(fs.readFileSync(path.join(masterDir, 'scale_point_master.json'), 'utf8'));
  const department = JSON.parse(fs.readFileSync(path.join(masterDir, 'department_master.json'), 'utf8'));
  const award = JSON.parse(fs.readFileSync(path.join(masterDir, 'award_master.json'), 'utf8'));

  // CSV版の形式に正規化（互換性のため）
  const qualityList = quality.items.map(q => ({
    lowerBound: q.lowerBound !== null ? q.lowerBound : -Infinity,
    pt: q.point,
    label: q.label,
  }));

  const scaleList = scale.items.map(s => ({
    lowerBound: s.lowerBound !== null ? s.lowerBound : -Infinity,
    pt: s.point,
    label: s.label,
  }));

  const departmentMap = new Map(
    department.items.map(d => [d.deptCd, d.deptName])
  );

  const awardList = award.items.map(a => ({
    maxRank: a.maxRank === null ? Infinity : a.maxRank, // null は Infinity を表現
    賞: a.awardName,
    賞キー: a.awardKey,
  }));

  return {
    quality: qualityList,
    scale: scaleList,
    departments: departmentMap,
    awards: awardList,
  };
}

/**
 * 2つのマスタが等価であることを検証
 */
function compareMasters(csvMasters, jsonMasters, mode) {
  const errors = [];

  // 品質マスタ比較
  if (csvMasters.quality.length !== jsonMasters.quality.length) {
    errors.push(`[${mode}] 品質マスタ件数が異なります: CSV=${csvMasters.quality.length}, JSON=${jsonMasters.quality.length}`);
  }
  for (let i = 0; i < Math.min(csvMasters.quality.length, jsonMasters.quality.length); i++) {
    const c = csvMasters.quality[i];
    const j = jsonMasters.quality[i];
    if (c.lowerBound !== j.lowerBound || c.pt !== j.pt) {
      errors.push(`[${mode}] 品質マスタ[${i}]が異なります: CSV={lb:${c.lowerBound},pt:${c.pt}}, JSON={lb:${j.lowerBound},pt:${j.pt}}`);
    }
  }

  // 規模マスタ比較
  if (csvMasters.scale.length !== jsonMasters.scale.length) {
    errors.push(`[${mode}] 規模マスタ件数が異なります: CSV=${csvMasters.scale.length}, JSON=${jsonMasters.scale.length}`);
  }
  for (let i = 0; i < Math.min(csvMasters.scale.length, jsonMasters.scale.length); i++) {
    const c = csvMasters.scale[i];
    const j = jsonMasters.scale[i];
    if (c.lowerBound !== j.lowerBound || c.pt !== j.pt) {
      errors.push(`[${mode}] 規模マスタ[${i}]が異なります: CSV={lb:${c.lowerBound},pt:${c.pt}}, JSON={lb:${j.lowerBound},pt:${j.pt}}`);
    }
  }

  // 部署マスタ比較
  if (csvMasters.departments.size !== jsonMasters.departments.size) {
    errors.push(`[${mode}] 部署マスタ件数が異なります: CSV=${csvMasters.departments.size}, JSON=${jsonMasters.departments.size}`);
  }
  for (const [deptCd, deptName] of csvMasters.departments.entries()) {
    const jsonName = jsonMasters.departments.get(deptCd);
    if (jsonName !== deptName) {
      errors.push(`[${mode}] 部署マスタ[${deptCd}]が異なります: CSV="${deptName}", JSON="${jsonName}"`);
    }
  }

  // 賞判定マスタ比較
  if (csvMasters.awards.length !== jsonMasters.awards.length) {
    errors.push(`[${mode}] 賞判定マスタ件数が異なります: CSV=${csvMasters.awards.length}, JSON=${jsonMasters.awards.length}`);
  }
  for (let i = 0; i < Math.min(csvMasters.awards.length, jsonMasters.awards.length); i++) {
    const c = csvMasters.awards[i];
    const j = jsonMasters.awards[i];
    if (c.maxRank !== j.maxRank || c.賞 !== j.賞 || c.賞キー !== j.賞キー) {
      errors.push(
        `[${mode}] 賞判定マスタ[${i}]が異なります: CSV={mr:${c.maxRank},name:${c.賞}}, JSON={mr:${j.maxRank},name:${j.賞}}`
      );
    }
  }

  return errors;
}

/**
 * メイン処理
 */
async function main() {
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('  マスタ検証テスト');
  console.log('  CSV版マスタ vs JSON版マスタ（等価性チェック）');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

  const args = process.argv.slice(2);
  const modes = args.length === 0 ? ['public'] : args.filter(arg => ['public', 'draft'].includes(arg));

  if (modes.length === 0) {
    console.log('\n📖 使用方法:');
    console.log('  node test/validate-masters.js              # public用を検証');
    console.log('  node test/validate-masters.js draft        # draft用を検証');
    console.log('  node test/validate-masters.js public draft # 両方検証\n');
    process.exit(0);
  }

  let allPassed = true;
  const results = [];

  for (const mode of modes) {
    console.log(`\n📋 【${mode}】モード検証中...`);

    const csvPath = path.join(__dirname, `../data/${mode}/基準pt.csv`);
    const masterDir = path.join(__dirname, `../data/${mode}/master`);

    // ファイル存在確認
    if (!fs.existsSync(csvPath)) {
      console.warn(`⚠️  スキップ: ${csvPath} が見つかりません`);
      continue;
    }

    if (!fs.existsSync(masterDir)) {
      console.error(`❌ エラー: ${masterDir} が見つかりません（generate-master-json.js を実行してください）`);
      allPassed = false;
      results.push({ mode, ok: false, errors: [`${masterDir} が見つかりません`], warnings: [] });
      continue;
    }

    try {
      // 1. CSV版マスタを読み込み
      const csvMasters = loadMasters(csvPath);

      // 2. JSON版マスタを読み込み
      const jsonMasters = loadMastersFromJson(masterDir);

      // 3. 等価性チェック
      const comparisonErrors = compareMasters(csvMasters, jsonMasters, mode);

      // 4. JSON版マスタバリデーション
      const jsonMastersForValidation = {
        quality: JSON.parse(fs.readFileSync(path.join(masterDir, 'quality_point_master.json'), 'utf8')),
        scale: JSON.parse(fs.readFileSync(path.join(masterDir, 'scale_point_master.json'), 'utf8')),
        department: JSON.parse(fs.readFileSync(path.join(masterDir, 'department_master.json'), 'utf8')),
        award: JSON.parse(fs.readFileSync(path.join(masterDir, 'award_master.json'), 'utf8')),
      };

      const validationResult = validateAllMasters(jsonMastersForValidation);

      const allErrors = [...comparisonErrors, ...validationResult.errors];
      const allWarnings = validationResult.warnings;

      if (allErrors.length === 0) {
        console.log(`✅ 【${mode}】検証OK`);
        console.log(`   品質: ${csvMasters.quality.length}件, 規模: ${csvMasters.scale.length}件, 部署: ${csvMasters.departments.size}件, 賞判定: ${csvMasters.awards.length}件`);
        if (allWarnings.length > 0) {
          console.log(`   ⚠️  警告: ${allWarnings.length}件`);
          allWarnings.forEach(w => console.log(`      - ${w}`));
        }
        results.push({ mode, ok: true, errors: [], warnings: allWarnings });
      } else {
        console.error(`❌ 【${mode}】検証NG: ${allErrors.length}件のエラー`);
        allErrors.forEach(e => console.error(`   - ${e}`));
        if (allWarnings.length > 0) {
          console.log(`   ⚠️  警告: ${allWarnings.length}件`);
          allWarnings.forEach(w => console.log(`      - ${w}`));
        }
        allPassed = false;
        results.push({ mode, ok: false, errors: allErrors, warnings: allWarnings });
      }
    } catch (err) {
      console.error(`❌ 【${mode}】予期しないエラー:`, err.message);
      allPassed = false;
      results.push({ mode, ok: false, errors: [err.message], warnings: [] });
    }
  }

  // サマリー
  console.log('\n' + '━'.repeat(60));
  if (allPassed) {
    console.log('✅ すべての検証がOKです！');
    console.log('\n📋 次のステップ:');
    console.log('  1. src/data/masters.js を JSON対応にリファクタ');
    console.log('  2. src/rankingService.js を更新');
    console.log('  3. routes/api.js にマスタ管理APIを追加');
    console.log('  4. 管理画面UIを実装\n');
  } else {
    console.log('❌ 検証に失敗しました。上記のエラーを確認して修正してください。\n');
    process.exit(1);
  }
}

main().catch(err => {
  console.error('🔥 予期しないエラー:', err);
  process.exit(1);
});
