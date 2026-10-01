'use strict';

const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');

// デフォルト値（フォールバック）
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
 * system_config.json を読み込む（mode: 'draft'/'public'）
 * @param {string} mode 'draft' または 'public'
 * @returns {object} { investment, maxPoints }
 */
function loadSystemConfig(mode = 'public') {
  try {
    const configPath = path.join(DATA_DIR, mode, 'system_config.json');
    if (!fs.existsSync(configPath)) {
      return DEFAULTS;
    }
    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    return {
      investment: config.investment || DEFAULTS.investment,
      maxPoints: config.maxPoints || DEFAULTS.maxPoints,
    };
  } catch (e) {
    console.warn(`system_config.json 読み込み失敗 (${mode}):`, e.message);
    return DEFAULTS;
  }
}

module.exports = { loadSystemConfig, DEFAULTS };
