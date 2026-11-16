/**
 * Creates the two Kavenegar verify templates the app uses, through Kavenegar's
 * template API (kavenegar.com/customers.html: verify/templatelist and
 * verify/addtemplate), so nobody has to type them into the panel
 * (npm run setup:kavenegar).
 *
 *   OTP       %token = login code                       -> KAVENEGAR_OTP_TEMPLATE
 *   reminder  %token time, %token2 date, %token10 place -> KAVENEGAR_REMINDER_TEMPLATE
 *
 * Existing templates are left alone; only their review state is reported.
 * Kavenegar reviews new templates (PendingReview -> Approved) before they send.
 * Names are English with no spaces or "_" (Kavenegar rule).
 * The API key sits in the URL, so output never contains it.
 */
type Fetch = (url: string, init?: any) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;
export type SetupLine = { name: string; ok: boolean | null; detail: string };

export const OTP_TEXT = 'کد ورود شما به لجندین: %token';
export const REMINDER_TEXT = 'لجندین: یادآوری نوبت فردا %token2 ساعت %token در %token10';
const NAME_RULE = /^[A-Za-z0-9-]+$/;

const pick = (o: any, ...keys: string[]) => {
  for (const k of keys) if (o?.[k] !== undefined && o?.[k] !== null) return o[k];
  return undefined;
};

async function call(fetch: Fetch, url: string): Promise<{ status: number; message: string; entries: any }> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    const body = await res.json().catch(() => null);
    return { status: body?.return?.status ?? res.status, message: body?.return?.message ?? '', entries: body?.entries };
  } catch (err) {
    return { status: 0, message: (err as Error).name, entries: null };
  }
}

const HINTS: Record<number, string> = {
  0: 'Kavenegar unreachable',
  403: 'API key rejected',
  407: 'template API not enabled for this account: create the template in the panel instead (texts in docs/SMS_SETUP.md)',
  418: 'not enough credit',
  426: 'template API needs Kavenegar advanced service: create the template in the panel instead (texts in docs/SMS_SETUP.md)',
  602: 'name already used',
  710: 'invalid token in text',
};
const explain = (status: number, message: string) => `${status} ${HINTS[status] ?? message}`.trim();

export async function setupKavenegarTemplates(env: NodeJS.ProcessEnv, fetch: Fetch): Promise<SetupLine[]> {
  const key = env.SMS_API_KEY || '';
  if (!key) return [{ name: 'SMS_API_KEY', ok: false, detail: 'empty: paste the key from the Kavenegar panel into .env' }];

  const wanted = [
    { env: 'KAVENEGAR_OTP_TEMPLATE', name: env.KAVENEGAR_OTP_TEMPLATE || '', text: OTP_TEXT },
    { env: 'KAVENEGAR_REMINDER_TEMPLATE', name: env.KAVENEGAR_REMINDER_TEMPLATE || '', text: REMINDER_TEXT },
  ];
  const out: SetupLine[] = [];
  for (const w of wanted) {
    if (!w.name) out.push({ name: w.env, ok: false, detail: 'empty: set a template name first' });
    else if (!NAME_RULE.test(w.name)) out.push({ name: w.env, ok: false, detail: `"${w.name}": English letters, digits or "-" only` });
  }
  if (out.length) return out;

  const base = `https://api.kavenegar.com/v1/${encodeURIComponent(key)}/verify`;
  const list = await call(fetch, `${base}/templatelist.json`);
  if (list.status !== 200) return [{ name: 'Template list', ok: false, detail: explain(list.status, list.message) }];
  const rows: any[] = Array.isArray(list.entries) ? list.entries : (pick(list.entries, 'templates', 'items', 'list') ?? []);
  const existing = new Map<string, any>();
  for (const r of rows) {
    const n = pick(r, 'name', 'Name', 'templateName', 'TemplateName');
    if (typeof n === 'string') existing.set(n.toLowerCase(), r);
  }

  for (const w of wanted) {
    const found = existing.get(w.name.toLowerCase());
    if (found) {
      const state = String(pick(found, 'approvalstatus', 'approvalStatus', 'ApprovalStatus', 'status', 'Status', 'state') ?? 'unknown');
      const rejected = /reject/i.test(state);
      out.push({
        name: w.name, ok: /approved/i.test(state) ? true : rejected ? false : null,
        detail: `exists, state ${state}` + (rejected ? ': fix it in the panel' : ''),
      });
      continue;
    }
    const q = new URLSearchParams({
      name: w.name, sourceType: '0', sendMethod: '1', fallBackMethod: '3', textMessage: w.text, sourceName: 'Legendin',
    });
    if (env.APP_URL) q.set('sourceUrl', env.APP_URL);
    const add = await call(fetch, `${base}/addtemplate.json?${q}`);
    out.push(add.status === 200
      ? { name: w.name, ok: null, detail: 'created; waiting for Kavenegar review (PendingReview -> Approved)' }
      : { name: w.name, ok: false, detail: `not created: ${explain(add.status, add.message)}` });
  }
  return out;
}
