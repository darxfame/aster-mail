const tr = require('../src/i18n.js').text;

async function rasterizeSvg(bytes, signal) {
  const invalid = () => new Error(tr('Повреждённый или неподдерживаемый файл изображения'));
  if (bytes.length > 256 * 1024) throw new Error(tr('Изображение превышает лимит размеров или пикселей'));
  signal.throwIfAborted();
  const { BrowserWindow } = require('electron');
  const window = new BrowserWindow({ show: false, webPreferences: {
    partition: 'aster-svg-preview', sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false,
  } });
  const destroy = () => { if (!window.isDestroyed()) window.destroy(); };
  signal.addEventListener('abort', destroy, { once: true });
  try {
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());
    const page = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:">';
    await window.loadURL(`data:text/html,${encodeURIComponent(page)}`);
    // Load only in Chromium's SVG image mode, where scripts and external references are disabled.
    const png = await window.webContents.executeJavaScript(`(async () => {
      const image = new Image();
      image.src = 'data:image/svg+xml;base64,${bytes.toString('base64')}';
      await image.decode();
      const {naturalWidth: width, naturalHeight: height} = image;
      if (!width || !height || width > 2048 || height > 2048 || width * height > 1000000) return '';
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d').drawImage(image, 0, 0);
      return canvas.toDataURL('image/png').slice('data:image/png;base64,'.length);
    })()`);
    if (!png) throw invalid();
    return { ContentType: 'image/png', Content: png };
  } catch {
    signal.throwIfAborted();
    throw invalid();
  } finally {
    signal.removeEventListener('abort', destroy);
    destroy();
  }
}

module.exports = { rasterizeSvg };
