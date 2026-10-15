const {
  buildDepartmentSummary,
  AWARD_KEYS,
} = require('../../src/scoring/departmentSummary');

/** ランキング 1 行（buildRanking の戻り値の必要項目のみ） */
const row = (部署CD, 賞キー, 合計, 部署名 = undefined) => ({ 部署CD, 賞キー, 合計, 部署名 });

/** 部署マスタ（登録順）を Map で作る */
const masterOf = (entries) => ({ departments: new Map(entries) });

const MASTER_DEPTS = [
  ['GB20', 'デジ開・プロ・プロ'],
  ['HC10', 'デジ開・グル・推進'],
  ['KB10', '事業・シス・開発晴'],
];

/** 結果配列から部署CDで 1 件取り出す */
const pick = (list, code) => list.find((d) => d.部署CD === code);

describe('departmentSummary.js ユニットテスト', () => {

  // ===== 1. 定数 =====
  describe('AWARD_KEYS', () => {
    test('UT-01: 賞キーは表示順（top → gold → silver → bronze → expect → none）で定義されていること', () => {
      expect(AWARD_KEYS).toEqual(['top', 'gold', 'silver', 'bronze', 'expect', 'none']);
    });
  });

  // ===== 2. 部署の枠組み（マスタ定義・対象者0名の部署） =====
  describe('マスタ定義の部署による枠組み', () => {
    test('UT-02: マスタに定義された部署は対象者がいなくても全件出力されること', () => {
      const result = buildDepartmentSummary([], masterOf(MASTER_DEPTS));
      expect(result.map((d) => d.部署CD)).toEqual(['GB20', 'HC10', 'KB10']);
    });

    test('UT-03: 対象者0名の部署は全数値が 0 になり、割り算で例外にならないこと', () => {
      const result = buildDepartmentSummary([], masterOf(MASTER_DEPTS));
      expect(result[0]).toEqual({
        部署CD: 'GB20',
        部署名: 'デジ開・プロ・プロ',
        対象人数: 0,
        賞: { top: 0, gold: 0, silver: 0, bronze: 0, expect: 0, none: 0 },
        総ポイント: 0,
        対象比率: 0,
        受賞者数: 0,
        受賞者比率: 0,
        部署全体比率: 0,
      });
    });

    test('UT-04: 部署名はマスタの名称を使い、ランキング側の部署名より優先されること', () => {
      const ranking = [row('GB20', 'top', 100, '別名称')];
      const result = buildDepartmentSummary(ranking, masterOf(MASTER_DEPTS));
      expect(pick(result, 'GB20').部署名).toBe('デジ開・プロ・プロ');
    });
  });

  // ===== 3. 集計（人数・賞・ポイント） =====
  describe('集計値', () => {
    test('UT-05: 対象人数は部署ごとに件数を数え、賞はキーごとに数えること', () => {
      const ranking = [
        row('GB20', 'top', 50),
        row('GB20', 'gold', 40),
        row('GB20', 'none', 0),
        row('HC10', 'none', 10),
      ];
      const result = buildDepartmentSummary(ranking, masterOf(MASTER_DEPTS));
      const gb = pick(result, 'GB20');
      expect(gb.対象人数).toBe(3);
      expect(gb.賞).toEqual({ top: 1, gold: 1, silver: 0, bronze: 0, expect: 0, none: 1 });
    });

    test('UT-06: 総ポイントは部署ごとの合計で、小数第 2 位に丸められること', () => {
      const ranking = [row('GB20', 'top', 0.1), row('GB20', 'gold', 0.2)];
      const result = buildDepartmentSummary(ranking, masterOf(MASTER_DEPTS));
      expect(pick(result, 'GB20').総ポイント).toBe(0.3);
    });

    test('UT-07: 賞キーが不明・欠損の場合は none に数えられること', () => {
      const ranking = [row('GB20', 'platinum', 1), row('GB20', undefined, 1), row('GB20', null, 1)];
      const result = buildDepartmentSummary(ranking, masterOf(MASTER_DEPTS));
      expect(pick(result, 'GB20').賞.none).toBe(3);
    });

    test('UT-08: 合計が数値化できない（文字列・null・undefined）場合は 0 として加算されること', () => {
      const ranking = [row('GB20', 'top', 'abc'), row('GB20', 'gold', null), row('GB20', 'gold', undefined), row('GB20', 'gold', 5)];
      const result = buildDepartmentSummary(ranking, masterOf(MASTER_DEPTS));
      expect(pick(result, 'GB20').総ポイント).toBe(5);
    });

    test('UT-09: 部署CD の前後空白は除去して集計すること。空の部署CD の行は部署に計上されないこと', () => {
      const ranking = [row(' GB20 ', 'top', 10), row('', 'top', 10), row(undefined, 'top', 10)];
      const result = buildDepartmentSummary(ranking, masterOf(MASTER_DEPTS));
      expect(pick(result, 'GB20').対象人数).toBe(1);
      expect(result.reduce((s, d) => s + d.対象人数, 0)).toBe(1);
    });
  });

  // ===== 4. 比率 =====
  describe('比率', () => {
    test('UT-10: 対象比率は全対象者（ranking の件数）に対する部署の人数の割合（小数第 1 位）であること', () => {
      const ranking = [row('GB20', 'top', 1), row('GB20', 'none', 1), row('HC10', 'none', 1)];
      const result = buildDepartmentSummary(ranking, masterOf(MASTER_DEPTS));
      expect(pick(result, 'GB20').対象比率).toBe(66.7);
      expect(pick(result, 'HC10').対象比率).toBe(33.3);
    });

    test('UT-11: 受賞者は none 以外の賞を受けた人で、受賞者比率は部署内の対象人数に対する割合であること', () => {
      const ranking = [
        row('GB20', 'top', 1),
        row('GB20', 'expect', 1),
        row('GB20', 'none', 1),
        row('GB20', 'none', 1),
      ];
      const result = buildDepartmentSummary(ranking, masterOf(MASTER_DEPTS));
      const gb = pick(result, 'GB20');
      expect(gb.受賞者数).toBe(2);
      expect(gb.受賞者比率).toBe(50);
    });

    test('UT-12: 部署全体比率は全部署の受賞者数に対するその部署の受賞者数の割合であること', () => {
      const ranking = [
        row('GB20', 'top', 1),
        row('GB20', 'gold', 1),
        row('HC10', 'gold', 1),
        row('KB10', 'none', 1),
      ];
      const result = buildDepartmentSummary(ranking, masterOf(MASTER_DEPTS));
      expect(pick(result, 'GB20').部署全体比率).toBe(66.7);
      expect(pick(result, 'HC10').部署全体比率).toBe(33.3);
      expect(pick(result, 'KB10').部署全体比率).toBe(0);
    });

    test('UT-13: 全部署の受賞者が 0 名のとき、部署全体比率は 0 になること', () => {
      const ranking = [row('GB20', 'none', 1), row('HC10', 'none', 1)];
      const result = buildDepartmentSummary(ranking, masterOf(MASTER_DEPTS));
      expect(result.every((d) => d.部署全体比率 === 0)).toBe(true);
    });

    test('UT-14: 比率の小数は第 1 位で丸められること（1/3 → 33.3）', () => {
      const ranking = [row('GB20', 'top', 1), row('HC10', 'none', 1), row('KB10', 'none', 1)];
      const result = buildDepartmentSummary(ranking, masterOf(MASTER_DEPTS));
      expect(pick(result, 'GB20').対象比率).toBe(33.3);
    });

    test('UT-15: 比率の母数（ranking の件数）には部署CD が空の行も含まれること（現行仕様）', () => {
      const ranking = [row('GB20', 'top', 1), row('', 'top', 1)];
      const result = buildDepartmentSummary(ranking, masterOf(MASTER_DEPTS));
      expect(pick(result, 'GB20').対象比率).toBe(50);
    });
  });

  // ===== 5. マスタに無い部署 =====
  describe('マスタに無い部署', () => {
    test('UT-16: マスタに無い部署は結果に追加され、部署名はランキング側の値（前後空白除去）になること', () => {
      const ranking = [row('ZZ99', 'top', 10, '  新設部  ')];
      const result = buildDepartmentSummary(ranking, masterOf(MASTER_DEPTS));
      const zz = pick(result, 'ZZ99');
      expect(zz).toBeDefined();
      expect(zz.部署名).toBe('新設部');
      expect(zz.対象人数).toBe(1);
    });

    test('UT-17: マスタに無い部署で部署名が無い場合は部署CD を部署名として使うこと', () => {
      const ranking = [row('ZZ99', 'none', 1)];
      const result = buildDepartmentSummary(ranking, masterOf(MASTER_DEPTS));
      expect(pick(result, 'ZZ99').部署名).toBe('ZZ99');
    });
  });

  // ===== 6. 並び順 =====
  describe('並び順', () => {
    test('UT-18: マスタの登録順に並ぶこと', () => {
      const ranking = [row('KB10', 'top', 1), row('GB20', 'top', 1)];
      const result = buildDepartmentSummary(ranking, masterOf(MASTER_DEPTS));
      expect(result.map((d) => d.部署CD)).toEqual(['GB20', 'HC10', 'KB10']);
    });

    test('UT-19: マスタに無い部署はマスタ定義の部署の後に、部署CD の昇順で並ぶこと', () => {
      const ranking = [row('ZB01', 'none', 1), row('ZA01', 'none', 1), row('GB20', 'none', 1)];
      const result = buildDepartmentSummary(ranking, masterOf(MASTER_DEPTS));
      expect(result.map((d) => d.部署CD)).toEqual(['GB20', 'HC10', 'KB10', 'ZA01', 'ZB01']);
    });

    test('UT-20: 結果は総ポイントの降順ではなく、マスタ登録順で並ぶこと（総ポイント順にはならない）', () => {
      const ranking = [row('KB10', 'top', 999), row('GB20', 'top', 1)];
      const result = buildDepartmentSummary(ranking, masterOf(MASTER_DEPTS));
      expect(result[0].部署CD).toBe('GB20');
      expect(result[0].総ポイント).toBe(1);
    });
  });

  // ===== 7. 入力の境界 =====
  describe('入力の境界', () => {
    test('UT-21: ranking が空でマスタも無い場合は空配列を返すこと', () => {
      expect(buildDepartmentSummary([], { departments: new Map() })).toEqual([]);
    });

    test('UT-22: masters が未定義・departments が無い場合もマスタ無し扱いで動作すること', () => {
      const ranking = [row('GB20', 'top', 5, 'ランキング側名称')];
      const fromUndefined = buildDepartmentSummary(ranking, undefined);
      expect(fromUndefined).toHaveLength(1);
      expect(fromUndefined[0].部署名).toBe('ランキング側名称');
      expect(buildDepartmentSummary(ranking, {})).toEqual(fromUndefined);
    });

    test('UT-23: 出力の各要素は仕様どおりのキーを持つこと', () => {
      const result = buildDepartmentSummary([row('GB20', 'top', 1)], masterOf(MASTER_DEPTS));
      expect(Object.keys(pick(result, 'GB20')).sort()).toEqual(
        ['受賞者数', '受賞者比率', '対象人数', '対象比率', '部署CD', '部署名', '部署全体比率', '総ポイント', '賞'].sort()
      );
    });
  });
});
