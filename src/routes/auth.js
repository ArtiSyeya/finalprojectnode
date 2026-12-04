const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { z } = require('zod');
const prisma = require('../prisma');
const { HttpError, auth, validate } = require('../middleware');

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role, createdAt: u.createdAt });

async function issueTokens(user) {
  const accessToken = jwt.sign({ role: user.role }, process.env.JWT_ACCESS_SECRET, {
    subject: String(user.id),
    expiresIn: process.env.ACCESS_TTL || '15m',
  });
  const refreshToken = jwt.sign({ jti: crypto.randomUUID() }, process.env.JWT_REFRESH_SECRET, {
    subject: String(user.id),
    expiresIn: `${process.env.REFRESH_DAYS || 7}d`,
  });
  // refresh-токен хранится в БД в виде хэша — так его можно отозвать (logout)
  await prisma.refreshToken.create({
    data: { tokenHash: sha256(refreshToken), userId: user.id, expiresAt: new Date(jwt.decode(refreshToken).exp * 1000) },
  });
  return { accessToken, refreshToken };
}

const registerSchema = z.object({
  email: z.string().email().toLowerCase(),
  password: z.string().min(6, 'Минимум 6 символов'),
  name: z.string().min(2, 'Минимум 2 символа'),
});
const loginSchema = z.object({ email: z.string().email().toLowerCase(), password: z.string().min(1) });
const refreshSchema = z.object({ refreshToken: z.string().min(1) });

router.post('/register', validate(registerSchema), async (req, res) => {
  const { email, password, name } = req.data.body;
  if (await prisma.user.findUnique({ where: { email } })) throw new HttpError(409, 'Email уже зарегистрирован');
  const user = await prisma.user.create({
    data: { email, name, passwordHash: await bcrypt.hash(password, 10) }, // роль по умолчанию USER
  });
  res.status(201).json(publicUser(user));
});

router.post('/login', validate(loginSchema), async (req, res) => {
  const { email, password } = req.data.body;
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) throw new HttpError(401, 'Неверный email или пароль');
  res.json({ user: publicUser(user), ...(await issueTokens(user)) });
});

router.post('/refresh', validate(refreshSchema), async (req, res) => {
  const { refreshToken } = req.data.body;
  let payload;
  try {
    payload = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET);
  } catch {
    throw new HttpError(401, 'Невалидный refresh-токен');
  }
  const stored = await prisma.refreshToken.findUnique({ where: { tokenHash: sha256(refreshToken) } });
  if (!stored) throw new HttpError(401, 'Refresh-токен отозван или уже использован');
  await prisma.refreshToken.delete({ where: { id: stored.id } }); // ротация: старый токен больше не работает
  const user = await prisma.user.findUnique({ where: { id: Number(payload.sub) } });
  if (!user) throw new HttpError(401, 'Пользователь не найден');
  res.json(await issueTokens(user));
});

router.post('/logout', validate(refreshSchema), async (req, res) => {
  await prisma.refreshToken.deleteMany({ where: { tokenHash: sha256(req.data.body.refreshToken) } });
  res.status(204).end();
});

router.get('/me', auth, async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!user) throw new HttpError(401, 'Пользователь не найден');
  res.json(publicUser(user));
});

module.exports = router;
