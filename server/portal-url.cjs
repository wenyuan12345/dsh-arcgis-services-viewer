// Shared Portal URL normalization for both the CJS Portal client and ESM config.
function normalizePortalUrl(value) {
  let url = String(value || '').trim().replace(/\/+$/, '');
  if (!url) return '';
  url = url.replace(/\/sharing\/rest$/i, '').replace(/\/home$/i, '');
  return url.replace(/\/+$/, '');
}

module.exports = { normalizePortalUrl };
