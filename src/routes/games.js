const router = require('express').Router();
const { z } = require('zod');
const prisma = require('../prisma');
const { HttpError, auth, requireRole, validate, parseId, pageMeta } = require('../middleware');

const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  genre: z.string().optional(),
  platform: z.string().optional(),
  search: z.string().optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  sort: z.enum(['price', 'title', 'createdAt', 'releaseYear']).default('createdAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
});

const gameBody = z.object({
  title: z.string().min(1),
  description: z.string().optional(),
  genre: z.string().min(1),
  platform: z.string().min(1),
  price: z.number().min(0),
  stock: z.number().int().min(0).default(0),
  releaseYear: z.number().int().min(1970).max(2100).optional(),
});
const gameUpdate = gameBody.partial();

// GET /api/games — публичный список с фильтрацией, сортировкой и пагинацией
router.get('/', validate(listQuery, 'query'), async (req, res) => {
  const { page, limit, genre, platform, search, minPrice, maxPrice, sort, order } = req.data.query;

  // SQLite-коннектор Prisma не поддерживает mode: 'insensitive'.
  // LIKE (contains) в SQLite регистронезависим для ASCII, поэтому для
  // фильтров по строковым полям используем contains вместо equals+mode.
  const where = {
    ...(genre && { genre: { contains: genre } }),
    ...(platform && { platform: { contains: platform } }),
    ...(search && { title: { contains: search } }),
    ...((minPrice !== undefined || maxPrice !== undefined) && {
      price: { gte: minPrice, lte: maxPrice },
    }),
  };

  const [data, total] = await Promise.all([
    prisma.game.findMany({
      where,
      orderBy: { [sort]: order },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.game.count({ where }),
  ]);

  res.json({ data, meta: pageMeta(page, limit, total) });
});

router.get('/:id', async (req, res) => {
  const id = parseId(req.params.id);
  const game = await prisma.game.findUnique({ where: { id } });
  if (!game) throw new HttpError(404, 'Игра не найдена');
  const agg = await prisma.review.aggregate({
    where: { gameId: id },
    _avg: { rating: true },
    _count: true,
  });
  res.json({ ...game, rating: { average: agg._avg.rating, count: agg._count } });
});

// Запись — только ADMIN
router.post('/', auth, requireRole('ADMIN'), validate(gameBody), async (req, res) => {
  res.status(201).json(await prisma.game.create({ data: req.data.body }));
});

router.put('/:id', auth, requireRole('ADMIN'), validate(gameUpdate), async (req, res) => {
  res.json(await prisma.game.update({ where: { id: parseId(req.params.id) }, data: req.data.body }));
});

router.delete('/:id', auth, requireRole('ADMIN'), async (req, res) => {
  await prisma.game.delete({ where: { id: parseId(req.params.id) } });
  res.status(204).end();
});

module.exports = router;