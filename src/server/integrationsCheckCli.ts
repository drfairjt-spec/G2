import './env';
import { checkKavenegar, checkZarinpal, type CheckLine } from './integrationsCheck';

// npm run check:integrations [-- --send 09xxxxxxxxx]
const i = process.argv.indexOf('--send');
const sendTo = i > 0 ? process.argv[i + 1] : undefined;
const fetch = globalThis.fetch as any;

function print(title: string, lines: CheckLine[]) {
  console.log(`\n${title}`);
  for (const l of lines) console.log(`  ${l.ok === true ? 'OK  ' : l.ok === false ? 'FAIL' : 'note'}  ${l.name}: ${l.detail}`);
}

(async () => {
  const sms = await checkKavenegar(process.env, fetch, sendTo);
  const pay = await checkZarinpal(process.env, fetch);
  print('Kavenegar (SMS)', sms);
  print('Zarinpal (VIP payments)', pay);
  const failed = [...sms, ...pay].some(l => l.ok === false);
  console.log(failed ? '\nSome checks failed.' : '\nAll checks passed.');
  process.exit(failed ? 1 : 0);
})();
