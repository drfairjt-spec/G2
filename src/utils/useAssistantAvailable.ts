import { useEffect, useState } from "react";
import { apiFetch } from "./api";

/**
 * Whether the AI assistant can answer right now (key configured and Gemini
 * reachable), from /api/chat/status. Starts as false so the assistant is never
 * advertised before the server confirms it: Gemini is blocked from Iranian IPs,
 * and a promo for a feature that then refuses to work is worse than none.
 */
export function useAssistantAvailable(): boolean {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    let alive = true;
    apiFetch("/api/chat/status")
      .then(r => (r.ok ? r.json() : null))
      .then(st => { if (alive) setAvailable(Boolean(st && st.available !== false)); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);
  return available;
}
