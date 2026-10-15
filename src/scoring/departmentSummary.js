'use strict';

/**
 * 部署別集計エンジン
 *
 * 既に集計・順位付け・賞判定済みの ranking 配列（buildRanking の戻り値）を
 * 部署単位に group-by して、ダッシュボード表示用のサマリーを生成する。
 * ranking には一覧表示される全社員（対象FLG=0で不備理由を持つ表示対象者も含む）が入り、
 * その全員を「集計対象者」として対象人数・賞内訳・総ポイントに数える
 * （対象外者リストの社員は buildRanking で既に除外済み）。
 *
 * 並び順は基準pt.csv の部署マスタに登録された部署コードの順番に固定する
 * （GB20 ⇒ HC10 ⇒ HC60 ⇒ HC70 ⇒ KB10 …）。マスタに無い部署は末尾にCD昇順で並べる。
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
 * @returns {Array<{部署CD,部署名,対象人数,賞,総ポイント,対象比率,受賞者数,受賞者比率,部署全体比率}>} 部署マスタの登録順（マスタに無い部署は末尾に部署CD昇順）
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

  // 対象比率の母数は一覧表示される全対象者（＝ranking の総数）。
  const total = ranking.length;

  // 全受賞者数（全部署の受賞者を合計）
  let totalAwardsCount = 0;

  const list = [];
  for (const dept of byDept.values()) {
    // 受賞者＝支給無し(none)以外の賞を受けた人（トップ/金/銀/銅/期待賞）。
    const 受賞者数 = AWARD_KEYS.reduce(
      (sum, k) => (k === 'none' ? sum : sum + (dept.賞[k] || 0)),
      0
    );
    totalAwardsCount += 受賞者数;
    list.push({
      ...dept,
      総ポイント: round2(dept.総ポイント),
      対象比率: total > 0 ? round1((dept.対象人数 / total) * 100) : 0,
      受賞者数,
      // 部署内の受賞者比率＝部署内受賞者数 ÷ 部署内対象人数。
      受賞者比率: dept.対象人数 > 0 ? round1((受賞者数 / dept.対象人数) * 100) : 0,
    });
  }

  // 部署全体比率（全受賞者数に対するその部署の受賞者の占有率）を追加
  for (const dept of list) {
    dept.部署全体比率 = totalAwardsCount > 0 ? round1((dept.受賞者数 / totalAwardsCount) * 100) : 0;
  }

  // 並び順は基準pt.csv の部署マスタの登録順に固定する。
  // マスタ定義済みの部署はその登録順（Map の挿入順）、未定義の部署は末尾にCD昇順。
  const orderIndex = new Map();
  let idx = 0;
  for (const code of deptMap.keys()) orderIndex.set(code, idx++);
  list.sort((a, b) => {
    const ai = orderIndex.has(a.部署CD) ? orderIndex.get(a.部署CD) : Number.MAX_SAFE_INTEGER;
    const bi = orderIndex.has(b.部署CD) ? orderIndex.get(b.部署CD) : Number.MAX_SAFE_INTEGER;
    if (ai !== bi) return ai - bi;
    return a.部署CD.localeCompare(b.部署CD);
  });

  return list;
}

module.exports = { buildDepartmentSummary, AWARD_KEYS };
