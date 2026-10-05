/**
 * aggregate.js の isEligible 関数のテスト
 * - 対象FLGが「1」なら集計対象
 * - 「1」以外（10, 0など）は対象外
 */

const { isEligible, COL } = require('../src/scoring/aggregate');

// テストスイート
describe('isEligible - 対象FLG判定', () => {

  test('対象FLGが「1」なら true を返す', () => {
    const record = { [COL.targetFlg]: '1' };
    expect(isEligible(record)).toBe(true);
  });

  test('対象FLGが「10」なら false を返す（修正確認）', () => {
    const record = { [COL.targetFlg]: '10' };
    expect(isEligible(record)).toBe(false);
  });

  test('対象FLGが「11」なら false を返す', () => {
    const record = { [COL.targetFlg]: '11' };
    expect(isEligible(record)).toBe(false);
  });

  test('対象FLGが「123」なら false を返す', () => {
    const record = { [COL.targetFlg]: '123' };
    expect(isEligible(record)).toBe(false);
  });

  test('対象FLGが「0」なら false を返す', () => {
    const record = { [COL.targetFlg]: '0' };
    expect(isEligible(record)).toBe(false);
  });

  test('対象FLGが前後の空白を含む「  1  」なら true を返す', () => {
    const record = { [COL.targetFlg]: '  1  ' };
    expect(isEligible(record)).toBe(true);
  });

  test('対象FLGが数値 1 なら true を返す', () => {
    const record = { [COL.targetFlg]: 1 };
    expect(isEligible(record)).toBe(true);
  });

  test('対象FLGが数値 10 なら false を返す', () => {
    const record = { [COL.targetFlg]: 10 };
    expect(isEligible(record)).toBe(false);
  });

  test('対象FLGが未定義なら false を返す', () => {
    const record = {};
    expect(isEligible(record)).toBe(false);
  });
});
