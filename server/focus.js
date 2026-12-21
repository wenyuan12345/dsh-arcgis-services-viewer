// Lightweight per-session wake-up signals used to auto-open the ArcGIS side
// panel or the global ArcGIS settings section when an Agent tool interacts
// with that session.
export class FocusNotifier {
  constructor() {
    this.pending = new Map();
  }

  notify(sessionId = '', payload = {}) {
    const key = String(sessionId || '').trim();
    if (!key) return false;
    const previous = this.pending.get(key);
    const count = (previous?.count || 0) + 1;
    const action = payload?.action || previous?.action || 'view';
    const next = {
      count,
      action,
      message: payload?.message || previous?.message || '',
      portal: payload?.portal || previous?.portal || null,
    };
    this.pending.set(key, next);
    return true;
  }

  consume(sessionId = '') {
    const key = String(sessionId || '').trim();
    if (!key) return { pending: false, count: 0, action: 'view', message: '', portal: null };
    const state = this.pending.get(key);
    if (!state) {
      return { pending: false, count: 0, action: 'view', message: '', portal: null };
    }
    this.pending.delete(key);
    return { pending: true, ...state };
  }
}
