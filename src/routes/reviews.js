const router = require('express').Router();
const { z } = require('zod');
const prisma = require('../prisma');
const { HttpError, auth, validate, parseId, pageMeta } = require('../middleware');

const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  minRating: z.coerce.number().int().min(1).max(5).optional(),
});
const reviewBody = z.object({ rating: z.number().int().min(1).max(5), comment: z.string().max(1000).optional() });
const reviewUpdate = reviewBody.partial();

async function findReview(id) {
  const review = await prisma.review.findUnique({ where: { id } });
  if (!review) throw new HttpError(404, 'Отзыв не найден');
  return review;
}

// Список отзывов игры (публичный, с фильтром и пагинацией)
router.get('/games/:id/reviews', validate(listQuery, 'query'), async (req, res) => {
  const gameId = parseId(req.params.id);
  const { page, limit, minRating } = req.data.query;
  const where = { gameId, ...(minRating && { rating: { gte: minRating } }) };
  const [data, total] = await Promise.all([
    prisma.review.findMany({
      where,
      include: { user: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.review.count({ where }),
  ]);
  res.json({ data, meta: pageMeta(page, limit, total) });
});

router.post('/games/:id/reviews', auth, validate(reviewBody), async (req, res) => {
  const gameId = parseId(req.params.id);
  if (!(await prisma.game.findUnique({ where: { id: gameId } }))) throw new HttpError(404, 'Игра не найдена');
  const exists = await prisma.review.findUnique({ where: { userId_gameId: { userId: req.user.id, gameId } } });
  if (exists) throw new HttpError(409, 'Вы уже оставили отзыв на эту игру');
  res.status(201).json(await prisma.review.create({ data: { ...req.data.body, gameId, userId: req.user.id } }));
});

router.get('/reviews/:id', async (req, res) => {
  res.json(await findReview(parseId(req.params.id)));
});

// Редактировать может только автор
router.put('/reviews/:id', auth, validate(reviewUpdate), async (req, res) => {
  const review = await findReview(parseId(req.params.id));
  if (review.userId !== req.user.id) throw new HttpError(403, 'Можно редактировать только свой отзыв');
  res.json(await prisma.review.update({ where: { id: review.id }, data: req.data.body }));
});

// Удалить может автор или ADMIN
router.delete('/reviews/:id', auth, async (req, res) => {
  const review = await findReview(parseId(req.params.id));
  if (review.userId !== req.user.id && req.user.role !== 'ADMIN') throw new HttpError(403, 'Нет прав на удаление этого отзыва');
  await prisma.review.delete({ where: { id: review.id } });
  res.status(204).end();
});

module.exports = router;
