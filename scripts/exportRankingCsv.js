'use strict';

/**
 * ============================================================
 * 【手動実行専用】本番サーバー（server.js）からは読み込まれません
 * ランキングを CSV に書き出す運用ツール。必要な時だけ手動で実行してください。
 * ============================================================
 */

const fs = require('fs');
const path = require('path');
const { getRanking } = require('../src/rankingService');

/**
 * ランキングをCSV形式で出力
 * 使用方法: node scripts/exportRankingCsv.js [出力パス]
 * デフォルト出力先: docs/ランキング一覧.csv
 */

function escapeCSV(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (str.includes('"') || str.includes(',') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function exportRankingToCsv(outputPath) {
  try {
    const ranking = getRanking().ranking;

    // CSVヘッダー
    const headers = [
      '順位',
      '社員番号',
      '社員名',
      '部署CD',
      '部署名',
      'スキルポジション',
      '品質Pt',
      '生産性Pt',
      '収益力Pt',
      '上長加点',
      '合計',
      '賞',
      '平均対工期(%)',
    ];

    // ヘッダー行
    const csvLines = [headers.map(escapeCSV).join(',')];

    // データ行
    for (const row of ranking) {
      const line = [
        row.順位,
        row.社員番号,
        row.社員名,
        row.部署CD,
        row.部署名,
        row.スキルポジション,
        row.品質,
        row.生産性,
        row.収益力,
        row.上長加点,
        row.合計,
        row.賞,
        row.平均対工期 ?? '',
      ].map(escapeCSV).join(',');
      csvLines.push(line);
    }

    // ファイル出力
    const dir = path.dirname(outputPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    fs.writeFileSync(outputPath, csvLines.join('\n'), 'utf-8');
  } catch (error) {
    console.error('エラー:', error.message);
    process.exit(1);
  }
}

const outputPath = process.argv[2] || path.join(__dirname, '..', 'docs', 'ランキング一覧.csv');
exportRankingToCsv(outputPath);
