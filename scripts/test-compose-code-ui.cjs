// Actual Chromium editing and reader rendering of code blocks with fictional data only.
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const profile = require('node:fs').mkdtempSync(path.join(require('node:os').tmpdir(), 'aster-compose-code-'));
app.setPath('userData', profile); app.on('window-all-closed', () => {});
let window;
async function waitFor(expression, attempts = 150) {
  for (let i = 0; i < attempts; i++) {
    if (await window.webContents.executeJavaScript(expression)) return;
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  throw new Error(`Fixture did not become ready: ${expression}`);
}
async function closeModal() {
  await window.webContents.executeJavaScript('setModalDirty(false); document.querySelector("#modal").close()');
}
app.whenReady().then(async () => {
  const consoleErrors = [];
  let code = 0;
  try {
    window = new BrowserWindow({ show: false, width: 1280, height: 1000, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    // Chromium reports harmless ResizeObserver loop notices from the app layout observer, and
    // DOMPurify's own feature probe logs the CSP block when the fixture feeds it unsafe markup.
    window.webContents.on('console-message', event => {
      if (event.level !== 'error') return;
      if (/^ResizeObserver loop (?:completed with undelivered notifications|limit exceeded)/.test(event.message)) return;
      if (/^Executing inline event handler violates the following Content Security Policy directive/.test(event.message) && event.sourceId.endsWith('/dompurify/dist/purify.min.js')) return;
      consoleErrors.push(event.message);
    });
    const js = code => window.webContents.executeJavaScript(code).catch(error => { throw new Error(`${error.message}: ${code.slice(0, 400)}`); });
    await window.loadFile(path.join(root, 'src/index.html'));
    await js('document.querySelector("[data-action=demo]").click()');
    await js('compose()');
    await waitFor('Boolean(document.querySelector("#compose-body"))');

    // Visible buttons sit in the main toolbar row and are labelled in the current language.
    assert.equal(await js('(() => { const buttons = [...document.querySelectorAll(".format-toolbar > button[data-command]")]; return buttons.some(b => b.dataset.command === "codeBlock") && buttons.some(b => b.dataset.command === "collapsibleCodeBlock"); })()'), true, 'Code buttons are in the main toolbar row');
    assert.equal(await js('document.querySelector("[data-command=codeBlock]").textContent'), '</>');
    assert.equal(await js('document.querySelector("[data-command=collapsibleCodeBlock]").textContent'), '▾ </>');
    assert.equal(await js('document.querySelector("[data-command=codeBlock]").title'), 'Блок кода');
    assert.equal(await js('document.querySelector("[data-command=collapsibleCodeBlock]").getAttribute("aria-label")'), 'Сворачиваемый блок кода');
    assert.equal(await js('[...document.querySelectorAll(".format-toolbar > button[data-command]")].filter(b => b.getBoundingClientRect().width > 0).length >= 5'), true, 'Code buttons are visible in the main row');

    // Selected text is escaped and becomes code; the caret ends inside the code block.
    await js(`(() => {
      const editor = document.querySelector('#compose-body');
      editor.innerHTML = '<div>before <span id="pick">if (a < b && c > d) {</span> after</div>';
      const range = document.createRange(); const text = document.querySelector('#pick').firstChild;
      range.setStart(text, 0); range.setEnd(text, text.length);
      editor.focus(); getSelection().removeAllRanges(); getSelection().addRange(range);
      editor.dispatchEvent(new MouseEvent('mouseup'));
      document.querySelector('[data-command=codeBlock]').click();
    })()`);
    assert.equal(await js('document.querySelector("#compose-body pre code").textContent'), 'if (a < b && c > d) {');
    assert.equal(await js('document.querySelector("#compose-body pre code").innerHTML.includes("&lt;") && !document.querySelector("#compose-body pre code").querySelector("*")'), true, 'Code text is escaped, not parsed as markup');
    assert.equal(await js('(() => { const selection = getSelection(), code = document.querySelector("#compose-body pre code"); return selection.anchorNode === code && selection.anchorOffset === code.childNodes.length; })()'), true, 'Caret is at the end of the selected code');

    // A collapsed caret receives an empty block with a typing position.
    await js(`(() => {
      const editor = document.querySelector('#compose-body'); editor.textContent = '';
      const range = document.createRange(); range.selectNodeContents(editor); range.collapse(false);
      editor.focus(); getSelection().removeAllRanges(); getSelection().addRange(range);
      editor.dispatchEvent(new MouseEvent('mouseup'));
      document.querySelector('[data-command=codeBlock]').click();
    })()`);
    assert.equal(await js('document.querySelector("#compose-body pre code").innerHTML'), '<br>');
    assert.equal(await js('(() => { const selection = getSelection(), code = document.querySelector("#compose-body pre code"); return selection.anchorNode === code && selection.anchorOffset === 0; })()'), true, 'Empty code block has a caret inside it');

    // Typing into an empty plain-editor code block keeps indentation and line breaks on send.
    await js('document.querySelector("#compose-body").focus()');
    await new Promise(resolve => setTimeout(resolve, 40));
    window.webContents.insertText('function x() {\n\treturn 1;\n}');
    await waitFor('(() => { const code = document.querySelector("#compose-body pre code"); return code?.innerHTML.replace(/<br>/g, "\\n").replace(/\\u00a0/g, " ").trim() === "function x() {\\n\\treturn 1;\\n}"; })()', 60);
    const plainOutput = await js('composeData.editor.read().bodyHtml');
    assert.match(plainOutput, /<pre><code>function x\(\) \{\n\treturn 1;\n\}<\/code><\/pre>/);
    assert.doesNotMatch(plainOutput, /<pre>[\s\S]*<span[^>]*white-space/);
    assert.equal(await js('(() => { const code = document.querySelector("#compose-body pre code"); return code.innerHTML.replace(/<br>/g, "\\n").replace(/\\u00a0/g, " ").trim(); })()'), 'function x() {\n\treturn 1;\n}', 'Serialization does not disturb the live code block');

    // Collapsible block: opens for editing, selects the localized placeholder, and summary clicks do not collapse it.
    await js(`(() => {
      const editor = document.querySelector('#compose-body'); editor.textContent = '';
      const range = document.createRange(); range.selectNodeContents(editor); range.collapse(false);
      editor.focus(); getSelection().removeAllRanges(); getSelection().addRange(range);
      document.querySelector('[data-command=collapsibleCodeBlock]').click();
    })()`);
    assert.equal(await js('document.querySelector("#compose-body details").open'), true);
    assert.equal(await js('document.querySelector("#compose-body details summary").textContent'), 'Заголовок блока');
    assert.equal(await js('getSelection().toString()'), 'Заголовок блока', 'Placeholder summary is selected for renaming');
    assert.equal(await js('document.querySelector("#compose-body details pre code").innerHTML'), '<br>');
    window.webContents.insertText('Заголовок');
    await waitFor('document.querySelector("#compose-body details summary").textContent === "Заголовок"', 60);
    await js('document.querySelector("#compose-body details summary").click()');
    assert.equal(await js('document.querySelector("#compose-body details").open'), true, 'Clicking a summary keeps the block open while editing');
    await js(`(() => {
      const code = document.querySelector('#compose-body details pre code');
      const range = document.createRange(); range.selectNodeContents(code);
      document.querySelector('#compose-body').focus(); getSelection().removeAllRanges(); getSelection().addRange(range);
      document.querySelector('#compose-body').dispatchEvent(new MouseEvent('mouseup'));
    })()`);
    window.webContents.insertText('echo "<ok>"');
    await waitFor('document.querySelector("#compose-body details pre code").textContent === \'echo "<ok>"\'', 60);
    const collapsibleOutput = await js('composeData.editor.read().bodyHtml');
    assert.match(collapsibleOutput, /<details><summary>Заголовок<\/summary><pre><code>echo "&lt;ok&gt;"<\/code><\/pre><\/details>/, 'Outgoing collapsible block is closed and escaped');
    assert.doesNotMatch(collapsibleOutput, /<details[^>]*\bopen\b/);
    assert.equal(await js('document.querySelector("#compose-body details").open'), true, 'Live editor keeps the block open after reading');

    // Wrapping an existing code block turns it into a collapsible block.
    await js(`(() => {
      const editor = document.querySelector('#compose-body'); editor.textContent = '';
      const range = document.createRange(); range.selectNodeContents(editor); range.collapse(false);
      editor.focus(); getSelection().removeAllRanges(); getSelection().addRange(range);
      document.querySelector('[data-command=codeBlock]').click();
    })()`);
    window.webContents.insertText('line one\nline two');
    await waitFor('document.querySelector("#compose-body pre code")?.textContent.includes("line two")', 60);
    await js(`(() => {
      const code = document.querySelector('#compose-body pre code');
      const range = document.createRange(); range.selectNodeContents(code); range.collapse(false);
      document.querySelector('#compose-body').focus(); getSelection().removeAllRanges(); getSelection().addRange(range);
      document.querySelector('#compose-body').dispatchEvent(new MouseEvent('mouseup'));
      document.querySelector('[data-command=collapsibleCodeBlock]').click();
    })()`);
    assert.equal(await js('document.querySelectorAll("#compose-body details").length'), 1);
    assert.equal(await js('document.querySelectorAll("#compose-body details pre").length'), 1, 'Existing code is wrapped, not duplicated');
    assert.match(await js('composeData.editor.read().bodyHtml'), /<details><summary>Заголовок блока<\/summary><pre><code>line one\nline two<\/code><\/pre><\/details>/);

    // Stored drafts reopen closed details for editing.
    await closeModal();
    await js(`state.selected = { id: 'draft-fixture', folder: 'drafts', isDraft: true, body: 'draft', html: '<div><details><summary>Draft title</summary><pre><code>draft code</code></pre></details></div>', to: [], cc: [], bcc: [], subject: 'Draft', attachments: [] }; compose('draft')`);
    await waitFor('Boolean(document.querySelector("#compose-body details"))');
    assert.equal(await js('document.querySelector("#compose-body details").open'), true, 'Draft collapsible block opens for editing');
    assert.equal(await js('document.querySelector("#compose-body details summary").textContent'), 'Draft title');
    assert.doesNotMatch(await js('composeData.editor.read().bodyHtml'), /<details[^>]*\bopen\b/);

    // HTML mode keeps source spacing without per-node whitespace rewrites inside code.
    await closeModal();
    await js(`state.selected = { id: 'html-draft-fixture', folder: 'drafts', isDraft: true, html: '<div><p>HTML draft</p></div>', to: [], cc: [], bcc: [], subject: 'HTML draft', attachments: [] }; compose('draft')`);
    await waitFor('Boolean(document.querySelector("#compose-body.html-mail-editor"))');
    await js(`(() => {
      const editor = document.querySelector('#compose-body'); editor.textContent = '';
      const range = document.createRange(); range.selectNodeContents(editor); range.collapse(false);
      editor.focus(); getSelection().removeAllRanges(); getSelection().addRange(range);
      document.querySelector('[data-command=codeBlock]').click();
    })()`);
    window.webContents.insertText('  indented\tcode\nnext');
    await waitFor('document.querySelector("#compose-body pre code")?.textContent.includes("next")', 60);
    assert.match(await js('composeData.editor.read().bodyHtml'), /<pre><code> {2}indented\tcode\nnext<\/code><\/pre>/);

    // Pasting markup with a collapsible block keeps disclosure markup and wraps it for the editor.
    await closeModal();
    await js('compose()');
    await waitFor('Boolean(document.querySelector("#compose-body"))');
    await js(`(() => {
      const editor = document.querySelector('#compose-body'); editor.textContent = '';
      const range = document.createRange(); range.selectNodeContents(editor); range.collapse(false);
      editor.focus(); getSelection().removeAllRanges(); getSelection().addRange(range);
      const dataTransfer = new DataTransfer();
      dataTransfer.setData('text/html', '<details open><summary onclick="alert(1)">Pasted</summary><pre><code>x = 1</code></pre><script>alert(1)<\\/script></details>');
      editor.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dataTransfer }));
    })()`);
    assert.equal(await js('document.querySelector("#compose-body details summary").hasAttribute("onclick")'), false);
    assert.equal(await js('document.querySelector("#compose-body script") === null && document.querySelector("#compose-body details") !== null'), true);
    assert.equal(await js('document.querySelector("#compose-body details").open'), true, 'A pasted open collapsible block opens for editing');
    assert.doesNotMatch(await js('composeData.editor.read().bodyHtml'), /<details[^>]*\bopen\b/);

    // Sanitizer keeps only inert disclosure/code markup and strips unsafe content.
    const sanitized = await js(`asterRichContent.sanitize('<details open onclick="alert(1)"><summary><script>alert(1)<\\/script>Title</summary><pre><code class="language-js" style="position:fixed;color:red">const x = "<img src=x onerror=alert(1)>";</code></pre><a href="javascript:alert(1)">bad</a></details>').body.innerHTML`);
    assert.match(sanitized, /<details open=""/);
    assert.match(sanitized, /<summary>Title<\/summary>/);
    assert.match(sanitized, /<pre><code[^>]*>/);
    assert.doesNotMatch(sanitized, /script|onclick|onerror|javascript:|position|class=|<img/i);
    assert.equal(await js(`(() => { const doc = asterRichContent.sanitize('<details><summary onclick="x()">T</summary><pre><code>a</code></pre><img src="https://example.test/t.png"></details>'); return doc.body.querySelectorAll('details,summary,pre,code').length === 4 && !doc.body.querySelector('img') && !doc.body.querySelector('[onclick]'); })()`), true);

    // Reader renders closed blocks closed, open blocks expanded, and toggles without scripts.
    await closeModal();
    await js(`(() => {
      const mail = { id: 'code-reader-fixture', folder: 'inbox', from: { name: 'Fictional Sender', email: 'sender@example.test' }, to: [{ name: 'Recipient', email: 'recipient@example.test' }], subject: 'Code fixture', preview: 'Code', date: '2026-12-22T10:00:00Z', unread: false, html: '<p>Intro</p><details><summary>Closed block</summary><pre><code>hidden &lt;b&gt;line</code></pre></details><details open><summary>Open block</summary><pre><code>' + 'very-long-line-'.repeat(80) + '</code></pre></details>' };
      state.messages.unshift(mail); return openMessage('code-reader-fixture');
    })()`);
    await waitFor('Boolean(document.querySelector(".email-frame")?.contentDocument?.querySelector("details"))');
    assert.equal(await js('(() => { const d = document.querySelector(".email-frame").contentDocument.querySelectorAll("details"); return d.length === 2 && !d[0].open && d[1].open; })()'), true, 'Closed and author-open sections render accurately');
    assert.equal(await js('document.querySelector(".email-frame").contentDocument.querySelector("details code").textContent'), 'hidden <b>line');
    assert.equal(await js('document.querySelector(".email-frame").getAttribute("sandbox")'), 'allow-same-origin');
    assert.match(await js('document.querySelector(".email-frame").srcdoc'), /script-src 'none'/);
    await js('(() => { const d = document.querySelector(".email-frame").contentDocument; d.querySelector("details summary").click(); })()');
    await waitFor('document.querySelector(".email-frame").contentDocument.querySelector("details").open === true');
    await waitFor('(() => { const doc = document.querySelector(".email-frame").contentDocument; const frame = document.querySelector(".email-frame"); return doc.documentElement.scrollWidth <= doc.documentElement.clientWidth + 1 && frame.clientHeight >= doc.body.scrollHeight; })()');
    assert.equal(await js('(() => { const doc = document.querySelector(".email-frame").contentDocument; const frame = document.querySelector(".email-frame"); return doc.documentElement.scrollWidth <= doc.documentElement.clientWidth + 1 && frame.clientHeight >= doc.body.scrollHeight; })()'), true, 'Closed block toggles by native summary and long code lines stay within the frame');
    assert.equal(await js('(() => { const pre = document.querySelector(".email-frame").contentDocument.querySelector("details[open] pre"); const style = getComputedStyle(pre); return style.whiteSpace === "pre-wrap" && style.overflowWrap !== "normal"; })()'), true, 'Reader wraps code and keeps whitespace');
    assert.equal(await js('getComputedStyle(document.querySelector(".email-frame").contentDocument.querySelector("summary")).cursor'), 'pointer');

    // Light and dark editor styles use theme colors and show a visible code surface.
    for (const theme of ['light', 'dark']) {
      await js(`state.theme = '${theme}'; applyTheme(); returnToMailList(); compose()`);
      await waitFor('Boolean(document.querySelector("#compose-body"))');
      await js(`(() => {
        const editor = document.querySelector('#compose-body'); editor.textContent = '';
        const range = document.createRange(); range.selectNodeContents(editor); range.collapse(false);
        editor.focus(); getSelection().removeAllRanges(); getSelection().addRange(range);
        document.querySelector('[data-command=collapsibleCodeBlock]').click();
      })()`);
      const style = await js(`(() => { const pre = document.querySelector('#compose-body pre'), details = document.querySelector('#compose-body details'), summary = document.querySelector('#compose-body summary'); return { pre: getComputedStyle(pre).backgroundColor, details: getComputedStyle(details).borderTopColor, summary: getComputedStyle(summary).color, ink: getComputedStyle(pre).color, height: pre.getBoundingClientRect().height }; })()`);
      assert.notEqual(style.pre, 'rgba(0, 0, 0, 0)');
      assert.notEqual(style.ink, style.pre, `${theme}: code ink differs from surface`);
      assert.ok(style.height > 20);
      await closeModal();
    }
    await js("state.theme = 'light'; applyTheme()");

    // Narrow width and 200% zoom keep the editor and reader within the viewport.
    window.setContentSize(800, 600); window.webContents.setZoomFactor(2);
    await waitFor('innerWidth === 400 && innerHeight === 300');
    await js('returnToMailList(); compose()');
    await waitFor('Boolean(document.querySelector("#compose-body"))');
    await js(`(() => {
      const editor = document.querySelector('#compose-body'); editor.textContent = '';
      const range = document.createRange(); range.selectNodeContents(editor); range.collapse(false);
      editor.focus(); getSelection().removeAllRanges(); getSelection().addRange(range);
      document.querySelector('[data-command=collapsibleCodeBlock]').click();
    })()`);
    assert.equal(await js('document.documentElement.scrollWidth <= innerWidth'), true, 'Compose does not overflow at narrow 200%');
    await closeModal();
    await js(`openMessage('code-reader-fixture')`);
    await waitFor('Boolean(document.querySelector(".email-frame")?.contentDocument?.querySelector("details"))');
    assert.equal(await js('document.documentElement.scrollWidth <= innerWidth'), true, 'Reader does not overflow at narrow 200%');
    window.webContents.setZoomFactor(1); window.setContentSize(1280, 1000);
    assert.deepEqual(consoleErrors, [], 'No renderer console errors');
    console.log('PASS: code block buttons, escaping, plain/HTML serialization, collapsed outgoing blocks, draft reopening, sanitizer allowlist, script-free reader disclosure/wrapping, themes and narrow 200% layout.');
  } catch (error) { console.error(error); code = 1; }
  finally { window?.destroy(); await fs.rm(profile, { recursive: true, force: true, maxRetries: 3 }); }
  process.send(code, () => process.exit(code));
});
