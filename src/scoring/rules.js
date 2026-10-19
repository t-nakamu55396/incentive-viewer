'use strict';

const { loadSystemConfig } = require('../data/systemConfigLoader');

/**
 * Pt換算ルール (M3)
 * マスターを参照して、対工期進捗率 → 品質Pt / 収益金額 → 規模Pt を求める。
 */

/** 収益力(Add)の上限値。規模Ptの合計はこの値でクリップする。 */
function getREVENUE_CAP() {
  const cfg = loadSystemConfig('public');
  return cfg.maxPoints.revenue;
}

// レガシー互換性（キャッシュ）
const REVENUE_CAP = 70;

/**
 * 降順ソート済みマスターから、value >= lowerBound で最初に一致した区分を返す。
 * 該当なし／非数値の場合は最下位相当（pt:0）を返す。
 * @param {Array<{lowerBound:number, pt:number, label?:string}>} master
 * @param {number} value
 * @returns {{pt:number, label:string}}
 */
// 一致しない値の警告は、マスタ（配列）ごとに一度だけ出す（件数分の繰り返しを防ぐ）
const warnedTierMasters = new WeakSet();

function lookupTier(master, value) {
  if (Number.isFinite(value)) {
    for (const tier of master) {
      if (value >= tier.lowerBound) return { pt: tier.pt, label: tier.label || '' };
    }
    // どの区分にも当たらない（最小の下限値より小さい）場合は最下位の区分を返す（従来仕様）。
    // 黙って処理すると誤りに気づけないため、警告を出す。
    if (master.length > 0 && !warnedTierMasters.has(master)) {
      warnedTierMasters.add(master);
      console.warn(`[WARNING] 区分に一致しない値があります（値: ${value}）。最下位の区分を適用します。マスタの下限値を確認してください`);
    }
  }
  const last = master[master.length - 1];
  return { pt: last ? last.pt : 0, label: last ? last.label || '' : '' };
}

/**
 * 降順ソート済みマスターから、value >= lowerBound で最初に一致したPtを返す。
 * @param {Array<{lowerBound:number, pt:number}>} master
 * @param {number} value
 * @returns {number}
 */
function lookupPt(master, value) {
  return lookupTier(master, value).pt;
}

/** 対工期進捗率(%) → 該当区分 {pt, label} */
function qualityTier(progressPercent, qualityMaster) {
  return lookupTier(qualityMaster, progressPercent);
}

/** 収益金額 → 該当区分 {pt, label} */
function scaleTier(amount, scaleMaster) {
  return lookupTier(scaleMaster, amount);
}

/**
 * 対工期進捗率(%) → 品質Pt
 * @param {number} progressPercent
 * @param {Array} qualityMaster
 * @returns {number}
 */
function qualityPt(progressPercent, qualityMaster) {
  return lookupPt(qualityMaster, progressPercent);
}

/**
 * 収益金額 → 規模Pt
 * @param {number} amount
 * @param {Array} scaleMaster
 * @returns {number}
 */
function scalePt(amount, scaleMaster) {
  return lookupPt(scaleMaster, amount);
}

module.exports = { REVENUE_CAP, getREVENUE_CAP, qualityPt, scalePt, lookupPt, lookupTier, qualityTier, scaleTier };
