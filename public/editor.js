// ── Mermaid init ───────────────────────────────────────────
mermaid.initialize({
  startOnLoad: false,
  theme: window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'default',
});

let mermaidCounter = 0;

async function renderMermaidBlock(wrapper) {
  const source = wrapper.querySelector('.mermaid-source').textContent.trim();
  const render = wrapper.querySelector('.mermaid-render');
  try {
    const id = `mermaid-${++mermaidCounter}`;
    const { svg } = await mermaid.render(id, source);
    render.innerHTML = svg;
  } catch (e) {
    render.innerHTML = `<div class="mermaid-error">${e.message ?? 'Syntax error'}</div>`;
  }
}

function createMermaidBlock(source = 'graph TD\n    A --> B') {
  const wrapper = document.createElement('div');
  wrapper.className = 'mermaid-block';

  const render = document.createElement('div');
  render.className = 'mermaid-render';
  render.title = '클릭하여 편집';

  const editArea = document.createElement('pre');
  editArea.className = 'mermaid-source';
  editArea.contentEditable = 'true';
  editArea.hidden = true;
  editArea.textContent = source;

  const hint = document.createElement('div');
  hint.className = 'mermaid-source-hint';
  hint.textContent = 'Esc 또는 Ctrl+Enter 로 렌더링';
  hint.hidden = true;

  wrapper.appendChild(render);
  wrapper.appendChild(editArea);
  wrapper.appendChild(hint);

  render.addEventListener('click', () => {
    render.hidden = true;
    hint.hidden = false;
    editArea.hidden = false;
    editArea.focus();
    // place cursor at end
    const r = document.createRange();
    r.selectNodeContents(editArea);
    r.collapse(false);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(r);
  });

  editArea.addEventListener('blur', () => commitMermaid(wrapper));
  editArea.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
      e.preventDefault();
      commitMermaid(wrapper);
    }
    e.stopPropagation(); // prevent editor-level keydown handling
  });

  renderMermaidBlock(wrapper);
  return wrapper;
}

async function commitMermaid(wrapper) {
  const editArea = wrapper.querySelector('.mermaid-source');
  const render = wrapper.querySelector('.mermaid-render');
  const hint = wrapper.querySelector('.mermaid-source-hint');
  editArea.hidden = true;
  hint.hidden = true;
  render.hidden = false;
  await renderMermaidBlock(wrapper);
  scheduleSave();
}

// ── WebSocket ──────────────────────────────────────────────
const ws = new WebSocket(`ws://${location.host}`);
let saveTimer = null;

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 600);
}

function save() {
  if (ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify({ content: serialize() }));
  showStatus('저장됨');
}

// ── DOM refs ───────────────────────────────────────────────
const editor = document.getElementById('editor');
const slashMenu = document.getElementById('slash-menu');
const statusEl = document.getElementById('status');

let statusTimer = null;
function showStatus(msg) {
  statusEl.textContent = msg;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => (statusEl.textContent = ''), 2000);
}

// ── Load initial content ───────────────────────────────────
fetch('/content')
  .then((r) => r.text())
  .then((md) => {
    deserialize(md);
    if (!editor.firstChild) newParagraph('', editor);
    placeCursorAt(editor.firstChild, 0);
  });

// ── Serialize (DOM → Markdown) ─────────────────────────────
function serialize() {
  const lines = [];
  for (const block of editor.children) {
    lines.push(blockToMd(block));
  }
  return lines.join('\n');
}

function blockToMd(el) {
  const text = el.innerText ?? '';
  const tag = el.tagName.toLowerCase();
  if (tag === 'h1') return `# ${text}`;
  if (tag === 'h2') return `## ${text}`;
  if (tag === 'h3') return `### ${text}`;
  if (tag === 'h4') return `#### ${text}`;
  if (tag === 'blockquote') return `> ${text}`;
  if (tag === 'div' && el.classList.contains('mermaid-block')) {
    const src = el.querySelector('.mermaid-source')?.textContent ?? '';
    return '```mermaid\n' + src + '\n```';
  }
  if (tag === 'pre') return '```\n' + (el.querySelector('code')?.innerText ?? text) + '\n```';
  if (tag === 'hr') return '---';
  if (tag === 'ul') {
    return Array.from(el.children).map((li) => `- ${li.innerText}`).join('\n');
  }
  if (tag === 'ol') {
    return Array.from(el.children).map((li, i) => `${i + 1}. ${li.innerText}`).join('\n');
  }
  return inlineToMd(el);
}

function inlineToMd(el) {
  let out = '';
  for (const node of el.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      out += node.textContent;
    } else if (node.nodeName === 'STRONG' || node.nodeName === 'B') {
      out += `**${node.textContent}**`;
    } else if (node.nodeName === 'EM' || node.nodeName === 'I') {
      out += `*${node.textContent}*`;
    } else if (node.nodeName === 'CODE') {
      out += `\`${node.textContent}\``;
    } else if (node.nodeName === 'S') {
      out += `~~${node.textContent}~~`;
    } else {
      out += node.textContent;
    }
  }
  return out;
}

// ── Deserialize (Markdown → DOM) ──────────────────────────
function deserialize(md) {
  editor.innerHTML = '';
  if (!md.trim()) return;

  const lines = md.split('\n');
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    if (line.startsWith('```')) {
      const lang = line.slice(3).trim();
      const codeLines = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) {
        codeLines.push(lines[i++]);
      }
      if (lang === 'mermaid') {
        editor.appendChild(createMermaidBlock(codeLines.join('\n')));
      } else {
        const pre = document.createElement('pre');
        const code = document.createElement('code');
        code.textContent = codeLines.join('\n');
        pre.appendChild(code);
        editor.appendChild(pre);
      }
      i++;
      continue;
    }

    if (/^[-*] /.test(line)) {
      const ul = document.createElement('ul');
      while (i < lines.length && /^[-*] /.test(lines[i])) {
        const li = document.createElement('li');
        li.innerHTML = renderInline(lines[i].replace(/^[-*] /, ''));
        ul.appendChild(li);
        i++;
      }
      editor.appendChild(ul);
      continue;
    }

    if (/^\d+\. /.test(line)) {
      const ol = document.createElement('ol');
      while (i < lines.length && /^\d+\. /.test(lines[i])) {
        const li = document.createElement('li');
        li.innerHTML = renderInline(lines[i].replace(/^\d+\. /, ''));
        ol.appendChild(li);
        i++;
      }
      editor.appendChild(ol);
      continue;
    }

    editor.appendChild(lineToBlock(line));
    i++;
  }
}

function lineToBlock(line) {
  if (line.startsWith('#### ')) return heading(4, line.slice(5));
  if (line.startsWith('### '))  return heading(3, line.slice(4));
  if (line.startsWith('## '))   return heading(2, line.slice(3));
  if (line.startsWith('# '))    return heading(1, line.slice(2));
  if (line.startsWith('> '))    return bq(line.slice(2));
  if (/^---+$/.test(line.trim())) return document.createElement('hr');
  const p = document.createElement('p');
  p.innerHTML = renderInline(line);
  if (!line) addPlaceholder(p);
  return p;
}

function heading(level, text) {
  const h = document.createElement(`h${level}`);
  h.innerHTML = renderInline(text);
  return h;
}

function bq(text) {
  const q = document.createElement('blockquote');
  q.innerHTML = renderInline(text);
  return q;
}

function renderInline(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/~~([^~]+)~~/g, '<s>$1</s>');
}

// ── Block helpers ──────────────────────────────────────────
function newParagraph(html = '', parent = editor, after = null) {
  const p = document.createElement('p');
  p.innerHTML = html;
  addPlaceholder(p);
  if (after) after.after(p);
  else parent.appendChild(p);
  return p;
}

function addPlaceholder(el) {
  const tag = el.tagName.toLowerCase();
  if (tag === 'p') el.dataset.placeholder = "글을 입력하세요. '/' 로 블록 삽입";
  else if (tag === 'h1') el.dataset.placeholder = '제목 1';
  else if (tag === 'h2') el.dataset.placeholder = '제목 2';
  else if (tag === 'h3') el.dataset.placeholder = '제목 3';
  else if (tag === 'h4') el.dataset.placeholder = '제목 4';
}

// ── Active block tracking (placeholder 표시용) ────────────
function updateActiveBlock() {
  const block = currentBlock();
  editor.querySelectorAll('.active-block').forEach((el) => {
    if (el !== block) el.classList.remove('active-block');
  });
  if (block) block.classList.add('active-block');
}

// ── Cursor helpers ─────────────────────────────────────────
function placeCursorAt(el, offset = 0) {
  if (!el) return;
  const sel = window.getSelection();
  const range = document.createRange();
  const target = el.firstChild ?? el;
  try {
    range.setStart(target, Math.min(offset, target.length ?? 0));
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
  } catch {}
  updateActiveBlock();
}

function placeCursorAtEnd(el) {
  if (!el) return;
  el.focus();
  const sel = window.getSelection();
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  sel.removeAllRanges();
  sel.addRange(range);
  updateActiveBlock();
}

function currentBlock() {
  const sel = window.getSelection();
  if (!sel.rangeCount) return null;
  let node = sel.getRangeAt(0).startContainer;
  while (node && node.parentElement !== editor) node = node.parentElement;
  if (!(node instanceof Element)) return null;
  // mermaid 블록 내부 편집 중이면 null 반환 (editor-level 이벤트 처리 제외)
  if (node.classList?.contains('mermaid-block')) return null;
  return node;
}

// ── Slash menu ─────────────────────────────────────────────
let slashActive = false;
let slashStart = null;
let menuIndex = 0;
const menuItems = slashMenu.querySelectorAll('.menu-item');

function openSlashMenu() {
  const sel = window.getSelection();
  if (!sel.rangeCount) return;
  const rect = sel.getRangeAt(0).getBoundingClientRect();
  slashMenu.style.top = `${rect.bottom + window.scrollY + 4}px`;
  slashMenu.style.left = `${rect.left + window.scrollX}px`;
  slashMenu.hidden = false;
  slashActive = true;
  menuIndex = 0;
  updateMenuActive();
}

function closeSlashMenu() {
  slashMenu.hidden = true;
  slashActive = false;
  slashStart = null;
}

function updateMenuActive() {
  menuItems.forEach((item, i) => item.classList.toggle('active', i === menuIndex));
}

function applySlashCommand(type) {
  const block = currentBlock();
  if (!block) return closeSlashMenu();

  let newBlock;

  if (type === 'h1' || type === 'h2' || type === 'h3' || type === 'h4') {
    newBlock = document.createElement(type);
    addPlaceholder(newBlock);
  } else if (type === 'ul') {
    const ul = document.createElement('ul');
    ul.appendChild(document.createElement('li'));
    newBlock = ul;
  } else if (type === 'ol') {
    const ol = document.createElement('ol');
    ol.appendChild(document.createElement('li'));
    newBlock = ol;
  } else if (type === 'blockquote') {
    newBlock = document.createElement('blockquote');
    addPlaceholder(newBlock);
  } else if (type === 'code') {
    const pre = document.createElement('pre');
    pre.appendChild(document.createElement('code'));
    newBlock = pre;
  } else if (type === 'mermaid') {
    newBlock = createMermaidBlock();
  } else if (type === 'hr') {
    const hr = document.createElement('hr');
    block.replaceWith(hr);
    const p = newParagraph('', editor, hr);
    placeCursorAt(p, 0);
    closeSlashMenu();
    scheduleSave();
    return;
  }

  block.replaceWith(newBlock);
  const focusTarget = newBlock.tagName === 'UL' || newBlock.tagName === 'OL'
    ? newBlock.querySelector('li')
    : newBlock;
  placeCursorAt(focusTarget, 0);
  closeSlashMenu();
  scheduleSave();
}

slashMenu.addEventListener('click', (e) => {
  const item = e.target.closest('.menu-item');
  if (item) applySlashCommand(item.dataset.type);
});

// ── Markdown shortcut on Space ─────────────────────────────
function handleMarkdownShortcut(block) {
  const text = block.innerText;
  let newBlock = null;

  if (text === '# ') {
    newBlock = heading(1, '');
  } else if (text === '## ') {
    newBlock = heading(2, '');
  } else if (text === '### ') {
    newBlock = heading(3, '');
  } else if (text === '#### ') {
    newBlock = heading(4, '');
  } else if (text === '> ') {
    newBlock = bq('');
    addPlaceholder(newBlock);
  } else if (text === '- ' || text === '* ') {
    const ul = document.createElement('ul');
    ul.appendChild(document.createElement('li'));
    newBlock = ul;
  } else if (/^1\. $/.test(text)) {
    const ol = document.createElement('ol');
    ol.appendChild(document.createElement('li'));
    newBlock = ol;
  } else if (/^---\s*$/.test(text)) {
    const hr = document.createElement('hr');
    block.replaceWith(hr);
    const p = newParagraph('', editor, hr);
    placeCursorAt(p, 0);
    return true;
  }

  if (!newBlock) return false;
  addPlaceholder(newBlock);
  block.replaceWith(newBlock);
  const focusTarget = (newBlock.tagName === 'UL' || newBlock.tagName === 'OL')
    ? newBlock.querySelector('li')
    : newBlock;
  placeCursorAt(focusTarget, 0);
  return true;
}

// ── Inline formatting on input ─────────────────────────────
function handleInlineFormatting(block) {
  const sel = window.getSelection();
  if (!sel.rangeCount) return;
  const range = sel.getRangeAt(0);
  if (range.startContainer.nodeType !== Node.TEXT_NODE) return;

  const textNode = range.startContainer;
  const offset = range.startOffset;
  const text = textNode.textContent;

  const patterns = [
    { re: /\*\*([^*]+)\*\*$/, tag: 'strong' },
    { re: /(?<!\*)\*([^*]+)\*$/, tag: 'em' },
    { re: /`([^`]+)`$/, tag: 'code' },
    { re: /~~([^~]+)~~$/, tag: 's' },
  ];

  const before = text.slice(0, offset);
  for (const { re, tag } of patterns) {
    const m = before.match(re);
    if (!m) continue;

    const fullMatch = m[0];
    const inner = m[1];
    const startIdx = before.length - fullMatch.length;

    const before_text = text.slice(0, startIdx);
    const after_text = text.slice(offset);

    const parent = textNode.parentNode;
    const frag = document.createDocumentFragment();
    if (before_text) frag.appendChild(document.createTextNode(before_text));
    const formatted = document.createElement(tag);
    formatted.textContent = inner;
    frag.appendChild(formatted);
    const afterNode = document.createTextNode(after_text || '​');
    frag.appendChild(afterNode);

    parent.replaceChild(frag, textNode);

    const newRange = document.createRange();
    newRange.setStart(afterNode, 0);
    newRange.collapse(true);
    sel.removeAllRanges();
    sel.addRange(newRange);
    return;
  }
}

// ── Key events ─────────────────────────────────────────────
editor.addEventListener('keydown', (e) => {
  if (slashActive) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      menuIndex = (menuIndex + 1) % menuItems.length;
      updateMenuActive();
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      menuIndex = (menuIndex - 1 + menuItems.length) % menuItems.length;
      updateMenuActive();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      applySlashCommand(menuItems[menuIndex].dataset.type);
      return;
    }
    if (e.key === 'Escape') {
      closeSlashMenu();
      return;
    }
  }

  const block = currentBlock();

  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    if (!block) return;

    const tag = block.tagName.toLowerCase();

    if (tag === 'ul' || tag === 'ol') {
      const sel = window.getSelection();
      const li = sel.anchorNode?.nodeType === Node.TEXT_NODE
        ? sel.anchorNode.parentElement
        : sel.anchorNode;
      const currentLi = li?.closest('li');
      if (currentLi && currentLi.innerText.trim() === '') {
        const p = newParagraph('', editor, block);
        placeCursorAt(p, 0);
      } else {
        const newLi = document.createElement('li');
        currentLi?.after(newLi) ?? block.appendChild(newLi);
        placeCursorAt(newLi, 0);
      }
      scheduleSave();
      return;
    }

    if (tag === 'pre') {
      document.execCommand('insertText', false, '\n');
      return;
    }

    const p = newParagraph('', editor, block);
    placeCursorAt(p, 0);
    scheduleSave();
    return;
  }

  if (e.key === 'Backspace' && block) {
    const sel = window.getSelection();
    const tag = block.tagName.toLowerCase();
    if (
      tag !== 'p' &&
      tag !== 'ul' &&
      tag !== 'ol' &&
      sel.isCollapsed &&
      sel.anchorOffset === 0
    ) {
      e.preventDefault();
      const text = block.innerText;
      const p = newParagraph(renderInline(text));
      block.replaceWith(p);
      placeCursorAt(p, 0);
      scheduleSave();
    }
  }

  if (e.key === ' ' && block) {
    const tag = block.tagName.toLowerCase();
    if (tag === 'p' || tag === 'div') {
      if (handleMarkdownShortcut(block)) {
        e.preventDefault();
        scheduleSave();
      }
    }
  }

  if (e.key === 'Tab') {
    e.preventDefault();
    document.execCommand('insertText', false, '  ');
  }
});

// ── Input / selection events ───────────────────────────────
editor.addEventListener('input', (e) => {
  const block = currentBlock();

  if (block) {
    const text = block.innerText;
    if (text === '/') {
      openSlashMenu();
    } else if (slashActive && !text.includes('/')) {
      closeSlashMenu();
    }
  }

  if (block && !slashActive) {
    const tag = block.tagName.toLowerCase();
    if (tag !== 'pre' && tag !== 'code') {
      handleInlineFormatting(block);
    }
  }

  if (!editor.firstChild) newParagraph('', editor);

  updateActiveBlock();
  scheduleSave();
});

editor.addEventListener('click', updateActiveBlock);
editor.addEventListener('keyup', updateActiveBlock);

// Close slash menu on click outside
document.addEventListener('click', (e) => {
  if (!slashMenu.contains(e.target)) closeSlashMenu();
});

// ── Paste: strip HTML, keep plain text ────────────────────
editor.addEventListener('paste', (e) => {
  e.preventDefault();
  const text = e.clipboardData.getData('text/plain');
  document.execCommand('insertText', false, text);
});
