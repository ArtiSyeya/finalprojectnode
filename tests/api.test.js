const request = require('supertest');
const bcrypt = require('bcryptjs');
const app = require('../src/app');
const prisma = require('../src/prisma');

const admin = { email: 'admin@test.com', password: 'admin123' };
const alice = { email: 'alice@test.com', password: 'alice123', name: 'Alice' };
const bob = { email: 'bob@test.com', password: 'bob12345', name: 'Bob' };
let adminToken, aliceToken, bobToken, gameId, reviewId, orderId;

const login = async (u) => (await request(app).post('/api/auth/login').send({ email: u.email, password: u.password })).body;
const bearer = (t) => ({ Authorization: `Bearer ${t}` });

beforeAll(async () => {
  await prisma.orderItem.deleteMany();
  await prisma.order.deleteMany();
  await prisma.review.deleteMany();
  await prisma.refreshToken.deleteMany();
  await prisma.game.deleteMany();
  await prisma.user.deleteMany();
  await prisma.user.create({ data: { email: admin.email, name: 'Admin', role: 'ADMIN', passwordHash: await bcrypt.hash(admin.password, 4) } });
  adminToken = (await login(admin)).accessToken;
});

afterAll(() => prisma.$disconnect());

describe('Аутентификация', () => {
  test('регистрация: 201 и роль USER, пароль не возвращается', async () => {
    const res = await request(app).post('/api/auth/register').send(alice);
    expect(res.status).toBe(201);
    expect(res.body.role).toBe('USER');
    expect(res.body.passwordHash).toBeUndefined();
    await request(app).post('/api/auth/register').send(bob);
  });

  test('регистрация: повторный email -> 409', async () => {
    expect((await request(app).post('/api/auth/register').send(alice)).status).toBe(409);
  });

  test('регистрация: невалидные данные -> 400', async () => {
    const res = await request(app).post('/api/auth/register').send({ email: 'bad', password: '1', name: 'x' });
    expect(res.status).toBe(400);
  });

  test('логин: выдаёт access и refresh токены', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: alice.email, password: alice.password });
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toBeDefined();
    expect(res.body.refreshToken).toBeDefined();
    aliceToken = res.body.accessToken;
    bobToken = (await login(bob)).accessToken;
  });

  test('логин: неверный пароль -> 401', async () => {
    expect((await request(app).post('/api/auth/login').send({ email: alice.email, password: 'wrong-pass' })).status).toBe(401);
  });

  test('refresh: выдаёт новую пару, старый refresh перестаёт работать', async () => {
    const { refreshToken } = await login(alice);
    const ok = await request(app).post('/api/auth/refresh').send({ refreshToken });
    expect(ok.status).toBe(200);
    expect(ok.body.accessToken).toBeDefined();
    const reuse = await request(app).post('/api/auth/refresh').send({ refreshToken });
    expect(reuse.status).toBe(401);
  });

  test('GET /auth/me: без токена 401, с токеном 200', async () => {
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
    const res = await request(app).get('/api/auth/me').set(bearer(aliceToken));
    expect(res.status).toBe(200);
    expect(res.body.email).toBe(alice.email);
  });
});

describe('Игры: роли и CRUD', () => {
  const game = { title: 'Test Game', genre: 'RPG', platform: 'PC', price: 20, stock: 5, releaseYear: 2020 };

  test('создание без токена -> 401', async () => {
    expect((await request(app).post('/api/games').send(game)).status).toBe(401);
  });

  test('создание обычным USER -> 403', async () => {
    expect((await request(app).post('/api/games').set(bearer(aliceToken)).send(game)).status).toBe(403);
  });

  test('ADMIN: create -> read -> update', async () => {
    const created = await request(app).post('/api/games').set(bearer(adminToken)).send(game);
    expect(created.status).toBe(201);
    gameId = created.body.id;

    const read = await request(app).get(`/api/games/${gameId}`);
    expect(read.status).toBe(200);
    expect(read.body.title).toBe('Test Game');

    const updated = await request(app).put(`/api/games/${gameId}`).set(bearer(adminToken)).send({ price: 25 });
    expect(updated.status).toBe(200);
    expect(updated.body.price).toBe(25);
  });

  test('невалидные данные -> 400', async () => {
    expect((await request(app).post('/api/games').set(bearer(adminToken)).send({ title: '' })).status).toBe(400);
  });

  test('фильтрация и пагинация списка', async () => {
    for (let i = 1; i <= 4; i++) {
      await request(app).post('/api/games').set(bearer(adminToken)).send({ title: `Puzzle ${i}`, genre: 'Puzzle', platform: 'Switch', price: 5 * i, stock: 10 });
    }
    const page1 = await request(app).get('/api/games?genre=puzzle&limit=3&page=1&sort=price&order=asc');
    expect(page1.status).toBe(200);
    expect(page1.body.data).toHaveLength(3);
    expect(page1.body.meta).toMatchObject({ page: 1, limit: 3, total: 4, totalPages: 2 });
    expect(page1.body.data[0].price).toBe(5);

    const page2 = await request(app).get('/api/games?genre=puzzle&limit=3&page=2&sort=price&order=asc');
    expect(page2.body.data).toHaveLength(1);

    const byPrice = await request(app).get('/api/games?minPrice=10&maxPrice=15&platform=switch');
    expect(byPrice.body.data.map((g) => g.price).sort()).toEqual([10, 15]);
  });
});

describe('Отзывы: проверка владельца', () => {
  test('USER создаёт отзыв, повторный -> 409', async () => {
    const res = await request(app).post(`/api/games/${gameId}/reviews`).set(bearer(aliceToken)).send({ rating: 5, comment: 'Супер' });
    expect(res.status).toBe(201);
    reviewId = res.body.id;
    const dup = await request(app).post(`/api/games/${gameId}/reviews`).set(bearer(aliceToken)).send({ rating: 4 });
    expect(dup.status).toBe(409);
  });

  test('чужой отзыв редактировать нельзя -> 403, свой можно -> 200', async () => {
    expect((await request(app).put(`/api/reviews/${reviewId}`).set(bearer(bobToken)).send({ rating: 1 })).status).toBe(403);
    const own = await request(app).put(`/api/reviews/${reviewId}`).set(bearer(aliceToken)).send({ rating: 4 });
    expect(own.status).toBe(200);
    expect(own.body.rating).toBe(4);
  });

  test('список отзывов с пагинацией и средний рейтинг у игры', async () => {
    const list = await request(app).get(`/api/games/${gameId}/reviews?limit=5`);
    expect(list.body.meta.total).toBe(1);
    const game = await request(app).get(`/api/games/${gameId}`);
    expect(game.body.rating).toEqual({ average: 4, count: 1 });
  });

  test('чужой отзыв удалить нельзя -> 403, свой -> 204', async () => {
    expect((await request(app).delete(`/api/reviews/${reviewId}`).set(bearer(bobToken))).status).toBe(403);
    expect((await request(app).delete(`/api/reviews/${reviewId}`).set(bearer(aliceToken))).status).toBe(204);
    expect((await request(app).get(`/api/reviews/${reviewId}`)).status).toBe(404);
  });
});

describe('Заказы', () => {
  test('создание заказа считает сумму и уменьшает остаток', async () => {
    const res = await request(app).post('/api/orders').set(bearer(aliceToken)).send({ items: [{ gameId, quantity: 2 }] });
    expect(res.status).toBe(201);
    expect(res.body.total).toBe(50);
    expect(res.body.status).toBe('PENDING');
    orderId = res.body.id;
    expect((await request(app).get(`/api/games/${gameId}`)).body.stock).toBe(3);
  });

  test('нехватка товара на складе -> 409, остаток не меняется', async () => {
    const res = await request(app).post('/api/orders').set(bearer(bobToken)).send({ items: [{ gameId, quantity: 99 }] });
    expect(res.status).toBe(409);
    expect((await request(app).get(`/api/games/${gameId}`)).body.stock).toBe(3);
  });

  test('чужой заказ недоступен -> 403, владелец и ADMIN -> 200', async () => {
    expect((await request(app).get(`/api/orders/${orderId}`).set(bearer(bobToken))).status).toBe(403);
    expect((await request(app).get(`/api/orders/${orderId}`).set(bearer(aliceToken))).status).toBe(200);
    expect((await request(app).get(`/api/orders/${orderId}`).set(bearer(adminToken))).status).toBe(200);
  });

  test('список: USER видит только свои, ADMIN все', async () => {
    await request(app).post('/api/orders').set(bearer(bobToken)).send({ items: [{ gameId, quantity: 1 }] });
    const mine = await request(app).get('/api/orders').set(bearer(aliceToken));
    expect(mine.body.meta.total).toBe(1);
    const all = await request(app).get('/api/orders?status=PENDING').set(bearer(adminToken));
    expect(all.body.meta.total).toBe(2);
  });

  test('смена статуса: USER -> 403, ADMIN -> 200', async () => {
    expect((await request(app).patch(`/api/orders/${orderId}/status`).set(bearer(aliceToken)).send({ status: 'PAID' })).status).toBe(403);
    const res = await request(app).patch(`/api/orders/${orderId}/status`).set(bearer(adminToken)).send({ status: 'PAID' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('PAID');
  });

  test('удаление: оплаченный нельзя (409), чужой нельзя (403), свой PENDING можно (204, остаток возвращается)', async () => {
    expect((await request(app).delete(`/api/orders/${orderId}`).set(bearer(aliceToken))).status).toBe(409);
    const bobOrder = (await request(app).get('/api/orders').set(bearer(bobToken))).body.data[0];
    expect((await request(app).delete(`/api/orders/${bobOrder.id}`).set(bearer(aliceToken))).status).toBe(403);
    expect((await request(app).delete(`/api/orders/${bobOrder.id}`).set(bearer(bobToken))).status).toBe(204);
    expect((await request(app).get(`/api/games/${gameId}`)).body.stock).toBe(3);
  });

  test('игру из заказа удалить нельзя -> 409, а ADMIN удаляет свободную игру -> 204 -> 404', async () => {
    expect((await request(app).delete(`/api/games/${gameId}`).set(bearer(adminToken))).status).toBe(409);
    const free = (await request(app).get('/api/games?genre=Puzzle&limit=1')).body.data[0];
    expect((await request(app).delete(`/api/games/${free.id}`).set(bearer(adminToken))).status).toBe(204);
    expect((await request(app).get(`/api/games/${free.id}`)).status).toBe(404);
  });
});

describe('Swagger', () => {
  test('/api/docs доступен', async () => {
    const res = await request(app).get('/api/docs/').redirects(1);
    expect(res.status).toBe(200);
    expect(res.text).toContain('swagger');
  });
});
