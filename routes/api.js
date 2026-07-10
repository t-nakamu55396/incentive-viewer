'use strict';

const fs = require('fs');
const express = require('express');
const { getRanking, reload, DATA_CSV, MASTER_CSV, SHUUKEI_CSV, EXTRACT_ALL_CSV } = require('../src/rankingService');
const { loadCsvObjects, loadCsvRows } = require('../src/data/csvLoader');
const {
  validateIncentiveData,
  validateMasterLayout,
  validateShuukeiLayout,
  validateAllExtractLayout,
} = require('../src/data/validation');
const { getDisplayConfig, saveDisplayConfig } = require('../src/config');

const router = express.Router();

// アップロード対象の定義（種別 → 保存先パス・表示名・バリデータ）
// validate は「読込済みデータ配列」を検査する共通関数に委譲する。
// 一時ファイル経由で読むことで、既存ローダーの文字コード判定をそのまま再利用する。
const UPLOAD_TARGETS = {
  extract: {
    label: '抽出データ.csv',
    path: DATA_CSV,
    validate(tmpPath) {
      const { records } = loadCsvObjects(tmpPath);
      return validateIncentiveData(records, { kind: 'extract', label: '抽出データ.csv' });
    },
  },
  'extract-all': {
    label: '抽出データ(ALL).csv',
    path: EXTRACT_ALL_CSV,
    validate(tmpPath) {
      const { records } = loadCsvObjects(tmpPath);
      return validateAllExtractLayout(records, { label: '抽出データ(ALL).csv' });
    },
  },
  shuukei: {
    label: '集計.csv',
    path: SHUUKEI_CSV,
    validate(tmpPath) {
      const rows = loadCsvRows(tmpPath);
      return validateShuukeiLayout(rows, { label: '集計.csv' });
    },
  },
  master: {
    label: '基準pt.csv',
    path: MASTER_CSV,
    validate(tmpPath) {
      const rows = loadCsvRows(tmpPath);
      return validateMasterLayout(rows, { label: '基準pt.csv' });
    },
  },
};

/** 表示設定（タイトル・集計期間）を返す。 */
router.get('/config', (req, res) => {
  res.json(getDisplayConfig());
});

/**
 * 表示設定（メインタイトル・集計期間）を保存する（管理画面のフォームから）。
 * ボディ: { title: string, periodLabel: string }
 */
router.post('/admin/config', (req, res) => {
  const { title, periodLabel } = req.body || {};
  const result = saveDisplayConfig({ title, periodLabel });
  if (!result.ok) {
    return res.status(422).json({ ok: false, errors: result.errors });
  }
  return res.json({ ok: true, config: result.config });
});

/** ランキング取得: 合計降順・順位付きの社員配列を返す。 */
router.get('/ranking', (req, res) => {
  try {
    const data = getRanking();
    res.json(data);
  } catch (err) {
    console.error('ランキング生成エラー:', err);
    res.status(500).json({ error: 'ランキングの生成に失敗しました', detail: err.message });
  }
});

/** CSVを再読み込みして集計し直す（データ更新時用）。 */
router.post('/reload', (req, res) => {
  try {
    const data = reload();
    res.json({ ok: true, totalEmployees: data.totalEmployees, generatedAt: data.generatedAt });
  } catch (err) {
    console.error('再読み込みエラー:', err);
    res.status(500).json({ error: '再読み込みに失敗しました', detail: err.message });
  }
});

/** サマリー（部署別人数・受賞集計）: 部署別ダッシュボード用の集計を返す。 */
router.get('/summary', (req, res) => {
  try {
    const data = getRanking();
    res.json({
      departments: data.departments,
      totalEmployees: data.totalEmployees,
      generatedAt: data.generatedAt,
    });
  } catch (err) {
    console.error('サマリー生成エラー:', err);
    res.status(500).json({ error: 'サマリーの生成に失敗しました', detail: err.message });
  }
});

/** ルール画面のテキストデータを返す。 */
router.get('/rules', (req, res) => {
  try {
    const rulesPath = require('path').join(__dirname, '../src/data/rules.json');
    const rulesData = JSON.parse(fs.readFileSync(rulesPath, 'utf8'));
    res.json(rulesData);
  } catch (err) {
    console.error('ルール取得エラー:', err);
    res.status(500).json({ error: 'ルール情報の取得に失敗しました', detail: err.message });
  }
});

/**
 * CSVアップロード（管理画面）。
 * ボディ: { kind: 'extract'|'master', filename?: string, base64: string }
 * 流れ: 一時ファイルへ保存 → 共通バリデータで検査 →
 *   OK: 既存CSVを上書き＆再集計 / NG: エラー内容を返し既存ファイルは変更しない。
 */
router.post('/admin/upload', (req, res) => {
  const { kind, base64, filename } = req.body || {};
  const target = UPLOAD_TARGETS[kind];
  if (!target) {
    return res.status(400).json({ ok: false, errors: ['アップロード種別(kind)が不正です。'] });
  }
  if (typeof base64 !== 'string' || base64.length === 0) {
    return res.status(400).json({ ok: false, errors: ['ファイルデータが空です。'] });
  }

  const tmpPath = `${target.path}.upload.tmp`;
  try {
    // 1) 受信データを一時ファイルへ（元のバイト列＝文字コードを保持）
    const buffer = Buffer.from(base64, 'base64');
    fs.writeFileSync(tmpPath, buffer);

    // 2) データチェック（レイアウト・データ型）
    let result;
    try {
      result = target.validate(tmpPath);
    } catch (e) {
      result = { ok: false, errors: [`ファイルを解析できませんでした: ${e.message}`], warnings: [] };
    }

    if (!result.ok) {
      fs.unlinkSync(tmpPath);
      return res.status(422).json({
        ok: false,
        kind,
        label: target.label,
        errors: result.errors,
        warnings: result.warnings || [],
      });
    }

    // 3) 検査OK → 既存CSVを上書き（一時ファイルをリネーム）
    fs.renameSync(tmpPath, target.path);

    // 4) 再集計してキャッシュ更新
    const data = reload();
    return res.json({
      ok: true,
      kind,
      label: target.label,
      filename: filename || null,
      warnings: result.warnings || [],
      totalEmployees: data.totalEmployees,
      generatedAt: data.generatedAt,
    });
  } catch (err) {
    // 失敗時は一時ファイルを掃除（既存CSVは無傷）
    try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch (_) { /* noop */ }
    console.error('アップロードエラー:', err);
    return res.status(500).json({ ok: false, errors: [`サーバーエラー: ${err.message}`] });
  }
});

module.exports = router;
