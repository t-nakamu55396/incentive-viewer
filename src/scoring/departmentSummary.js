'use strict';

/**
 * 部署別集計エンジン
 *
 * 既に集計・順位付け・賞判定済みの ranking 配列（buildRanking の戻り値）を
 * 部署単位に group-by して、ダッシュボード表示用のサマリーを生成する。
 * ranking には「対象FLG=1」の社員のみが含まれるため、ここでの集計対象も対象者のみ。
 */

/** 賞キー（aggregate.awardForRank と整合）。表示順もこの順。 */
const AWARD_KEYS = ['top', 'gold', 'silver', 'bronze', 'expect', 'none'];

/** 小数2桁に丸める。 */
function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** 小数1桁に丸める（比率用）。 */
function round1(n) {
  return Math.round((n + Number.EPSILON) * 10) / 10;
}

/** 空の賞カウンタを生成する。 */
function emptyAwards() {
  const a = {};
  for (const k of AWARD_KEYS) a[k] = 0;
  return a;
}

/**
 * ランキング配列とマスターから部署別サマリーを生成する。
 * @param {Array<Object>} ranking buildRanking の戻り値（部署CD/賞キー/合計 を含む）
 * @param {{departments: Map<string,string>}} masters
 * @returns {Array<{部署CD,部署名,対象人数,賞,総ポイント,対象比率}>} 総ポイント降順
 */
function buildDepartmentSummary(ranking, masters) {
  const byDept = new Map();

  // マスタ定義の全部署で枠を初期化（対象者0名の部署も表示するため）
  const deptMap = masters && masters.departments ? masters.departments : new Map();
  for (const [code, name] of deptMap.entries()) {
    byDept.set(code, {
      部署CD: code,
      部署名: name,
      対象人数: 0,
      賞: emptyAwards(),
      総ポイント: 0,
    });
  }

  for (const row of ranking) {
    const code = String(row.部署CD || '').trim();
    if (!code) continue;
    let dept = byDept.get(code);
    if (!dept) {
      // マスタに無い部署CD: 部署名はランキング側の値、無ければCDをフォールバック
      dept = {
        部署CD: code,
        部署名: String(row.部署名 || '').trim() || code,
        対象人数: 0,
        賞: emptyAwards(),
        総ポイント: 0,
      };
      byDept.set(code, dept);
    }
    dept.対象人数 += 1;
    const key = AWARD_KEYS.includes(row.賞キー) ? row.賞キー : 'none';
    dept.賞[key] += 1;
    dept.総ポイント += Number(row.合計) || 0;
  }

  const total = ranking.length;
  const list = [];
  for (const dept of byDept.values()) {
    list.push({
      ...dept,
      総ポイント: round2(dept.総ポイント),
      対象比率: total > 0 ? round1((dept.対象人数 / total) * 100) : 0,
    });
  }

  // 総ポイント降順（同点は対象人数降順 → さらに部署CD昇順で安定化）
  list.sort((a, b) => {
    if (b.総ポイント !== a.総ポイント) return b.総ポイント - a.総ポイント;
    if (b.対象人数 !== a.対象人数) return b.対象人数 - a.対象人数;
    return a.部署CD.localeCompare(b.部署CD);
  });

  return list;
}

module.exports = { buildDepartmentSummary, AWARD_KEYS };
