const tr = require('../src/i18n.js').text;
const { inspect, rasterType, maxDecodedBytes } = require('./raster-images.cjs');
const { rasterizeSvg } = require('./svg-preview.cjs');
const { BlockList, isIP } = require('node:net');
const { isTrackingImage } = require('../src/rich-content.js');
const localAddresses = new BlockList();
for (const [address, prefix] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.168.0.0',16],['198.18.0.0',15],['224.0.0.0',4],['240.0.0.0',4]]) localAddresses.addSubnet(address, prefix, 'ipv4');
for (const [address, prefix] of [['::',128],['::1',128],['fc00::',7],['fe80::',10],['ff00::',8]]) localAddresses.addSubnet(address, prefix, 'ipv6');
const isOwaAttachment = (url, origin) => url.origin === origin && url.pathname.toLowerCase() === '/owa/service.svc/s/getfileattachment';
function sourceURL(value, origin) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || !origin || url.username || url.password || value.length > 16000 || isTrackingImage(url.href) || isOwaAttachment(url, origin)) throw new Error(tr('Неподдерживаемый адрес изображения'));
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, ''), family = isIP(host);
  // HTTP/HTTPS images use an anonymous session, including corporate short names.
  // Preserve OWA access while rejecting unrelated literal local endpoints.
  if (url.origin !== new URL(origin).origin && (host === 'localhost' || host.endsWith('.localhost') || family && localAddresses.check(host, family === 4 ? 'ipv4' : 'ipv6'))) throw new Error(tr('Неподдерживаемый адрес изображения'));
  return url.href;
}
function sources(html) {
  const images = new Set();
  for (const [tag] of String(html || '').matchAll(/<!--[\s\S]*?(?:-->|$)|<img(?=[\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    if (tag.startsWith('<!--')) continue;
    for (const [, name, double, single, bare] of tag.slice(4, -1).matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
      if (name.toLowerCase() !== 'src') continue;
      const src = (double ?? single ?? bare ?? '').replace(/&(?:([a-z]+);|#(\d+);?|#x([a-f0-9]+);?)/gi, (entity, named, decimal, hex) => {
        if (named) return ({ amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' })[named.toLowerCase()] ?? entity;
        const code = decimal ? Number(decimal) : Number.parseInt(hex, 16);
        return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '\ufffd';
      });
      if (src && !isTrackingImage(src)) images.add(src);
      break;
    }
  }
  return [...images];
}
const hostname = url => url.hostname.replace(/\.$/, '');
function domains(value) {
  if (!Array.isArray(value) || value.length > 50) throw new Error(tr('Проверьте список доменов изображений'));
  return [...new Set(value.map(domain => {
    if (typeof domain !== 'string' || domain.length > 253 || !/^[\p{L}\p{N}.-]+$/u.test(domain)) throw new Error(tr('Проверьте список доменов изображений'));
    const host = hostname(new URL(`https://${domain}`));
    if (!host || host.split('.').some(label => !label || /^-|-$/.test(label))) throw new Error(tr('Проверьте список доменов изображений'));
    return host;
  }))];
}
function imagePolicy(origin, { imageAllow = [], imageDeny = [], blockExternalImages = false } = {}, confirmed = false) {
  const owa = hostname(new URL(origin));
  const includes = (host, domain) => host === domain || host.endsWith(`.${domain}`);
  return value => {
    const url = new URL(value), host = hostname(url);
    if (imageDeny.some(domain => includes(host, domain))) return false;
    return confirmed || url.protocol === 'https:' && (!blockExternalImages || includes(host, owa) || imageAllow.some(domain => includes(host, domain)));
  };
}
function checkPolicy(url, allowed) {
  if (allowed && !allowed(url)) throw Object.assign(new Error(tr('Внешние изображения заблокированы')), { code: 'IMAGE_BLOCKED' });
}
function cid(value) {
  let result = String(value || '').replace(/^cid:/i, '');
  try { result = decodeURIComponent(result); } catch { /* Keep malformed identifiers unmatched. */ }
  return result.replace(/^<|>$/g, '').toLowerCase();
}
async function load(current, fetchAttachment, fetchRemote, origin, { inlineOnly = false, allowed } = {}) {
  const images = {}, errors = {}; let total = 0, decoded = 0, blocked = false;
  const queue = [];
  for (const src of sources(current.html)) {
    const url = URL.parse(src, `${origin}/owa/`);
    const localLink = src.length <= 16000 && url && isOwaAttachment(url, origin) && !url.username && !url.password;
    const inline = /^cid:/i.test(src) || localLink;
    if (inlineOnly && !inline) continue;
    try {
      const key = localLink ? url.searchParams.get('id') : inline ? cid(src) : '';
      const attachment = key && current.attachments.find(file => (localLink ? file.id : cid(file.contentId)) === key);
      if (inline && !attachment) throw new Error(tr('Встроенное изображение не найдено во вложениях'));
      const remote = !inline && !/^data:/i.test(src) ? sourceURL(url?.href || src, origin) : null;
      if (remote) checkPolicy(remote, allowed);
      if (queue.length < 12) queue.push({ src, attachment, remote });
    } catch (error) {
      if (error.code === 'IMAGE_BLOCKED') blocked = true;
      else errors[src] = error.message;
    }
  }
  async function worker() {
    while (queue.length) {
      const { src, attachment, remote } = queue.shift();
      try {
        let image;
        if (attachment) {
          if (attachment.size > 5 * 1024 * 1024) throw new Error(tr('Изображение превышает 5 МБ'));
          image = await fetchAttachment(attachment.id);
        } else if (/^data:/i.test(src)) {
          const match = /^data:(image\/[a-z]+);base64,([A-Za-z0-9+/=\r\n]+)$/.exec(src);
          if (!match) throw new Error(tr('Неподдерживаемый формат изображения'));
          image = { ContentType: match[1], Content: match[2] };
        } else {
          if (!fetchRemote) throw new Error(tr('Загрузка внешних изображений недоступна'));
          image = await fetchRemote(remote);
        }
        const result = inspect(image);
        total += result.compressedBytes; decoded += result.decodedBytes;
        if (decoded > maxDecodedBytes) throw new Error(tr('Превышен лимит распакованных изображений письма'));
        if (total > 12 * 1024 * 1024) throw new Error(tr('Лимит изображений письма — 12 МБ'));
        images[src] = result.dataURL;
      } catch (error) { if (error.code === 'IMAGE_BLOCKED') blocked = true; else errors[src] = error.message; }
    }
  }
  await Promise.all(Array.from({ length: 3 }, worker));
  return { images, errors, ...(blocked ? { blocked } : {}) };
}
async function fetchContentImage(url, origin, imageSession, lifetime, allowed) {
  url = sourceURL(new URL(url, `${origin}/owa/`).href, origin);
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 15000);
  const signal = AbortSignal.any([controller.signal, lifetime]);
  try {
    signal.throwIfAborted();
    let response;
    for (let redirect = 0; redirect <= 4; redirect++) {
      checkPolicy(url, allowed);
      response = await imageSession.fetch(url, { credentials: 'omit', redirect: 'manual', referrerPolicy: 'no-referrer', signal });
      if (![301, 302, 303, 307, 308].includes(response.status)) break;
      await response.body?.cancel();
      url = sourceURL(new URL(response.headers.get('location'), url).href, origin);
    }
    if (!response.ok || response.status >= 300) throw new Error(`${tr("Изображение: HTTP")} ${response.status}`);
    const header = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const type = ({ 'image/x-png': 'image/png', 'image/jpg': 'image/jpeg', 'image/pjpeg': 'image/jpeg' })[header] || header;
    const generic = ['', 'application/octet-stream', 'binary/octet-stream'].includes(type);
    const svg = type === 'image/svg+xml';
    if (!generic && !svg && !['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(type)) {
      controller.abort();
      throw new Error(`${tr('Неподдерживаемый формат изображения')}${/^[a-z0-9.+-]{1,32}\/[a-z0-9.+-]{1,64}$/.test(type) ? ` (${type})` : ''}`);
    }
    const chunks = []; let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > 5 * 1024 * 1024) { controller.abort(); throw new Error(tr('Изображение превышает 5 МБ')); }
      chunks.push(Buffer.from(chunk));
    }
    const bytes = Buffer.concat(chunks);
    if (svg) return await rasterizeSvg(bytes, signal);
    const actual = rasterType(bytes);
    if (!actual || !generic && type !== actual) throw new Error(tr('Неподдерживаемый формат изображения'));
    return { ContentType: actual, Content: bytes.toString('base64') };
  } finally { clearTimeout(timer); controller.abort(); }
}
function fetchImageResponse(url, options, imageSession, net) {
  // Electron Session.fetch rejects manual redirects instead of returning their
  // Location. ClientRequest exposes them without following or authenticating.
  return new Promise((resolve, reject) => {
    const signal = options.signal;
    if (signal.aborted) { reject(signal.reason); return; }
    const request = net.request({ url, session: imageSession, redirect: 'manual', credentials: 'omit', useSessionCookies: false });
    let settled = false;
    const finish = (error, response) => {
      if (settled) return;
      settled = true; signal.removeEventListener('abort', abort);
      if (error) reject(error); else resolve(response);
    };
    const abort = () => { finish(signal.reason || new Error('Aborted')); request.abort(); };
    signal.addEventListener('abort', abort, { once: true });
    request.on('login', (_info, callback) => callback());
    request.on('redirect', (status, _method, location) => {
      finish(null, new Response(null, { status, headers: { location } })); request.abort();
    });
    request.on('error', error => finish(error));
    request.on('response', response => {
      const chunks = []; let size = 0;
      response.on('error', error => finish(error));
      response.on('aborted', () => finish(new Error(tr('Не удалось загрузить изображение'))));
      response.on('data', chunk => {
        if (settled) return;
        size += chunk.length;
        if (size > 5 * 1024 * 1024) { finish(new Error(tr('Изображение превышает 5 МБ'))); request.abort(); }
        else chunks.push(Buffer.from(chunk));
      });
      response.on('end', () => {
        if (settled) return;
        const type = response.headers['content-type'];
        const body = [204, 205, 304].includes(response.statusCode) ? null : Buffer.concat(chunks);
        try { finish(null, new Response(body, { status: response.statusCode, headers: type ? { 'content-type': Array.isArray(type) ? type[0] : type } : {} })); }
        catch (error) { finish(error); }
      });
    });
    request.setHeader('Accept', 'image/png,image/jpeg,image/gif,image/webp,image/*;q=0.8,*/*;q=0.1');
    request.end();
  });
}
module.exports = { sourceURL, sources, domains, imagePolicy, load, fetchContentImage, fetchImageResponse };
