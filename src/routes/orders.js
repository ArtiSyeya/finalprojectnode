const router = require('express').Router();
const { z } = require('zod');
const prisma = require('../prisma');
const { HttpError, auth, requireRole, validate, parseId, pageMeta } = require('../middleware');

router.use(auth);

const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  status: z.enum(['PENDING', 'PAID', 'CANCELLED']).optional(),
  userId: z.coerce.number().int().optional(), // фильтр только для ADMIN
});
const orderBody = z.object({
  items: z.array(z.object({ gameId: z.number().int().positive(), quantity: z.number().int().min(1).max(100) })).min(1),
});
const statusBody = z.object({ status: z.enum(['PAID', 'CANCELLED']) });

async function findOrderFor(user, id) {
  const order = await prisma.order.findUnique({ where: { id }, include: { items: true } });
  if (!order) throw new HttpError(404, 'Заказ не найден');
  if (order.userId !== user.id && user.role !== 'ADMIN') throw new HttpError(403, 'Это не ваш заказ'); // проверка владельца
  return order;
}

const restoreStock = (tx, order) =>
  Promise.all(order.items.map((i) => tx.game.update({ where: { id: i.gameId }, data: { stock: { increment: i.quantity } } })));

// Создать заказ (списывает остатки на складе)
router.post('/', validate(orderBody), async (req, res) => {
  const order = await prisma.$transaction(async (tx) => {
    let total = 0;
    const items = [];
    for (const { gameId, quantity } of req.data.body.items) {
      const game = await tx.game.findUnique({ where: { id: gameId } });
      if (!game) throw new HttpError(404, `Игра ${gameId} не найдена`);
      const updated = await tx.game.updateMany({ where: { id: gameId, stock: { gte: quantity } }, data: { stock: { decrement: quantity } } });
      if (updated.count === 0) throw new HttpError(409, `Недостаточно копий "${game.title}" на складе`);
      total += game.price * quantity;
      items.push({ gameId, quantity, price: game.price });
    }
    return tx.order.create({
      data: { userId: req.user.id, total: Math.round(total * 100) / 100, items: { create: items } },
      include: { items: true },
    });
  });
  res.status(201).json(order);
});

// USER видит свои заказы, ADMIN — все
router.get('/', validate(listQuery, 'query'), async (req, res) => {
  const { page, limit, status, userId } = req.data.query;
  const isAdmin = req.user.role === 'ADMIN';
  const where = { ...(status && { status }), ...(isAdmin ? userId && { userId } : { userId: req.user.id }) };
  const [data, total] = await Promise.all([
    prisma.order.findMany({ where, include: { items: true }, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit }),
    prisma.order.count({ where }),
  ]);
  res.json({ data, meta: pageMeta(page, limit, total) });
});

router.get('/:id', async (req, res) => {
  res.json(await findOrderFor(req.user, parseId(req.params.id)));
});

// Смена статуса — только ADMIN
router.patch('/:id/status', requireRole('ADMIN'), validate(statusBody), async (req, res) => {
  const order = await findOrderFor(req.user, parseId(req.params.id));
  const { status } = req.data.body;
  if (order.status !== 'PENDING') throw new HttpError(409, 'Менять статус можно только у заказа в статусе PENDING');
  const updated = await prisma.$transaction(async (tx) => {
    if (status === 'CANCELLED') await restoreStock(tx, order);
    return tx.order.update({ where: { id: order.id }, data: { status }, include: { items: true } });
  });
  res.json(updated);
});

// Удалить можно свой заказ в статусе PENDING (остатки возвращаются)
router.delete('/:id', async (req, res) => {
  const order = await findOrderFor(req.user, parseId(req.params.id));
  if (order.status !== 'PENDING') throw new HttpError(409, 'Удалить можно только заказ в статусе PENDING');
  await prisma.$transaction(async (tx) => {
    await restoreStock(tx, order);
    await tx.order.delete({ where: { id: order.id } });
  });
  res.status(204).end();
});

module.exports = router;
