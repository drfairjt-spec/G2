import { checkBackup } from './backup';

// npm run db:check-backup -- <backup file>
const file = process.argv[2];
if (!file) {
  console.error('Usage: npm run db:check-backup -- <path to legendin-*.db>');
  process.exit(2);
}
checkBackup(file).then(r => {
  console.log(`integrity: ${r.integrity}`);
  for (const [t, n] of Object.entries(r.counts)) console.log(`${t}: ${n ?? 'MISSING'}`);
  console.log(r.ok ? 'OK: safe to restore' : 'NOT OK: do not restore this file');
  process.exit(r.ok ? 0 : 1);
}).catch(err => {
  console.error(`NOT OK: ${err.message}`);
  process.exit(1);
});
