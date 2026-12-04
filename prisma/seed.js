const bcrypt = require('bcryptjs');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
  const email = process.env.ADMIN_EMAIL || 'admin@example.com';
  const password = process.env.ADMIN_PASSWORD || 'admin12345';
  await prisma.user.upsert({
    where: { email },
    update: {},
    create: { email, name: 'Admin', role: 'ADMIN', passwordHash: await bcrypt.hash(password, 10) },
  });

  if ((await prisma.game.count()) === 0) {
    await prisma.game.createMany({
      data: [
        { title: 'The Witcher 3', genre: 'RPG', platform: 'PC', price: 29.99, stock: 50, releaseYear: 2015, description: 'Открытый мир и охота на монстров' },
        { title: 'Hades', genre: 'Roguelike', platform: 'PC', price: 24.99, stock: 40, releaseYear: 2020, description: 'Побег из подземного мира' },
        { title: 'Celeste', genre: 'Platformer', platform: 'Switch', price: 19.99, stock: 30, releaseYear: 2018, description: 'Сложный платформер' },
        { title: 'God of War', genre: 'Action', platform: 'PS5', price: 49.99, stock: 25, releaseYear: 2018, description: 'Кратос и Атрей' },
        { title: 'Stardew Valley', genre: 'Simulation', platform: 'PC', price: 14.99, stock: 100, releaseYear: 2016, description: 'Ферма мечты' },
        { title: 'Elden Ring', genre: 'RPG', platform: 'PS5', price: 59.99, stock: 20, releaseYear: 2022, description: 'Мир Междуземья' },
      ],
    });
  }
  console.log('Seed завершён. Админ:', email);
}

main().finally(() => prisma.$disconnect());
