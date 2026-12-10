const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

async function main() {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'aster-contrast-'));
  app.setPath('userData', profile);
  app.on('window-all-closed', () => {});
  await app.whenReady();
  const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  try {
    await window.loadFile(path.join(__dirname, '../src/index.html'));
    const tour = await window.webContents.executeJavaScript(`(() => {
      applyLanguage('ru');
      document.querySelector('.welcome-actions [data-action="welcome-tour"]').click();
      const dialog = document.querySelector('#modal');
      const titles = [];
      for (let step = 0; step < 4; step++) {
        titles.push(dialog.querySelector('h3')?.textContent);
        if (step < 3) dialog.querySelector('.primary').click();
      }
      dialog.querySelector('.modal-footer .secondary').click();
      return { titles, closed: !dialog.open };
    })()`);
    assert.deepEqual(tour.titles, ['Подключение', 'Ваш день', 'Быстрые действия', 'Приватность']);
    assert.equal(tour.closed, true);
    for (const dark of [false, true]) {
      const ratios = await window.webContents.executeJavaScript(`(() => {
        document.body.classList.toggle('dark', ${dark});
        const style = getComputedStyle(document.body);
        const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        const luminance = token => {
          context.clearRect(0, 0, 1, 1);
          context.fillStyle = style.getPropertyValue(token).trim();
          context.fillRect(0, 0, 1, 1);
          const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
          if (alpha !== 255) throw new Error('Expected an opaque color: ' + token);
          const linear = value => value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4;
          return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
        };
        return [['--text', '--bg'], ['--text', '--surface'], ['--muted', '--surface'], ['--accent', '--accent-bg']].map(([fg, bg]) => {
          const a = luminance(fg), b = luminance(bg);
          return [fg + ' / ' + bg, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)];
        });
      })()`);
      for (const [pair, ratio] of ratios) {
        console.log(`${dark ? 'Dark' : 'Light'} ${pair}: ${ratio.toFixed(2)}:1`);
        assert.ok(ratio >= 4.5, pair);
      }
    }
  } finally {
    window.destroy();
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(error => {
      if (process.platform !== 'win32' || !['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(error.code)) throw error;
    });
  }
}

main().then(() => app.exit(0), error => { console.error(error); app.exit(1); });
