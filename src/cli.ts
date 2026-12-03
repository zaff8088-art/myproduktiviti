// Arahan baris perintah: migrate | seed | reset-demo | export-demo
import { getDb } from './db/index.js';
import { migrate } from './db/migrate.js';
import { seedAll, resetSpace } from './seed/index.js';

const cmd = process.argv[2];
const db = await getDb();
try {
  if (cmd === 'migrate') { await migrate(db, true); }
  else if (cmd === 'seed') { await migrate(db, true); await seedAll(db, true); }
  else if (cmd === 'reset-demo') {
    await migrate(db, true);
    await resetSpace(db, 'demo'); await resetSpace(db, 'ujian');
    await seedAll(db, true);
    console.log('[demo] Data demo dan ruang ujian telah ditetapkan semula. Data rasmi tidak disentuh.');
  } else if (cmd === 'export-demo') {
    const { exportDemo } = await import('./web/export.js');
    await migrate(db, true); await seedAll(db, false);
    const dir = await exportDemo(db, process.argv[3] ?? 'eksport-demo');
    console.log(`[eksport] Pratonton statik demo ditulis ke ${dir}`);
  } else {
    console.log('Penggunaan: tsx src/cli.ts <migrate|seed|reset-demo|export-demo>');
    process.exitCode = 1;
  }
} finally {
  await db.close();
}
