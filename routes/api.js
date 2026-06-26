'use strict';

const express = require('express');
const { getRanking, reload } = require('../src/rankingService');

const router = express.Router();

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

module.exports = router;
