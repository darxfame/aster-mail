const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

// Fictional demo data only. Every audited pair is measured on the rendered UI in both themes.
const TOKEN_PAIRS = [
  ['--text', '--bg'],
  ['--text', '--surface'],
  ['--muted', '--surface'],
  ['--accent', '--accent-bg'],
  ['--muted-strong', '--surface'],
  ['--muted-strong', '--bg'],
  ['--success-text', '--success-bg'],
  ['--warning-text', '--warning-bg'],
  ['--danger-text', '--danger-bg'],
  ['--danger-text', '--surface'],
  ['--tag-text', '--tag-bg'],
  ['--notice-text', '--notice-bg'],
  ['--notice-action', '--notice-bg'],
  ['--version-text', '--surface'],
  ['--version-text', '--surface2'],
  ['--event-text', '--accent-bg']
];

// Effective foreground and background colors of a rendered element, including translucent layers.
const MEASURE = `(selectors) => {
  const parse = value => {
    const match = value.match(/rgba?\\(([^)]+)\\)/);
    if (!match) return null;
    const parts = match[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
  };
  const luminance = ({ r, g, b }) => {
    const linear = value => { value /= 255; return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  };
  const blend = (top, bottom) => ({ r: top.r * top.a + bottom.r * (1 - top.a), g: top.g * top.a + bottom.g * (1 - top.a), b: top.b * top.a + bottom.b * (1 - top.a), a: 1 });
  const backgroundOf = element => {
    const layers = [];
    for (let node = element; node; node = node.parentElement) {
      const color = parse(getComputedStyle(node).backgroundColor);
      if (color && color.a > 0) { layers.push(color); if (color.a >= 0.999) break; }
    }
    let base = parse(getComputedStyle(document.body).backgroundColor) || { r: 255, g: 255, b: 255, a: 1 };
    if (base.a < 1) base = { ...base, a: 1 };
    for (let index = layers.length - 1; index >= 0; index--) base = blend(layers[index], base);
    return base;
  };
  const results = {};
  for (const selector of selectors) {
    const element = document.querySelector(selector);
    if (!element) { results[selector] = null; continue; }
    const style = getComputedStyle(element);
    const foreground = parse(style.color);
    if (!foreground) { results[selector] = null; continue; }
    const background = backgroundOf(element);
    const effective = foreground.a < 1 ? blend(foreground, background) : foreground;
    const a = luminance(effective), b = luminance(background);
    results[selector] = { ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), color: style.color, background: style.backgroundColor, text: (element.textContent || '').trim().slice(0, 40) };
  }
  return results;
}`;

async function main() {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'aster-contrast-'));
  app.setPath('userData', profile);
  app.on('window-all-closed', () => {});
  await app.whenReady();
  const window = new BrowserWindow({ show: false, width: 1280, height: 800, useContentSize: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  const run = code => window.webContents.executeJavaScript(code);
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const measure = async (label, selectors) => {
    const results = await run(`(${MEASURE})(${JSON.stringify(selectors)})`);
    for (const selector of selectors) {
      const result = results[selector];
      assert.ok(result, `${label} ${selector} must be rendered`);
      console.log(`${label} ${selector}: ${result.ratio.toFixed(2)}:1`);
      assert.ok(result.ratio >= 4.5, `${label} ${selector} ${result.ratio.toFixed(2)}:1 (${result.color} on ${result.background})`);
    }
    return results;
  };
  try {
    await window.loadFile(path.join(__dirname, '../src/index.html'));
    const tour = await run(`(() => {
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
    await run(`document.querySelector('[data-action="demo"]').click()`);
    await wait(600);
    for (const dark of [false, true]) {
      const theme = dark ? 'Dark' : 'Light';
      await run(`state.theme=${JSON.stringify(dark ? 'dark' : 'light')}; applyTheme();`);
      await wait(80);
      const ratios = await run(`(() => {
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
        return ${JSON.stringify(TOKEN_PAIRS)}.map(([fg, bg]) => {
          const a = luminance(fg), b = luminance(bg);
          return [fg + ' / ' + bg, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)];
        });
      })()`);
      for (const [pair, ratio] of ratios) {
        console.log(`${theme} ${pair}: ${ratio.toFixed(2)}:1`);
        assert.ok(ratio >= 4.5, `${theme} ${pair} ${ratio.toFixed(2)}:1`);
      }
      // Inbox: demo banner, status bar, version label, invitation tag.
      await run(`document.querySelector('[data-action="view"][data-view="mail"]').click()`);
      await wait(600);
      await measure(`${theme} inbox`, ['.demo-banner', '.demo-banner button', '.statusbar', '.statusbar .version', '.message-row .tag', '.message-row .sender', '.message-row .preview', '.message-row .date']);
      // Compose: demo notice.
      await run(`document.querySelector('[data-action="compose"]').click()`);
      await wait(350);
      await measure(`${theme} compose`, ['.compose-demo-notice']);
      await run(`setModalDirty(false); document.querySelector('#modal').close(); document.querySelector('[data-action="view"][data-view="calendar"]').click()`);
      await wait(700);
      // Choose the week view through the real control: on narrow runner screens auto mode falls back to the day view, which only shows today's events.
      const switchedToWeek = await run(`(() => {
        const select = document.querySelector('#calendar-mode');
        if (!select || select.value === 'week') return false;
        select.value = 'week';
        select.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
      if (switchedToWeek) await wait(700);
      // Calendar: selected mini-calendar day and every event-card kind visible in the demo week.
      const calendar = await measure(`${theme} calendar`, ['.mini-month-grid .selected-day', '.event-card.event-accepted', '.event-card.event-pending', '.event-card.event-organized', '.event-card.event-declined']);
      for (const kind of ['accepted', 'pending', 'organized', 'declined']) {
        assert.ok(calendar['.event-card.event-' + kind], `${theme} demo calendar must render an ${kind} event card`);
      }
      // Meeting dialog: declined status and danger delete button on the declined event.
      await run(`document.querySelector('.event-card.event-declined').click()`);
      await wait(500);
      await measure(`${theme} meeting`, ['.meeting-status.declined', '.danger']);
      await run(`setModalDirty(false); document.querySelector('#modal').close(); document.querySelector('[data-action="view"][data-view="contacts"]').click()`);
      await wait(900);
      // Contacts: availability free/busy and colleague summary.
      await measure(`${theme} contacts`, ['.colleague-row .availability.free', '.colleague-row .availability.busy', '#colleagues-count', '.contact-card small']);
      // Planner: free and busy verdicts with fictional availability.
      await run(`eventModal()`);
      await wait(250);
      await run(`(() => { const form = document.querySelector('#event-form'); form.elements.start.value = '2026-12-23T11:00'; form.elements.end.value = '2026-12-23T11:45'; form.elements.attendees.value = 'anna@example.com'; })()`);
      await run(`document.querySelector('[data-action="planner-check"]').click()`);
      await wait(650);
      const busy = await measure(`${theme} planner`, ['.planner-verdict.busy', '.planner-people .availability.busy']);
      assert.ok(busy['.planner-verdict.busy'].text.length > 0);
      await run(`(() => { const form = document.querySelector('#event-form'); form.elements.start.value = '2026-12-23T02:00'; form.elements.end.value = '2026-12-23T02:30'; form.elements.attendees.value = 'anna@example.com'; })()`);
      await run(`document.querySelector('[data-action="planner-check"]').click()`);
      await wait(650);
      await measure(`${theme} planner`, ['.planner-verdict.free', '.planner-people .availability.free']);
      await run(`setModalDirty(false); document.querySelector('#modal').close();`);
      await wait(100);
    }
  } finally {
    window.destroy();
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(error => {
      if (process.platform !== 'win32' || !['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(error.code)) throw error;
    });
  }
}

main().then(() => app.exit(0), error => { console.error(error); app.exit(1); });
