'use strict';

const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');

// デフォルト値（設定ファイルが無い場合のみ使用）
const DEFAULTS = {
  investment: {
    unitPrice: 3600,
    profitMargin: 0.8,
  },
  maxPoints: {
    revenue: 70,
  },
};

/**
 * 設定値の検証ルール。設定ファイルがある場合は、これを満たさない値をエラーにする（既定値では補わない）。
 * - unitPrice（社内投資の時給単価）: 0 より大きい数値
 * - profitMargin（粗利率の逆数）: 0 より大きく 1 以下の数値（0 だと割り算ができないため）
 * - revenue（収益力の上限 Pt）: 0 以上の数値
 */
const RULES = [
  { path: 'investment.unitPrice', test: (v) => isFiniteNumber(v) && v > 0, message: '0 より大きい数値' },
  { path: 'investment.profitMargin', test: (v) => isFiniteNumber(v) && v > 0 && v <= 1, message: '0 より大きく 1 以下の数値' },
  { path: 'maxPoints.revenue', test: (v) => isFiniteNumber(v) && v >= 0, message: '0 以上の数値' },
];

function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

/** 既定値の新しいコピーを返す（DEFAULTS 自体は変更されない） */
function copyDefaults() {
  return {
    investment: { ...DEFAULTS.investment },
    maxPoints: { ...DEFAULTS.maxPoints },
  };
}

/**
 * 設定オブジェクトを検証し、必要な項目だけを取り出して返す。
 * 不正な項目が複数あればまとめて 1 つのエラーにする。
 * @param {*} config JSON.parse の結果
 * @param {string} mode
 * @returns {{investment:{unitPrice:number, profitMargin:number}, maxPoints:{revenue:number}}}
 */
function validateSystemConfig(config, mode) {
  if (config === null || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error(`system_config.json の形式が不正です (${mode}): オブジェクトである必要があります`);
  }

  const errors = [];
  for (const rule of RULES) {
    const value = rule.path.split('.').reduce((obj, key) => (obj == null ? undefined : obj[key]), config);
    if (!rule.test(value)) {
      errors.push(`${rule.path} は ${rule.message} である必要があります（got ${JSON.stringify(value) ?? 'undefined'}）`);
    }
  }
  if (errors.length > 0) {
    throw new Error(`system_config.json に不正な設定があります (${mode}): ${errors.join('; ')}`);
  }

  return {
    investment: {
      unitPrice: config.investment.unitPrice,
      profitMargin: config.investment.profitMargin,
    },
    maxPoints: {
      revenue: config.maxPoints.revenue,
    },
  };
}

/**
 * system_config.json を読み込む（mode: 'draft'/'public'）
 * - ファイルが無い場合は既定値（DEFAULTS）を返す
 * - ファイルがあるのに読めない・項目が不正な場合はエラーにする（既定値では補わない）
 * @param {string} mode 'draft' または 'public'
 * @returns {object} { investment, maxPoints }
 */
function loadSystemConfig(mode = 'public') {
  const configPath = path.join(DATA_DIR, mode, 'system_config.json');
  if (!fs.existsSync(configPath)) {
    // 既定値は共有オブジェクトのため、呼び出し側の変更が既定値に波及しないようコピーして返す
    return copyDefaults();
  }

  let config;
  try {
    config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch (e) {
    throw new Error(`system_config.json の読み込みに失敗しました (${mode}): ${e.message}`);
  }
  return validateSystemConfig(config, mode);
}

module.exports = { loadSystemConfig, DEFAULTS };
