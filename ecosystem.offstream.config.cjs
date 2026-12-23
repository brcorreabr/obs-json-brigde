// pm2 do modo offstream ($jogar a cada 60 min + leitor do Discord, admin na 8791).
// Uso: pm2 start ecosystem.offstream.config.cjs
// Não deixe rodando junto com o obs-json-bridge (manda $jogar e entra em raid em dobro).
module.exports = {
  apps: [
    {
      name: 'obs-offstream',
      script: 'src/supervisor.js',
      args: ['--offstream'],
      cwd: __dirname,
      autorestart: true,
    },
  ],
};
