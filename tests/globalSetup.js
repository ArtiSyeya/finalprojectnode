const { execSync } = require('child_process');

module.exports = async () => {
  require('./env');
  execSync('npx prisma db push --skip-generate --accept-data-loss', { stdio: 'inherit', env: process.env });
};
