/** Everything worth knowing about how a session went, sent out as it happens. */
export interface PlayEvent { type: string; [key: string]: unknown }
type Listener = (e: PlayEvent) => void;

const listeners = new Set<Listener>();

/** Say that something happened. Costs nothing when nobody listens. */
export function log(type: string, data: Record<string, unknown> = {}): void {
  if (listeners.size === 0) return;
  for (const l of listeners) l({ type, ...data });
}

export function listen(l: Listener): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}
