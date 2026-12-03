// Titik permulaan pelayan: migrasi → seed demo (idempoten) → HTTP.
import { serve } from '@hono/node-server';
import { getDb } from './db/index.js';
import { migrate } from './db/migrate.js';
import { seedAll } from './seed/index.js';
import { createApp } from './web/app.js';
import { config } from './config.js';

const db = await getDb();
await migrate(db, true);
await seedAll(db, true);
const app = createApp(db);
const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`\nMyProduktiviti berjalan di ${config.baseUrl} (port ${info.port})`);
  console.log(`  Pangkalan data: ${db.kind === 'pg' ? 'PostgreSQL (DATABASE_URL)' : `PGlite setempat (${config.dataDir}/pg)`}`);
  console.log(`  Demonstrasi:    ${config.baseUrl}/demo`);
  console.log(`  E-mel: ${config.emailAdapter}${config.emailAdapter === 'setempat' ? ' (peti keluar setempat, tidak dihantar)' : ''} · AI: ${config.aiAdapter}${config.aiAdapter === 'ujian' ? ' (respons ujian)' : ''}`);
  if (config.devLogin) console.log(`  Akses demo mengikut peranan: ${config.baseUrl}/dev/akaun (loopback sahaja)`);
});
const shutdown = async () => { server.close(); await db.close(); process.exit(0); };
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
