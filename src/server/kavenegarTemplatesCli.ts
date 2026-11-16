import './env';
import { setupKavenegarTemplates } from './kavenegarTemplates';

// npm run setup:kavenegar  (safe to rerun: existing templates are only reported)
(async () => {
  const lines = await setupKavenegarTemplates(process.env, globalThis.fetch as any);
  console.log('\nKavenegar verify templates');
  for (const l of lines) console.log(`  ${l.ok === true ? 'OK  ' : l.ok === false ? 'FAIL' : 'note'}  ${l.name}: ${l.detail}`);
  const failed = lines.some(l => l.ok === false);
  console.log(failed ? '\nSome steps failed.' : '\nDone. Rerun later to see the review state.');
  process.exit(failed ? 1 : 0);
})();
