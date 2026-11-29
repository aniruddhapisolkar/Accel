import zlib from 'node:zlib';

// A small, dependency-free PDF text extractor.
//
// It is used only when the selected provider cannot receive a PDF directly —
// an OpenAI-compatible local server or OpenCode, for example — so that a
// selected document still reaches the model as reference text instead of the
// whole request being rejected by the provider.
//
// It reads content streams (uncompressed or FlateDecode) and the ordinary text
// operators. Scanned PDFs contain no text operators at all; callers detect an
// empty result and tell the learner rather than sending nothing.

const STREAM_LIMIT = 400;
const INFLATED_LIMIT = 24 * 1024 * 1024;
const SKIP_DICT = /\/(?:Image|ObjStm|XRef|Metadata|EmbeddedFile)\b/;
const SKIP_FILTER = /DCTDecode|JPXDecode|CCITTFaxDecode|JBIG2Decode|ASCII85Decode|LZWDecode/;

function inflate(bytes) {
  for (const read of [
    () => zlib.inflateSync(bytes, { finishFlush: zlib.constants.Z_SYNC_FLUSH }),
    () => zlib.inflateRawSync(bytes, { finishFlush: zlib.constants.Z_SYNC_FLUSH }),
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
    const dict = buffer
      .subarray(objectStart < 0 ? Math.max(0, at - 2000) : objectStart, at)
      .toString('latin1');
    found.push({ data: buffer.subarray(from, stop), dict });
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

export function pdfText(bytes, maxChars = 30000) {
  let raw = '';
  for (const entry of streamObjects(bytes)) {
    const decoded = decodedStream(entry);
    if (!decoded) continue;
    raw += streamText(decoded.toString('latin1')) + '\n';
    if (raw.length > maxChars * 12) break;
  }
  const cleaned = raw
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return cleaned.slice(0, maxChars);
}
