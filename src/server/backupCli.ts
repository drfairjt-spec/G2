import { runBackup } from './backup';

runBackup().then(file => console.log(`Backup written: ${file}`)).catch(err => {
  console.error(err);
  process.exit(1);
});
