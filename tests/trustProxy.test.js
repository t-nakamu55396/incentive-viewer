// TRUST_PROXY（リバースプロキシの段数）の読み取りを確認する（v7.3.18）
// 環境変数を変えて app を読み直すため、モジュールを隔離して読み込む

function loadApp(trustProxy) {
  const saved = process.env.TRUST_PROXY;
  const savedAdminKey = process.env.ADMIN_KEY;
  process.env.ADMIN_KEY = 'test-admin-key';
  if (trustProxy === undefined) {
    delete process.env.TRUST_PROXY;
  } else {
    process.env.TRUST_PROXY = trustProxy;
  }
  try {
    let app;
    jest.isolateModules(() => {
      app = require('../src/expressApp');
    });
    return app;
  } finally {
    if (saved === undefined) delete process.env.TRUST_PROXY;
    else process.env.TRUST_PROXY = saved;
    if (savedAdminKey === undefined) delete process.env.ADMIN_KEY;
    else process.env.ADMIN_KEY = savedAdminKey;
  }
}

describe('TRUST_PROXY の設定', () => {
  test('未設定のときはプロキシを信頼しないこと（従来どおり）', () => {
    const app = loadApp(undefined);
    expect(app.get('trust proxy')).toBe(false);
  });

  test('空文字のときは未設定と同じ扱いになること', () => {
    const app = loadApp('   ');
    expect(app.get('trust proxy')).toBe(false);
  });

  test('整数を指定するとプロキシの段数として設定されること', () => {
    const app = loadApp('1');
    expect(app.get('trust proxy')).toBe(1);
  });

  test('整数でない値はエラーにすること', () => {
    expect(() => loadApp('abc')).toThrow('TRUST_PROXY');
  });

  test('負の値はエラーにすること', () => {
    expect(() => loadApp('-1')).toThrow('TRUST_PROXY');
  });
});
