/**
 * Demo pictures are served by our own server (images.unsplash.com is blocked
 * in Iran without a VPN): no Unsplash links in code or seed data, every local
 * picture exists, and stored links are rewritten.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { localizeStockImages, STOCK_IMAGE_DIR } from '../stockImages';

const root = process.cwd();

test('Unsplash links become local paths, deleted photos get a replacement', () => {
  assert.equal(
    localizeStockImages('https://images.unsplash.com/photo-1562322140-8baeececf3df?q=80&w=600&auto=format&fit=crop'),
    `${STOCK_IMAGE_DIR}/photo-1562322140-8baeececf3df.jpg`,
  );
  assert.equal(
    localizeStockImages('{"avatar":"https://images.unsplash.com/photo-1594744803329-e58b31de215f?q=80&w=150"}'),
    `{"avatar":"${STOCK_IMAGE_DIR}/photo-1580489944761-15a19d654956.jpg"}`,
  );
  assert.equal(localizeStockImages('/uploads/avatars/x.png'), '/uploads/avatars/x.png');
});

test('code and seed data reference only local pictures that exist', () => {
  const files = ['server.ts', ...walk(path.join(root, 'src'))].filter(f => /\.(ts|tsx)$/.test(f) && !/\.test\.ts$|stockImages\.ts$/.test(f));
  for (const f of files) {
    const text = fs.readFileSync(path.isAbsolute(f) ? f : path.join(root, f), 'utf8');
    assert.ok(!/https?:\/\/images\.unsplash\.com/.test(text), `${f} still links to Unsplash`);
    for (const m of text.matchAll(/\/images\/stock\/[a-z0-9-]+\.jpg/g)) {
      assert.ok(fs.existsSync(path.join(root, 'public', m[0])), `${f}: missing ${m[0]}`);
    }
  }
});

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
}
