// OpenAPI 3.0 спецификация. Swagger UI: /api/docs
const ref = (n) => ({ $ref: `#/components/schemas/${n}` });
const json = (schema) => ({ 'application/json': { schema } });
const body = (schema) => ({ required: true, content: json(schema) });
const res = (description, schema) => (schema ? { description, content: json(schema) } : { description });
const err = (description) => res(description, ref('Error'));
const secured = [{ bearerAuth: [] }];
const idParam = (description = 'ID') => ({ name: 'id', in: 'path', required: true, schema: { type: 'integer' }, description });
const query = (name, schema, description) => ({ name, in: 'query', required: false, schema, description });
const pageParams = [
  query('page', { type: 'integer', minimum: 1, default: 1 }, 'Номер страницы'),
  query('limit', { type: 'integer', minimum: 1, maximum: 100, default: 10 }, 'Размер страницы'),
];
const e400 = err('Ошибка валидации');
const e401 = err('Нет или невалидный токен');
const e403 = err('Недостаточно прав / не владелец');
const e404 = err('Не найдено');

module.exports = {
  openapi: '3.0.3',
  info: { title: 'Game Store API', version: '1.0.0', description: 'Backend API интернет-магазина видеоигр' },
  servers: [{ url: '/api' }],
  tags: [{ name: 'Auth' }, { name: 'Games' }, { name: 'Reviews' }, { name: 'Orders' }],
  paths: {
    '/auth/register': {
      post: {
        tags: ['Auth'], summary: 'Регистрация (роль USER)',
        requestBody: body(ref('RegisterInput')),
        responses: { 201: res('Пользователь создан', ref('User')), 400: e400, 409: err('Email уже занят') },
      },
    },
    '/auth/login': {
      post: {
        tags: ['Auth'], summary: 'Логин: выдаёт access и refresh токены',
        requestBody: body(ref('LoginInput')),
        responses: { 200: res('Успешный вход', ref('LoginResponse')), 400: e400, 401: err('Неверный email или пароль') },
      },
    },
    '/auth/refresh': {
      post: {
        tags: ['Auth'], summary: 'Обновление пары токенов (старый refresh становится недействительным)',
        requestBody: body(ref('RefreshInput')),
        responses: { 200: res('Новая пара токенов', ref('Tokens')), 400: e400, 401: err('Refresh-токен невалиден или отозван') },
      },
    },
    '/auth/logout': {
      post: {
        tags: ['Auth'], summary: 'Выход: отзывает refresh-токен',
        requestBody: body(ref('RefreshInput')),
        responses: { 204: res('Токен отозван'), 400: e400 },
      },
    },
    '/auth/me': {
      get: { tags: ['Auth'], summary: 'Текущий пользователь', security: secured, responses: { 200: res('Профиль', ref('User')), 401: e401 } },
    },
    '/games': {
      get: {
        tags: ['Games'], summary: 'Список игр (фильтры, сортировка, пагинация)',
        parameters: [
          ...pageParams,
          query('genre', { type: 'string' }, 'Жанр (точное совпадение, без учёта регистра)'),
          query('platform', { type: 'string' }, 'Платформа'),
          query('search', { type: 'string' }, 'Поиск по названию'),
          query('minPrice', { type: 'number' }, 'Минимальная цена'),
          query('maxPrice', { type: 'number' }, 'Максимальная цена'),
          query('sort', { type: 'string', enum: ['price', 'title', 'createdAt', 'releaseYear'], default: 'createdAt' }, 'Поле сортировки'),
          query('order', { type: 'string', enum: ['asc', 'desc'], default: 'desc' }, 'Направление сортировки'),
        ],
        responses: { 200: res('Страница игр', ref('GameList')), 400: e400 },
      },
      post: {
        tags: ['Games'], summary: 'Создать игру (ADMIN)', security: secured,
        requestBody: body(ref('GameInput')),
        responses: { 201: res('Игра создана', ref('Game')), 400: e400, 401: e401, 403: e403 },
      },
    },
    '/games/{id}': {
      get: {
        tags: ['Games'], summary: 'Игра по id (со средним рейтингом)', parameters: [idParam('ID игры')],
        responses: { 200: res('Игра', ref('GameDetails')), 400: e400, 404: e404 },
      },
      put: {
        tags: ['Games'], summary: 'Обновить игру (ADMIN)', security: secured, parameters: [idParam('ID игры')],
        requestBody: body(ref('GameInput')),
        responses: { 200: res('Игра обновлена', ref('Game')), 400: e400, 401: e401, 403: e403, 404: e404 },
      },
      delete: {
        tags: ['Games'], summary: 'Удалить игру (ADMIN)', security: secured, parameters: [idParam('ID игры')],
        responses: { 204: res('Удалена'), 401: e401, 403: e403, 404: e404, 409: err('Игра есть в заказах') },
      },
    },
    '/games/{id}/reviews': {
      get: {
        tags: ['Reviews'], summary: 'Отзывы игры (пагинация, фильтр по рейтингу)',
        parameters: [idParam('ID игры'), ...pageParams, query('minRating', { type: 'integer', minimum: 1, maximum: 5 }, 'Минимальный рейтинг')],
        responses: { 200: res('Страница отзывов', ref('ReviewList')), 400: e400 },
      },
      post: {
        tags: ['Reviews'], summary: 'Оставить отзыв (один на игру)', security: secured, parameters: [idParam('ID игры')],
        requestBody: body(ref('ReviewInput')),
        responses: { 201: res('Отзыв создан', ref('Review')), 400: e400, 401: e401, 404: e404, 409: err('Отзыв уже существует') },
      },
    },
    '/reviews/{id}': {
      get: { tags: ['Reviews'], summary: 'Отзыв по id', parameters: [idParam('ID отзыва')], responses: { 200: res('Отзыв', ref('Review')), 404: e404 } },
      put: {
        tags: ['Reviews'], summary: 'Изменить отзыв (только автор)', security: secured, parameters: [idParam('ID отзыва')],
        requestBody: body(ref('ReviewInput')),
        responses: { 200: res('Обновлён', ref('Review')), 400: e400, 401: e401, 403: e403, 404: e404 },
      },
      delete: {
        tags: ['Reviews'], summary: 'Удалить отзыв (автор или ADMIN)', security: secured, parameters: [idParam('ID отзыва')],
        responses: { 204: res('Удалён'), 401: e401, 403: e403, 404: e404 },
      },
    },
    '/orders': {
      get: {
        tags: ['Orders'], summary: 'Заказы: USER — свои, ADMIN — все', security: secured,
        parameters: [
          ...pageParams,
          query('status', { type: 'string', enum: ['PENDING', 'PAID', 'CANCELLED'] }, 'Статус заказа'),
          query('userId', { type: 'integer' }, 'Фильтр по пользователю (только ADMIN)'),
        ],
        responses: { 200: res('Страница заказов', ref('OrderList')), 400: e400, 401: e401 },
      },
      post: {
        tags: ['Orders'], summary: 'Создать заказ (списывает остатки)', security: secured,
        requestBody: body(ref('OrderInput')),
        responses: { 201: res('Заказ создан', ref('Order')), 400: e400, 401: e401, 404: e404, 409: err('Недостаточно товара на складе') },
      },
    },
    '/orders/{id}': {
      get: {
        tags: ['Orders'], summary: 'Заказ по id (владелец или ADMIN)', security: secured, parameters: [idParam('ID заказа')],
        responses: { 200: res('Заказ', ref('Order')), 401: e401, 403: e403, 404: e404 },
      },
      delete: {
        tags: ['Orders'], summary: 'Удалить заказ в статусе PENDING (владелец или ADMIN)', security: secured, parameters: [idParam('ID заказа')],
        responses: { 204: res('Удалён, остатки возвращены'), 401: e401, 403: e403, 404: e404, 409: err('Заказ уже не PENDING') },
      },
    },
    '/orders/{id}/status': {
      patch: {
        tags: ['Orders'], summary: 'Сменить статус PENDING → PAID/CANCELLED (ADMIN)', security: secured, parameters: [idParam('ID заказа')],
        requestBody: body({ type: 'object', required: ['status'], properties: { status: { type: 'string', enum: ['PAID', 'CANCELLED'] } } }),
        responses: { 200: res('Статус изменён', ref('Order')), 400: e400, 401: e401, 403: e403, 404: e404, 409: err('Заказ не в статусе PENDING') },
      },
    },
  },
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    schemas: {
      Error: { type: 'object', properties: { error: { type: 'string' }, details: { type: 'array', items: { type: 'object' } } } },
      PaginationMeta: {
        type: 'object',
        properties: { page: { type: 'integer' }, limit: { type: 'integer' }, total: { type: 'integer' }, totalPages: { type: 'integer' } },
      },
      User: {
        type: 'object',
        properties: {
          id: { type: 'integer' }, email: { type: 'string', format: 'email' }, name: { type: 'string' },
          role: { type: 'string', enum: ['USER', 'ADMIN'] }, createdAt: { type: 'string', format: 'date-time' },
        },
      },
      RegisterInput: {
        type: 'object', required: ['email', 'password', 'name'],
        properties: { email: { type: 'string', format: 'email', example: 'user@example.com' }, password: { type: 'string', minLength: 6, example: 'secret123' }, name: { type: 'string', example: 'Иван' } },
      },
      LoginInput: {
        type: 'object', required: ['email', 'password'],
        properties: { email: { type: 'string', format: 'email', example: 'admin@example.com' }, password: { type: 'string', example: 'admin12345' } },
      },
      RefreshInput: { type: 'object', required: ['refreshToken'], properties: { refreshToken: { type: 'string' } } },
      Tokens: { type: 'object', properties: { accessToken: { type: 'string' }, refreshToken: { type: 'string' } } },
      LoginResponse: {
        type: 'object',
        properties: { user: ref('User'), accessToken: { type: 'string' }, refreshToken: { type: 'string' } },
      },
      Game: {
        type: 'object',
        properties: {
          id: { type: 'integer' }, title: { type: 'string' }, description: { type: 'string', nullable: true },
          genre: { type: 'string' }, platform: { type: 'string' }, price: { type: 'number' },
          stock: { type: 'integer' }, releaseYear: { type: 'integer', nullable: true }, createdAt: { type: 'string', format: 'date-time' },
        },
      },
      GameDetails: {
        allOf: [ref('Game'), { type: 'object', properties: { rating: { type: 'object', properties: { average: { type: 'number', nullable: true }, count: { type: 'integer' } } } } }],
      },
      GameInput: {
        type: 'object', required: ['title', 'genre', 'platform', 'price'],
        properties: {
          title: { type: 'string', example: 'Hollow Knight' }, description: { type: 'string' }, genre: { type: 'string', example: 'Metroidvania' },
          platform: { type: 'string', example: 'PC' }, price: { type: 'number', example: 14.99 }, stock: { type: 'integer', example: 20 }, releaseYear: { type: 'integer', example: 2017 },
        },
      },
      GameList: { type: 'object', properties: { data: { type: 'array', items: ref('Game') }, meta: ref('PaginationMeta') } },
      Review: {
        type: 'object',
        properties: {
          id: { type: 'integer' }, rating: { type: 'integer', minimum: 1, maximum: 5 }, comment: { type: 'string', nullable: true },
          userId: { type: 'integer' }, gameId: { type: 'integer' }, createdAt: { type: 'string', format: 'date-time' },
        },
      },
      ReviewInput: { type: 'object', required: ['rating'], properties: { rating: { type: 'integer', minimum: 1, maximum: 5, example: 5 }, comment: { type: 'string', example: 'Отличная игра!' } } },
      ReviewList: { type: 'object', properties: { data: { type: 'array', items: ref('Review') }, meta: ref('PaginationMeta') } },
      OrderItem: {
        type: 'object',
        properties: { id: { type: 'integer' }, gameId: { type: 'integer' }, quantity: { type: 'integer' }, price: { type: 'number' } },
      },
      Order: {
        type: 'object',
        properties: {
          id: { type: 'integer' }, status: { type: 'string', enum: ['PENDING', 'PAID', 'CANCELLED'] }, total: { type: 'number' },
          userId: { type: 'integer' }, createdAt: { type: 'string', format: 'date-time' }, items: { type: 'array', items: ref('OrderItem') },
        },
      },
      OrderInput: {
        type: 'object', required: ['items'],
        properties: { items: { type: 'array', minItems: 1, items: { type: 'object', required: ['gameId', 'quantity'], properties: { gameId: { type: 'integer', example: 1 }, quantity: { type: 'integer', example: 2 } } } } },
      },
      OrderList: { type: 'object', properties: { data: { type: 'array', items: ref('Order') }, meta: ref('PaginationMeta') } },
    },
  },
};
