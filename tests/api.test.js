const request = require('supertest');

// テスト用の管理者キー（実運用のキーは使わない）。アプリを読み込む前に設定する
process.env.ADMIN_KEY = process.env.ADMIN_KEY || 'test-admin-key';
const app = require('../src/expressApp');
const ADMIN_KEY = process.env.ADMIN_KEY;

describe('API テスト (単体検証)', () => {
  test('GET /api/admin/rules がルール設定JSONを正常に返すこと', async () => {
    const response = await request(app)
      .get('/api/admin/rules')
      .set('x-admin-token', ADMIN_KEY)
      .expect('Content-Type', /json/)
      .expect(200);

    // レスポンスの検証（header や sections が存在するか）
    expect(response.body).toBeDefined();
    expect(response.body).toHaveProperty('header');
    expect(response.body.header).toHaveProperty('title'); // header 内の title をチェック！
  });
});

describe('管理者認証（v7.3.17：管理者キーを配信しない方式）', () => {
  test('GET /api/config/admin-key は廃止されており、キーを返さないこと', async () => {
    const response = await request(app).get('/api/config/admin-key');

    expect(response.status).toBe(404);
    expect(response.text).not.toContain(ADMIN_KEY);
  });

  test('POST /api/auth/verify は正しいキーで 200 を返すこと', async () => {
    const response = await request(app)
      .post('/api/auth/verify')
      .send({ key: ADMIN_KEY })
      .expect(200);

    expect(response.body).toEqual({ ok: true });
  });

  test('POST /api/auth/verify は誤ったキーまたは未指定で 403 を返すこと', async () => {
    await request(app).post('/api/auth/verify').send({ key: 'wrong-key' }).expect(403);
    await request(app).post('/api/auth/verify').send({}).expect(403);
  });

  test('管理 API はキーなし・誤ったキー・クエリのキーでは 403 を返すこと（ヘッダーのみ受け付ける）', async () => {
    await request(app).get('/api/admin/rules').expect(403);
    await request(app).get('/api/admin/rules').set('x-admin-token', 'wrong-key').expect(403);
    await request(app).get(`/api/admin/rules?adminKey=${ADMIN_KEY}`).expect(403);
  });
});
