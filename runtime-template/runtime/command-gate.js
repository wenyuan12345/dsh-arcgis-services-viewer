// Authorization for the shell <-> runtime postMessage command channel.
// Pure logic so it can be unit-tested without a browser.

function normalizeParentOrigin(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (!/^https?:$/i.test(parsed.protocol)) return '';
    return raw === parsed.origin ? parsed.origin : '';
  } catch {
    return '';
  }
}

export function createCommandGate({
  embedded = false,
  token = '',
  parentOrigin = '',
  selfWindow = null,
  parentWindow = null,
} = {}) {
  const isEmbedded = Boolean(embedded);
  const allowedOrigin = normalizeParentOrigin(parentOrigin);
  const commandToken = String(token || '');

  function isAllowed(event, msg) {
    if (!event) return false;
    if (!isEmbedded) {
      // Standalone/top-level debugging (and scripts/smoke-runtime.mjs): only
      // accept messages posted by this very window.
      return Boolean(selfWindow && event.source === selfWindow);
    }
    if (!allowedOrigin || !commandToken || !parentWindow) return false;
    if (event.source !== parentWindow) return false;
    if (event.origin !== allowedOrigin) return false;
    return Boolean(msg && typeof msg.token === 'string' && msg.token === commandToken);
  }

  function canPost() {
    if (!isEmbedded) return true;
    return Boolean(allowedOrigin && commandToken && parentWindow);
  }

  function targetOrigin() {
    return isEmbedded ? allowedOrigin : '';
  }

  return {
    embedded: isEmbedded,
    parentOrigin: allowedOrigin,
    isAllowed,
    canPost,
    targetOrigin,
  };
}
