# VIP payments (Zarinpal)

VIP is granted **only by the server**, after Zarinpal verifies the payment. The client never sets `isVip` (it is a system field in `src/server/access.ts`).

## Flow
1. Client presses "Buy VIP" (`VipCheckoutButton`) and the app calls `POST /api/payments/vip`.
2. The server requests a payment from Zarinpal (v4 API), stores a `pending` row in `payments`, and returns the `StartPay` URL.
3. The user pays on Zarinpal, which redirects to `GET /api/payments/zarinpal/callback?Authority=…&Status=OK|NOK`.
4. The server verifies with the **amount from its own row**. Code 100 or 101 marks the row `paid` and extends VIP by 30 days (`vipUntil`). Replayed callbacks do nothing.
5. The user lands on `/?payment=success|failed#/profile/<id>` and sees a toast.

## Going live
| Step | |
|---|---|
| 1 | Get a merchant id from the Zarinpal panel (requires a registered business and domain). |
| 2 | Set `ZARINPAL_MERCHANT_ID` and `APP_URL` (the callback must be on the domain registered with Zarinpal). |
| 3 | Optionally set `VIP_PRICE_TOMAN` (default 199000). |
| 4 | Test one real payment and check the `payments` table row (`status = 'paid'`, `ref_id`). |

Without a merchant id, development uses the **sandbox** gateway (no real money), and production shows "VIP coming soon". `ZARINPAL_SANDBOX=true` forces the sandbox on a staging server.

Tests: `src/server/payments.test.ts` (gateway stubbed).

## Check the connection

```bash
npm run check:integrations
```

Free: validates the Kavenegar key (shows credit) and the Zarinpal merchant id and callback domain (creates one unpaid request). Add `-- --send 09xxxxxxxxx` to send one real login SMS through the OTP template.
