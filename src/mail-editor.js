/* Native rich-text editing; pasted markup passes through the mail formatting allowlist. */
(function (root) {
  // Chromium applies foreground colors through native editing, including its undo stack.
  // A distinct alpha value carries the default color through selection and continued typing.
  const defaultColorMarker = 'rgba(13, 37, 91, 0.137)';
  const defaultColorSelector = `[style*="color: ${defaultColorMarker}"]`;
  const highlights = [['#fff0a6', 'Жёлтый'], ['#c6efce', 'Зелёный'], ['#cce5ff', 'Голубой'], ['#ffd6e5', 'Розовый'], ['#ffdcba', 'Оранжевый']];
  const textColors = [['#000000', 'Чёрный'], ['#bf242b', 'Красный'], ['#17653c', 'Зелёный'], ['#174ea6', 'Синий'], ['#7138a9', 'Фиолетовый']];

  function colorPalette(id, command, caption, title, presets, reset, resetLabel, customLabel) {
    const name = tr(title), custom = tr(customLabel);
    const swatches = presets.map(([value, label]) => `<button type="button" class="highlight-swatch" data-command="${command}" data-value="${value}" title="${tr(label)}" aria-label="${tr(label)}"><span style="background-color:${value}"></span></button>`).join('');
    return `<button type="button" popovertarget="${id}" title="${name}" aria-label="${name}">${caption} ▾</button><div class="highlight-palette" id="${id}" popover role="group" aria-label="${name}"><div class="highlight-swatches">${swatches}</div><button type="button" data-command="${command}" data-value="${reset}">∅ ${tr(resetLabel)}</button><label class="highlight-custom">${custom}<input type="color" aria-label="${custom}" data-command="${command}" value="${presets[0][0]}"></label></div>`;
  }

  const plainBlockTags = new Set(['ADDRESS','ARTICLE','ASIDE','BLOCKQUOTE','CENTER','DETAILS','DIV','DL','DT','FIGURE','FOOTER','H1','H2','H3','H4','H5','H6','HEADER','HR','LI','MAIN','NAV','OL','P','PRE','SECTION','SUMMARY','TABLE','TBODY','TD','TFOOT','TH','THEAD','TR','UL']);
  const blockContainerTags = new Set(['ADDRESS','ARTICLE','ASIDE','BLOCKQUOTE','CENTER','DD','DETAILS','DIV','DL','DT','FIGURE','FOOTER','HEADER','LI','MAIN','NAV','OL','SECTION','TABLE','TBODY','TD','TFOOT','TH','THEAD','TR','UL']);
  function escapeCodeText(value) {
    return String(value).replace(/\r\n?/g, '\n').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function codeBlockHtml(text = '', { collapsible = false, placeholder = '', open = false } = {}) {
    const code = text ? escapeCodeText(text) : '<br>';
    const pre = `<pre><code>${code}</code></pre>`;
    if (!collapsible) return pre;
    return `<details${open ? ' open' : ''}><summary>${escapeCodeText(placeholder)}</summary>${pre}</details>`;
  }
  // Chromium edits code inside pre with <br> line breaks; outgoing HTML uses real newlines.
  function normalizeCodeBreaks(root) {
    for (const pre of root.querySelectorAll?.('pre') || []) {
      const codes = pre.querySelectorAll('code');
      for (const code of codes.length ? codes : [pre]) {
        const breaks = [...code.querySelectorAll('br')];
        if (!breaks.length) continue;
        if (breaks.length === 1 && code.childNodes.length === 1) { breaks[0].remove(); continue; }
        const doc = code.ownerDocument;
        for (const br of breaks) br.replaceWith(doc.createTextNode('\n'));
        code.normalize();
      }
    }
  }
  function atPlainLineEdge(node, root, side) {
    let current = node;
    while (current && current !== root) {
      let sibling = side === 'start' ? current.previousSibling : current.nextSibling;
      while (sibling) {
        if (sibling.nodeType === 1) {
          if (sibling.tagName === 'BR' || plainBlockTags.has(sibling.tagName)) return true;
          if (sibling.textContent || sibling.tagName === 'IMG') return false;
        } else if (sibling.nodeType === 3 && sibling.nodeValue) return false;
        sibling = side === 'start' ? sibling.previousSibling : sibling.nextSibling;
      }
      current = current.parentNode;
      if (!current || current === root) return true;
      if (plainBlockTags.has(current.tagName)) return true;
    }
    return true;
  }
  // The plain editor is pre-wrap, but the sent HTML must render the same after a server re-indents
  // it between tags. Only text whose spacing depends on pre-wrap keeps it, on its own inline element.
  function preservePlainWhitespace(root) {
    for (const child of [...root.childNodes]) {
      if (child.nodeType === 1) {
        if (['BR', 'IMG', 'HR', 'PRE', 'CODE'].includes(child.tagName)) continue;
        if (/^(?:normal|nowrap|pre-line)$/.test(child.style?.whiteSpace || '')) continue;
        preservePlainWhitespace(child);
      } else if (child.nodeType === 3) {
        const value = child.nodeValue;
        const edge = /^[ \t]/.test(value) && atPlainLineEdge(child, root, 'start') || /[ \t]$/.test(value) && atPlainLineEdge(child, root, 'end');
        if (!/[ \t]{2,}|[\r\n\t]/.test(value) && !edge) continue;
        const span = document.createElement('span');
        span.style.whiteSpace = 'pre-wrap';
        span.textContent = value;
        child.replaceWith(span);
      }
    }
  }

  function mount(target, text = '', { id = 'compose-body', label = tr('Сообщение'), html, preserveCidImages = false, pasteImages = false, inlineImages = [] } = {}) {
    const actions = [['bold',tr('Жирный'),'B'],['italic',tr('Курсив'),'I'],['underline',tr('Подчёркнутый'),'U'],['strikeThrough',tr('Зачёркнутый'),'S'],['insertUnorderedList',tr('Маркированный список'),'• ≡'],['insertOrderedList',tr('Нумерованный список'),'1. ≡'],['justifyLeft',tr('По левому краю'),'≡ ←'],['justifyCenter',tr('По центру'),'≡'],['justifyRight',tr('По правому краю'),'→ ≡'],['outdent',tr('Уменьшить отступ'),'←'],['indent',tr('Увеличить отступ'),'→'],['unlink',tr('Удалить ссылку'),'⌫ ↗'],['removeFormat',tr('Убрать форматирование'),'Tx']];
    const actionButton = ([command, label, caption]) => `<button type="button" data-command="${command}" title="${label}" aria-label="${label}">${caption}</button>`;
    const codeActions = [['codeBlock', tr('Блок кода'), '&lt;/&gt;'], ['collapsibleCodeBlock', tr('Сворачиваемый блок кода'), '▾ &lt;/&gt;']];
    target.innerHTML = `<span class="editor-label" id="${id}-label">${label}</span><div class="mail-editor"><div class="format-toolbar" role="toolbar" aria-label="${tr("Форматирование письма")}">${actions.slice(0, 3).map(actionButton).join('')}${codeActions.map(actionButton).join('')}${colorPalette(`${id}-text-colors`, 'foreColor', 'A', 'Цвет текста', textColors, 'default', 'Цвет текста по умолчанию', 'Свой цвет текста')}${colorPalette(`${id}-highlights`, 'hiliteColor', '▰', 'Цвет выделения', highlights, 'transparent', 'Убрать выделение цветом', 'Свой цвет выделения')}${colorPalette(`${id}-background-colors`, 'bodyBackground', '▧', 'Цвет фона письма', [['#ffffff', 'Белый'], ...highlights], '', 'Без фона', 'Свой цвет фона письма')}<details class="format-more"><summary aria-label="${tr("Форматирование письма")}">${tr("Ещё")}</summary><div class="format-more-tools"><select aria-label="${tr("Шрифт")}" data-command="fontName"><option value="Arial">Arial</option><option value="Georgia">Georgia</option><option value="Courier New">Courier New</option></select><select aria-label="${tr("Размер шрифта")}" data-command="fontSize"><option value="2">13</option><option value="3" selected>16</option><option value="4">18</option><option value="5">24</option><option value="6">32</option></select>${actions.slice(3).map(actionButton).join('')}<button type="button" data-link-toggle aria-label="${tr("Добавить ссылку")}" title="${tr("Добавить ссылку")}">${tr("↗ Ссылка")}</button><button type="button" data-expand aria-pressed="false">${tr("Развернуть редактор")}</button></div></details></div><div class="editor-link" hidden><input type="url" aria-label="${tr("Адрес ссылки")}" placeholder="https://example.com"><button type="button" class="secondary" data-link-apply>${tr("Вставить ссылку")}</button><span class="form-error" role="status"></span></div><div id="${id}" class="compose-editor" role="textbox" aria-labelledby="${id}-label" aria-multiline="true" contenteditable="true" spellcheck="true"></div></div>`;
    const editor = target.querySelector('.compose-editor'), toolbar = target.querySelector('.format-toolbar'), linkForm = target.querySelector('.editor-link');
    // Keep object URLs valid for native undo and redo until the composer closes.
    const previews = new Map();
    const incoming = new Map(inlineImages.map(image => [image.contentId, image]));
    const raster = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };
    function preview(contentId, blob, file = null) {
      const url = URL.createObjectURL(blob);
      previews.set(url, { contentId, file });
      return url;
    }
    function inlineBlob(type, content) {
      return new Blob([Uint8Array.fromBase64(content)], { type });
    }
    let background = '', bodyForeground = '';
    function setBackground(color) {
      editor.style.backgroundColor = color;
      background = editor.style.backgroundColor;
      const channels = getComputedStyle(editor).backgroundColor.match(/\d+(?:\.\d+)?/g)?.slice(0, 3).map(Number) || [];
      const linear = channels.map(channel => channel / 255).map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
      const dark = 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2] < 0.179;
      bodyForeground = background ? dark ? '#ffffff' : '#000000' : '';
      editor.style.color = bodyForeground;
      if (bodyForeground) editor.style.setProperty('--compose-default-color', bodyForeground);
      else editor.style.removeProperty('--compose-default-color');
    }
    function clean(value, opening = false) {
      const doc = root.asterRichContent.sanitize(value, { images: preserveCidImages || incoming.size > 0 || previews.size > 0, preserveBodyBackground: opening });
      for (const image of doc.querySelectorAll('img')) {
        const source = image.getAttribute('src') || '';
        if (!/^cid:[a-z0-9@._+%=-]{1,500}$/i.test(source) || opening && !preserveCidImages && !incoming.has(source.slice(4))) image.remove();
      }
      if (opening) {
        // The single outer block emitted by read() carries the letter background.
        const wrapper = doc.body.firstElementChild;
        if (doc.body.style.backgroundColor) setBackground(doc.body.style.backgroundColor);
        else if (wrapper?.tagName === 'DIV' && doc.body.childElementCount === 1 &&
          doc.body.textContent.trim() === wrapper.textContent.trim() && wrapper.style.backgroundColor) {
          setBackground(wrapper.style.backgroundColor);
          wrapper.style.removeProperty('background-color');
          if (wrapper.style.color === editor.style.color) wrapper.style.removeProperty('color');
          if (!wrapper.style.length) {
            const contents = doc.createRange();
            contents.selectNodeContents(wrapper);
            wrapper.replaceWith(contents.extractContents());
          }
        }
      } else if (editor.querySelector(defaultColorSelector)) {
        for (const node of doc.body.querySelectorAll(defaultColorSelector)) {
          if (node.style.color !== defaultColorMarker) continue;
          let ancestor = node.parentElement;
          while (ancestor && !ancestor.style.color) ancestor = ancestor.parentElement;
          node.style.color = ancestor ? bodyForeground || 'CanvasText' : '';
          if (!node.style.length) node.removeAttribute('style');
        }
      }
      return doc.body.innerHTML;
    }
    if (html !== undefined) editor.innerHTML = clean(html, true);
    else editor.textContent = text;
    if (incoming.size) for (const img of editor.querySelectorAll('img')) {
      const image = incoming.get(img.getAttribute('src').slice(4));
      if (!image) continue;
      const blob = inlineBlob(image.type, image.content);
      img.src = preview(image.contentId, blob, new File([blob], image.name, { type: image.type }));
    }
    incoming.clear();
    // Saved collapsible blocks stay expanded for editing even when the stored markup is closed.
    for (const details of editor.querySelectorAll?.('details') || []) details.open = true;
    // HTML source indentation must collapse as it does in the script-free reader.
    const whiteSpace = html !== undefined ? 'normal' : 'pre-wrap';
    editor.style.whiteSpace = whiteSpace;
    editor.classList.toggle('html-mail-editor', html !== undefined);
    let range = null;
    function remember() {
      const selection = window.getSelection();
      if (selection.rangeCount && editor.contains(selection.getRangeAt(0).commonAncestorContainer)) range = selection.getRangeAt(0).cloneRange();
    }
    function restore() {
      editor.focus();
      if (range && editor.contains(range.commonAncestorContainer)) { const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range); }
    }
    function command(name, value = null) {
      restore();
      if (name === 'bodyBackground') {
        setBackground(value);
        editor.dispatchEvent(new Event('input', { bubbles: true }));
      } else if (name === 'foreColor' && value === 'default') {
        const usesCSS = document.queryCommandState('styleWithCSS');
        document.execCommand('styleWithCSS', false, true);
        try { document.execCommand(name, false, defaultColorMarker); }
        finally { document.execCommand('styleWithCSS', false, usesCSS); }
      } else document.execCommand(name, false, value);
      remember(); updateButtons();
    }
    function updateButtons() {
      for (const button of toolbar.querySelectorAll('button[data-command]')) {
        if (['bold','italic','underline','strikeThrough','insertUnorderedList','insertOrderedList','justifyLeft','justifyCenter','justifyRight'].includes(button.dataset.command)) button.setAttribute('aria-pressed', String(document.queryCommandState(button.dataset.command)));
      }
    }
    function placement(node) {
      const element = node.nodeType === 1 ? node : node.parentElement;
      return { pre: element?.closest?.('pre') || null, details: element?.closest?.('details') || null };
    }
    function selectInside(element, atStart = false) {
      if (!element) return;
      const selection = window.getSelection();
      const next = document.createRange();
      if (atStart) next.setStart(element, 0);
      else { next.selectNodeContents(element); next.collapse(false); }
      next.collapse(true);
      selection.removeAllRanges();
      selection.addRange(next);
      range = next.cloneRange();
    }
    function selectSummaryText(summary) {
      if (!summary) return;
      const selection = window.getSelection();
      const next = document.createRange();
      next.selectNodeContents(summary);
      selection.removeAllRanges();
      selection.addRange(next);
      range = next.cloneRange();
    }
    function elementMarkup(tag, attributes = {}) {
      const element = document.createElement(tag);
      for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
      return element;
    }
    // Chromium drops pre/code/details/summary when execCommand('insertHTML') parses them, so
    // block markup is parsed into a template and inserted with a DOM Range instead.
    function insertBlockMarkup(markup) {
      restore();
      const selection = window.getSelection();
      let target = selection.rangeCount ? selection.getRangeAt(0) : null;
      if (!target || !editor.contains(target.commonAncestorContainer)) {
        target = document.createRange();
        target.selectNodeContents(editor);
        target.collapse(false);
      }
      if (!target.collapsed) target.deleteContents();
      const template = document.createElement('template');
      template.innerHTML = markup;
      const block = template.content.firstElementChild;
      if (!block) return null;
      const placement = selectionAnchor(target);
      if (placement) {
        placement.replaceWith(block);
      } else {
        target.insertNode(block);
      }
      const after = document.createRange();
      after.setStartAfter(block);
      after.collapse(true);
      selection.removeAllRanges();
      selection.addRange(after);
      return block;
    }
    function selectionAnchor(target) {
      let node = target.startContainer;
      if (node.nodeType === 3) {
        if (node.nodeValue && !target.collapsed) node = node.parentNode;
        else if (node.nodeValue) return null;
        else node = node.parentNode;
      }
      node = node?.nodeType === 1 ? node : node?.parentElement;
      while (node && node !== editor && !blockContainerTags.has(node.tagName) && !['PRE', 'DETAILS', 'SUMMARY'].includes(node.tagName)) {
        if (!node.textContent && !node.querySelector?.('img, br, hr, table')) return node;
        node = node.parentNode;
      }
      return null;
    }
    function insertCodeBlock(collapsible) {
      if (!range) { range = document.createRange(); range.selectNodeContents(editor); range.collapse(false); }
      if (!editor.contains(range.commonAncestorContainer)) { range = document.createRange(); range.selectNodeContents(editor); range.collapse(false); }
      const { pre, details } = placement(range.commonAncestorContainer);
      const insidePre = pre && editor.contains(pre);
      if (insidePre && !collapsible) return;
      if (insidePre && details && editor.contains(details)) return;
      const selected = range.collapsed ? '' : range.toString();
      const placeholder = tr('Заголовок блока');
      let insertedDetails = null;
      let insertedPre = null;
      if (insidePre) {
        const wrapper = elementMarkup('details', { open: '' });
        const summary = elementMarkup('summary');
        summary.textContent = placeholder;
        wrapper.append(summary, pre.cloneNode(true));
        pre.replaceWith(wrapper);
        insertedDetails = wrapper;
        insertedPre = wrapper.querySelector('pre');
        editor.dispatchEvent(new Event('input', { bubbles: true }));
        remember();
      } else {
        const inserted = insertBlockMarkup(codeBlockHtml(selected, { collapsible, placeholder, open: true }));
        insertedDetails = inserted?.tagName === 'DETAILS' ? inserted : null;
        insertedPre = inserted?.tagName === 'PRE' ? inserted : (collapsible ? insertedDetails?.querySelector('pre') : null);
      }
      if (collapsible && insertedDetails) {
        insertedDetails.open = true;
        selectSummaryText(insertedDetails.querySelector('summary'));
      } else if (insertedPre) {
        const code = insertedPre.querySelector('code') || insertedPre;
        if (code.querySelector('br') && !code.textContent) selectInside(code, true);
        else selectInside(code);
      }
      remember();
      updateButtons();
    }
    for (const event of ['keyup','mouseup','input','blur']) editor.addEventListener(event, () => { remember(); updateButtons(); });
    toolbar.addEventListener('pointerdown', event => { remember(); if (event.target.closest('button')) event.preventDefault(); });
    toolbar.addEventListener('click', event => {
      const button = event.target.closest('button'); if (!button) return;
      if (button.hasAttribute('data-expand')) {
        const expanded = target.classList.toggle('editor-expanded');
        button.setAttribute('aria-pressed', String(expanded));
        button.textContent = expanded ? tr('Свернуть редактор') : tr('Развернуть редактор');
        return;
      }
      if (button.hasAttribute('data-link-toggle')) { linkForm.hidden = !linkForm.hidden; if (!linkForm.hidden) linkForm.querySelector('input').focus(); return; }
      if (!button.dataset.command) return;
      if (button.dataset.command === 'codeBlock' || button.dataset.command === 'collapsibleCodeBlock') {
        insertCodeBlock(button.dataset.command === 'collapsibleCodeBlock');
        return;
      }
      button.closest('.highlight-palette')?.hidePopover();
      command(button.dataset.command, button.dataset.value);
    });
    toolbar.addEventListener('change', event => {
      if (!event.target.dataset.command) return;
      event.target.closest('.highlight-palette')?.hidePopover();
      command(event.target.dataset.command, event.target.value);
    });
    linkForm.querySelector('button').addEventListener('click', () => {
      const input = linkForm.querySelector('input');
      try {
        const url = new URL(input.value.trim());
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error();
        restore();
        if (window.getSelection().isCollapsed) { const a = document.createElement('a'); a.href = url.href; a.textContent = url.href; command('insertHTML', a.outerHTML); }
        else command('createLink', url.href);
        linkForm.hidden = true; input.value = ''; linkForm.querySelector('.form-error').textContent = '';
      } catch { linkForm.querySelector('.form-error').textContent = tr('Укажите HTTP(S) ссылку без логина и пароля.'); }
    });
    linkForm.querySelector('input').addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); linkForm.querySelector('button').click(); } });
    editor.addEventListener('click', event => {
      if (event.target.closest('a')) event.preventDefault();
      // A collapsible block stays open while its summary is being edited.
      if (event.target.closest('summary')) event.preventDefault();
    });
    editor.addEventListener('paste', event => {
      event.preventDefault(); remember();
      const html = event.clipboardData.getData('text/html');
      const formatted = html ? root.asterRichContent.sanitize(html).body : null;
      const files = pasteImages && Array.from(event.clipboardData.files).filter(file => Object.hasOwn(raster, file.type));
      if (files?.length && !formatted?.textContent.trim()) {
        const status = editor.closest('form')?.querySelector('.compose-footer .form-error');
        if (files.some(file => !file.size || file.size > 5 * 1024 * 1024)) {
          if (status) status.textContent = tr('Изображение из буфера должно быть размером до 5 МБ');
          return;
        }
        const fragment = document.createElement('div');
        for (const file of files) {
          const image = document.createElement('img');
          const contentId = `aster-image-${crypto.randomUUID()}@aster.local`;
          image.alt = tr('Изображение');
          image.src = preview(contentId, file, new File([file], `image.${raster[file.type]}`, { type: file.type }));
          fragment.append(image);
        }
        if (status) status.textContent = '';
        command('insertHTML', fragment.innerHTML);
      } else if (formatted) {
        // HTML source line breaks between blocks must not inherit the plain editor's pre-wrap.
        const blocks = formatted.querySelector('div, p, blockquote, pre, code, details, summary, ul, ol, h1, h2, h3, h4, hr, table');
        command('insertHTML', blocks ? `<div style="white-space: normal">${formatted.innerHTML}</div>` : formatted.innerHTML);
      }
      else { const div = document.createElement('div'); div.textContent = event.clipboardData.getData('text/plain'); command('insertHTML', div.innerHTML.replace(/\r\n?|\n/g, '<br>')); }
    });
    editor.addEventListener('drop', event => event.preventDefault());
    return {
      insertText(value) {
        if (!range) { range = document.createRange(); range.selectNodeContents(editor); range.collapse(false); }
        const div = document.createElement('div'); div.textContent = value;
        command('insertHTML', div.innerHTML.replace(/\r\n?|\n/g, '<br>'));
        editor.dispatchEvent(new Event('input', { bubbles: true }));
      },
      showInlineImages(images) {
        for (const img of editor.querySelectorAll('img')) {
          const source = img.getAttribute('src');
          const match = /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/=]+)$/.exec(images[source] || '');
          if (match && /^cid:/i.test(source)) img.src = preview(source.slice(4), inlineBlob(match[1], match[2]));
        }
      },
      dispose() {
        for (const url of previews.keys()) URL.revokeObjectURL(url);
        previews.clear();
      },
      read(appendHtml = '', inlineFiles = []) {
        // Only images still in the editor are included in the outgoing message.
        // Plain messages are copied before rewriting their whitespace for the outgoing document.
        const source = previews.size || html === undefined ? editor.cloneNode(true) : editor;
        if (html === undefined) preservePlainWhitespace(source);
        const included = new Set();
        if (previews.size) for (const img of source.querySelectorAll('img')) {
          const image = previews.get(img.getAttribute('src'));
          if (!image) continue;
          img.setAttribute('src', `cid:${image.contentId}`);
          if (image.file && !included.has(image.contentId)) {
            inlineFiles.push(image);
            included.add(image.contentId);
          }
        }
        const outgoing = source.cloneNode(true);
        normalizeCodeBreaks(outgoing);
        // Collapsible blocks are sent closed; editors reopen them locally for editing.
        for (const details of outgoing.querySelectorAll?.('details') || []) details.removeAttribute('open');
        const content = `<div style="white-space: normal">${clean(outgoing.innerHTML)}</div>${appendHtml}`;
        const bodyHtml = background ? `<div style="background-color: ${background}; color: ${bodyForeground}">${content}</div>` : content;
        return { body: editor.innerText, bodyHtml };
      },
    };
  }
  root.asterMailEditor = { mount };
})(window);
