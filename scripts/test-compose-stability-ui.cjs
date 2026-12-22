// Exercise inline and detached compose repainting with fictional demo data only.
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');

app.setPath('userData', process.argv[2]);
require('../desktop/main.cjs');

const LIGHT = { surface: 'rgb(255, 255, 255)', surface2: 'rgb(244, 245, 248)' };
const DARK = { surface: 'rgb(41, 42, 46)', surface2: 'rgb(37, 38, 42)' };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function waitFor(check) {
  for (let attempt = 0; attempt < 300; attempt++) {
    const result = await check();
    if (result) return result;
    await wait(25);
  }
  throw new Error('Timed out waiting for the compose stability fixture');
}

const STATE = `(() => {
  const dialog = document.querySelector('#modal');
  const header = dialog?.querySelector('.modal-header');
  const fields = document.querySelector('.compose-fields');
  const frame = document.querySelector('#compose-signature-preview iframe');
  if (!dialog || !header || !fields) return null;
  const rect = dialog.getBoundingClientRect();
  const dialogStyle = getComputedStyle(dialog), headerStyle = getComputedStyle(header);
  return {
    open: dialog.open,
    compose: dialog.classList.contains('compose-dialog'),
    detached: document.body.classList.contains('compose-window'),
    inner: [innerWidth, innerHeight],
    rect: [rect.left, rect.top, rect.width, rect.height].map(value => Math.round(value)),
    dialogBg: dialogStyle.backgroundColor,
    blur: getComputedStyle(dialog, '::backdrop').backdropFilter,
    headerBg: headerStyle.backgroundColor,
    headerImage: headerStyle.backgroundImage,
    overflow: fields.scrollHeight > fields.clientHeight,
    scrollTop: Math.round(fields.scrollTop),
    frameHeight: frame ? Math.round(frame.getBoundingClientRect().height) : 0,
    frameText: frame?.contentDocument?.body?.innerText?.trim() || '',
    activeElement: document.activeElement?.tagName || ''
  };
})()`;

function expectOpaque(state, palette, context) {
  assert.equal(state.open, true, `${context}: compose stays open`);
  assert.equal(state.compose, true, `${context}: compose dialog stays mounted`);
  assert.equal(state.blur, 'none', `${context}: compose backdrop must not blur behind a scrolling dialog`);
  assert.equal(state.dialogBg, palette.surface, `${context}: compose dialog surface must be opaque`);
  assert.equal(state.headerImage, 'none', `${context}: compose header must not use a gradient`);
  assert.equal(state.headerBg, palette.surface2, `${context}: compose header must keep the opaque header colour`);
}

async function readState(webContents) {
  const state = await webContents.executeJavaScript(STATE);
  assert.ok(state, 'The compose dialog must stay rendered');
  return state;
}

async function scrollFields(webContents, position) {
  await webContents.executeJavaScript(`new Promise(resolve => {
    const fields = document.querySelector('.compose-fields');
    fields.scrollTop = ${position === 'max' ? 'fields.scrollHeight' : position};
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  })`);
}

async function revealSignature(webContents) {
  await webContents.executeJavaScript(`new Promise(resolve => {
    const fields = document.querySelector('.compose-fields');
    const frame = document.querySelector('#compose-signature-preview iframe');
    const fieldRect = fields.getBoundingClientRect(), frameRect = frame.getBoundingClientRect();
    if (frameRect.top < fieldRect.top || frameRect.bottom > fieldRect.bottom) {
      fields.scrollTop += frameRect.top + frameRect.height / 2 - (fieldRect.top + fieldRect.height / 2);
    }
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  })`);
}

// Click through Chromium's input pipeline so focus moves as it does for a real pointer.
async function clickTarget(webContents, selector, context, anchor = 'center') {
  const point = await webContents.executeJavaScript(`(() => {
    const node = document.querySelector(${JSON.stringify(selector)});
    if (!node) return null;
    const rect = node.getBoundingClientRect();
    const corner = ${JSON.stringify(anchor === 'corner')};
    const x = Math.round(corner ? rect.left + 8 : rect.left + rect.width / 2);
    const y = Math.round(corner ? rect.top + 8 : rect.top + rect.height / 2);
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return { offscreen: true };
    const hit = document.elementFromPoint(x, y);
    return { x, y, hit: hit?.tagName || '', safe: Boolean(hit && hit.closest('#modal') && !hit.closest('button, input, a, select, textarea')) };
  })()`);
  assert.ok(point, `${context}: missing clickable ${selector}`);
  assert.equal(point.offscreen, undefined, `${context}: ${selector} must be inside the window before clicking`);
  assert.equal(point.safe, true, `${context}: ${selector} click point must not land on a control (hit ${point.hit || 'nothing'})`);
  webContents.sendInputEvent({ type: 'mouseMove', x: point.x, y: point.y });
  webContents.sendInputEvent({ type: 'mouseDown', x: point.x, y: point.y, button: 'left', clickCount: 1 });
  webContents.sendInputEvent({ type: 'mouseUp', x: point.x, y: point.y, button: 'left', clickCount: 1 });
  await wait(150);
  return point;
}

function expectStable(before, after, context) {
  const { activeElement: _beforeActive, ...expected } = before;
  const { activeElement: _afterActive, ...actual } = after;
  assert.deepEqual(actual, expected, `${context}: dialog bounds, styles, scroll and preview must not change`);
}

async function setTheme(webContents, theme, palette) {
  await webContents.executeJavaScript(`state.theme = ${JSON.stringify(theme)}; applyTheme();`);
  await waitFor(async () => (await readState(webContents)).dialogBg === palette.surface);
  const state = await readState(webContents);
  expectOpaque(state, palette, `${theme} theme`);
  return state;
}

async function exerciseCompose(webContents, context, palette) {
  const read = () => readState(webContents);
  await waitFor(async () => {
    const state = await read();
    return state && state.frameHeight > 20 && state.frameText.length > 0 && state.overflow;
  });
  const opened = await read();
  expectOpaque(opened, palette, `${context}: opened`);

  await scrollFields(webContents, 'max');
  const down = await read();
  assert.ok(down.scrollTop > 0, `${context}: scrolling down moves the fields`);
  expectOpaque(down, palette, `${context}: scrolled down`);

  await scrollFields(webContents, 0);
  const up = await read();
  assert.equal(up.scrollTop, 0, `${context}: scrolling up returns the fields`);
  expectOpaque(up, palette, `${context}: scrolled up`);

  await revealSignature(webContents);
  const beforeSignature = await read();
  expectOpaque(beforeSignature, palette, `${context}: before clicking the signature`);
  assert.ok(beforeSignature.scrollTop > 0, `${context}: the signature preview sits below the fold`);
  await clickTarget(webContents, '#compose-signature-preview iframe', context);
  const afterSignature = await read();
  expectOpaque(afterSignature, palette, `${context}: after clicking the signature`);
  expectStable(beforeSignature, afterSignature, `${context}: clicking the signature preview`);
  assert.ok(['IFRAME', 'BODY', 'DIV'].includes(afterSignature.activeElement), `${context}: focus moved off the editor (${afterSignature.activeElement})`);
  assert.equal(await webContents.executeJavaScript(`Boolean(document.activeElement?.tagName === 'IFRAME' && document.activeElement.closest('#compose-signature-preview')) || Boolean(document.activeElement?.closest('#modal'))`), true, `${context}: focus stays inside the compose dialog`);

  await clickTarget(webContents, '.compose-footer', context, 'corner');
  const afterFooter = await read();
  expectOpaque(afterFooter, palette, `${context}: after clicking the footer`);
  expectStable(afterSignature, afterFooter, `${context}: clicking outside the fields on the footer`);

  const other = palette === LIGHT ? DARK : LIGHT;
  const otherTheme = palette === LIGHT ? 'dark' : 'light';
  await setTheme(webContents, otherTheme, other);
  await scrollFields(webContents, 'max');
  const otherScrolled = await read();
  assert.ok(otherScrolled.scrollTop > 0);
  expectOpaque(otherScrolled, other, `${context}: ${otherTheme} theme scrolled`);
  await clickTarget(webContents, '#compose-signature-preview iframe', context);
  const otherClicked = await read();
  expectOpaque(otherClicked, other, `${context}: ${otherTheme} theme after clicking the signature`);
  expectStable(otherScrolled, otherClicked, `${context}: ${otherTheme} theme click on the signature`);

  await setTheme(webContents, palette === LIGHT ? 'light' : 'dark', palette);
}

app.whenReady().then(async () => {
  let code = 0, window, detached;
  try {
    window = await waitFor(() => BrowserWindow.getAllWindows().find(candidate =>
      candidate.webContents.getURL().endsWith('/src/index.html') && !candidate.webContents.isLoading()));
    const js = code => window.webContents.executeJavaScript(code);
    await waitFor(() => js('document.querySelector("[data-action=demo]")?.disabled === false'));
    await js(`document.querySelector('[data-action=demo]').click();
      localPreferences.setItem('aster-signature-sync', 'true'); syncSignature = true;`);
    await waitFor(() => js('state.demo && state.messages.length > 0'));
    await js(`compose('new')`);
    await waitFor(() => js(`Boolean(document.querySelector('#compose-form') && document.querySelector('#compose-signature-preview iframe'))`));
    await js(`(() => {
      const body = document.querySelector('#compose-body');
      body.insertAdjacentHTML('beforeend', Array.from({ length: 40 }, (_, index) =>
        '<p>Fictional stability line ' + index + ' — enough text to wrap onto another visual line inside the compose editor.</p>').join(''));
    })()`);

    // Inline compose in the main window: scroll and click at the default theme, then the other theme.
    await exerciseCompose(window.webContents, 'inline compose', LIGHT);

    // Reduced-transparency preference must not restore glass or a blur on the compose dialog.
    const debuggerSession = window.webContents.debugger;
    debuggerSession.attach('1.3');
    try {
      await debuggerSession.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }] });
      expectOpaque(await readState(window.webContents), LIGHT, 'inline compose with reduced transparency');
      await debuggerSession.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'no-preference' }] });
      expectOpaque(await readState(window.webContents), LIGHT, 'inline compose with transparency allowed');
      await debuggerSession.sendCommand('Emulation.setEmulatedMedia', { features: [] });
    } finally {
      debuggerSession.detach();
    }

    // Detach the same compose into its own native window and repeat the scroll/click checks there.
    await js(`setModalDirty(false); detachCompose('new')`);
    detached = await waitFor(() => BrowserWindow.getAllWindows().find(candidate =>
      candidate !== window && candidate.webContents.getURL().endsWith('#compose') && candidate.isVisible()));
    const child = () => detached.webContents.executeJavaScript(STATE);
    await waitFor(async () => {
      const state = await child();
      return state && state.compose && state.frameHeight > 20 && state.frameText.length > 0 && state.overflow;
    });
    const detachedState = await child();
    assert.equal(detachedState.detached, true, 'detached compose marks the document as a compose window');
    assert.deepEqual(detachedState.rect, [0, 0, detachedState.inner[0], detachedState.inner[1]], 'detached compose fills its native window');
    expectOpaque(detachedState, LIGHT, 'detached compose opened');
    await exerciseCompose(detached.webContents, 'detached compose', LIGHT);

    // Non-compose dialogs keep the translucent glass backdrop from the shared dialog styles.
    await js(`modal('Fixture', '', '<p>Fictional</p>')`);
    const plain = await js(`(() => {
      const dialog = document.querySelector('#modal');
      return { blur: getComputedStyle(dialog, '::backdrop').backdropFilter, bg: getComputedStyle(dialog).backgroundColor };
    })()`);
    assert.ok(plain.blur.includes('12px'), 'non-compose dialogs keep the glass backdrop');
    assert.ok(plain.bg.includes(' / '), 'non-compose dialogs keep the translucent surface');
    console.log('PASS: inline and detached compose stay opaque without a blurred backdrop while scrolling and clicking the signature preview and footer in light, dark and reduced-transparency modes.');
  } catch (error) {
    console.error(error);
    code = 1;
  }
  detached?.destroy();
  window?.destroy();
  process.send(code, () => process.exit(code));
});
