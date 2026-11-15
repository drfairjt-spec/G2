/**
 * A stand-in for the Zarinpal gateway so the VIP browser test runs offline.
 * The app reaches it through ZARINPAL_TEST_HOST (development only, see
 * src/server/payments.ts). It implements the three calls the app makes:
 *   POST /pg/v4/payment/request.json  -> a new authority
 *   GET  /pg/StartPay/:authority       -> "the user paid": back to the callback
 *   POST /pg/v4/payment/verify.json   -> code 100 with a ref_id
 */
import http from 'http';

const port = Number(process.env.FAKE_ZARINPAL_PORT) || 3980;
const callbacks = new Map<string, string>();
let next = 1;

const readJson = (req: http.IncomingMessage) => new Promise<any>(resolve => {
  let body = '';
  req.on('data', c => { body += c; });
  req.on('end', () => { try { resolve(JSON.parse(body)); } catch { resolve({}); } });
});
const send = (res: http.ServerResponse, data: unknown) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
};

http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host}`);
  if (req.method === 'POST' && url.pathname === '/pg/v4/payment/request.json') {
    const body = await readJson(req);
    const authority = `A${String(next++).padStart(35, '0')}`;
    callbacks.set(authority, body.callback_url);
    return send(res, { data: { code: 100, message: 'Success', authority }, errors: [] });
  }
  if (req.method === 'POST' && url.pathname === '/pg/v4/payment/verify.json') {
    const body = await readJson(req);
    const known = callbacks.has(body.authority);
    return send(res, known ? { data: { code: 100, ref_id: 987654 }, errors: [] } : { data: {}, errors: { code: -54 } });
  }
  const start = url.pathname.match(/^\/pg\/StartPay\/(.+)$/);
  if (req.method === 'GET' && start) {
    const authority = decodeURIComponent(start[1]);
    const cb = callbacks.get(authority);
    if (!cb) { res.writeHead(404); return res.end('unknown authority'); }
    res.writeHead(302, { Location: `${cb}?Authority=${encodeURIComponent(authority)}&Status=OK` });
    return res.end();
  }
  if (url.pathname === '/health') return send(res, { ok: true });
  res.writeHead(404); res.end();
}).listen(port, '127.0.0.1', () => console.log(`fake zarinpal on ${port}`));
