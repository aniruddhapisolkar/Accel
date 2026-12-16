import { render as diagram } from '/vendor/pele.js';
import { marked } from '/vendor/marked.js';
import DOMPurify from '/vendor/purify.js';
import katex from '/vendor/katex.js';
import { safeSourceURL } from './state.js';

const RENDER_CACHE_MAX = 400;
const renderCache = new Map();

export function markdown(raw, sources = [], { inline = false } = {}) {
  const srcList = Array.isArray(sources) ? sources : [];
  const key =
    srcList.length === 0
      ? `${inline ? 'i:' : 'b:'}${String(raw)}`
      : `${inline ? 'i:' : 'b:'}${String(raw)}\0${srcList.map((s) => s?.url || '').join('\0')}`;
  const cached = renderCache.get(key);
  if (cached !== undefined) {
    renderCache.delete(key);
    renderCache.set(key, cached);
    return cached;
  }

  const expressions = [];
  const safeRaw = String(raw).replace(
    /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\((.+?)\\\)|(?<!\\)\$([^$\n]+?)\$/g,
    (match, block, bracket, paren, inlineMath) => {
      const expression = block ?? bracket ?? paren ?? inlineMath;
      const token = `ACCELMATHTOKEN${expressions.length}END`;
      expressions.push({
        expression,
        display: !inline && Boolean(block ?? bracket),
        original: match,
      });
      return token;
    },
  );
  const parsed = inline
    ? marked.parseInline(safeRaw, { gfm: true })
    : marked.parse(safeRaw, { gfm: true, breaks: false });
  const html = DOMPurify.sanitize(parsed, {
    USE_PROFILES: { html: true },
    ALLOW_DATA_ATTR: false,
    FORBID_TAGS: [
      'form',
      'input',
      'button',
      'textarea',
      'select',
      'style',
      'iframe',
      'object',
      'embed',
      'video',
      'audio',
      'img',
    ],
    FORBID_ATTR: ['style', 'id', 'name', 'srcset'],
  });
  const template = document.createElement('template');
  template.innerHTML = html;
  const walker = document.createTreeWalker(
    template.content,
    NodeFilter.SHOW_TEXT,
  );
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const matches = [...node.textContent.matchAll(/ACCELMATHTOKEN(\d+)END/g)];
    if (!matches.length) continue;
    const fragment = document.createDocumentFragment();
    let offset = 0;
    for (const match of matches) {
      const item = expressions[Number(match[1])];
      if (!item) continue;
      fragment.append(node.textContent.slice(offset, match.index));
      if (node.parentElement?.closest('pre,code')) fragment.append(item.original);
      else {
        const math = document.createElement('span');
        try {
          katex.render(item.expression, math, {
            displayMode: item.display,
            throwOnError: false,
            trust: false,
            strict: 'ignore',
          });
          fragment.append(math);
        } catch {
          fragment.append(item.original);
        }
      }
      offset = match.index + match[0].length;
    }
    fragment.append(node.textContent.slice(offset));
    node.replaceWith(fragment);
  }
  template.content.querySelectorAll('a').forEach((link) => {
    const url = safeSourceURL(link.getAttribute('href'));
    if (url) {
      link.setAttribute('href', url);
      link.setAttribute('target', '_blank');
      link.setAttribute('rel', 'noopener noreferrer');
    } else {
      link.replaceWith(document.createTextNode(link.textContent || ''));
    }
  });
  if (srcList.length) {
    const citations = document.createTreeWalker(
      template.content,
      NodeFilter.SHOW_TEXT,
    );
    const textNodes = [];
    while (citations.nextNode()) textNodes.push(citations.currentNode);
    for (const node of textNodes) {
      if (node.parentElement?.closest('a,pre,code,.katex')) continue;
      const matches = [...node.textContent.matchAll(/\[([1-5])\]/g)];
      if (!matches.length) continue;
      const fragment = document.createDocumentFragment();
      let offset = 0;
      for (const match of matches) {
        fragment.append(node.textContent.slice(offset, match.index));
        const url = safeSourceURL(srcList[Number(match[1]) - 1]?.url);
        if (url) {
          const link = document.createElement('a');
          link.className = 'web-citation';
          link.href = url;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.textContent = match[0];
          fragment.append(link);
        } else fragment.append(match[0]);
        offset = match.index + match[0].length;
      }
      fragment.append(node.textContent.slice(offset));
      node.replaceWith(fragment);
    }
  }
  for (const code of template.content.querySelectorAll('pre > code.language-mermaid')) {
    const block = document.createElement('div');
    try {
      if (code.textContent.length > 12000) throw new Error('Diagram too large');
      const { svg } = diagram(code.textContent, {
        fontFamily: 'sans-serif', fontSize: 16, images: false, links: false,
      });
      if (!svg) throw new Error('Invalid diagram');
      block.className = 'diagram-block';
      block.innerHTML = DOMPurify.sanitize(svg, {
        USE_PROFILES: { svg: true },
        FORBID_TAGS: ['style', 'foreignObject', 'image', 'a', 'use'],
        FORBID_ATTR: ['href', 'xlink:href'],
      });
      if (!block.querySelector('svg')) throw new Error('Invalid SVG');
      code.parentElement.replaceWith(block);
    } catch {
      block.className = 'diagram-error';
      block.textContent = 'Could not render this diagram. Showing source.';
      code.parentElement.before(block);
    }
  }
  for (const code of template.content.querySelectorAll('pre > code.language-demo, pre > code.language-svg')) {
    const source = code.textContent;
    if (source.length > 60000) continue;
    const block = document.createElement('div');
    if (code.classList.contains('language-demo')) {
      const frame = document.createElement('iframe');
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.setAttribute('referrerpolicy', 'no-referrer');
      frame.setAttribute('loading', 'lazy');
      frame.title = 'Interactive demonstration';
      frame.src = '/demo.html#' + encodeURIComponent(source.toWellFormed());
      block.className = 'demo-block';
      block.append(frame.title, frame);
    } else {
      const clean = DOMPurify.sanitize(source, {
        USE_PROFILES: { svg: true },
        FORBID_TAGS: ['script', 'style', 'foreignObject', 'a', 'image', 'use', 'animate', 'set'],
        FORBID_ATTR: ['style', 'href', 'xlink:href', 'id', 'name'],
        RETURN_DOM_FRAGMENT: true,
      });
      const svg = clean.querySelector('svg');
      if (!svg) continue;
      for (const element of [svg, ...svg.querySelectorAll('*')]) {
        for (const attr of [...element.attributes]) {
          if (/url|\\/i.test(attr.value)) element.removeAttribute(attr.name);
        }
      }
      block.className = 'svg-visual';
      block.append(svg);
    }
    code.parentElement.replaceWith(block);
  }
  const result = template.innerHTML;
  if (renderCache.size >= RENDER_CACHE_MAX) {
    renderCache.delete(renderCache.keys().next().value);
  }
  renderCache.set(key, result);
  return result;
}
