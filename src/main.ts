import { createApiApp } from './api/app.ts';
import { config } from './config.ts';
import { pool } from './db.ts';
import { startGatewayWorker } from './domain/gateway-worker.ts';
import { close, listen } from './listen.ts';
import { migrate } from './migrate.ts';
import { seed } from './seed.ts';
import { createWebApp } from './web/app.ts';

const applied = await migrate();
console.log(applied.length ? `Migrações aplicadas: ${applied.join(', ')}` : 'Banco já migrado');
await seed();
console.log('Seed concluída');

const servers = [
  await listen(createWebApp(), config.webPort),
  await listen(createApiApp(), config.apiPort),
];
console.log(`Web na porta ${config.webPort}, API de parceiros na porta ${config.apiPort}`);
const gateway = startGatewayWorker();

async function shutdown(): Promise<void> {
  await Promise.all(servers.map(close));
  await gateway.stop();
  await pool.end();
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    shutdown().then(
      () => process.exit(0),
      (error) => {
        console.error(error);
        process.exit(1);
      },
    );
  });
}
