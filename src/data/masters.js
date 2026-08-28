'use strict';

const { loadCsvRows, parseNumber, parsePercent, normalizeHeader } = require('./csvLoader');

/**
 * マスター読込 (M2)
 * 基準pt.csv は「品質マスター」「規模マスター」「部署マスター」「賞判定マスター」が
 * 1ファイルに縦積みされている。マーカー行で分割して構造化する。
 */

/**
 * 縦積みCSVを各マスターに分解する。
 * @param {string} filePath
 * @returns {{ quality: Array, scale: Array, departments: Map<string,string>, awards: Array }}
 */
function loadMasters(filePath) {
  const rows = loadCsvRows(filePath);

  // 各セクションの開始行を検出する（col1 に見出しキーワードが入る）
  let qStart = -1;
  let sStart = -1;
  let dStart = -1;
  let aStart = -1; // 賞判定
  rows.forEach((row, i) => {
    const c1 = normalizeHeader(row[1] || '');
    if (qStart === -1 && c1.includes('品質')) qStart = i + 1;
    else if (sStart === -1 && c1 === '規模') sStart = i + 1;
    else if (dStart === -1 && c1.includes('部署')) dStart = i + 1;
    else if (aStart === -1 && c1.includes('賞')) aStart = i + 1;
  });

  const quality = parseQuality(rows.slice(qStart, sStart - 1));
  const scale = parseScale(rows.slice(sStart, dStart - 1));
  // 賞判定セクションがあれば部署はその直前まで。無ければ末尾まで（旧レイアウト互換）。
  const departments = parseDepartments(rows.slice(dStart, aStart === -1 ? undefined : aStart - 1));
  const awards = aStart === -1 ? [] : parseAwards(rows.slice(aStart));

  return { quality, scale, departments, awards };
}

/**
 * 品質マスター: 対工期進捗率(%)の下限値 → Pt。
 * 降順に並べ、値 >= 下限 で最初に一致したPtを採用する。
 * @param {string[][]} dataRows
 * @returns {Array<{ lowerBound: number, pt: number }>}
 */
function parseQuality(dataRows) {
  const list = [];
  for (const row of dataRows) {
    const pt = parseNumber(lastNonEmpty(row));
    if (!Number.isFinite(pt)) continue;
    // col1 が下限パーセント（"120.00%"）。"未満" 等は下限なし(-Infinity)。
    let lowerBound = parsePercent(row[1]);
    if (!Number.isFinite(lowerBound)) lowerBound = -Infinity;
    list.push({ lowerBound, pt });
  }
  list.sort((a, b) => b.lowerBound - a.lowerBound);
  // 範囲ラベルを付与（例: "120.00%以上" / "98.00%〜103.99%" / "97.99%未満"）
  list.forEach((t, i) => {
    if (t.lowerBound === -Infinity) {
      const lowestFinite = list[i - 1] ? list[i - 1].lowerBound : 0;
      t.label = `${fmtPct(lowestFinite - 0.01)}未満`;
    } else if (i === 0) {
      t.label = `${fmtPct(t.lowerBound)}以上`;
    } else {
      t.label = `${fmtPct(t.lowerBound)}〜${fmtPct(list[i - 1].lowerBound - 0.01)}`;
    }
  });
  return list;
}

/**
 * 規模マスター: 収益金額の下限値 → Pt。
 * 降順に並べ、金額 >= 下限 で最初に一致したPtを採用する。
 * @param {string[][]} dataRows
 * @returns {Array<{ lowerBound: number, pt: number, label: string }>}
 */
function parseScale(dataRows) {
  const list = [];
  for (const row of dataRows) {
    const pt = parseNumber(row[2]);
    if (!Number.isFinite(pt)) continue;
    // col1 が下限金額（"20,000,000"）。"100,000未満" 等は下限なし(-Infinity)。
    let lowerBound = parseNumber(row[1]);
    if (!Number.isFinite(lowerBound)) lowerBound = -Infinity;
    list.push({ lowerBound, pt });
  }
  list.sort((a, b) => b.lowerBound - a.lowerBound);
  // 範囲ラベルを付与（例: "20,000,000円以上" / "100,000円未満"）
  list.forEach((t, i) => {
    if (t.lowerBound === -Infinity) {
      const lowestFinite = list[i - 1] ? list[i - 1].lowerBound : 0;
      t.label = `${fmtYen(lowestFinite)}円未満`;
    } else {
      t.label = `${fmtYen(t.lowerBound)}円以上`;
    }
  });
  return list;
}

/** パーセントを "120.00%" 形式に整形する。 */
function fmtPct(n) {
  return `${Number(n).toFixed(2)}%`;
}

/** 金額を3桁カンマ区切りに整形する。 */
function fmtYen(n) {
  return Number(n).toLocaleString('ja-JP');
}

/**
 * 部署マスター: 部署コード → 部署名。
 * @param {string[][]} dataRows
 * @returns {Map<string,string>}
 */
function parseDepartments(dataRows) {
  const map = new Map();
  for (const row of dataRows) {
    const code = normalizeHeader(row[1] || '');
    const name = String(row[2] || '').trim();
    if (code && name) map.set(code, name);
  }
  return map;
}

/**
 * 賞判定マスター: 順位上限 → 賞名・賞キー。
 *   col1 = 順位上限（その順位までが該当。数値でなければ上限なし=Infinity の最下位区分）
 *   col2 = 賞名 / col3 = 賞キー（画面のバッジ配色キー: top/gold/silver/bronze/expect/none）
 * 順位上限の昇順に並べ、rank <= 上限 で最初に一致した区分を採用する。
 * @param {string[][]} dataRows
 * @returns {Array<{maxRank:number, 賞:string, 賞キー:string}>}
 */
function parseAwards(dataRows) {
  const list = [];
  for (const row of dataRows) {
    const name = String(row[2] || '').trim();
    const key = normalizeHeader(row[3] || '');
    if (!name || !key) continue; // 賞名・賞キーが揃わない行は除外
    let maxRank = parseNumber(row[1]);
    if (!Number.isFinite(maxRank)) maxRank = Infinity; // 「以上」等の最下位（支給無し）区分
    list.push({ maxRank, 賞: name, 賞キー: key });
  }
  list.sort((a, b) => a.maxRank - b.maxRank);
  return list;
}

/** 行の末尾から最初に空でないセルを返す（Pt列が末尾にあるため）。 */
function lastNonEmpty(row) {
  for (let i = row.length - 1; i >= 0; i--) {
    if (String(row[i]).trim() !== '') return row[i];
  }
  return '';
}

/**
 * JSON版マスタを読み込む。
 * @param {string} masterDir - master/ ディレクトリパス
 * @returns {{ quality: Array, scale: Array, departments: Map, awards: Array }}
 */
function loadMastersFromJson(masterDir) {
  const fs = require('fs');
  const path = require('path');

  // 各JSON ファイルを読み込み
  const qualityPath = path.join(masterDir, 'quality_point_master.json');
  const scalePath = path.join(masterDir, 'scale_point_master.json');
  const departmentPath = path.join(masterDir, 'department_master.json');
  const awardPath = path.join(masterDir, 'award_master.json');

  const quality = JSON.parse(fs.readFileSync(qualityPath, 'utf8'));
  const scale = JSON.parse(fs.readFileSync(scalePath, 'utf8'));
  const department = JSON.parse(fs.readFileSync(departmentPath, 'utf8'));
  const award = JSON.parse(fs.readFileSync(awardPath, 'utf8'));

  // CSV版の形式に正規化（集計ロジック互換性のため）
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
    maxRank: a.maxRank === null ? Infinity : a.maxRank,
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
 * 自動フォールバック版マスタロード。
 * JSON版が存在すれば優先、無ければCSV版を読む。
 *
 * 使用フロー:
 * 1. masterJsonDir（data/public/master など）が存在 → JSON版を読む
 * 2. JSON版が無い or エラー → CSV版にフォールバック
 * 3. 集計ロジックは同じ出力形式で動作（互換性100%）
 *
 * @param {string} masterJsonDir - master/ ディレクトリパス（JSON版がここに配置される）
 * @param {string} masterCsvPath - 基準pt.csv のパス（フォールバック用）
 * @returns {{ quality: Array, scale: Array, departments: Map, awards: Array }}
 */
function loadMastersAuto(masterJsonDir, masterCsvPath) {
  const fs = require('fs');
  const path = require('path');

  // JSON版が存在するか確認
  if (fs.existsSync(masterJsonDir)) {
    const indexPath = path.join(masterJsonDir, 'index.json');
    if (fs.existsSync(indexPath)) {
      try {
        const result = loadMastersFromJson(masterJsonDir);
        console.log(`[マスタ読込] JSON版を使用: ${masterJsonDir}`);
        return result;
      } catch (err) {
        console.warn(`[マスタ読込] JSON版の読み込みに失敗（フォールバック）:`, err.message);
      }
    }
  }

  // CSV版にフォールバック
  console.log(`[マスタ読込] CSV版を使用: ${masterCsvPath}`);
  return loadMasters(masterCsvPath);
}

module.exports = { loadMasters, loadMastersFromJson, loadMastersAuto };
