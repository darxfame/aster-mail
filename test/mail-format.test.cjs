const test = require('node:test');
const assert = require('node:assert/strict');
const { styleAllowed } = require('../src/rich-content.js');
const P = require('../desktop/protocol.cjs');

test('HTML editing and outgoing serialization collapse source indentation while plain text preserves spaces', () => {
  const fs = require('node:fs'), vm = require('node:vm');
  const noop = { addEventListener() {} };
  const toolbar = { ...noop, querySelectorAll: () => [] };
  const linkForm = { querySelector: () => noop };
  const root = { asterRichContent: { sanitize: value => ({ body: { innerHTML: value, style: {} }, querySelectorAll: () => [] }) } };
  vm.runInNewContext(fs.readFileSync(require.resolve('../src/mail-editor.js'), 'utf8'), { window: root, tr: value => value });
  for (const html of [undefined, '<p>First</p>\n    <p><b>Second</b> line</p>']) {
    const editor = { ...noop, style: {}, childNodes: [], querySelector: () => null, classList: { toggle() {} }, innerText: 'First\nSecond line', cloneNode() { return this; } };
    const target = { querySelector: selector => selector === '.compose-editor' ? editor : selector === '.format-toolbar' ? toolbar : linkForm };
    const mounted = root.asterMailEditor.mount(target, '  plain text\n    indented', { html });
    assert.equal(editor.style.whiteSpace, html ? 'normal' : 'pre-wrap');
    // Outgoing markup never inherits pre-wrap at block level, so server-added newlines between tags collapse.
    assert.ok(mounted.read().bodyHtml.startsWith('<div style="white-space: normal">'));
    if (html) assert.equal(editor.innerHTML, html);
    else assert.equal(editor.textContent, '  plain text\n    indented');
  }
});

function fakeCode(parts) {
  const nodes = parts.map(part => part === 'BR' ? {
    break: true,
    remove() { const index = nodes.indexOf(this); if (index >= 0) nodes.splice(index, 1); },
    replaceWith(node) { const index = nodes.indexOf(this); if (index >= 0) nodes[index] = node; },
  } : { nodeType: 3, nodeValue: part });
  return {
    childNodes: nodes,
    ownerDocument: { createTextNode(value) { return { nodeType: 3, nodeValue: value }; } },
    querySelectorAll(selector) { return selector === 'br' ? nodes.filter(node => node.break) : []; },
    normalize() {
      const merged = [];
      for (const node of nodes) {
        const last = merged[merged.length - 1];
        if (node.nodeType === 3 && last?.nodeType === 3) last.nodeValue += node.nodeValue;
        else merged.push(node);
      }
      nodes.length = 0; nodes.push(...merged);
    },
    text: () => nodes.map(node => node.nodeValue || '').join(''),
  };
}

test('composer toolbar shows code and collapsible code buttons with localized labels', () => {
  const fs = require('node:fs'), vm = require('node:vm');
  const i18n = require('../src/i18n.js');
  const noop = { addEventListener() {} };
  const toolbar = { ...noop, querySelectorAll: () => [] };
  const linkForm = { querySelector: () => noop };
  const root = { asterRichContent: { sanitize: value => ({ body: { innerHTML: value, style: {} }, querySelectorAll: () => [] }) } };
  vm.runInNewContext(fs.readFileSync(require.resolve('../src/mail-editor.js'), 'utf8'), { window: root, tr: value => value });
  const editor = { ...noop, style: {}, childNodes: [], querySelector: () => null, classList: { toggle() {} }, innerText: '' };
  let markup = '';
  const target = { set innerHTML(value) { markup = value; }, querySelector: selector => selector === '.compose-editor' ? editor : selector === '.format-toolbar' ? toolbar : linkForm };
  root.asterMailEditor.mount(target, '');
  const mainRow = markup.slice(0, markup.indexOf('<div class="highlight-palette"'));
  assert.match(mainRow, /<button type="button" data-command="codeBlock" title="Блок кода" aria-label="Блок кода">&lt;\/&gt;<\/button>/);
  assert.match(mainRow, /<button type="button" data-command="collapsibleCodeBlock" title="Сворачиваемый блок кода" aria-label="Сворачиваемый блок кода">▾ &lt;\/&gt;<\/button>/);
  i18n.setLanguage('en');
  try {
    assert.equal(i18n.text('Блок кода'), 'Code block');
    assert.equal(i18n.text('Сворачиваемый блок кода'), 'Collapsible code block');
    assert.equal(i18n.text('Заголовок блока'), 'Block title');
  } finally { i18n.setLanguage('ru'); }
});

test('code block markup escapes selected text and collapsible blocks stay closed when sent', () => {
  const fs = require('node:fs'), vm = require('node:vm');
  const source = fs.readFileSync(require.resolve('../src/mail-editor.js'), 'utf8');
  const context = vm.createContext({});
  vm.runInContext(source.slice(source.indexOf('  function escapeCodeText('), source.indexOf('  function atPlainLineEdge(')), context);
  assert.equal(context.codeBlockHtml('if (a < b && c > d) {\r\n  x();'), '<pre><code>if (a &lt; b &amp;&amp; c &gt; d) {\n  x();</code></pre>');
  assert.equal(context.codeBlockHtml(''), '<pre><code><br></code></pre>');
  assert.equal(context.codeBlockHtml('echo "<ok>"', { collapsible: true, placeholder: 'Заголовок <блока>', open: true }), '<details open><summary>Заголовок &lt;блока&gt;</summary><pre><code>echo "&lt;ok&gt;"</code></pre></details>');
  assert.equal(context.codeBlockHtml('x', { collapsible: true, placeholder: 'Title' }), '<details><summary>Title</summary><pre><code>x</code></pre></details>');

  const blocks = [
    fakeCode(['a', 'BR', 'b']),
    fakeCode(['a', 'BR', 'BR', 'b']),
    fakeCode(['BR']),
    fakeCode(['a', 'BR']),
  ];
  const pre = { querySelectorAll: selector => selector === 'code' ? blocks : [] };
  context.normalizeCodeBreaks({ querySelectorAll: selector => selector === 'pre' ? [pre] : [] });
  assert.deepEqual(blocks.map(block => block.text()), ['a\nb', 'a\n\nb', '', 'a\n']);
  assert.equal(blocks[2].childNodes.length, 0, 'A lone line break in an empty code block is removed');
});

test('outgoing plain mail converts code breaks and closes collapsible blocks without touching code whitespace', () => {
  const fs = require('node:fs'), vm = require('node:vm');
  const noop = { addEventListener() {} };
  const toolbar = { ...noop, querySelectorAll: () => [] };
  const linkForm = { querySelector: () => noop };
  const root = { asterRichContent: { sanitize: value => ({ body: { innerHTML: value, style: {} }, querySelectorAll: () => [] }) } };
  vm.runInNewContext(fs.readFileSync(require.resolve('../src/mail-editor.js'), 'utf8'), { window: root, tr: value => value });
  const code = fakeCode(['first', 'BR', 'second']);
  const pre = { querySelectorAll: selector => selector === 'code' ? [code] : [] };
  const removed = [];
  const details = { removeAttribute(name) { removed.push(name); } };
  const editor = {
    ...noop, style: {}, classList: { toggle() {} }, innerText: 'first\nsecond',
    // A code block's whitespace must not be rewritten into spans, even with no DOM available here.
    childNodes: [{ nodeType: 1, tagName: 'PRE', style: {}, childNodes: [{ nodeType: 3, nodeValue: 'a\n  b' }] }],
    innerHTML: '<details open><summary>Title</summary><pre><code>first<br>second</code></pre></details>',
    querySelector: () => null,
    querySelectorAll: selector => selector === 'pre' ? [pre] : selector === 'details' ? [details] : [],
    cloneNode() { return this; },
  };
  const target = { querySelector: selector => selector === '.compose-editor' ? editor : selector === '.format-toolbar' ? toolbar : linkForm };
  const mounted = root.asterMailEditor.mount(target, 'plain');
  const output = mounted.read();
  assert.equal(code.text(), 'first\nsecond', 'Live <br> breaks inside code become newlines for outgoing HTML');
  assert.deepEqual(removed, ['open'], 'Collapsible blocks are sent closed');
  assert.equal(editor.childNodes[0].childNodes[0].nodeValue, 'a\n  b', 'Plain-editor code whitespace is left intact');
  assert.ok(output.bodyHtml.startsWith('<div style="white-space: normal">'));
});

test('reader sanitizer allows inert disclosure markup while scripts and layout attributes stay excluded', () => {
  const fs = require('node:fs');
  const source = fs.readFileSync(require.resolve('../src/rich-content.js'), 'utf8');
  const tags = source.split('\n').find(line => line.includes('ALLOWED_TAGS:')).split('...(images')[0];
  const attrs = source.split('\n').find(line => line.includes('ALLOWED_ATTR:')).split('...(preserveBackgrounds')[0];
  for (const tag of ['details', 'summary', 'pre', 'code']) assert.match(tags, new RegExp(`'${tag}'`));
  for (const tag of ['script', 'style', 'iframe', 'form', 'object', 'embed']) assert.doesNotMatch(tags, new RegExp(`'${tag}'`));
  assert.match(attrs, /'open'/);
  for (const attr of ['onclick', 'onerror', 'onload', 'srcset', 'formaction']) assert.doesNotMatch(attrs, new RegExp(`'${attr}'`));
  assert.match(source, /frame\.setAttribute\('sandbox', 'allow-same-origin'\)/);
  assert.match(source, /script-src 'none'/);
  assert.match(source, /details\{[^}]*border/);
  assert.match(source, /summary\{[^}]*cursor:pointer/);
});

test('mail formatting permits text styling but excludes network, positioning and CSS expressions', () => {
  for (const [name,value] of [['color','#c03060'],['font-family','Georgia, serif'],['font-size','24px'],['font-weight','bold'],['text-align','center'],['text-decoration','underline line-through'],['background-color','rgb(255, 240, 166)']]) assert.equal(styleAllowed(name,value),true,`${name}: ${value}`);
  for (const [name,value] of [['background','url(https://example.com/tracker)'],['background-color','url(https://example.com)'],['color','var(--text)'],['color','expression(alert(1))'],['position','fixed'],['font-size','999px'],['font-family','url(https://example.com/font)'],['margin-left','-99px']]) assert.equal(styleAllowed(name,value),false,`${name}: ${value}`);
});
test('new mail, drafts and replies send HTML formatting while retaining reference keys and explicit recipients', () => {
  const data = {to:'anna@example.com',cc:'',subject:'Formatting',body:'Formatted text',bodyHtml:'<p style="text-align: center"><b>Formatted</b> <a href="https://example.com">text</a></p>'};
  const sent = P.sendSOAP(data);
  assert.match(sent,/<t:Body BodyType="HTML">&lt;p style=&quot;text-align: center&quot;&gt;/);
  assert.match(sent,/&lt;b&gt;Formatted&lt;\/b&gt;/);
  assert.match(P.sendSOAP(data,true),/MessageDisposition="SaveOnly"/);
  const reply = P.sendSOAP({...data,kind:'reply-all',reference:{id:'original',changeKey:'fresh-key'}});
  assert.match(reply,/<t:NewBodyContent BodyType="HTML">/);
  assert.match(reply,/<t:ReferenceItemId Id="original" ChangeKey="fresh-key"/);
  assert.match(reply,/<t:CcRecipients><\/t:CcRecipients>/);
});

test('edited history replaces the response body instead of appending a second original quote', () => {
  for (const [kind, element] of [['reply', 'ReplyToItem'], ['reply-all', 'ReplyAllToItem'], ['forward', 'ForwardItem']]) {
    for (const save of [false, true]) {
      const xml = P.sendSOAP({ kind, reference: { id: 'original', changeKey: 'fresh-key' }, to: 'anna@example.com', subject: 'Reply', body: 'Answer\nEdited quote', bodyHtml: '<p>Answer</p><blockquote><b>Edited quote</b></blockquote>', replaceBody: true }, save);
      assert.match(xml, new RegExp(`<t:${element}>`));
      assert.match(xml, /<t:Subject>Reply<\/t:Subject><t:Body BodyType="HTML">/);
      assert.match(xml, /&lt;blockquote&gt;&lt;b&gt;Edited quote/);
      assert.match(xml, /<t:ReferenceItemId Id="original" ChangeKey="fresh-key"/);
      assert.doesNotMatch(xml, /NewBodyContent/);
    }
  }
});

test('attachment batches share a size limit, preserve earlier files and support removal', () => {
  const fs = require('node:fs'), vm = require('node:vm');
  const source = fs.readFileSync(require.resolve('../src/app.js'), 'utf8');
  const error = {}, picked = { replaceChildren(...rows) { this.rows = rows; } };
  const context = vm.createContext({ tr: value => value, closeAttachmentPreview() {}, composeData: { attachments: [] }, modalBusy: false, markModalDirty() {}, bytes: n => String(n), $: selector => selector === '#picked-files' ? picked : error, document: { createElement() { return { setAttribute() {}, addEventListener(name, fn) { this[name] = fn; }, append(...children) { (this.children ||= []).push(...children); this.child = children.at(-1); } }; } } });
  const previewSource = fs.readFileSync(require.resolve('../src/compose-ui.js'), 'utf8');
  vm.runInContext(previewSource.slice(previewSource.indexOf('function composeAttachmentCard('), previewSource.indexOf('async function composeAttachmentPayload(')), context);
  vm.runInContext(source.slice(source.indexOf('function addComposeFiles('), source.indexOf("document.addEventListener('change'", source.indexOf('function addComposeFiles('))), context);
  const first = { name: '<b>file.txt', size: 10 }, second = { name: 'next.txt', size: 20 };
  context.addComposeFiles([first]); context.addComposeFiles([second]);
  assert.deepEqual(Array.from(context.composeData.attachments), [first, second]);
  assert.equal(picked.rows[0].children[0].textContent, '<b>file.txt · 10');
  assert.equal(picked.rows[0].children[1].textContent, 'Предпросмотр');
  context.addComposeFiles([{ name: 'large', size: 20 * 1024 * 1024 }]);
  assert.match(error.textContent, /превышает 20 МБ/);
  assert.equal(context.composeData.attachments.length, 2);
  picked.rows[0].child.click();
  assert.deepEqual(Array.from(context.composeData.attachments), [second]);
});

test('compose accepts file drops, rejects drops during sending and leaves text drags alone', () => {
  const fs = require('node:fs'), vm = require('node:vm');
  const source = fs.readFileSync(require.resolve('../src/app.js'), 'utf8');
  const classes = new Set(), added = [];
  const dialog = { classList: { add: value => classes.add(value), remove: value => classes.delete(value) }, contains: value => value === 'inside' };
  const context = vm.createContext({ tr: value => value, modalBusy: false, $: () => dialog, addComposeFiles: files => added.push(...files) });
  const start = source.indexOf("  const dialog = $('#modal');", source.indexOf('async function compose('));
  vm.runInContext(source.slice(start, source.indexOf('  composeData.editor =', start)), context);
  let prevented = 0;
  const file = { name: 'fictional.txt', size: 3 };
  const event = { dataTransfer: { types: ['Files'], files: [file] }, preventDefault() { prevented++; } };
  dialog.ondragover(event); assert.equal(event.dataTransfer.dropEffect, 'copy'); assert.ok(classes.has('compose-file-drop'));
  dialog.ondrop(event); assert.deepEqual(added, [file]); assert.equal(classes.size, 0);
  context.modalBusy = true; dialog.ondragover(event); dialog.ondrop(event);
  assert.equal(event.dataTransfer.dropEffect, 'none'); assert.equal(added.length, 1);
  const before = prevented;
  dialog.ondragover({ ...event, dataTransfer: { types: ['text/html'] } }); assert.equal(prevented, before);
});
