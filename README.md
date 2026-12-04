# Game Store API

Backend API интернет-магазина видеоигр. Итоговый проект курса.
**Стек:** Node.js 26, Express 5, Prisma 6, PostgreSQL, JWT, Zod, Swagger UI, Jest + Supertest, Docker Compose.

## Описание

Каталог игр с фильтрацией и пагинацией, отзывы и заказы.
- **Гость** — смотрит каталог и отзывы.
- **USER** — оставляет отзывы, оформляет заказы, видит и управляет **только своими** данными.
- **ADMIN** — управляет каталогом игр, видит все заказы, меняет их статус, может удалять чужие отзывы.

## Структура проекта

```
prisma/schema.prisma   модели БД
prisma/seed.js         админ + тестовые игры
src/app.js             сборка Express-приложения
src/server.js          запуск
src/middleware.js      auth, роли, валидация, обработка ошибок
src/swagger.js         OpenAPI-спецификация
src/routes/            auth, games, reviews, orders
tests/api.test.js      тесты Jest + Supertest
```

## База данных

```mermaid
erDiagram
    User ||--o{ Review : "пишет"
    User ||--o{ Order : "оформляет"
    User ||--o{ RefreshToken : "имеет"
    Game ||--o{ Review : "получает"
    Game ||--o{ OrderItem : "входит в"
    Order ||--|{ OrderItem : "содержит"
```

| Модель | Поля |
|---|---|
| User | id, email (unique), name, passwordHash, role (USER/ADMIN), createdAt |
| RefreshToken | id, tokenHash, expiresAt, userId |
| Game | id, title, description, genre, platform, price, stock, releaseYear, createdAt |
| Review | id, rating (1–5), comment, userId, gameId; уникальна пара (userId, gameId) |
| Order | id, status (PENDING/PAID/CANCELLED), total, userId, createdAt |
| OrderItem | id, quantity, price, orderId, gameId |

## Запуск через Docker Compose

```bash
docker compose up --build
```
- API: http://localhost:3000
- Swagger: http://localhost:3000/api/docs
- При старте контейнер создаёт таблицы, добавляет админа и 6 игр.
- Админ по умолчанию: `admin@example.com` / `admin12345`.

Тесты внутри Docker: `docker compose run --rm api npm test`

## Локальный запуск

Нужны Node.js 22+ (проект рассчитан на 26) и PostgreSQL (проще всего: `docker compose up -d db`).

```bash
cp .env.example .env
npm install
npx prisma db push
npm run seed
npm run dev
```

## Тесты

```bash
docker compose up -d db   # база для тестов
npm test
```
Тесты используют отдельную схему `test` в той же БД, данные разработки не затрагиваются. Покрыто: регистрация, логин, refresh, `/me`, CRUD игр и отзывов, заказы, фильтрация/пагинация, роли (401/403) и проверка владельца.

## Аутентификация

1. `POST /api/auth/login` возвращает `accessToken` (15 мин) и `refreshToken` (7 дней).
2. Токен передаётся заголовком `Authorization: Bearer <accessToken>`.
3. `POST /api/auth/refresh` выдаёт новую пару; старый refresh сразу аннулируется (ротация).
4. `POST /api/auth/logout` отзывает refresh-токен (в БД хранится только его хэш).

## Эндпоинты

Префикс `/api`. Подробные параметры и ответы смотрите в Swagger (`/api/docs`).

| Метод | Путь | Доступ | Описание |
|---|---|---|---|
| POST | /auth/register | все | Регистрация (роль USER) |
| POST | /auth/login | все | Логин, выдача токенов |
| POST | /auth/refresh | все | Обновление токенов |
| POST | /auth/logout | все | Отзыв refresh-токена |
| GET | /auth/me | авторизованные | Текущий пользователь |
| GET | /games | все | Список: `page, limit, genre, platform, search, minPrice, maxPrice, sort, order` |
| GET | /games/:id | все | Игра + средний рейтинг |
| POST | /games | ADMIN | Создать игру |
| PUT | /games/:id | ADMIN | Обновить игру |
| DELETE | /games/:id | ADMIN | Удалить игру |
| GET | /games/:id/reviews | все | Отзывы: `page, limit, minRating` |
| POST | /games/:id/reviews | авторизованные | Оставить отзыв (один на игру) |
| GET | /reviews/:id | все | Отзыв по id |
| PUT | /reviews/:id | автор | Изменить отзыв |
| DELETE | /reviews/:id | автор или ADMIN | Удалить отзыв |
| POST | /orders | авторизованные | Создать заказ (списывает остатки) |
| GET | /orders | авторизованные | USER — свои, ADMIN — все; `page, limit, status, userId` |
| GET | /orders/:id | владелец или ADMIN | Заказ по id |
| PATCH | /orders/:id/status | ADMIN | PENDING → PAID / CANCELLED |
| DELETE | /orders/:id | владелец или ADMIN | Удалить заказ в статусе PENDING |

Формат списков: `{ "data": [...], "meta": { "page", "limit", "total", "totalPages" } }`.
Ошибки: `{ "error": "текст", "details": [...] }` (400, 401, 403, 404, 409).

## Деплой на Railway

1. Загрузите проект на GitHub.
2. Railway → New Project → Deploy from GitHub repo (используется `Dockerfile`).
3. Add → Database → PostgreSQL.
4. В переменных сервиса API задайте:
   - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}`
   - `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` — длинные случайные строки
   - `ADMIN_EMAIL`, `ADMIN_PASSWORD`
5. Settings → Networking → Generate Domain. Проверьте `https://<домен>/api/docs`.

Render работает так же: Web Service из Dockerfile + PostgreSQL и те же переменные.
