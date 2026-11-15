/**
 * SMS delivery behind one interface, so CRM code never binds to a vendor.
 * Iranian providers (e.g. Kavenegar, SMS.ir) and global ones (e.g. Twilio)
 * never overlap because of sanctions, so the adapter is chosen by config.
 *
 * Adapters: log-only (default, dev) and kavenegar (SMS_PROVIDER=kavenegar).
 */
export interface SmsProvider {
  readonly name: string;
  send(phone: string, text: string): Promise<void>;
  /** Optional dedicated OTP path (provider verify templates are delivered faster
   * and are not blocked as advertising). Falls back to send() when absent. */
  sendOtp?(phone: string, code: string, text: string): Promise<void>;
  /** Optional appointment reminder path (provider template). Falls back to send(). */
  sendReminder?(phone: string, r: { date: string; time: string; place: string }, text: string): Promise<void>;
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) =>
  Promise<{ ok: boolean; status: number; json(): Promise<any> }>;

/**
 * Kavenegar (kavenegar.com) REST adapter.
 * SMS_API_KEY            API key from the panel.
 * KAVENEGAR_SENDER       sender line for plain messages (CRM campaigns).
 * KAVENEGAR_OTP_TEMPLATE verify template name; its %token is the login code.
 *                        Without it, login codes go out as plain messages.
 * KAVENEGAR_REMINDER_TEMPLATE appointment reminder template: %token = time,
 *                        %token2 = date, %token10 = salon/artist name.
 *                        Without it, reminders go out as plain messages.
 */
export class KavenegarSmsProvider implements SmsProvider {
  readonly name = 'kavenegar';
  constructor(
    private apiKey: string,
    private opts: { sender?: string; otpTemplate?: string; reminderTemplate?: string; fetch?: FetchLike; timeoutMs?: number } = {},
  ) {
    if (!apiKey) throw new Error('SMS_PROVIDER=kavenegar needs SMS_API_KEY.');
  }

  private async call(method: string, params: Record<string, string>): Promise<void> {
    const url = `https://api.kavenegar.com/v1/${encodeURIComponent(this.apiKey)}/${method}.json`;
    const doFetch = this.opts.fetch ?? (globalThis.fetch as unknown as FetchLike);
    const res = await doFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8' },
      body: new URLSearchParams(params).toString(),
      signal: AbortSignal.timeout(this.opts.timeoutMs ?? 10_000),
    });
    let body: any = null;
    try { body = await res.json(); } catch { /* non-JSON error page */ }
    const status = body?.return?.status ?? res.status;
    if (!res.ok || status !== 200) {
      // Never include the API key (it is in the URL) in the error.
      throw new Error(`Kavenegar ${method} failed: ${status} ${body?.return?.message ?? ''}`.trim());
    }
  }

  async send(phone: string, text: string): Promise<void> {
    const params: Record<string, string> = { receptor: phone, message: text };
    if (this.opts.sender) params.sender = this.opts.sender;
    await this.call('sms/send', params);
  }

  async sendOtp(phone: string, code: string, text: string): Promise<void> {
    if (!this.opts.otpTemplate) return this.send(phone, text);
    await this.call('verify/lookup', { receptor: phone, token: code, template: this.opts.otpTemplate });
  }

  async sendReminder(phone: string, r: { date: string; time: string; place: string }, text: string): Promise<void> {
    if (!this.opts.reminderTemplate) return this.send(phone, text);
    // token and token2 may not contain spaces; token10 allows up to five.
    await this.call('verify/lookup', {
      receptor: phone,
      template: this.opts.reminderTemplate,
      token: r.time.replace(/\s/g, ''),
      token2: r.date.replace(/\s/g, ''),
      token10: r.place.trim().split(/\s+/).slice(0, 6).join(' '),
    });
  }
}

class LogOnlySmsProvider implements SmsProvider {
  readonly name = 'log-only';
  async send(phone: string, text: string): Promise<void> {
    const masked = phone.length > 4 ? `${'*'.repeat(phone.length - 4)}${phone.slice(-4)}` : phone;
    console.log(`[sms:log-only] to ${masked}: ${text}`);
  }
}

let provider: SmsProvider | null = null;

/** Replace the provider (used by tests to capture codes). */
export function setSmsProvider(p: SmsProvider | null) {
  provider = p;
}

export function getSmsProvider(): SmsProvider {
  if (!provider) {
    switch (process.env.SMS_PROVIDER) {
      // Setting SMS_PROVIDER to a real adapter also turns OTP dev mode off.
      // Full checklist: docs/SMS_SETUP.md
      case 'kavenegar':
        provider = new KavenegarSmsProvider(process.env.SMS_API_KEY || '', {
          sender: process.env.KAVENEGAR_SENDER || undefined,
          otpTemplate: process.env.KAVENEGAR_OTP_TEMPLATE || undefined,
          reminderTemplate: process.env.KAVENEGAR_REMINDER_TEMPLATE || undefined,
        });
        break;
      case undefined:
      case '':
      case 'log-only':
        provider = new LogOnlySmsProvider();
        break;
      default:
        // Fail loudly: silently falling back would keep dev-mode login codes on.
        throw new Error(`Unknown SMS_PROVIDER "${process.env.SMS_PROVIDER}". Add its adapter in src/server/sms.ts.`);
    }
  }
  return provider;
}
