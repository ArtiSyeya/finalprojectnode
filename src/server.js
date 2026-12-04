try {
  process.loadEnvFile(); // читает .env, если он есть
} catch {}

const app = require('./app');

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Game Store API: http://localhost:${port}  |  Swagger: http://localhost:${port}/api/docs`));
