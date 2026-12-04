// Настройки окружения для тестов (выполняется перед каждым тестовым файлом и в globalSetup)
try {
  process.loadEnvFile();
} catch {}

process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'test-access-secret';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh-secret';
// Тесты работают в отдельной схеме "test", данные разработки не затрагиваются
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/gamestore?schema=test';
