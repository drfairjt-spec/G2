import { useEffect, useRef } from "react";

/**
 * Caches the signed-in user's id so the UI can render immediately on reload.
 * It is NOT a credential: identity comes from the httpOnly session cookie set
 * by /api/auth/verify-otp, and App.tsx confirms it with /api/auth/me.
 */
export const SESSION_KEY = "legendin_logged_in_user_id";

/** fetch() wrapper for the backend; the session cookie is sent automatically. */
export async function apiFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  return fetch(url, { credentials: "same-origin", ...init, headers });
}

export async function apiJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await apiFetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as any)?.error || `خطای سرور (${res.status})`);
  return data as T;
}

/** Fired after a server action so App.tsx reloads its data from the server. */
export const SERVER_CHANGED_EVENT = "legendin:server-changed";

/** Fired when a background save fails; App.tsx shows `detail.message` to the user. */
export const SYNC_ERROR_EVENT = "legendin:sync-error";

function reportSyncError(message: string) {
  window.dispatchEvent(new CustomEvent(SYNC_ERROR_EVENT, { detail: { message } }));
}

/**
 * Calls an endpoint that changes server state the client cannot (or must not)
 * change itself, such as hiring or ending a contract, then reloads all data.
 * The reload re-baselines useServerSync, so the result is not echoed back.
 * Throws with the server's message on failure, so callers can show it.
 */
export async function serverAction<T = unknown>(url: string, body?: unknown, method = "POST"): Promise<T> {
  const data = await enqueue(() =>
    apiJson<T>(url, { method, body: body === undefined ? undefined : JSON.stringify(body) })
  );
  window.dispatchEvent(new Event(SERVER_CHANGED_EVENT));
  return data;
}

/** localStorage.setItem that never throws (quota exceeded with base64 images used to crash the app). */
export function safeSetItem(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch (err) {
    console.warn(`Could not persist ${key} to localStorage:`, err);
  }
}

// All sync writes go through one queue so they reach the server in order
// (e.g. a newly registered user is saved before that user's first booking).
let queue: Promise<unknown> = Promise.resolve();
export function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const next = queue.then(task, task);
  queue = next.catch(() => undefined);
  return next;
}

interface SyncOptions {
  /** e.g. "/api/transactions" — items are written to `${endpoint}/${id}` */
  endpoint: string;
  /** Write method; leave requests use POST-with-id upsert, everything else PUT. */
  method?: "PUT" | "POST";
  /** When true, ids that disappear from state are DELETEd on the server. */
  deletable?: boolean;
}

/**
 * Write-through sync: diffs an entity array against what the server last
 * acknowledged and upserts only what changed. Before this, every write lived
 * only in localStorage and was overwritten by server data on the next reload.
 *
 * `generation` is 0 until server data has loaded, and must be incremented in
 * the same render that server data is (re)applied to state. A new generation
 * re-baselines the diff, so freshly loaded rows are neither echoed back nor —
 * critically — rows that vanished because of a reload ever DELETEd.
 */
export function useServerSync<T extends { id: string }>(items: T[], generation: number, options: SyncOptions) {
  const acked = useRef<Map<string, string> | null>(null);
  const baselineGeneration = useRef(0);
  const { endpoint, method = "PUT", deletable = false } = options;

  useEffect(() => {
    if (generation === 0) return;
    const current = new Map((items || []).map(item => [item.id, JSON.stringify(item)]));
    if (acked.current === null || baselineGeneration.current !== generation) {
      acked.current = current;
      baselineGeneration.current = generation;
      return;
    }
    const known = acked.current;

    for (const [id, json] of current) {
      if (known.get(id) === json) continue;
      known.set(id, json); // optimistic: avoid duplicate writes while in flight
      const url = method === "PUT" ? `${endpoint}/${encodeURIComponent(id)}` : endpoint;
      enqueue(() => apiFetch(url, { method, body: json }))
        .then(async res => {
          if (res.ok) return;
          const body = await res.json().catch(() => ({}));
          const reason = (body as any).error || `خطای سرور (${res.status})`;
          console.warn(`Sync ${method} ${url} rejected (${res.status}):`, reason);
          if (res.status >= 500) {
            // Retry server failures on the next change.
            known.delete(id);
            reportSyncError(`ذخیره تغییرات روی سرور انجام نشد و دوباره تلاش می‌شود: ${reason}`);
            return;
          }
          // 4xx is final: tell the user, and reload so the screen shows what
          // the server actually kept instead of the rejected change.
          reportSyncError(`این تغییر ذخیره نشد: ${reason}`);
          window.dispatchEvent(new Event(SERVER_CHANGED_EVENT));
        })
        .catch(err => {
          console.warn(`Sync ${method} ${url} failed:`, err);
          known.delete(id);
          reportSyncError("ارتباط با سرور برقرار نشد؛ تغییرات شما هنوز ذخیره نشده است.");
        });
    }

    for (const id of [...known.keys()]) {
      if (current.has(id)) continue;
      known.delete(id);
      if (deletable) {
        enqueue(() => apiFetch(`${endpoint}/${encodeURIComponent(id)}`, { method: "DELETE" }))
          .then(async res => {
            if (res.ok) return;
            const body = await res.json().catch(() => ({}));
            reportSyncError(`حذف انجام نشد: ${(body as any).error || `خطای سرور (${res.status})`}`);
            window.dispatchEvent(new Event(SERVER_CHANGED_EVENT));
          })
          .catch(err => {
            console.warn(`Sync DELETE ${endpoint}/${id} failed:`, err);
            reportSyncError("ارتباط با سرور برقرار نشد؛ حذف انجام نشد.");
          });
      }
    }
  }, [items, generation, endpoint, method, deletable]);
}
