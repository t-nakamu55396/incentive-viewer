const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  loadMasters,
  loadMastersFromJson,
  loadMastersAuto,
  validateMastersJson,
} = require('../../src/data/masters');
const { qualityPt, scalePt } = require('../../src/scoring/rules');

// テスト用の一時ディレクトリ（ケースごとに専用サブディレクトリを作る）
let tmpRoot;
let seq = 0;

beforeAll(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'masters-test-'));
});

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

/** ケース専用の空ディレクトリを作成して返す */
function freshDir() {
  const dir = path.join(tmpRoot, `case-${seq++}`);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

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

/** 縦積み基準CSVを書き出してパスを返す */
function writeCsv(rows) {
  const filePath = path.join(freshDir(), '基準pt.csv');
  fs.writeFileSync(filePath, toCsv(rows), 'utf8');
  return filePath;
}

/** JSON マスタを書き出す */
function writeJson(dir, name, obj) {
  fs.writeFileSync(path.join(dir, name), JSON.stringify(obj), 'utf8');
}

// 実運用の基準pt.csv と同じ縦積みレイアウト（マーカー行がそのセクションの見出し行を兼ねる）
const STANDARD_ROWS = [
  ['', '品質（対工期進捗率）', '', '', 'Pt'],
  ['', '120.00%', '～', '以上', '100'],
  ['', '110.00%', '～', '119.99%', '80'],
  ['', '104.00%', '～', '109.99%', '60'],
  ['', '98.00%', '～', '103.99%', '40'],
  ['', '未満', '～', '97.99%', '0'],
  ['', '規模', 'Pt', '', ''],
  ['', '20,000,000', '70', '', ''],
  ['', '10,000,000', '50', '', ''],
  ['', '500,000', '5', '', ''],
  ['', '500,000未満', '0', '', ''],
  ['', '部署ＣＤ', '部署名', '', ''],
  ['', 'GB20', 'デジ開・プロ・プロ', '', ''],
  ['', 'HC10', ' 営業２ ', '', ''],
  ['', '', '', '', ''],
  ['', '賞判定', '賞名', '賞キー', ''],
  ['', '1', 'トップ賞', 'top', ''],
  ['', '16', '金賞', 'gold', ''],
  ['', '以上', '支給無し', 'none', ''],
];

// JSON マスタ（実運用と同じ形式）
const JSON_QUALITY = {
  version: '1.0',
  items: [
    { id: 'q1', label: '120.00%以上', lowerBound: 120, point: 100 },
    { id: 'q2', label: '97.99%未満', lowerBound: null, point: 0 },
  ],
};
const JSON_SCALE = {
  version: '1.0',
  items: [
    { id: 's1', label: '20,000,000円以上', lowerBound: 20000000, point: 70 },
    { id: 's2', label: '500,000円未満', lowerBound: null, point: 0 },
  ],
};
const JSON_DEPARTMENT = {
  version: '1.0',
  items: [{ id: 'd1', deptCd: 'GB20', deptName: 'デジ開・プロ・プロ' }],
};
const JSON_AWARD = {
  version: '1.0',
  items: [
    { id: 'a1', awardName: 'トップ賞', awardKey: 'top', maxRank: 1 },
    { id: 'a2', awardName: '支給無し', awardKey: 'none', maxRank: null },
  ],
};

/** JSON マスタ一式（4ファイル）を書き出す */
function writeAllJson(dir) {
  writeJson(dir, 'quality_point_master.json', JSON_QUALITY);
  writeJson(dir, 'scale_point_master.json', JSON_SCALE);
  writeJson(dir, 'department_master.json', JSON_DEPARTMENT);
  writeJson(dir, 'award_master.json', JSON_AWARD);
  return dir;
}

describe('masters.js ユニットテスト', () => {

  // ===== 1. loadMasters: 縦積み基準CSV の読み込み =====
  describe('loadMasters()（縦積みCSV）', () => {
    test('UT-01: 4 セクションをそれぞれ分解して返すこと', () => {
      const result = loadMasters(writeCsv(STANDARD_ROWS));
      expect(result.quality).toHaveLength(5);
      expect(result.scale).toHaveLength(4);
      expect(result.departments).toBeInstanceOf(Map);
      expect(result.departments.size).toBe(2);
      expect(result.awards).toHaveLength(3);
    });

    test('UT-02: 品質は入力順に関係なく下限値の降順に並べ替えられること（CSV 経路）', () => {
      const rows = [
        ['', '品質', '', '', 'Pt'],
        ['', '98.00%', '～', '', '40'],
        ['', '120.00%', '～', '', '100'],
        ['', '104.00%', '～', '', '60'],
        ['', '規模', 'Pt', '', ''],
      ];
      const { quality } = loadMasters(writeCsv(rows));
      expect(quality.map((q) => q.lowerBound)).toEqual([120, 104, 98]);
    });

    test('UT-03: 「未満」の行は lowerBound が -Infinity となり、末尾に並ぶこと', () => {
      const { quality } = loadMasters(writeCsv(STANDARD_ROWS));
      const last = quality[quality.length - 1];
      expect(last.lowerBound).toBe(-Infinity);
      expect(last.pt).toBe(0);
    });

    test('UT-04: 品質の範囲ラベルは先頭「以上」・中間「〜」・末尾「未満」の形式になること', () => {
      const { quality } = loadMasters(writeCsv(STANDARD_ROWS));
      expect(quality.map((q) => q.label)).toEqual([
        '120.00%以上',
        '110.00%〜119.99%',
        '104.00%〜109.99%',
        '98.00%〜103.99%',
        '97.99%未満',
      ]);
    });

    test('UT-05: Pt が数値でない品質行は除外されること', () => {
      const rows = [
        ['', '品質', '', '', 'Pt'],
        ['', '120.00%', '～', '', '100'],
        ['', '110.00%', '～', '', '#N/A'],
        ['', '規模', 'Pt', '', ''],
      ];
      const { quality } = loadMasters(writeCsv(rows));
      expect(quality).toHaveLength(1);
      expect(quality[0].pt).toBe(100);
    });

    test('UT-06: 規模は金額（カンマ区切り）を数値化し、降順に並べ替えること', () => {
      const { scale } = loadMasters(writeCsv(STANDARD_ROWS));
      expect(scale.map((s) => s.lowerBound)).toEqual([20000000, 10000000, 500000, -Infinity]);
      expect(scale.map((s) => s.pt)).toEqual([70, 50, 5, 0]);
    });

    test('UT-07: 規模のラベルは「円以上」、「未満」行は最低の有限下限値を用いた「円未満」になること', () => {
      const { scale } = loadMasters(writeCsv(STANDARD_ROWS));
      expect(scale.map((s) => s.label)).toEqual([
        '20,000,000円以上',
        '10,000,000円以上',
        '500,000円以上',
        '500,000円未満',
      ]);
    });

    test('UT-08: 部署は部署コードをキーに Map 化し、部署名の前後空白を除去すること', () => {
      const { departments } = loadMasters(writeCsv(STANDARD_ROWS));
      expect(departments.get('GB20')).toBe('デジ開・プロ・プロ');
      expect(departments.get('HC10')).toBe('営業２');
    });

    test('UT-09: 部署コードまたは部署名が空の行は除外されること', () => {
      // STANDARD_ROWS には空行（部署コード・名称とも空）が含まれている
      const { departments } = loadMasters(writeCsv(STANDARD_ROWS));
      expect(departments.has('')).toBe(false);
      expect(departments.size).toBe(2);
    });

    test('UT-10: 賞判定は順位上限の昇順に並び、「以上」の行は maxRank が Infinity になること', () => {
      const { awards } = loadMasters(writeCsv(STANDARD_ROWS));
      expect(awards).toEqual([
        { maxRank: 1, 賞: 'トップ賞', 賞キー: 'top' },
        { maxRank: 16, 賞: '金賞', 賞キー: 'gold' },
        { maxRank: Infinity, 賞: '支給無し', 賞キー: 'none' },
      ]);
    });

    test('UT-11: 賞名または賞キーが欠けている賞判定行は除外されること', () => {
      const rows = [
        ...STANDARD_ROWS.slice(0, 16),
        ['', '50', '欠損賞', '', ''],
        ['', '1', 'トップ賞', 'top', ''],
      ];
      const { awards } = loadMasters(writeCsv(rows));
      expect(awards.map((a) => a.賞)).toEqual(['トップ賞']);
    });

    test('UT-12: 賞判定セクションがない旧レイアウトでは awards が空配列になり、部署は末尾まで読むこと', () => {
      const rows = STANDARD_ROWS.slice(0, 15);
      const result = loadMasters(writeCsv(rows));
      expect(result.awards).toEqual([]);
      expect(result.departments.get('HC10')).toBe('営業２');
    });

    test('UT-13: 存在しないファイルを指定すると例外を投げること', () => {
      expect(() => loadMasters(path.join(freshDir(), 'nothing.csv'))).toThrow();
    });
  });

  // ===== 2. loadMastersFromJson: JSON マスタの読み込み =====
  describe('loadMastersFromJson()（JSON マスタ）', () => {
    test('UT-14: 4 ファイルを読み込み、JSON → 内部形式に変換すること', () => {
      const result = loadMastersFromJson(writeAllJson(freshDir()));
      expect(result.quality).toEqual([
        { lowerBound: 120, pt: 100, label: '120.00%以上' },
        { lowerBound: -Infinity, pt: 0, label: '97.99%未満' },
      ]);
      expect(result.scale).toEqual([
        { lowerBound: 20000000, pt: 70, label: '20,000,000円以上' },
        { lowerBound: -Infinity, pt: 0, label: '500,000円未満' },
      ]);
      expect(result.departments).toEqual(new Map([['GB20', 'デジ開・プロ・プロ']]));
      expect(result.awards).toEqual([
        { maxRank: 1, 賞: 'トップ賞', 賞キー: 'top' },
        { maxRank: Infinity, 賞: '支給無し', 賞キー: 'none' },
      ]);
    });

    test('UT-15: JSON の並び順に関係なく下限値の降順に並べ替えること（逆順の JSON でも区分判定が正しい）', () => {
      const dir = freshDir();
      writeJson(dir, 'quality_point_master.json', {
        items: [
          { lowerBound: 98, point: 40, label: 'b' },
          { lowerBound: 120, point: 100, label: 'a' },
          { lowerBound: null, point: 0, label: 'c' },
          { lowerBound: 110, point: 80, label: 'd' },
        ],
      });
      const { quality } = loadMastersFromJson(dir);
      expect(quality.map((q) => q.lowerBound)).toEqual([120, 110, 98, -Infinity]);
      expect(quality.map((q) => q.label)).toEqual(['a', 'd', 'b', 'c']);
    });

    test('UT-15b: 逆順の JSON を読み込んでも、区分判定（qualityPt / scalePt）の結果が正しいこと', () => {
      const dir = freshDir();
      writeJson(dir, 'quality_point_master.json', {
        items: [
          { lowerBound: null, point: 0, label: '未満' },
          { lowerBound: 98, point: 40, label: '98%' },
          { lowerBound: 110, point: 80, label: '110%' },
          { lowerBound: 120, point: 100, label: '120%' },
        ],
      });
      writeJson(dir, 'scale_point_master.json', {
        items: [
          { lowerBound: 1000000, point: 10, label: '100万' },
          { lowerBound: null, point: 0, label: '未満' },
          { lowerBound: 3000000, point: 30, label: '300万' },
        ],
      });
      const { quality, scale } = loadMastersFromJson(dir);
      expect(qualityPt(110, quality)).toBe(80);
      expect(qualityPt(97, quality)).toBe(0);
      expect(scalePt(3000000, scale)).toBe(30);
      expect(scalePt(2000000, scale)).toBe(10);
      expect(scalePt(-1, scale)).toBe(0);
    });

    test('UT-15c: 並べ替えは元のオブジェクトを変更せず、同じ下限値が複数あっても例外にならないこと', () => {
      const dir = freshDir();
      const input = [
        { lowerBound: null, point: 0, label: 'x' },
        { lowerBound: null, point: 0, label: 'y' },
        { lowerBound: 50, point: 5, label: 'z' },
      ];
      writeJson(dir, 'quality_point_master.json', { items: input });
      const { quality } = loadMastersFromJson(dir);
      expect(quality.map((q) => q.lowerBound)).toEqual([50, -Infinity, -Infinity]);
    });

    test('UT-16: 品質ファイルが無い場合は quality を空配列とし、警告を出して他のマスタは読み込むこと', () => {
      const dir = writeAllJson(freshDir());
      fs.rmSync(path.join(dir, 'quality_point_master.json'));
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        const result = loadMastersFromJson(dir);
        expect(result.quality).toEqual([]);
        expect(result.scale).toHaveLength(2);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('quality_point_master.json が見つかりません'));
      } finally {
        warn.mockRestore();
      }
    });

    test('UT-17: 全ファイルが無い場合も例外にせず、すべて空のマスタを返すこと', () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        const result = loadMastersFromJson(freshDir());
        expect(result).toEqual({ quality: [], scale: [], departments: new Map(), awards: [] });
      } finally {
        warn.mockRestore();
      }
    });

    test('UT-18: JSON の解析に失敗した場合はエラーを出力し、そのマスタを空として続行すること', () => {
      const dir = writeAllJson(freshDir());
      fs.writeFileSync(path.join(dir, 'scale_point_master.json'), '{ broken', 'utf8');
      const error = jest.spyOn(console, 'error').mockImplementation(() => {});
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        const result = loadMastersFromJson(dir);
        expect(result.scale).toEqual([]);
        expect(result.quality).toHaveLength(2);
        expect(error).toHaveBeenCalledWith(expect.stringContaining('scale_point_master.json 解析エラー'), expect.any(String));
      } finally {
        error.mockRestore();
        warn.mockRestore();
      }
    });

    test('UT-19: items を持たない JSON は各マスタを空配列として扱うこと', () => {
      const dir = freshDir();
      writeJson(dir, 'quality_point_master.json', { version: '1.0' });
      const { quality } = loadMastersFromJson(dir);
      expect(quality).toEqual([]);
    });

    test('UT-20: 部署コードが重複する場合は後の定義で上書きされること（Map の仕様）', () => {
      const dir = freshDir();
      writeJson(dir, 'department_master.json', {
        items: [
          { deptCd: 'GB20', deptName: '旧名称' },
          { deptCd: 'GB20', deptName: '新名称' },
        ],
      });
      const { departments } = loadMastersFromJson(dir);
      expect(departments.size).toBe(1);
      expect(departments.get('GB20')).toBe('新名称');
    });
  });

  // ===== 3. loadMastersAuto: JSON 必須の自動読み込み =====
  describe('loadMastersAuto()', () => {
    test('UT-21: JSON ディレクトリが存在しない場合は例外を投げること', () => {
      const error = jest.spyOn(console, 'error').mockImplementation(() => {});
      try {
        expect(() => loadMastersAuto(path.join(tmpRoot, 'no-such-dir'), 'unused.csv')).toThrow(
          'マスタ JSON ディレクトリが見つかりません'
        );
      } finally {
        error.mockRestore();
      }
    });

    test('UT-22: 正常な JSON があれば loadMastersFromJson と同じ結果を返し、CSV パスは使わないこと', () => {
      const dir = writeAllJson(freshDir());
      const result = loadMastersAuto(dir, path.join(tmpRoot, 'unused-path.csv'));
      expect(result).toEqual(loadMastersFromJson(dir));
    });

    test('UT-23: 検証に失敗する（品質が空）JSON の場合は例外を投げ、理由を含むこと', () => {
      const dir = writeAllJson(freshDir());
      writeJson(dir, 'quality_point_master.json', { items: [] });
      const error = jest.spyOn(console, 'error').mockImplementation(() => {});
      try {
        expect(() => loadMastersAuto(dir, 'unused.csv')).toThrow('品質マスタが空です');
      } finally {
        error.mockRestore();
      }
    });

    test('UT-24: JSON が壊れていて品質が読めない場合も、検証で例外になること', () => {
      const dir = writeAllJson(freshDir());
      fs.writeFileSync(path.join(dir, 'quality_point_master.json'), '{ broken', 'utf8');
      const error = jest.spyOn(console, 'error').mockImplementation(() => {});
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        expect(() => loadMastersAuto(dir, 'unused.csv')).toThrow('マスタJSONが不完全です');
      } finally {
        error.mockRestore();
        warn.mockRestore();
      }
    });
  });

  // ===== 4. validateMastersJson: 読み込み結果の空チェック =====
  describe('validateMastersJson()', () => {
    const fullMasters = () => ({
      quality: [{ lowerBound: 0, pt: 0, label: 'x' }],
      scale: [{ lowerBound: 0, pt: 0, label: 'x' }],
      departments: new Map([['GB20', 'デジ開']]),
      awards: [{ maxRank: Infinity, 賞: '支給無し', 賞キー: 'none' }],
    });

    test('UT-25: 4 種類すべてが揃っている場合は ok になること', () => {
      expect(validateMastersJson(fullMasters())).toEqual({ ok: true, errors: [] });
    });

    test('UT-26: 品質が空の場合はエラーになること', () => {
      const masters = { ...fullMasters(), quality: [] };
      expect(validateMastersJson(masters).errors).toEqual([
        '❌ 品質マスタが空です。quality_point_master.json を確認してください。',
      ]);
    });

    test('UT-27: 規模が空の場合はエラーになること', () => {
      const masters = { ...fullMasters(), scale: [] };
      expect(validateMastersJson(masters).errors).toEqual([
        '❌ 規模マスタが空です。scale_point_master.json を確認してください。',
      ]);
    });

    test('UT-28: 部署が空（Map のサイズ 0）の場合はエラーになること', () => {
      const masters = { ...fullMasters(), departments: new Map() };
      expect(validateMastersJson(masters).errors).toEqual([
        '❌ 部署マスタが空です。department_master.json を確認してください。',
      ]);
    });

    test('UT-29: 部署が未定義の場合もエラーになり、例外にならないこと', () => {
      const masters = { ...fullMasters(), departments: undefined };
      const result = validateMastersJson(masters);
      expect(result.ok).toBe(false);
      expect(result.errors[0]).toMatch(/部署マスタが空です/);
    });

    test('UT-30: 賞判定が空の場合はエラーになること', () => {
      const masters = { ...fullMasters(), awards: [] };
      expect(validateMastersJson(masters).errors).toEqual([
        '❌ 賞判定マスタが空です。award_master.json を確認してください。',
      ]);
    });

    test('UT-31: 4 種類すべてが空の場合は 4 件のエラーをすべて返すこと', () => {
      const result = validateMastersJson({ quality: [], scale: [], departments: new Map(), awards: [] });
      expect(result.ok).toBe(false);
      expect(result.errors).toHaveLength(4);
    });
  });
});

// ===== 賞マスタの昇順化（UT-32）: 判定（awardForRank）は maxRank の昇順が前提 =====
describe('loadMastersFromJson()（賞マスタの並び順）', () => {
  test('UT-32: 賞マスタが昇順でなくても、読み込み時に maxRank の昇順に並べること', () => {
    const dir = writeAllJson(freshDir());
    writeJson(dir, 'award_master.json', {
      items: [
        { id: 'a2', awardName: '金賞', awardKey: 'gold', maxRank: 16 },
        { id: 'a1', awardName: 'トップ賞', awardKey: 'top', maxRank: 1 },
        { id: 'a3', awardName: '支給無し', awardKey: 'none', maxRank: null },
      ],
    });
    const { awards } = loadMastersFromJson(dir);
    expect(awards.map((a) => a.賞キー)).toEqual(['top', 'gold', 'none']);
  });
});
