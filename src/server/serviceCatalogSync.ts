/**
 * Copies the service catalogue (src/serviceCatalog.ts) into the `services`
 * table on every start, so a server whose database was seeded long ago gets
 * new services and prices too. Rows from older catalogues that nothing points
 * at any more (old category lines) are removed; a row still referenced by a
 * booking or discount stays so history keeps its foreign key.
 */
import { db } from './db';
import { CATALOG_SERVICES } from '../serviceCatalog';

export function syncServiceCatalog(): { upserted: number; removed: number } {
  const upsert = db.prepare(`
    INSERT INTO services (id, parent_service_id, name, duration_minutes, price) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET parent_service_id = excluded.parent_service_id, name = excluded.name,
      duration_minutes = excluded.duration_minutes, price = excluded.price`);
  // Parents first, so a child's parent row always exists.
  for (const s of CATALOG_SERVICES) {
    upsert.run(s.id, s.parentServiceId ?? null, s.name, s.durationMinutes || 0, s.price || 0);
  }

  const keep = new Set(CATALOG_SERVICES.map(s => s.id));
  const stale = (db.prepare('SELECT id FROM services').all() as { id: string }[]).map(r => r.id).filter(id => !keep.has(id));
  let removed = 0;
  for (const id of stale) {
    const used =
      db.prepare('SELECT 1 FROM services WHERE parent_service_id = ? LIMIT 1').get(id) ||
      db.prepare('SELECT 1 FROM client_requests WHERE service_id = ? LIMIT 1').get(id) ||
      db.prepare('SELECT 1 FROM discounts WHERE service_id = ? LIMIT 1').get(id);
    if (!used) {
      db.prepare('DELETE FROM services WHERE id = ?').run(id);
      removed++;
    }
  }
  return { upserted: CATALOG_SERVICES.length, removed };
}
