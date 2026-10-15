const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  loadAllExtract,
  loadAllExtractWithHours,
  loadAllExtractWorkDetails,
  loadFilteredRecordsFromAll,
  normalizeWorkNo,
  COL,
} = require('../../src/data/extractAll');

// テスト用の一時ディレクトリ（CSV をケースごとに書き出す）
let tmpDir;
let seq = 0;

beforeAll(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'extractall-test-'));
});

afterAll(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

/** 2次元配列を CSV 文字列に変換する（カンマ・改行・ダブルクォートを含むセルは引用符で囲む） */
function toCsv(rows) {
  return rows
    .map((cells) =>
      cells
        .map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c))
        .join(',')
    )
    .join('\n');
}

/** CSV ファイルを書き出してパスを返す（rows は先頭行がヘッダー） */
function writeCsv(rows) {
  const filePath = path.join(tmpDir, `all-${seq++}.csv`);
  fs.writeFileSync(filePath, toCsv(rows), 'utf8');
  return filePath;
}

/** 抽出データ(ALL).csv の標準ヘッダー（必要な列のみ） */
const HEADER = ['社員番号', '工番', '工番名', '時間', '工番収支区分', '10扱い', '工番別合計時間', '売上(進行基準収益含む)'];

/** ヘッダーに従って 1 行を作る（省略したセルは空文字） */
function row(values) {
  return HEADER.map((h) => (values[h] !== undefined ? values[h] : ''));
}

describe('extractAll.js ユニットテスト', () => {

  // ===== 1. COL（列名の定数） =====
  describe('COL', () => {
    test('UT-01: 正規化済みの列名定数が想定どおりであること', () => {
      expect(COL.empId).toBe('社員番号');
      expect(COL.workNo).toBe('工番');
      expect(COL.workName).toBe('工番名');
      expect(COL.hours).toBe('時間');
      expect(COL.profitSection).toBe('工番収支区分');
      expect(COL.hojiAtsukaiDiv).toBe('10扱い');
      expect(COL.totalHours).toBe('工番別合計時間');
      expect(COL.revenue).toBe('売上(進行基準収益含む)');
    });
  });

  // ===== 2. loadFilteredRecordsFromAll: 対象工番の絞り込み =====
  describe('loadFilteredRecordsFromAll()', () => {
    test('UT-02: 工番収支区分が 00 または 25、10扱いが 07 の行だけを残すこと', () => {
      const file = writeCsv([
        HEADER,
        row({ '社員番号': 'E001', '工番': 'K-1', '時間': '30', '工番収支区分': '00', '10扱い': '07' }),
        row({ '社員番号': 'E002', '工番': 'K-2', '時間': '30', '工番収支区分': '25', '10扱い': '07' }),
        row({ '社員番号': 'E003', '工番': 'K-3', '時間': '30', '工番収支区分': '10', '10扱い': '07' }),
        row({ '社員番号': 'E004', '工番': 'K-4', '時間': '30', '工番収支区分': '00', '10扱い': '01' }),
      ]);
      const { records, totalFiltered } = loadFilteredRecordsFromAll(file);
      expect(records.map((r) => r['社員番号'])).toEqual(['E001', 'E002']);
      expect(totalFiltered).toBe(2);
    });

    test('UT-03: 20 時間未満の行は対象FLG=0 と理由「20時間未満のため」を設定すること', () => {
      const file = writeCsv([
        HEADER,
        row({ '社員番号': 'E001', '工番': 'K-1', '時間': '19.5', '工番収支区分': '00', '10扱い': '07' }),
      ]);
      const [rec] = loadFilteredRecordsFromAll(file).records;
      expect(rec['対象FLG']).toBe('0');
      expect(rec['対象外理由']).toBe('20時間未満のため');
    });

    test('UT-04: 20 時間ちょうどは対象（対象FLG=1）として扱うこと（境界値）', () => {
      const file = writeCsv([
        HEADER,
        row({ '社員番号': 'E001', '工番': 'K-1', '時間': '20', '工番収支区分': '00', '10扱い': '07' }),
      ]);
      const [rec] = loadFilteredRecordsFromAll(file).records;
      expect(rec['対象FLG']).toBe('1');
      expect(rec['対象外理由']).toBe('');
    });

    test('UT-05: 時間の桁区切り・全角スペースを除いて判定すること', () => {
      const file = writeCsv([
        HEADER,
        row({ '社員番号': 'E001', '工番': 'K-1', '時間': '1,025.5', '工番収支区分': '00', '10扱い': '07' }),
        row({ '社員番号': 'E002', '工番': 'K-2', '時間': '1　5', '工番収支区分': '00', '10扱い': '07' }),
      ]);
      const [a, b] = loadFilteredRecordsFromAll(file).records;
      expect(a['対象FLG']).toBe('1');
      expect(b['対象FLG']).toBe('0'); // "15" として判定され 20 時間未満
    });

    test('UT-06: 時間が空・数値化できない場合は 0 時間として扱い、対象外にすること', () => {
      const file = writeCsv([
        HEADER,
        row({ '社員番号': 'E001', '工番': 'K-1', '時間': '', '工番収支区分': '00', '10扱い': '07' }),
        row({ '社員番号': 'E002', '工番': 'K-2', '時間': 'abc', '工番収支区分': '00', '10扱い': '07' }),
      ]);
      const records = loadFilteredRecordsFromAll(file).records;
      expect(records).toHaveLength(2);
      expect(records.every((r) => r['対象FLG'] === '0')).toBe(true);
    });

    test('UT-07: 負の時間は 20 時間未満として対象外にすること', () => {
      const file = writeCsv([
        HEADER,
        row({ '社員番号': 'E001', '工番': 'K-1', '時間': '-5', '工番収支区分': '00', '10扱い': '07' }),
      ]);
      expect(loadFilteredRecordsFromAll(file).records[0]['対象FLG']).toBe('0');
    });

    test('UT-08: 対象FLG が CSV に既にある場合、20 時間以上なら既存の値を保持すること', () => {
      const file = writeCsv([
        ['社員番号', '工番', '時間', '工番収支区分', '10扱い', '対象FLG', '対象外理由'],
        ['E001', 'K-1', '30', '00', '07', '0', '手動理由'],
      ]);
      const [rec] = loadFilteredRecordsFromAll(file).records;
      expect(rec['対象FLG']).toBe('0');
      expect(rec['対象外理由']).toBe('手動理由');
    });

    test('UT-09: 20 時間未満の場合は CSV の対象外理由より「20時間未満のため」を優先すること', () => {
      const file = writeCsv([
        ['社員番号', '工番', '時間', '工番収支区分', '10扱い', '対象FLG', '対象外理由'],
        ['E001', 'K-1', '5', '00', '07', '1', '別の理由'],
      ]);
      const [rec] = loadFilteredRecordsFromAll(file).records;
      expect(rec['対象FLG']).toBe('0');
      expect(rec['対象外理由']).toBe('20時間未満のため');
    });

    test('UT-10: ヘッダーの改行（"10\\n扱い" など）は正規化されて列を認識すること', () => {
      const file = writeCsv([
        ['社員番号', '工番', '時間', '工番収支区分', '10\n扱い'],
        ['E001', 'K-1', '30', '00', '07'],
      ]);
      expect(loadFilteredRecordsFromAll(file).records).toHaveLength(1);
    });

    test('UT-11: 対象となる行が無い場合は空配列を返すこと', () => {
      const file = writeCsv([HEADER]);
      expect(loadFilteredRecordsFromAll(file)).toEqual({ records: [], totalFiltered: 0 });
    });

    test('UT-12: 加工した行は元の値（時間など）を保持し、対象FLG などを追加すること', () => {
      const file = writeCsv([
        HEADER,
        row({ '社員番号': 'E001', '工番': 'K-1', '時間': '5', '工番収支区分': '00', '10扱い': '07' }),
      ]);
      const { records } = loadFilteredRecordsFromAll(file);
      expect(records[0]['対象FLG']).toBe('0');
      expect(records[0]['時間']).toBe('5');
    });
  });

  // ===== 3. loadAllExtract: 社員 → 工番一覧 =====
  describe('loadAllExtract()', () => {
    test('UT-13: 社員番号ごとに工番と工番名の一覧を作ること（出現順）', () => {
      const file = writeCsv([
        HEADER,
        row({ '社員番号': 'E001', '工番': 'K-1', '工番名': '案件A' }),
        row({ '社員番号': 'E001', '工番': 'K-2', '工番名': '案件B' }),
        row({ '社員番号': 'E002', '工番': 'K-3', '工番名': '案件C' }),
      ]);
      const map = loadAllExtract(file);
      expect(map.get('E001')).toEqual([
        { 工番: 'K-1', 工番名: '案件A' },
        { 工番: 'K-2', 工番名: '案件B' },
      ]);
      expect(map.get('E002')).toEqual([{ 工番: 'K-3', 工番名: '案件C' }]);
    });

    test('UT-14: 同一社員内で工番が重複する場合は最初の 1 件のみ採用すること', () => {
      const file = writeCsv([
        HEADER,
        row({ '社員番号': 'E001', '工番': 'K-1', '工番名': '最初' }),
        row({ '社員番号': 'E001', '工番': 'K-1', '工番名': '後' }),
      ]);
      expect(loadAllExtract(file).get('E001')).toEqual([{ 工番: 'K-1', 工番名: '最初' }]);
    });

    test('UT-15: 社員番号・工番が空の行は除外すること', () => {
      const file = writeCsv([
        HEADER,
        row({ '社員番号': '', '工番': 'K-1' }),
        row({ '社員番号': 'E001', '工番': '' }),
      ]);
      expect(loadAllExtract(file).size).toBe(0);
    });

    test('UT-16: 前後の空白を除去し、工番名が無い場合は空文字とすること', () => {
      const file = writeCsv([
        HEADER,
        row({ '社員番号': ' E001 ', '工番': ' K-1 ', '工番名': ' ' }),
      ]);
      expect(loadAllExtract(file).get('E001')).toEqual([{ 工番: 'K-1', 工番名: '' }]);
    });

    test('UT-17: 工番は表記を統一して登録すること（全角ハイフンは半角の - になる）', () => {
      const file = writeCsv([
        HEADER,
        row({ '社員番号': 'E001', '工番': 'K－1' }),
      ]);
      expect(loadAllExtract(file).get('E001')[0].工番).toBe('K-1');
    });

    test('UT-18: 空の CSV（ヘッダーのみ）の場合は空の Map を返すこと', () => {
      expect(loadAllExtract(writeCsv([HEADER])).size).toBe(0);
    });
  });

  // ===== 4. 【廃止】loadOutOfScopeReasons（抽出データ.csv を読むため廃止） =====
  describe('【廃止】loadOutOfScopeReasons()', () => {
    test.todo('UT-19: 【廃止】社員・工番ごとの対象外理由を返す（抽出データ.csv の廃止に伴い関数を削除）');
    test.todo('UT-20: 【廃止】同じ社員・工番が重複する場合は最初の理由を採用（関数削除）');
    test.todo('UT-21: 【廃止】理由が空の行も空文字で登録（関数削除）');
    test.todo('UT-22: 【廃止】対象外理由の列が無い CSV は空文字（関数削除）');
    test.todo('UT-23: 【廃止】社員番号・工番が空の行は除外（関数削除）');
  });

  // ===== 5. loadAllExtractWithHours: 社員 → (工番 → {工番名, 時間}) =====
  describe('loadAllExtractWithHours()', () => {
    test('UT-24: 社員・工番ごとの工番名と時間を返すこと（時間は数値）', () => {
      const file = writeCsv([
        HEADER,
        row({ '社員番号': 'E001', '工番': 'K-1', '工番名': '案件A', '時間': '12.5' }),
      ]);
      expect(loadAllExtractWithHours(file).get('E001').get('K-1')).toEqual({ 工番名: '案件A', 時間: 12.5 });
    });

    test('UT-25: 工番のハイフン（－ ～ ‐ − ‑）を標準の - に統一して登録すること', () => {
      const file = writeCsv([
        HEADER,
        row({ '社員番号': 'E001', '工番': 'K－1' }),
        row({ '社員番号': 'E001', '工番': 'K～2' }),
        row({ '社員番号': 'E001', '工番': 'K‐3' }),
        row({ '社員番号': 'E001', '工番': 'K−4' }),
        row({ '社員番号': 'E001', '工番': 'K‑5' }),
      ]);
      const works = loadAllExtractWithHours(file).get('E001');
      expect([...works.keys()]).toEqual(['K-1', 'K-2', 'K-3', 'K-4', 'K-5']);
    });

    test('UT-25b: ASCII のチルダ（~）は正規化の対象外であること（現行仕様）', () => {
      const file = writeCsv([
        HEADER,
        row({ '社員番号': 'E001', '工番': 'K~3' }),
      ]);
      expect(loadAllExtractWithHours(file).get('E001').has('K~3')).toBe(true);
    });

    test('UT-26: 正規化後に同じ工番になる重複は最初の 1 件を採用すること', () => {
      const file = writeCsv([
        HEADER,
        row({ '社員番号': 'E001', '工番': 'K－1', '時間': '1' }),
        row({ '社員番号': 'E001', '工番': 'K-1', '時間': '99' }),
      ]);
      const work = loadAllExtractWithHours(file).get('E001').get('K-1');
      expect(work.時間).toBe(1);
    });

    test('UT-27: 時間の桁区切りを除去し、数値化できない場合は 0 とすること', () => {
      const file = writeCsv([
        HEADER,
        row({ '社員番号': 'E001', '工番': 'K-1', '時間': '1,234.5' }),
        row({ '社員番号': 'E001', '工番': 'K-2', '時間': 'abc' }),
        row({ '社員番号': 'E001', '工番': 'K-3', '時間': '' }),
      ]);
      const works = loadAllExtractWithHours(file).get('E001');
      expect(works.get('K-1').時間).toBe(1234.5);
      expect(works.get('K-2').時間).toBe(0);
      expect(works.get('K-3').時間).toBe(0);
    });

    test('UT-28: 時間の先頭の数字部分だけを読むこと（parseFloat の仕様・現行仕様）', () => {
      const file = writeCsv([
        HEADER,
        row({ '社員番号': 'E001', '工番': 'K-1', '時間': '12時間' }),
      ]);
      expect(loadAllExtractWithHours(file).get('E001').get('K-1').時間).toBe(12);
    });

    test('UT-29: 社員番号・工番が空の行は除外すること', () => {
      const file = writeCsv([
        HEADER,
        row({ '社員番号': '', '工番': 'K-1' }),
        row({ '社員番号': 'E001', '工番': '' }),
      ]);
      expect(loadAllExtractWithHours(file).size).toBe(0);
    });
  });

  // ===== 6. loadAllExtractWorkDetails: 工番 → 詳細 =====
  describe('loadAllExtractWorkDetails()', () => {
    test('UT-30: 工番ごとの収支区分・工番別合計時間・売上・工番名を返すこと', () => {
      const file = writeCsv([
        HEADER,
        row({ '工番': 'K-1', '工番名': '案件A', '工番収支区分': '25', '工番別合計時間': '120', '売上(進行基準収益含む)': '500000' }),
      ]);
      expect(loadAllExtractWorkDetails(file).get('K-1')).toEqual({
        profitSection: '25',
        totalHours: 120,
        revenue: 500000,
        workName: '案件A',
      });
    });

    test('UT-31: 工番の重複は最初の 1 件を採用すること（社員が違っても工番単位）', () => {
      const file = writeCsv([
        HEADER,
        row({ '社員番号': 'E001', '工番': 'K-1', '工番名': '最初', '工番別合計時間': '10' }),
        row({ '社員番号': 'E002', '工番': 'K-1', '工番名': '後', '工番別合計時間': '99' }),
      ]);
      const map = loadAllExtractWorkDetails(file);
      expect(map.size).toBe(1);
      expect(map.get('K-1').workName).toBe('最初');
      expect(map.get('K-1').totalHours).toBe(10);
    });

    test('UT-32: 工番のハイフンを正規化して登録すること', () => {
      const file = writeCsv([
        HEADER,
        row({ '工番': 'K－1' }),
      ]);
      expect(loadAllExtractWorkDetails(file).has('K-1')).toBe(true);
    });

    test('UT-33: 数値の桁区切り・空白を除去し、数値化できない場合は 0 とすること', () => {
      const file = writeCsv([
        HEADER,
        row({ '工番': 'K-1', '工番別合計時間': '1,200', '売上(進行基準収益含む)': 'abc' }),
      ]);
      const detail = loadAllExtractWorkDetails(file).get('K-1');
      expect(detail.totalHours).toBe(1200);
      expect(detail.revenue).toBe(0);
    });

    test('UT-34: 工番が空の行は除外すること', () => {
      const file = writeCsv([
        HEADER,
        row({ '工番': '', '工番名': '無名' }),
      ]);
      expect(loadAllExtractWorkDetails(file).size).toBe(0);
    });
  });
  // ===== 7. 工番の表記統一（全関数で共通） =====
  describe('工番の表記統一（normalizeWorkNo と各読込関数）', () => {
    test('UT-35: normalizeWorkNo は前後の空白を除去すること', () => {
      expect(normalizeWorkNo('  K-1  ')).toBe('K-1');
    });

    test('UT-36: normalizeWorkNo は対象の 5 種類のハイフン類を半角の - に統一すること', () => {
      expect(normalizeWorkNo('K－1')).toBe('K-1');
      expect(normalizeWorkNo('K～1')).toBe('K-1');
      expect(normalizeWorkNo('K‐1')).toBe('K-1');
      expect(normalizeWorkNo('K−1')).toBe('K-1');
      expect(normalizeWorkNo('K‑1')).toBe('K-1');
    });

    test('UT-37: normalizeWorkNo は半角チルダ・半角ダッシュ・長音記号を変更しないこと', () => {
      expect(normalizeWorkNo('K~1')).toBe('K~1');
      expect(normalizeWorkNo('K–1')).toBe('K–1');
      expect(normalizeWorkNo('Kー1')).toBe('Kー1');
    });

    test('UT-38: normalizeWorkNo は null・undefined を空文字、数値を文字列として扱うこと', () => {
      expect(normalizeWorkNo(null)).toBe('');
      expect(normalizeWorkNo(undefined)).toBe('');
      expect(normalizeWorkNo(100)).toBe('100');
    });

    test.todo('UT-39: 【廃止】loadOutOfScopeReasons は工番を統一したキーで登録する（関数削除）');

    test('UT-40: loadAllExtract で表記違いの同一工番は 1 件にまとめること', () => {
      const file = writeCsv([
        HEADER,
        row({ '社員番号': 'E001', '工番': 'K－1', '工番名': '最初' }),
        row({ '社員番号': 'E001', '工番': 'K-1', '工番名': '後' }),
      ]);
      expect(loadAllExtract(file).get('E001')).toEqual([{ 工番: 'K-1', 工番名: '最初' }]);
    });

    test('UT-41: loadAllExtractWorkDetails の工番キーは loadAllExtractWithHours と同じ表記になること', () => {
      const file = writeCsv([
        HEADER,
        row({ '社員番号': 'E001', '工番': 'K～2', '時間': '5' }),
      ]);
      expect(loadAllExtractWorkDetails(file).has('K-2')).toBe(true);
      expect(loadAllExtractWithHours(file).get('E001').has('K-2')).toBe(true);
    });

    test('UT-42: loadFilteredRecordsFromAll は工番を統一し、他の列は元の値のまま返すこと', () => {
      const file = writeCsv([
        HEADER,
        row({ '社員番号': 'E001', '工番': 'K－1', '工番名': '案件A－B', '時間': '30', '工番収支区分': '00', '10扱い': '07' }),
      ]);
      const [rec] = loadFilteredRecordsFromAll(file).records;
      expect(rec['工番']).toBe('K-1');
      expect(rec['工番名']).toBe('案件A－B');
      expect(rec['時間']).toBe('30');
    });
  });
});
