const { getNowJst, toJstIso } = require('../../src/utils/jst');

describe('jst.js - JST 日時（+09:00 表記）の単体網羅テスト', () => {
  test('UT-01: UTC の時刻を JST（+09:00 付き）に変換すること', () => {
    expect(toJstIso(new Date('2026-10-19T09:26:50.016Z'))).toBe('2026-10-19T18:26:50.016+09:00');
  });

  test('UT-02: 日付をまたぐ場合（UTC 15:30 → JST 翌日 00:30）も正しい日付になること', () => {
    expect(toJstIso(new Date('2026-10-19T15:30:00.000Z'))).toBe('2026-10-20T00:30:00.000+09:00');
  });

  test('UT-03: 月末・年末をまたぐ場合も正しいこと', () => {
    expect(toJstIso(new Date('2026-12-31T16:00:00.000Z'))).toBe('2027-01-01T01:00:00.000+09:00');
  });

  test('UT-04: 表記は +09:00 付きで、new Date() で読んだ時刻が元の時刻と一致すること', () => {
    const src = new Date('2026-10-19T09:26:50.016Z');
    const s = toJstIso(src);
    expect(s.endsWith('+09:00')).toBe(true);
    expect(new Date(s).getTime()).toBe(src.getTime());
  });

  test('UT-05: getNowJst() は +09:00 付きの文字列を返すこと', () => {
    expect(getNowJst()).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}\+09:00$/);
  });

  test('UT-06: 1 桁の月・日・時分秒は 0 埋めされること', () => {
    expect(toJstIso(new Date('2026-01-02T00:03:04.005Z'))).toBe('2026-01-02T09:03:04.005+09:00');
  });
});
