const jwt = require('jsonwebtoken');

class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

// Проверка access-токена: кладёт в req.user { id, role }
function auth(req, res, next) {
  const [type, token] = (req.headers.authorization || '').split(' ');
  if (type !== 'Bearer' || !token) {
    return next(new HttpError(401, 'Требуется авторизация (Bearer токен)'));
  }
  try {
    const payload = jwt.verify(token, process.env.JWT_ACCESS_SECRET);
    req.user = { id: Number(payload.sub), role: payload.role };
    next();
  } catch {
    next(new HttpError(401, 'Невалидный или просроченный токен'));
  }
}

// Разграничение доступа по роли
const requireRole = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : next(new HttpError(403, 'Недостаточно прав'));

// Валидация через zod. Результат лежит в req.data
function validate(schema, source = 'body') {
  return (req, res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      const details = result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
      return next(new HttpError(400, 'Ошибка валидации', details));
    }
    req.data = { ...(req.data || {}), ...(source === 'body' ? { body: result.data } : { [source]: result.data }) };
    next();
  };
}

function parseId(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Некорректный id');
  return id;
}

const pageMeta = (page, limit, total) => ({ page, limit, total, totalPages: Math.ceil(total / limit) });

function notFound(req, res, next) {
  next(new HttpError(404, 'Маршрут не найден'));
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, details: err.details });
  }
  if (err.code === 'P2002') return res.status(409).json({ error: 'Такая запись уже существует' });
  if (err.code === 'P2025') return res.status(404).json({ error: 'Запись не найдена' });
  if (err.code === 'P2003') return res.status(409).json({ error: 'Есть связанные записи (например, игра есть в заказах)' });
  if (err.status && err.status < 500) return res.status(err.status).json({ error: 'Некорректный запрос' });
  console.error(err);
  res.status(500).json({ error: 'Внутренняя ошибка сервера' });
}

module.exports = { HttpError, auth, requireRole, validate, parseId, pageMeta, notFound, errorHandler };
