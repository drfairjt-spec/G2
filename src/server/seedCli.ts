// CLI entry for `npm run db:seed` (add `-- --force` to wipe and reseed).
// Kept out of seed.ts so the server bundle never runs "am I the main module?"
// checks, which relied on import.meta and crashed the CJS production build.
import './env';
import { seedDatabase } from './seed';

seedDatabase(process.argv.includes('--force'));
