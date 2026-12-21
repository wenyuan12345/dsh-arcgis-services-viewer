// Portal / custom GPServer printing helper and minimal image PDF builder.
import { portalPrintingServices, portalTokenForService } from './portal-service.js';

export function resolveOutputExt(format = 'pdf') {
  const value = String(format || 'pdf').toLowerCase();
  if (['png', 'jpg', 'jpeg', 'pdf', 'tif', 'tiff', 'gif', 'svg'].includes(value)) {
    return value === 'jpeg' ? 'jpg' : value;
  }
  return 'pdf';
}

export async function resolvePrintTaskUrl(rawUrl, token = '') {
  let url = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!url) return '';
  url = url.replace(/\/execute$/i, '');
  if (!/\/GPServer$/i.test(url)) return url;
  const infoUrl = `${url}?f=json${token ? `&token=${encodeURIComponent(token)}` : ''}`;
  try {
    const res = await fetch(infoUrl, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data?.error) throw new Error(data.error.message || '打印服务返回错误');
    const tasks = Array.isArray(data?.tasks) ? data.tasks : [];
    const taskNames = Array.isArray(data?.taskNames) ? data.taskNames : [];
    const candidates = [...tasks, ...taskNames].map((item) => String(item || '').trim()).filter(Boolean);
    if (!candidates.length) return `${url}/Export%20Web%20Map%20Task`;
    const chosen =
      candidates.find((name) => /export web map task/i.test(name)) ||
      candidates.find((name) => /export web map/i.test(name)) ||
      candidates[0];
    return `${url}/${encodeURIComponent(chosen)}`;
  } catch {
    return `${url}/Export%20Web%20Map%20Task`;
  }
}

async function jsonFetch(url, options = {}) {
  const res = await fetch(url, { signal: AbortSignal.timeout(options.timeoutMs || 60_000), ...options });
  if (!res.ok) throw new Error(`打印服务 HTTP ${res.status}`);
  const data = await res.json();
  if (data?.error) throw new Error(data.error.message || '打印服务返回错误');
  return data;
}

function outputUrlOf(result) {
  const value = result?.value;
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (value.url) return value.url;
  if (value.href) return value.href;
  return '';
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function resolvePrintService(config, serviceId = '') {
  const portalServices = await portalPrintingServices(config);
  const customUrl = String(config.get().print.serviceUrl || '').trim();
  const services = [...portalServices];
  if (customUrl) services.push({ id: 'custom', kind: 'custom', title: '自定义打印服务', url: customUrl });
  if (!services.length) throw new Error('没有可用的打印服务，请先在设置里配置打印服务或登录 Portal');
  let selected = serviceId
    ? services.find(
        (item) =>
          item.id === serviceId ||
          item.url === serviceId ||
          item.title === serviceId ||
          String(item.title || '').toLowerCase().includes(serviceId.toLowerCase())
      )
    : null;
  if (!selected && serviceId && /^https?:\/\//i.test(serviceId)) {
    selected = { id: 'manual', kind: 'custom', title: '指定打印服务', url: serviceId };
  }
  selected = selected || services[0];
  let token = '';
  if (selected.kind === 'portal') token = await portalTokenForService(config, selected.url);
  else token = config.get().print.token || '';
  const taskUrl = await resolvePrintTaskUrl(selected.url, token);
  return { ...selected, taskUrl, token };
}

export async function executeLayoutPrint({
  config,
  printServiceId = '',
  webMapJson,
  title = '',
  layout = 'A4 Landscape',
  format = 'pdf',
} = {}) {
  if (!webMapJson || typeof webMapJson !== 'object') throw new Error('缺少 Web_Map_as_JSON');
  const service = await resolvePrintService(config, printServiceId);
  const outFormat = resolveOutputExt(format);
  const body = new URLSearchParams();
  body.set('f', 'json');
  body.set('Web_Map_as_JSON', JSON.stringify(webMapJson));
  body.set('Format', outFormat);
  body.set('Layout_Template', layout || 'A4 Landscape');
  if (title) body.set('title', title);
  if (service.token) body.set('token', service.token);
  const data = await jsonFetch(service.taskUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
    timeoutMs: 120_000,
  });
  let outputUrl = '';
  let fileName = '';
  if (Array.isArray(data.results)) {
    outputUrl = outputUrlOf(data.results[0]);
    fileName = data.results[0]?.paramName ? `${data.results[0].paramName}.${outFormat}` : '';
  } else if (data.jobId) {
    const jobUrl = `${service.taskUrl.replace(/\/execute$/i, '')}/jobs/${encodeURIComponent(data.jobId)}`;
    const deadline = Date.now() + 180_000;
    let status = data.jobStatus || '';
    while (Date.now() < deadline) {
      if (status === 'esriJobSucceeded') break;
      if (['esriJobFailed', 'esriJobCancelled', 'esriJobDeleted', 'esriJobTimedOut'].includes(status)) {
        throw new Error(`打印任务失败：${status}`);
      }
      await sleep(1500);
      const query = new URLSearchParams({ f: 'json' });
      if (service.token) query.set('token', service.token);
      const jobData = await jsonFetch(`${jobUrl}?${query.toString()}`);
      status = jobData.jobStatus || '';
    }
    if (status !== 'esriJobSucceeded') throw new Error('打印任务等待超时');
    const query = new URLSearchParams({ f: 'json' });
    if (service.token) query.set('token', service.token);
    const resultData = await jsonFetch(`${jobUrl}/results/Output_File?${query.toString()}`);
    outputUrl = outputUrlOf(resultData);
  } else {
    outputUrl = outputUrlOf(data);
  }
  if (!outputUrl) throw new Error('打印服务没有返回输出文件地址');
  const download = new URL(outputUrl, service.taskUrl);
  if (service.token && !download.searchParams.has('token')) download.searchParams.set('token', service.token);
  const res = await fetch(download.toString(), { signal: AbortSignal.timeout(180_000) });
  if (!res.ok) throw new Error(`下载打印结果失败：HTTP ${res.status}`);
  const buffer = Buffer.from(await res.arrayBuffer());
  if (!buffer.length) throw new Error('打印服务返回了空文件');
  if (!fileName) fileName = `print-${Date.now()}.${outFormat}`;
  return { buffer, fileName, format: outFormat, serviceUrl: service.url, taskUrl: service.taskUrl };
}

// Minimal PDF embedding one JPEG image. Used for quick screenshot PDF export in browsers.
export function buildImagePdf(jpegBuffer, width, height) {
  const pxW = Math.max(1, Math.round(width || 1));
  const pxH = Math.max(1, Math.round(height || 1));
  const pageW = 595.28;
  const pageH = Math.round((pageW * pxH) / pxW * 100) / 100;
  const content = `q ${pageW} 0 0 ${pageH} 0 0 cm /Im0 Do Q`;
  const objects = [];
  objects.push('<< /Type /Catalog /Pages 2 0 R >>');
  objects.push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
  objects.push(
    `<< /Type /XObject /Subtype /Image /Width ${pxW} /Height ${pxH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBuffer.length} >>\nstream\n${jpegBuffer.toString('latin1')}\nendstream`
  );
  objects.push(`<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`);
  const chunks = [];
  const offsets = [0];
  let length = 0;
  const push = (text) => {
    const buf = Buffer.from(text, 'latin1');
    chunks.push(buf);
    length += buf.length;
  };
  push('%PDF-1.4\n');
  for (let i = 0; i < objects.length; i += 1) {
    offsets[i + 1] = length;
    push(`${i + 1} 0 obj\n${objects[i]}\nendobj\n`);
  }
  const xrefOffset = length;
  push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  for (let i = 1; i <= objects.length; i += 1) {
    push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  push(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);
  return Buffer.concat(chunks);
}
