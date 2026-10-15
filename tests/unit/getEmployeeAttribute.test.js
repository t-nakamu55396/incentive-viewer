/**
 * aggregate.js の getEmployeeAttribute 関数のテスト
 * - 社員マスタから属性値を取得
 * - 正常系・準正常系・異常系・エッジケースをカバー
 */

const { getEmployeeAttribute } = require('../../src/scoring/aggregate');

describe('getEmployeeAttribute - 社員属性取得', () => {
  // モックデータ
  const mockEmployeeMaster = {
    employees: {
      'E001': {
        emp_name: '山田太郎',
        dept_cd: 'D001',
        skill_position: 'SE'
      },
      'E002': {
        emp_name: '  鈴木花子  ', // 前後に空白
        dept_cd: '  D002  ',
        skill_position: '  PG  '
      },
      'E003': {
        emp_name: '佐藤次郎',
        dept_cd: null, // null 値
        skill_position: undefined // undefined 値
      },
      'E004': {
        emp_name: '', // 空文字列
        dept_cd: 'D004',
        skill_position: ''
      }
    }
  };

  describe('正常系: 社員マスタに存在する社員', () => {
    test('emp_name が正しく取得できること', () => {
      const result = getEmployeeAttribute('E001', 'emp_name', mockEmployeeMaster);
      expect(result).toBe('山田太郎');
    });

    test('dept_cd が正しく取得できること', () => {
      const result = getEmployeeAttribute('E001', 'dept_cd', mockEmployeeMaster);
      expect(result).toBe('D001');
    });

    test('skill_position が正しく取得できること', () => {
      const result = getEmployeeAttribute('E001', 'skill_position', mockEmployeeMaster);
      expect(result).toBe('SE');
    });
  });

  describe('正常系: 前後の空白をトリム', () => {
    test('emp_name の前後の空白がトリムされること', () => {
      const result = getEmployeeAttribute('E002', 'emp_name', mockEmployeeMaster);
      expect(result).toBe('鈴木花子');
      // トリム前にアサーション：空白が含まれていないこと
      expect(result).not.toMatch(/^\s/);
      expect(result).not.toMatch(/\s$/);
    });

    test('dept_cd の前後の空白がトリムされること', () => {
      const result = getEmployeeAttribute('E002', 'dept_cd', mockEmployeeMaster);
      expect(result).toBe('D002');
    });

    test('skill_position の前後の空白がトリムされること', () => {
      const result = getEmployeeAttribute('E002', 'skill_position', mockEmployeeMaster);
      expect(result).toBe('PG');
    });
  });

  describe('準正常系: データが不在', () => {
    test('社員マスタに存在しない empId を指定した場合、空文字列が返ること', () => {
      const result = getEmployeeAttribute('NOTEXIST', 'emp_name', mockEmployeeMaster);
      expect(result).toBe('');
    });

    test('存在しない属性名を指定した場合、空文字列が返ること', () => {
      const result = getEmployeeAttribute('E001', 'nonexistent_attr', mockEmployeeMaster);
      expect(result).toBe('');
    });

    test('属性値が null の場合、空文字列が返ること', () => {
      const result = getEmployeeAttribute('E003', 'dept_cd', mockEmployeeMaster);
      expect(result).toBe('');
    });

    test('属性値が undefined の場合、空文字列が返ること', () => {
      const result = getEmployeeAttribute('E003', 'skill_position', mockEmployeeMaster);
      expect(result).toBe('');
    });

    test('属性値が空文字列の場合、空文字列が返ること', () => {
      const result = getEmployeeAttribute('E004', 'emp_name', mockEmployeeMaster);
      expect(result).toBe('');
    });
  });

  describe('異常系・エッジケース: employeeMaster が不正', () => {
    test('employeeMaster が null の場合、空文字列が返ること（エラーなし）', () => {
      const result = getEmployeeAttribute('E001', 'emp_name', null);
      expect(result).toBe('');
    });

    test('employeeMaster が undefined の場合、空文字列が返ること（エラーなし）', () => {
      const result = getEmployeeAttribute('E001', 'emp_name', undefined);
      expect(result).toBe('');
    });

    test('employeeMaster が空オブジェクト {} の場合、空文字列が返ること', () => {
      const result = getEmployeeAttribute('E001', 'emp_name', {});
      expect(result).toBe('');
    });

    test('employeeMaster.employees が null の場合、空文字列が返ること', () => {
      const result = getEmployeeAttribute('E001', 'emp_name', { employees: null });
      expect(result).toBe('');
    });

    test('employeeMaster.employees が undefined の場合、空文字列が返ること', () => {
      const result = getEmployeeAttribute('E001', 'emp_name', { employees: undefined });
      expect(result).toBe('');
    });
  });

  describe('異常系・エッジケース: empId が不正', () => {
    test('empId が null の場合、空文字列が返ること', () => {
      const result = getEmployeeAttribute(null, 'emp_name', mockEmployeeMaster);
      expect(result).toBe('');
    });

    test('empId が undefined の場合、空文字列が返ること', () => {
      const result = getEmployeeAttribute(undefined, 'emp_name', mockEmployeeMaster);
      expect(result).toBe('');
    });

    test('empId が数値の場合、安全に処理されること', () => {
      // 数値はキー参照で型変換される可能性があるが、存在しないキーなので空文字列が返る
      const result = getEmployeeAttribute(123, 'emp_name', mockEmployeeMaster);
      expect(result).toBe('');
    });

    test('empId が空文字列の場合、空文字列が返ること', () => {
      const result = getEmployeeAttribute('', 'emp_name', mockEmployeeMaster);
      expect(result).toBe('');
    });

    test('empId がオブジェクトの場合、安全に処理されること', () => {
      // オブジェクトをキーとして指定されるため存在しないキーなので空文字列が返る
      const result = getEmployeeAttribute({}, 'emp_name', mockEmployeeMaster);
      expect(result).toBe('');
    });
  });

  describe('異常系・エッジケース: attrName が不正', () => {
    test('attrName が null の場合、空文字列が返ること', () => {
      const result = getEmployeeAttribute('E001', null, mockEmployeeMaster);
      expect(result).toBe('');
    });

    test('attrName が undefined の場合、空文字列が返ること', () => {
      const result = getEmployeeAttribute('E001', undefined, mockEmployeeMaster);
      expect(result).toBe('');
    });

    test('attrName が空文字列の場合、空文字列が返ること', () => {
      const result = getEmployeeAttribute('E001', '', mockEmployeeMaster);
      expect(result).toBe('');
    });

    test('attrName が数値の場合、安全に処理されること', () => {
      const result = getEmployeeAttribute('E001', 123, mockEmployeeMaster);
      expect(result).toBe('');
    });
  });

  describe('統合テスト: 複数条件の組み合わせ', () => {
    test('すべての属性が正常に取得できること（emp_name, dept_cd, skill_position）', () => {
      const empName = getEmployeeAttribute('E001', 'emp_name', mockEmployeeMaster);
      const deptCd = getEmployeeAttribute('E001', 'dept_cd', mockEmployeeMaster);
      const skillPos = getEmployeeAttribute('E001', 'skill_position', mockEmployeeMaster);

      expect(empName).toBe('山田太郎');
      expect(deptCd).toBe('D001');
      expect(skillPos).toBe('SE');
    });

    test('複数の不正入力でも全て安全に処理されること', () => {
      const results = [
        getEmployeeAttribute(null, 'emp_name', mockEmployeeMaster),
        getEmployeeAttribute('E001', null, mockEmployeeMaster),
        getEmployeeAttribute('E001', 'emp_name', null),
        getEmployeeAttribute(undefined, undefined, undefined)
      ];

      results.forEach(result => {
        expect(result).toBe('');
        expect(typeof result).toBe('string');
      });
    });
  });

  describe('特殊ケース: 返却値の型確認', () => {
    test('常に string 型が返ること', () => {
      const results = [
        getEmployeeAttribute('E001', 'emp_name', mockEmployeeMaster),
        getEmployeeAttribute('NOTEXIST', 'emp_name', mockEmployeeMaster),
        getEmployeeAttribute('E001', 'emp_name', null),
        getEmployeeAttribute(null, 'emp_name', mockEmployeeMaster)
      ];

      results.forEach(result => {
        expect(typeof result).toBe('string');
      });
    });
  });
});
