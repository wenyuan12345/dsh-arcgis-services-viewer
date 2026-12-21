// 网络请求兜底：
// 部分 Linux 环境把 localhost 解析成 ::1，而 ArcGIS Server 只监听 IPv4，
// Node 的 fetch 会直接报 "fetch failed"。首次失败后自动改用 127.0.0.1 重试一次。
// 同时把底层错误码（ECONNREFUSED / ENOTFOUND / ETIMEDOUT）带出来，方便排查。

function localhostVariant(url) {
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== 'localhost') return '';
    parsed.hostname = '127.0.0.1';
    return parsed.toString();
  } catch {
    return '';
  }
}

function describeFetchError(err) {
  const cause = err?.cause;
  const code = cause?.code || cause?.errno || '';
  const detail = cause?.message || '';
  const base = err?.message || String(err);
  if (code) return `${base}（${code}）`;
  if (detail && detail !== base) return `${base}（${detail}）`;
  return base;
}

async function fetchWithFallback(url, options = {}) {
  try {
    return await fetch(url, options);
  } catch (err) {
    // FormData 的 body 可能已经被消费，不能安全重试
    if (options.body instanceof FormData) throw err;
    const alt = localhostVariant(url);
    if (!alt) throw err;
    try {
      return await fetch(alt, options);
    } catch {
      throw err;
    }
  }
}

module.exports = { fetchWithFallback, describeFetchError, localhostVariant };
