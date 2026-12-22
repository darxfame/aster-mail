/* No scripts, forms or navigation from email HTML. Only the parent handles link clicks. */
(function (root) {
  const styles = {
    color: /^(#[a-f0-9]{3,8}|[a-z]+|(?:rgb|hsl)a?\([0-9.,% /+-]+\))$/i,
    'background-color': /^(#[a-f0-9]{3,8}|[a-z]+|(?:rgb|hsl)a?\([0-9.,% /+-]+\))$/i,
    'font-family': /^[a-z0-9 ,"'.-]{1,150}$/i,
    'font-size': /^(?:[6-9]|[1-6][0-9]|7[0-2])(?:px|pt)$|^(?:xx-small|x-small|small|medium|large|x-large|xx-large)$/i,
    'font-weight': /^(?:normal|bold|bolder|[1-9]00)$/,
    'font-style': /^(?:normal|italic|oblique)$/,
    'text-decoration': /^(?:none|underline|line-through|overline)(?: (?:underline|line-through|overline))*$/,
    'text-align': /^(?:left|right|center|justify|start|end)$/,
    'vertical-align': /^(?:baseline|sub|super|top|middle|bottom)$/,
    'white-space': /^(?:normal|pre-wrap|pre-line)$/,
    'margin-left': /^(?:0|[1-9]\d?(?:px|pt))$/,
  };
  const styleAllowed = (name, value) => !!styles[name]?.test(value.trim());
  function isTrackingImage(value) {
    if (!/^(?:https?:)?\/\//i.test(String(value || '').trim())) return false;
    try {
      const url = new URL(value, 'https://image.invalid');
      const host = url.hostname.replace(/\.$/, '');
      return ['http:', 'https:'].includes(url.protocol) && (host === 'google-analytics.com' || host.endsWith('.google-analytics.com')) && /^\/(?:[gj]\/)?collect\/?$/.test(decodeURIComponent(url.pathname));
    } catch { return false; }
  }
  if (typeof module !== 'undefined') { module.exports = { styleAllowed, isTrackingImage }; return; }
  const length = '(?:0|[1-9]\\d{0,3}(?:px|pt)|[0-9]{1,2}(?:\\.\\d{1,2})?(?:em|rem|%)|100%)';
  const dimension = new RegExp(`^(?:auto|${length})$`);
  const spacing = new RegExp(`^${length}(?: ${length}){0,3}$`);
  const radiusLength = '(?:0|[0-9]+(?:\\.[0-9]+)?(?:px|pt|pc|cm|mm|in|q|em|rem|ex|ch|vw|vh|vmin|vmax|%))';
  const cornerRadius = new RegExp(`^${radiusLength}(?: ${radiusLength})?$`);
  const readerLayout = {
    display: /^(?:block|inline|inline-block|flex|inline-flex|grid|inline-grid|table|inline-table|table-row|table-cell)$/,
    'white-space': /^(?:nowrap|normal|pre-wrap|pre-line)$/,
    'line-height': /^(?:normal|[1-3](?:\.\d{1,2})?|[1-9]\d?(?:px|pt)|[1-3]\d\d%)$/,
    'flex-direction': /^(?:row|row-reverse|column|column-reverse)$/,
    'flex-wrap': /^(?:nowrap|wrap|wrap-reverse)$/,
    'align-items': /^(?:normal|start|end|center|baseline|stretch|flex-start|flex-end)$/,
    'justify-content': /^(?:normal|start|end|center|space-between|space-around|space-evenly|flex-start|flex-end)$/,
    'flex-grow': /^[0-9]$/, 'flex-shrink': /^[0-9]$/,
    'table-layout': /^(?:auto|fixed)$/, 'border-collapse': /^(?:collapse|separate)$/,
    'overflow-x': /^(?:visible|hidden|clip)$/, 'overflow-y': /^(?:visible|hidden|clip)$/,
    float: /^(?:left|right|none)$/, clear: /^(?:left|right|both|none)$/,
    'grid-template-columns': new RegExp(`^(?:${length}|auto|[1-9]fr)(?: (?:${length}|auto|[1-9]fr)){0,7}$`),
  };
  for (const name of ['width', 'max-width', 'min-width', 'height', 'max-height', 'min-height', 'flex-basis']) readerLayout[name] = dimension;
  for (const name of ['row-gap', 'column-gap', 'border-spacing']) readerLayout[name] = spacing;
  for (const edge of ['top', 'right', 'bottom', 'left']) {
    readerLayout[`margin-${edge}`] = dimension;
    readerLayout[`padding-${edge}`] = spacing;
    readerLayout[`border-${edge}-width`] = /^(?:0|[1-8](?:px|pt))$/;
    readerLayout[`border-${edge}-style`] = /^(?:none|solid|dashed|dotted)$/;
    readerLayout[`border-${edge}-color`] = styles.color;
  }
  for (const corner of ['top-left', 'top-right', 'bottom-left', 'bottom-right']) readerLayout[`border-${corner}-radius`] = cornerRadius;
  const readerProperties = [...new Set([...Object.keys(styles), ...Object.keys(readerLayout)])];
  function readerDeclarations(style) {
    return readerProperties.flatMap(name => {
      const value = style.getPropertyValue(name).trim();
      return styleAllowed(name, value) || readerLayout[name]?.test(value) ? [[name, value]] : [];
    });
  }
  function inlineReaderStyles(doc) {
    const css = [...doc.querySelectorAll('style')].map(node => { const text = node.textContent; node.remove(); return text; }).join('\n');
    if (!css || css.length > 64000) return;
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    // Merge static rules into inert elements. Only allowlisted declarations reach the iframe.
    const rules = [...sheet.cssRules].filter(rule => rule instanceof CSSStyleRule);
    for (const rule of rules.slice(0, 120).reverse()) {
      const declarations = readerDeclarations(rule.style);
      if (!declarations.length) continue;
      let matches;
      try { matches = doc.body.querySelectorAll(rule.selectorText); }
      catch { continue; }
      for (const node of matches) {
        for (const [name, value] of declarations) if (!node.style.getPropertyValue(name)) node.style.setProperty(name, value);
      }
    }
  }
  const darkSurface = [41, 42, 46];
  const luminance = rgb => rgb.map(value => value / 255).map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4).reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
  function sanitize(html, { dark = false, images = false, preserveBackgrounds = false, preserveBodyBackground = false, themeSurface = '' } = {}) {
    const wholeDocument = preserveBackgrounds || preserveBodyBackground;
    const safe = DOMPurify.sanitize(html, {
      WHOLE_DOCUMENT: wholeDocument,
      ALLOWED_TAGS: ['div','p','br','span','b','strong','i','em','u','s','strike','sub','sup','font','a','blockquote','pre','code','details','summary','ul','ol','li','h1','h2','h3','h4','hr','table','thead','tbody','tfoot','tr','td','th', ...(images ? ['img'] : []), ...(wholeDocument ? ['html', 'head', 'body'] : []), ...(preserveBackgrounds ? ['style','section','center','colgroup','col'] : [])],
      ALLOWED_ATTR: ['style','href','title','alt','src','width','height','colspan','rowspan','color','bgcolor','face','size','align','open', ...(preserveBackgrounds ? ['id','class','valign','nowrap','cellpadding','cellspacing'] : [])],
      ADD_DATA_URI_TAGS: ['img'], ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false,
    });
    const doc = new DOMParser().parseFromString(safe, 'text/html');
    if (preserveBackgrounds) inlineReaderStyles(doc);
    let originalColor = '', originalBackground = '';
    if (wholeDocument) {
      originalColor = doc.body.style.color || doc.body.getAttribute('color') || '';
      originalBackground = doc.body.style.backgroundColor || doc.body.getAttribute('bgcolor') || doc.documentElement.style.backgroundColor || doc.documentElement.getAttribute('bgcolor') || '';
      for (const node of [doc.documentElement, doc.body]) {
        for (const attr of ['style', 'color', 'bgcolor']) node.removeAttribute(attr);
      }
    }
    const canvas = dark || preserveBackgrounds ? document.createElement('canvas') : null;
    if (canvas) canvas.width = canvas.height = 1;
    const colors = canvas?.getContext('2d', { willReadFrequently: true });
    const rgba = value => {
      colors.clearRect(0, 0, 1, 1); colors.fillStyle = '#000'; colors.fillStyle = value; colors.fillRect(0, 0, 1, 1);
      return colors.getImageData(0, 0, 1, 1).data;
    };
    const previewSurface = dark && themeSurface ? Array.from(rgba(themeSurface)).slice(0, 3) : darkSurface;
    const isNearWhiteBackground = value => {
      if (!dark || !preserveBackgrounds || !value) return false;
      const [red, green, blue, alpha] = rgba(value);
      const darkest = Math.min(red, green, blue);
      return alpha >= 192 && darkest >= 230 && Math.max(red, green, blue) - darkest <= 16;
    };
    if (styleAllowed('background-color', originalBackground) && !isNearWhiteBackground(originalBackground)) doc.body.style.backgroundColor = originalBackground;
    const surfaceFor = node => {
      let surface = dark ? darkSurface : [255, 255, 255];
      const parents = []; for (let parent = node; parent; parent = parent.parentElement) parents.unshift(parent);
      for (const parent of parents) if (styleAllowed('background-color', parent.style.backgroundColor)) {
        const color = rgba(parent.style.backgroundColor), alpha = color[3] / 255;
        surface = surface.map((channel, i) => color[i] * alpha + channel * (1 - alpha));
      }
      return surface;
    };
    const foreground = surface => luminance(surface) > .25 ? '#4d5063' : '#eceef2';
    if (preserveBackgrounds) doc.body.style.color = foreground(surfaceFor(doc.body));
    const readableColor = (value, background = darkSurface) => {
      if (!colors) return false;
      const color = rgba(value), alpha = color[3] / 255;
      if (!alpha) return true; // Preserve deliberately transparent text.
      const text = luminance(background.map((channel, i) => color[i] * alpha + channel * (1 - alpha))), surface = luminance(background);
      return (Math.max(text, surface) + 0.05) / (Math.min(text, surface) + 0.05) >= 4.5;
    };
    if (preserveBackgrounds && styleAllowed('color', originalColor) && (!dark || readableColor(originalColor, surfaceFor(doc.body)))) doc.body.style.color = originalColor;
    doc.body.querySelectorAll('*').forEach(node => {
      if (node.tagName === 'IMG' && isTrackingImage(node.getAttribute('src'))) { node.remove(); return; }
      if (node.hasAttribute('color')) node.style.color = node.getAttribute('color');
      if (node.hasAttribute('bgcolor')) node.style.backgroundColor = node.getAttribute('bgcolor');
      if (isNearWhiteBackground(node.style.backgroundColor)) {
        const structured = /flex|grid/.test(node.style.display) || /^(?:solid|dashed|dotted)$/.test(node.style.borderTopStyle) ||
          node.style.borderRadius && node.childElementCount > 1 ||
          /^(?:TABLE|TD|TH)$/.test(node.tagName) && node.querySelector('table, tr > td + td, tr > th + th');
        if (!structured) node.style.removeProperty('background-color');
      }
      if (node.hasAttribute('face')) node.style.fontFamily = node.getAttribute('face');
      if (node.hasAttribute('size')) node.style.fontSize = ({ 1:'10px', 2:'13px', 3:'16px', 4:'18px', 5:'24px', 6:'32px', 7:'48px' })[node.getAttribute('size')] || '';
      if (node.hasAttribute('align')) {
        const align = node.getAttribute('align').toLowerCase();
        if (preserveBackgrounds && node.tagName === 'TABLE') {
          if (['left', 'right'].includes(align) && !node.style.float) node.style.float = align;
          if (align === 'center') node.style.marginLeft = node.style.marginRight = 'auto';
        } else node.style.textAlign = align;
      }
      if (node.hasAttribute('valign')) node.style.verticalAlign = node.getAttribute('valign');
      if (node.hasAttribute('nowrap') && /^(?:TD|TH)$/.test(node.tagName)) node.style.whiteSpace = 'nowrap';
      const allowed = preserveBackgrounds ? readerDeclarations(node.style)
        : Object.keys(styles).map(name => [name, node.style.getPropertyValue(name).trim()]).filter(([name, value]) => styleAllowed(name, value));
      const surface = preserveBackgrounds ? surfaceFor(node) : previewSurface;
      if (node.tagName === 'IMG') {
        const width = node.getAttribute('width') || node.style.width.replace(/px$/, '');
        if (/^[1-9]\d{0,3}$/.test(width) && Number(width) <= 1200) node.setAttribute('width', width);
        else node.removeAttribute('width');
      }
      node.removeAttribute('style');
      for (const name of ['color','bgcolor','face','size','align','valign','nowrap','height']) node.removeAttribute(name);
      for (const [name, value] of allowed) {
        // Inherit readable text when an original color has too little contrast.
        if (dark && (name === 'background-color' && !preserveBackgrounds || name === 'color' && !readableColor(value, surface))) continue;
        node.style.setProperty(name, value);
      }
      if (preserveBackgrounds && node.tagName === 'TABLE' && !node.style.borderCollapse &&
          allowed.some(([name, value]) => name.endsWith('-radius') && value.split(' ').some(size => parseFloat(size) > 0))) {
        node.style.borderCollapse = 'separate';
        if (!node.style.borderSpacing && !node.hasAttribute('cellspacing')) node.style.borderSpacing = '0';
      }
      if (preserveBackgrounds && node.style.whiteSpace === 'nowrap' && node.children.length === 0 && node.textContent.trim().length <= 16) {
        // A short badge must be wide enough for its text, including padding.
        if (!node.style.maxWidth) node.style.maxWidth = 'none';
        const parent = node.parentElement;
        if (parent?.style.width && parent.children.length === 1 && !parent.style.minWidth) parent.style.minWidth = 'min-content';
      }
      if (preserveBackgrounds && node.style.backgroundColor && !node.style.color) node.style.color = foreground(surface);
      if (node.tagName === 'A') {
        try { const url = new URL(node.getAttribute('href')); if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) node.removeAttribute('href'); }
        catch { node.removeAttribute('href'); }
        node.setAttribute('rel', 'noreferrer noopener');
      }
    });
    return doc;
  }
  function render(target, html, { dark, adaptToTheme = false, title, loadImages, openLink, allowRemoteImages }) {
    const theme = adaptToTheme ? getComputedStyle(target) : null;
    const themeColor = (token, fallback) => {
      const value = theme?.getPropertyValue(token).trim();
      return /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value) ? value : fallback;
    };
    const themeSurface = adaptToTheme ? themeColor('--surface', dark ? '#292a2e' : '#ffffff') : '';
    const doc = sanitize(html, { dark, images: true, preserveBackgrounds: !adaptToTheme, themeSurface });
    if (!doc.body.textContent.trim() && !doc.querySelector('img,hr')) { target.replaceChildren(); return; }
    doc.querySelectorAll('img').forEach(img => {
      const src = img.getAttribute('src') || '';
      img.removeAttribute('src'); img.dataset.imageSource = src; img.hidden = true;
      img.alt ||= tr('Изображение'); img.title = tr('Загрузка изображения…');
    });
    const imagesTask = doc.querySelector('img') ? Promise.resolve().then(() => loadImages(allowRemoteImages === true)) : Promise.resolve({ images: {}, errors: {} });
    imagesTask.catch(() => {}); // The frame's load listener reports the error.
    const frame = document.createElement('iframe'); frame.className = 'email-frame'; frame.title = title;
    // Scripts remain forbidden by both sandbox and CSP; same-origin lets the parent attach listeners.
    frame.setAttribute('sandbox', 'allow-same-origin');
    frame.style.height = '1px'; frame.style.minHeight = '0'; frame.style.background = 'transparent';
    // Chromium can paint an opaque default canvas when the frame and its document disagree.
    const scheme = dark ? 'only dark' : 'only light';
    frame.style.colorScheme = scheme;
    frame.addEventListener('load', async () => {
      const body = frame.contentDocument?.body; if (!body) return;
      const resize = () => { if (frame.isConnected && frame.getClientRects().length) frame.style.height = `${Math.max(1, Math.ceil(body.getBoundingClientRect().height) + 8)}px`; };
      // Scheduling the height write outside the observer callback avoids ResizeObserver loop errors
      // when a native disclosure toggle resizes the rendered mail.
      const observer = new ResizeObserver(() => { if (!frame.isConnected) { observer.disconnect(); return; } requestAnimationFrame(() => { if (frame.isConnected) resize(); }); });
      observer.observe(body);
      const unavailable = (img, reason) => {
        reason = errorText(reason, 'contentImages');
        const placeholder = frame.contentDocument.createElement('span');
        placeholder.className = 'aster-image-unavailable';
        placeholder.setAttribute('role', 'img');
        placeholder.setAttribute('aria-label', tr('Изображение недоступно'));
        placeholder.textContent = '▧';
        // The placeholder may be inside a light authored box in a dark reader.
        // Inherit that box's readable colors instead of the iframe root colors.
        placeholder.style.setProperty('color', 'inherit', 'important');
        placeholder.style.setProperty('background', 'transparent', 'important');
        const source = img.dataset.imageSource || '';
        const address = /^data:/i.test(source) ? `${source.slice(0, source.indexOf(',') + 1)}…` : source.slice(0, 2000);
        placeholder.title = `${String(reason || tr('Не удалось загрузить изображение')).slice(0, 500)}\n${tr('Адрес изображения:')} ${address}`;
        img.replaceWith(placeholder); resize();
      };
      body.addEventListener('click', event => {
        const link = event.target.closest('a[href]'); if (!link) return;
        event.preventDefault(); event.stopPropagation(); openLink(link.getAttribute('href'));
      });
      body.addEventListener('submit', event => event.preventDefault());
      resize();
      try {
        const result = await imagesTask;
        if (!frame.isConnected) return;
        if (result.blocked && allowRemoteImages !== undefined) {
          const notice = document.createElement('p');
          notice.className = 'remote-image-notice';
          notice.textContent = tr('Внешние изображения заблокированы');
          if (!result.confirmedRemote) {
            const button = document.createElement('button');
            button.type = 'button'; button.className = 'secondary';
            button.textContent = tr('Показать внешние изображения');
            button.addEventListener('click', () => {
              render(target, html, { dark, adaptToTheme, title, loadImages, openLink, allowRemoteImages: true });
              target.querySelector('iframe')?.focus();
            }, { once: true });
            notice.append(' ', button);
          }
          target.prepend(notice);
        }
        body.querySelectorAll('img').forEach(img => {
          const src = img.dataset.imageSource;
          if (result.images[src]) {
            img.addEventListener('error', () => unavailable(img, tr('Файл изображения не удалось отобразить')), { once: true });
            img.addEventListener('load', () => { img.hidden = false; resize(); }, { once: true });
            img.src = result.images[src]; img.title = img.alt;
          } else unavailable(img, result.errors[src]);
        });
        resize();
      } catch (error) { if (frame.isConnected) body.querySelectorAll('img').forEach(img => unavailable(img, error.message)); }
    });
    const background = themeSurface || doc.body.style.backgroundColor || 'transparent';
    const text = doc.body.style.color || themeColor('--text', dark ? '#eceef2' : '#4d5063'), line = dark ? '#49494d' : '#e4e4eb';
    const codeSurface = dark ? '#1f2024' : '#f5f5f9';
    frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><style>:root{color-scheme:${scheme};background:transparent}body{background:${background};color:${text};margin:0}body{display:flow-root;font:13px/1.8 -apple-system,BlinkMacSystemFont,sans-serif;overflow-wrap:break-word}body *{box-sizing:border-box;max-width:100%}a[href]{color:inherit!important;text-decoration:underline;cursor:pointer}img{max-width:100%;height:auto;object-fit:contain}.aster-image-unavailable{display:inline-block!important;font:12px/1.5 -apple-system,BlinkMacSystemFont,sans-serif!important;letter-spacing:normal!important;word-spacing:normal!important;white-space:nowrap!important;color:${text}!important;background:${background}!important;padding:1px 5px!important;border:1px solid ${line}!important;border-radius:4px;vertical-align:middle;line-height:1.2!important}table:not([cellspacing]){border-collapse:collapse}body>table{margin-left:auto;margin-right:auto}td,th{border-color:${line}}table:not([cellpadding])>:is(thead,tbody,tfoot)>tr>:is(td,th){padding:5px}p{margin:0 0 16px}pre{white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;margin:0 0 16px;padding:10px 12px;border:1px solid ${line};border-radius:6px;background:${codeSurface};font:12px/1.65 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.92em;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word}pre code{font:inherit;white-space:pre-wrap;overflow-wrap:anywhere}details{margin:0 0 14px;padding:0 12px;border:1px solid ${line};border-radius:6px;background:${codeSurface}}summary{cursor:pointer;padding:8px 0;font-weight:600;overflow-wrap:anywhere}details[open] summary{border-bottom:1px solid ${line}}details pre{margin:10px 0}blockquote{border-left:2px solid ${line};padding-left:14px}ul,ol{padding-left:24px}</style></head><body>${doc.body.innerHTML}</body></html>`;
    target.replaceChildren(frame);
  }
  root.asterRichContent = { render, sanitize };
})(typeof window !== 'undefined' ? window : globalThis);
