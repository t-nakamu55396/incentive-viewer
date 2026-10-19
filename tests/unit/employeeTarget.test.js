const { isEmployeeTargetEffective } = require('../../src/scoring/employeeTarget');

// 社員マスタ: E001 は対象、E002 は対象外、00000003 は対象（8 桁キー）
const master = {
  employees: {
    E001: { target_type: '対象' },
    E002: { target_type: '対象外' },
    '00000003': { target_type: '対象' },
  },
};

describe('employeeTarget.js - isEmployeeTargetEffective() の単体網羅テスト', () => {
  test('UT-01: 社員マスタが対象で、画面入力が無ければ対象とすること', () => {
    expect(isEmployeeTargetEffective('E001', {}, master)).toBe(true);
  });

  test('UT-02: 社員マスタが対象外で、画面入力が無ければ対象外とすること', () => {
    expect(isEmployeeTargetEffective('E002', {}, master)).toBe(false);
  });

  test('UT-03: 社員マスタが対象外でも、画面入力が対象なら対象とすること（画面入力優先）', () => {
    expect(isEmployeeTargetEffective('E002', { E002: { isTarget: true } }, master)).toBe(true);
  });

  test('UT-04: 社員マスタが対象でも、画面入力が対象外なら対象外とすること（画面入力優先）', () => {
    expect(isEmployeeTargetEffective('E001', { E001: { isTarget: false } }, master)).toBe(false);
  });

  test('UT-05: 社員マスタに無い社員（削除された社員）は、画面入力が対象でも対象外とすること', () => {
    expect(isEmployeeTargetEffective('E999', { E999: { isTarget: true } }, master)).toBe(false);
  });

  test('UT-06: 社員マスタにも画面入力にも無い社員は対象外とすること', () => {
    expect(isEmployeeTargetEffective('E999', {}, master)).toBe(false);
  });

  test('UT-07: 社員番号が素の番号でも 8 桁ゼロ埋めでも、同じ社員として判定すること', () => {
    expect(isEmployeeTargetEffective('3', {}, master)).toBe(true);
    expect(isEmployeeTargetEffective('00000003', {}, master)).toBe(true);
    expect(isEmployeeTargetEffective('3', { '00000003': { isTarget: false } }, master)).toBe(false);
  });

  test('UT-08: 画面入力に isTarget が無い場合は、社員マスタの対象区分に従うこと', () => {
    expect(isEmployeeTargetEffective('E002', { E002: { johoKaten: 5 } }, master)).toBe(false);
    expect(isEmployeeTargetEffective('E001', { E001: { johoKaten: 5 } }, master)).toBe(true);
  });
});
