import { createHash } from 'node:crypto';
import zlib from 'node:zlib';

// A small, dependency-free PDF text extractor and section retriever.
//
// It extracts text locally for providers that do not accept native PDFs, and
// builds page-indexed chunks for cached retrieval on large documents and
// follow-up turns so multi-MB PDFs do not need re-parsing or re-uploading.

const STREAM_LIMIT = 400;
const INFLATED_LIMIT = 24 * 1024 * 1024;
const SKIP_DICT = /\/(?:Image|ObjStm|XRef|Metadata|EmbeddedFile)\b/;
const SKIP_FILTER = /DCTDecode|JPXDecode|CCITTFaxDecode|JBIG2Decode|ASCII85Decode|LZWDecode/;
const STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'are', 'was', 'were',
  'from', 'into', 'have', 'has', 'not', 'you', 'your', 'our', 'can',
  'will', 'use', 'one', 'all', 'any', 'but', 'what', 'when', 'how',
  'why', 'which', 'their', 'they', 'then', 'than', 'also', 'each',
]);
export const DOC_INDEX_VERSION = 1;

function inflate(bytes) {
  for (const read of [
    () =>
      zlib.inflateSync(bytes, {
        finishFlush: zlib.constants.Z_SYNC_FLUSH,
        maxOutputLength: INFLATED_LIMIT + 1,
      }),
    () =>
      zlib.inflateRawSync(bytes, {
        finishFlush: zlib.constants.Z_SYNC_FLUSH,
        maxOutputLength: INFLATED_LIMIT + 1,
      }),
  ]) {
    try {
      return read();
    } catch {}
  }
  return null;
}

function streamObjects(buffer) {
  const found = [];
  const open = Buffer.from('stream');
  const close = Buffer.from('endstream');
  const object = Buffer.from('obj');
  let index = 0;
  while (found.length < STREAM_LIMIT) {
    const at = buffer.indexOf(open, index);
    if (at < 0) break;
    let from = at + open.length;
    if (buffer[from] === 0x0d) from += 1;
    if (buffer[from] === 0x0a) from += 1;
    const stop = buffer.indexOf(close, from);
    if (stop < 0) break;
    const objectStart = buffer.lastIndexOf(object, at);
    const numWindowStart = Math.max(
      0,
      (objectStart < 0 ? at - 2000 : objectStart) - 24,
    );
    const numWindowEnd =
      objectStart >= 0 ? objectStart + object.length : at;
    const numMatch = /(?:^|[\r\n\s])(\d+)\s+\d+\s+obj$/.exec(
      buffer.subarray(numWindowStart, numWindowEnd).toString('latin1'),
    );
    const objNum = numMatch ? Number.parseInt(numMatch[1], 10) : null;
    const dict = buffer
      .subarray(objectStart < 0 ? Math.max(0, at - 2000) : objectStart, at)
      .toString('latin1');
    found.push({ objNum, data: buffer.subarray(from, stop), dict });
    index = stop + close.length;
  }
  return found;
}

function decodedStream({ data, dict }) {
  if (SKIP_DICT.test(dict) || SKIP_FILTER.test(dict)) return null;
  if (/FlateDecode/.test(dict)) {
    const value = inflate(data);
    return value && value.length <= INFLATED_LIMIT ? value : null;
  }
  if (/\/Filter\b/.test(dict)) return null;
  return data;
}

function hexString(value) {
  const clean = value.replace(/[^0-9a-fA-F]/g, '');
  let out = '';
  for (let i = 0; i + 1 < clean.length; i += 2) {
    const code = Number.parseInt(clean.slice(i, i + 2), 16);
    if (code === 9 || code === 10 || code >= 32) out += String.fromCharCode(code);
  }
  return out;
}

function literalString(source, start) {
  let out = '';
  let depth = 1;
  let i = start + 1;
  while (i < source.length && depth > 0) {
    const ch = source[i];
    if (ch === '\\') {
      const next = source[i + 1];
      i += 2;
      if (next === 'n') out += '\n';
      else if (next === 'r') out += '\n';
      else if (next === 't') out += '\t';
      else if (next === 'b' || next === 'f') out += ' ';
      else if (next >= '0' && next <= '7') {
        let digits = next;
        while (digits.length < 3 && source[i] >= '0' && source[i] <= '7') {
          digits += source[i];
          i += 1;
        }
        out += String.fromCharCode(Number.parseInt(digits, 8));
      } else if (next === '\n') {
        // A backslash at the end of a line continues the same string.
      } else if (next === '\r') {
        if (source[i] === '\n') i += 1;
      } else if (next !== undefined) out += next;
      continue;
    }
    if (ch === '(') {
      depth += 1;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === ')') {
      depth -= 1;
      i += 1;
      if (depth === 0) break;
      out += ch;
      continue;
    }
    out += ch;
    i += 1;
  }
  return { text: out, next: i };
}

export function streamText(source) {
  let out = '';
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === '(') {
      const value = literalString(source, i);
      out += value.text;
      i = value.next;
      continue;
    }
    if (ch === '<' && next !== '<') {
      const end = source.indexOf('>', i);
      if (end < 0) {
        i += 1;
        continue;
      }
      out += hexString(source.slice(i + 1, end));
      i = end + 1;
      continue;
    }
    if (ch === 'T' && (next === 'd' || next === 'D' || next === '*')) {
      out += '\n';
      i += 2;
      continue;
    }
    if (ch === 'E' && next === 'T') {
      out += '\n';
      i += 2;
      continue;
    }
    if (ch === "'" || ch === '"') {
      out += '\n';
      i += 1;
      continue;
    }
    i += 1;
  }
  return out;
}

function cleanExtractedText(raw) {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function pageContentGroups(bytes, entries) {
  const byObj = new Map();
  for (const entry of entries) {
    if (entry.objNum != null && !byObj.has(entry.objNum)) byObj.set(entry.objNum, entry);
  }
  const src = bytes.toString('latin1');
  const pagesTree = new Map();
  const pageContents = new Map();
  const pageOrder = [];
  const objRe = /(\d+)\s+\d+\s+obj\b([\s\S]{0,6000}?)(?:endobj|stream)/g;
  let m;
  while ((m = objRe.exec(src))) {
    const objNum = Number.parseInt(m[1], 10);
    const dict = m[2];
    if (/\/Type\s*\/Pages\b/.test(dict)) {
      const kids = /\/Kids\s*\[([^\]]+)\]/.exec(dict);
      if (kids) {
        const refs = [...kids[1].matchAll(/(\d+)\s+\d+\s+R/g)].map((r) =>
          Number.parseInt(r[1], 10),
        );
        pagesTree.set(objNum, refs);
      }
    } else if (/\/Type\s*\/Page(?![a-zA-Z])/.test(dict)) {
      const arrMatch = /\/Contents\s*\[([^\]]+)\]/.exec(dict);
      const singleMatch = arrMatch ? null : /\/Contents\s+(\d+)\s+\d+\s+R/.exec(dict);
      const refs = arrMatch
        ? [...arrMatch[1].matchAll(/(\d+)\s+\d+\s+R/g)].map((r) =>
            Number.parseInt(r[1], 10),
          )
        : singleMatch
          ? [Number.parseInt(singleMatch[1], 10)]
          : [];
      if (refs.length) {
        pageContents.set(objNum, refs);
        pageOrder.push(objNum);
      }
    }
  }
  if (!pageOrder.length) return null;
  let orderedPages = [];
  if (pagesTree.size) {
    const childIds = new Set([...pagesTree.values()].flat());
    const roots = [...pagesTree.keys()].filter((id) => !childIds.has(id));
    const visited = new Set();
    const walk = (id) => {
      if (visited.has(id) || visited.size > 4000) return;
      visited.add(id);
      if (pageContents.has(id)) orderedPages.push(id);
      else for (const child of pagesTree.get(id) || []) walk(child);
    };
    for (const r of roots.length ? roots : pagesTree.keys()) walk(r);
  }
  if (!orderedPages.length) orderedPages = pageOrder;
  const groups = orderedPages
    .map((id) =>
      (pageContents.get(id) || [])
        .map((ref) => byObj.get(ref))
        .filter(Boolean),
    )
    .filter((group) => group.length > 0);
  return groups.length ? groups : null;
}

export function pdfPages(bytes, maxTotalChars = 400000) {
  const entries = streamObjects(bytes);
  const groups = pageContentGroups(bytes, entries);
  const pages = [];
  let total = 0;
  const decodeGroup = (group) => {
    let raw = '';
    for (const entry of group) {
      const decoded = decodedStream(entry);
      if (!decoded) continue;
      raw += streamText(decoded.toString('latin1')) + '\n';
      if (raw.length > maxTotalChars * 4) break;
    }
    return cleanExtractedText(raw);
  };
  if (groups) {
    for (const group of groups) {
      const text = decodeGroup(group);
      if (!text) continue;
      const room = maxTotalChars - total;
      if (room <= 0) break;
      const sliced = text.slice(0, room);
      pages.push({ page: pages.length + 1, text: sliced });
      total += sliced.length;
    }
  }
  if (!pages.length) {
    for (const entry of entries) {
      const text = decodeGroup([entry]);
      if (!text) continue;
      const room = maxTotalChars - total;
      if (room <= 0) break;
      const sliced = text.slice(0, room);
      pages.push({ page: pages.length + 1, text: sliced });
      total += sliced.length;
    }
  }
  return pages;
}

export function pdfText(bytes, maxChars = 30000) {
  let raw = '';
  for (const entry of streamObjects(bytes)) {
    const decoded = decodedStream(entry);
    if (!decoded) continue;
    raw += streamText(decoded.toString('latin1')) + '\n';
    if (raw.length > maxChars * 12) break;
  }
  return cleanExtractedText(raw).slice(0, maxChars);
}

function detectHeading(paragraph) {
  const firstLine = String(paragraph || '').split('\n')[0]?.trim() || '';
  if (/^#{1,6}\s+\S/.test(firstLine))
    return firstLine.replace(/^#{1,6}\s+/, '').slice(0, 100);
  if (/^(?:chapter|section|part|module|\d+(?:\.\d+)*)[.:\s]+[A-Za-z].{2,80}$/i.test(firstLine))
    return firstLine.slice(0, 100);
  return null;
}

function splitSectionsIntoChunks(pages, targetSize = 1100, maxChunks = 500) {
  const chunks = [];
  let heading = null;
  for (const { page, text } of pages) {
    const paragraphs = String(text || '')
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
    let current = '';
    let chunkHeading = heading;
    const flush = () => {
      const clean = current.trim();
      if (!clean || chunks.length >= maxChunks) return;
      chunks.push({
        index: chunks.length,
        ...(page != null ? { page } : {}),
        ...(chunkHeading ? { heading: chunkHeading } : {}),
        text: clean,
      });
      current = '';
      chunkHeading = heading;
    };
    for (const para of paragraphs) {
      const foundHeading = detectHeading(para);
      if (foundHeading) {
        if (current.length > 250) flush();
        heading = foundHeading;
        chunkHeading = foundHeading;
      }
      if (para.length > targetSize + 250) {
        if (current) flush();
        for (let start = 0; start < para.length && chunks.length < maxChunks; start += targetSize - 120) {
          const piece = para.slice(start, start + targetSize + 100).trim();
          if (piece) {
            chunks.push({
              index: chunks.length,
              ...(page != null ? { page } : {}),
              ...(chunkHeading ? { heading: chunkHeading } : {}),
              text: piece,
            });
          }
          if (start + targetSize + 100 >= para.length) break;
        }
        continue;
      }
      if (current && current.length + para.length + 2 > targetSize + 250) {
        flush();
      }
      current = current ? `${current}\n\n${para}` : para;
    }
    flush();
    if (chunks.length >= maxChunks) break;
  }
  return chunks;
}

export function buildDocumentIndex(bytes, mime, sha256) {
  const hash =
    sha256 || createHash('sha256').update(bytes).digest('hex');
  const pages =
    mime === 'application/pdf'
      ? pdfPages(bytes, 400000)
      : [{ page: null, text: bytes.toString('utf8').slice(0, 400000) }];
  const totalChars = pages.reduce((sum, p) => sum + p.text.length, 0);
  const chunks = splitSectionsIntoChunks(pages);
  return {
    version: DOC_INDEX_VERSION,
    sha256: hash,
    mime,
    totalChars,
    pageCount: mime === 'application/pdf' ? pages.length : null,
    chunks,
  };
}

function tokenizeTerms(text) {
  const matches = String(text || '')
    .toLowerCase()
    .match(/[a-z0-9_]{2,}/g);
  return matches ? matches.filter((t) => !STOPWORDS.has(t)) : [];
}

function selectChunks(index, query, maxChars = 14000) {
  const chunks = Array.isArray(index?.chunks) ? index.chunks : [];
  if (!chunks.length || !maxChars) return [];
  const queryText = String(query || '');
  const pageHints = new Set();
  for (const m of queryText.matchAll(/\b(?:pages?|pp?\.?|pg\.?)\s*(\d{1,4})\b/gi)) {
    pageHints.add(Number.parseInt(m[1], 10));
  }
  const qTerms = [...new Set(tokenizeTerms(queryText))];
  const N = chunks.length;
  const docTokens = chunks.map((c) => tokenizeTerms(c.text));
  const avgdl =
    docTokens.reduce((s, t) => s + t.length, 0) / Math.max(1, N);
  const df = new Map();
  for (const term of qTerms) {
    let count = 0;
    for (const tokens of docTokens) if (tokens.includes(term)) count++;
    df.set(term, count);
  }
  const k1 = 1.5;
  const b = 0.75;
  const scored = chunks.map((chunk, i) => {
    const tokens = docTokens[i];
    const dl = tokens.length || 1;
    const freq = new Map();
    for (const t of tokens) freq.set(t, (freq.get(t) || 0) + 1);
    let score = 0;
    for (const term of qTerms) {
      const tf = freq.get(term) || 0;
      if (tf > 0) {
        const docFreq = df.get(term) || 0;
        const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
        score +=
          idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * dl) / avgdl)));
      }
      if (chunk.heading && chunk.heading.toLowerCase().includes(term)) {
        score += 1.5;
      }
    }
    if (chunk.page != null && pageHints.has(chunk.page)) {
      score += 25;
    }
    return { chunk, score };
  });

  const hasSignal = scored.some((s) => s.score > 0);
  const candidates = hasSignal
    ? scored.sort((a, b) => b.score - a.score || a.chunk.index - b.chunk.index)
    : (() => {
        const step = Math.max(1, Math.floor(chunks.length / 8));
        return chunks
          .map((chunk, idx) => ({
            chunk,
            score: idx === 0 || idx % step === 0 ? 1 : 0,
          }))
          .sort((a, b) => b.score - a.score || a.chunk.index - b.chunk.index);
      })();

  const selected = [];
  let used = 0;
  for (const { chunk } of candidates) {
    const prefix = [
      chunk.page != null ? `[p. ${chunk.page}]` : '',
      chunk.heading ? `[Section: ${chunk.heading}]` : '',
    ]
      .filter(Boolean)
      .join(' ');
    const block = prefix ? `${prefix}\n${chunk.text}` : chunk.text;
    if (selected.length && used + block.length + 2 > maxChars) break;
    selected.push({ index: chunk.index, chunk, block: block.slice(0, maxChars) });
    used += block.length + 2;
    if (used >= maxChars) break;
  }
  selected.sort((a, b) => a.index - b.index);
  return selected;
}

export function retrieveChunks(index, query, maxChars = 14000) {
  return selectChunks(index, query, maxChars)
    .map((s) => s.block)
    .join('\n\n');
}

export function retrieveChunkRecords(index, query, maxChars = 14000) {
  return selectChunks(index, query, maxChars).map(({ chunk, block }) => ({
    index: chunk.index,
    page: chunk.page ?? null,
    heading: chunk.heading || null,
    text: chunk.text,
    block,
  }));
}
