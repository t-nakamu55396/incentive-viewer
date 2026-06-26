'use strict';

const { parseNumber, parsePercent } = require('../data/csvLoader');
const { REVENUE_CAP, qualityTier, scaleTier } = require('./rules');

/**
 * スコア集計エンジン (M3)
 *
 * 合計 = 品質(Avr) + 生産性(Ave) + 収益力(Add) + 上長加点
 *   - 品質(Avr) … 対象工番の品質Ptの平均
 *   - 生産性(Ave)… 対象工番の生産性(%)の平均（非数値は除外）
 *   - 収益力(Add)… 対象工番の規模Ptの合計（上限 REVENUE_CAP=70）
 *   - 上長加点 … 0固定
 * 集計対象は 対象FLG が 1 で始まる工番のみ。
 */

// 抽出データCSVの正規化済みカラム名
const COL = {
  dept: '部署コード',
  empId: '社員番号',
  empName: '社員名',
  position: 'スキルポジション',
  project: '税務研究会ﾘﾒｲｸ・端末追加', // 対象案件名
  workNo: '工番',
  targetFlg: '対象FLG',
  progress: '対工期（入力）',
  productivity: '生産性(%)',
  calcHours: '算出対象時間',
  totalHours: '総労働時間',
  revenueHours: '収益対応時間',
  revenue: '収益金額',
};

/** 上長加点（現状0固定。将来 社員番号→加点 のマージ口）。 */
function getManagerBonus(/* empId */) {
  return 0;
}

/**
 * 最終順位（ソート後）に応じた賞名を判定する。
 *   1位         → トップ賞
 *   2〜20位     → 金賞
 *   21〜50位    → 銀賞
 *   51〜100位   → 銅賞
 *   101〜150位  → 期待賞
 *   151位以上   → 支給無し
 * @param {number} rank
 * @returns {{賞: string, 賞キー: string}}
 */
function awardForRank(rank) {
  if (rank === 1) return { 賞: 'トップ賞', 賞キー: 'top' };
  if (rank <= 20) return { 賞: '金賞', 賞キー: 'gold' };
  if (rank <= 50) return { 賞: '銀賞', 賞キー: 'silver' };
  if (rank <= 100) return { 賞: '銅賞', 賞キー: 'bronze' };
  if (rank <= 150) return { 賞: '期待賞', 賞キー: 'expect' };
  return { 賞: '支給無し', 賞キー: 'none' };
}

/** 対象FLGが「1」で始まるなら集計対象。 */
function isEligible(record) {
  return /^1/.test(String(record[COL.targetFlg]).trim());
}

/** 小数2桁に丸める。 */
function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * 生データ＋マスターから社員別ランキングを生成する。
 * @param {Array<Object>} records 抽出データのレコード配列
 * @param {{quality:Array, scale:Array, departments:Map}} masters
 * @returns {Array<Object>} 合計降順・順位付きのランキング
 */
function buildRanking(records, masters) {
  const byEmployee = new Map();

  for (const rec of records) {
    if (!isEligible(rec)) continue;
    const empId = String(rec[COL.empId]).trim();
    if (!empId) continue;

    if (!byEmployee.has(empId)) {
      byEmployee.set(empId, {
        部署CD: String(rec[COL.dept]).trim(),
        社員番号: empId,
        社員名: String(rec[COL.empName]).trim(),
        スキルポジション: String(rec[COL.position]).trim(),
        _qualityPts: [],
        _productivityVals: [],
        _progressVals: [],
        _scaleSum: 0,
        details: [],
      });
    }
    const emp = byEmployee.get(empId);

    // 品質Pt（対工期 → マスター換算）
    // 対工期（入力）が未入力（空欄）の場合は 0% とみなす（#DIV/0!等の非数値は従来どおり除外）。
    const rawProgress = rec[COL.progress];
    let progress = parsePercent(rawProgress);
    if (!Number.isFinite(progress) && String(rawProgress == null ? '' : rawProgress).trim() === '') {
      progress = 0;
    }
    const qTier = qualityTier(progress, masters.quality);
    if (Number.isFinite(progress)) {
      emp._qualityPts.push(qTier.pt);
      emp._progressVals.push(progress);
    }

    // 生産性（CSVの値をそのまま平均。非数値は除外）
    const prod = parsePercent(rec[COL.productivity]);
    if (Number.isFinite(prod)) {
      emp._productivityVals.push(prod);
    }

    // 収益力（規模Pt合計）
    const amount = parseNumber(rec[COL.revenue]);
    const sTier = scaleTier(amount, masters.scale);
    emp._scaleSum += sTier.pt;

    // 案件（工番）単位の明細 ＝ ツールチップの内訳表示に使用
    const calcHours = parseNumber(rec[COL.calcHours]);
    const totalHours = parseNumber(rec[COL.totalHours]);
    const revenueHours = parseNumber(rec[COL.revenueHours]);
    emp.details.push({
      案件名: String(rec[COL.project]).trim(),
      工番: String(rec[COL.workNo]).trim(),
      対工期: Number.isFinite(progress) ? progress : null,
      品質pt: qTier.pt,
      品質範囲: qTier.label,
      算出対象時間: Number.isFinite(calcHours) ? calcHours : null,
      総労働時間: Number.isFinite(totalHours) ? totalHours : null,
      収益対応時間: Number.isFinite(revenueHours) ? revenueHours : null,
      生産性: Number.isFinite(prod) ? prod : null,
      収益金額: Number.isFinite(amount) ? amount : null,
      規模範囲: sTier.label,
      収益力pt: sTier.pt,
    });
  }

  const ranking = [];
  for (const emp of byEmployee.values()) {
    const 品質 = round2(mean(emp._qualityPts));
    const 生産性 = round2(mean(emp._productivityVals));
    const 収益力合計 = round2(emp._scaleSum); // 上限適用前の規模Pt合計
    const 収益力 = round2(Math.min(REVENUE_CAP, emp._scaleSum));
    const 上長加点 = getManagerBonus(emp.社員番号);
    const 合計 = round2(品質 + 生産性 + 収益力 + 上長加点);

    // 品質の平均対工期と、その値が該当するマスタ範囲（ツールチップ文章用）
    const 平均対工期 = emp._progressVals.length ? round2(mean(emp._progressVals)) : null;
    const 品質範囲 = qualityTier(平均対工期 == null ? NaN : 平均対工期, masters.quality).label;

    ranking.push({
      部署CD: emp.部署CD,
      部署名: masters.departments.get(emp.部署CD) || '',
      社員番号: emp.社員番号,
      社員名: emp.社員名,
      スキルポジション: emp.スキルポジション,
      品質,
      生産性,
      収益力,
      収益力合計,
      収益上限: REVENUE_CAP,
      上長加点,
      合計,
      平均対工期,
      品質範囲,
      details: emp.details,
    });
  }

  // 合計降順 → 順位付与（同点は同順位）
  ranking.sort((a, b) => b.合計 - a.合計);
  let prevScore = null;
  let prevRank = 0;
  ranking.forEach((row, i) => {
    if (row.合計 === prevScore) {
      row.順位 = prevRank;
    } else {
      row.順位 = i + 1;
      prevRank = i + 1;
      prevScore = row.合計;
    }
    // 確定した順位に応じて賞名を付与
    const award = awardForRank(row.順位);
    row.賞 = award.賞;
    row.賞キー = award.賞キー;
  });

  return ranking;
}

function mean(arr) {
  if (!arr.length) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

module.exports = { buildRanking, awardForRank, COL };
