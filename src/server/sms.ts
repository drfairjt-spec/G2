/**
 * SMS delivery behind one interface, so CRM code never binds to a vendor.
 * Iranian providers (e.g. Kavenegar, SMS.ir) and global ones (e.g. Twilio)
 * never overlap because of sanctions, so the adapter is chosen by config.
 *
 * Only the log-only adapter ships today: campaigns are recorded in the CRM
 * and printed to the server log, but no real SMS is sent until a provider
 * adapter is implemented and SMS_PROVIDER is set.
 */
export interface SmsProvider {
  readonly name: string;
  send(phone: string, text: string): Promise<void>;
}

class LogOnlySmsProvider implements SmsProvider {
  readonly name = 'log-only';
  async send(phone: string, text: string): Promise<void> {
    const masked = phone.length > 4 ? `${'*'.repeat(phone.length - 4)}${phone.slice(-4)}` : phone;
    console.log(`[sms:log-only] to ${masked}: ${text}`);
  }
}

let provider: SmsProvider | null = null;

export function getSmsProvider(): SmsProvider {
  if (!provider) {
    switch (process.env.SMS_PROVIDER) {
      // case 'kavenegar': provider = new KavenegarSmsProvider(process.env.SMS_API_KEY!); break;
      default:
        provider = new LogOnlySmsProvider();
    }
  }
  return provider;
}
