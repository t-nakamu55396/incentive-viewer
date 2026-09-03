'use strict';

const path = require('path');
const { loadCsvObjects } = require('./src/data/csvLoader');
const { loadExcludedEmployees, loadDeficiencyReasons } = require('./src/data/shuukei');
const { loadEmployeeMaster } = require('./src/data/employeeMasterBuilder');

const DRAFT_DIR = path.join(__dirname, 'data/draft');

console.log('テスト2 差異調査: 集計.csv vs employee_master.json\n');
console.log('=' .repeat(80));

// 集計.csv から対象外者を抽出
const shuukeiPath = path.join(DRAFT_DIR, '集計.csv');
const csvExcluded = loadExcludedEmployees(shuukeiPath);
const csvReasons = loadDeficiencyReasons(shuukeiPath);

console.log(`\n【1】集計.csv の対象外者リスト: ${csvExcluded.size}名\n`);

// employee_master.json から対象外者を抽出
const masterPath = path.join(DRAFT_DIR, 'employee_master.json');
const master = loadEmployeeMaster(masterPath);
const masterExcluded = Object.entries(master.employees)
  .filter(([, emp]) => emp.target_type === '対象外')
  .map(([empNo, emp]) => ({ empNo, emp }));

console.log(`【2】employee_master.json の対象外者: ${masterExcluded.length}名\n`);

// 差異を計算
const masterExcludedNos = new Set(masterExcluded.map(x => x.empNo));
const diffEmployees = [];

for (const empNo of csvExcluded) {
  if (!masterExcludedNos.has(empNo)) {
    diffEmployees.push(empNo);
  }
}

console.log(`【3】差異: ${diffEmployees.length}名\n`);
console.log(`集計.csv には記載されているが、employee_master.json に含まれていない社員:\n`);

// 抽出データ.csv から社員情報を取得して確認
const extractPath = path.join(DRAFT_DIR, '抽出データ.csv');
const { records: extractRecords } = loadCsvObjects(extractPath);

const extractEmpMap = new Map();
for (const rec of extractRecords) {
  const empId = String(rec['社員番号'] == null ? '' : rec['社員番号']).trim();
  if (empId && !extractEmpMap.has(empId)) {
    extractEmpMap.set(empId, {
      empName: String(rec['社員名'] == null ? '' : rec['社員名']).trim(),
      deptCd: String(rec['部署コード'] == null ? '' : rec['部署コード']).trim(),
    });
  }
}

console.log('');
console.log('社員番号    | 社員名           | 不備理由                    | 抽出データ.csv | employee_master.json');
console.log('-'.repeat(110));

let inExtractData = 0;
let notInExtractData = 0;

for (const empNo of diffEmployees) {
  const reason = csvReasons.get(empNo) || '';
  const inExtract = extractEmpMap.has(empNo);
  const empName = extractEmpMap.get(empNo)?.empName || '（未取得）';

  const status = inExtract ? '✅ 含まれる' : '❌ 含まれない';

  console.log(`${empNo} | ${empName.padEnd(15)} | ${reason.padEnd(27)} | ${status} | 対象外`);

  if (inExtract) inExtractData++;
  else notInExtractData++;
}

console.log('-'.repeat(110));

console.log(`\n【4】差異社員の分析:\n`);
console.log(`   抽出データ.csv に含まれている: ${inExtractData}名`);
console.log(`   抽出データ.csv に含まれていない: ${notInExtractData}名`);

console.log(`\n【結論】\n`);
console.log(`集計.csv に記載された ${diffEmployees.length}名の差異について：`);

if (inExtractData === 0) {
  console.log(`  → 全員が抽出データ.csv に含まれていない社員です。`);
  console.log(`  → employee_master.json の設計が正しい: 抽出データ.csv を主データとしているため、`);
  console.log(`     抽出データに載っていない社員はマスタから除外されます。`);
  console.log(`  → ✅ 正常な動作です。\n`);
} else if (notInExtractData === 0) {
  console.log(`  → 全員が抽出データ.csv に含まれています。`);
  console.log(`  → 🚨 これらの社員が employee_master.json に含まれていない理由を調査が必要です。\n`);
} else {
  console.log(`  → ${inExtractData}名は抽出データ.csv に存在するが、${notInExtractData}名は存在しません。`);
  console.log(`  → 抽出データ.csv に存在する場合、employee_master.json 生成ロジックを確認が必要です。\n`);
}

// employee_master.json に含まれている対象外社員の情報も表示
console.log('\n' + '=' .repeat(80));
console.log('\n【5】employee_master.json に含まれる対象外者（マスタで管理される社員）:\n');

console.log('社員番号    | 社員名           | 不備理由                    | 部署CD');
console.log('-'.repeat(80));

for (const { empNo, emp } of masterExcluded.slice(0, 15)) {
  console.log(`${empNo} | ${emp.emp_name.padEnd(15)} | ${emp.out_of_scope_reason.padEnd(27)} | ${emp.dept_cd}`);
}

if (masterExcluded.length > 15) {
  console.log(`... 他 ${masterExcluded.length - 15}名`);
}

console.log('');
