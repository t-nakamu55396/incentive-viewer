const request = require('supertest');
const app = require('../server');

describe('API テスト (単体検証)', () => {
  test('GET /api/admin/rules がルール設定JSONを正常に返すこと', async () => {
    const response = await request(app)
      .get('/api/admin/rules')
      .set('x-admin-token', 'Incentive2026')
      .expect('Content-Type', /json/)
      .expect(200);

    // レスポンスの検証（header や sections が存在するか）
    expect(response.body).toBeDefined();
    expect(response.body).toHaveProperty('header');
    expect(response.body.header).toHaveProperty('title'); // header 内の title をチェック！
  });
});