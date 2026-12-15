import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import {
  buildDocumentIndex,
  pdfPages,
  pdfText,
  retrieveChunks,
  streamText,
} from '../server/pdf.mjs';

function document(stream, filter = '') {
  const parts = [
    Buffer.from('%PDF-1.4\n1 0 obj\n<<'),
    Buffer.from(`${filter} /Length ${stream.length} >>\nstream\n`),
    stream,
    Buffer.from('\nendstream\nendobj\n%%EOF\n'),
  ];
  return Buffer.concat(parts);
}

test('reads plain and compressed PDF content streams', () => {
  assert.equal(
    pdfText(document(Buffer.from('BT /F1 12 Tf (Vector spaces) Tj ET'))),
    'Vector spaces',
  );
  const compressed = zlib.deflateSync(
    Buffer.from('BT (Span is every linear combination) Tj ET'),
  );
  assert.equal(
    pdfText(document(compressed, '/Filter /FlateDecode')),
    'Span is every linear combination',
  );
  // A scanned page holds an image, not text operators.
  assert.equal(
    pdfText(document(Buffer.from('%\x00\x01 binary'), '/Subtype /Image /Filter /DCTDecode')),
    '',
  );
});

test('rejects a flate stream that inflates past the size limit', () => {
  const compressed = zlib.deflateSync(Buffer.alloc(25 * 1024 * 1024, 65));
  assert.equal(
    pdfText(document(compressed, '/Filter /FlateDecode')),
    '',
  );
});

test('keeps line breaks between text-showing operators', () => {
  const text = streamText(
    Buffer.from('BT (First line) Tj 0 -14 Td (Second line) Tj ET').toString('latin1'),
  );
  assert.match(text, /First line\n+Second line/);
});

test('extracts page-indexed PDF sections and retrieves relevant chunks via BM25', () => {
  const multiPagePdf = Buffer.from(
    [
      '%PDF-1.4',
      '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
      '2 0 obj << /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >> endobj',
      '3 0 obj << /Type /Page /Parent 2 0 R /Contents 4 0 R >> endobj',
      '4 0 obj << /Length 44 >> stream',
      'BT (Eigenvalues and characteristic roots) Tj ET',
      'endstream endobj',
      '5 0 obj << /Type /Page /Parent 2 0 R /Contents 6 0 R >> endobj',
      '6 0 obj << /Length 48 >> stream',
      'BT (Singular value decomposition and pseudoinverse) Tj ET',
      'endstream endobj',
      '%%EOF',
    ].join('\n'),
  );
  const pages = pdfPages(multiPagePdf);
  assert.equal(pages.length, 2);
  assert.equal(pages[0].page, 1);
  assert.match(pages[0].text, /Eigenvalues/);
  assert.equal(pages[1].page, 2);
  assert.match(pages[1].text, /Singular value/);

  const longPages = [];
  for (let i = 1; i <= 24; i++) {
    const topic =
      i === 17
        ? 'Spectral theorem proves symmetric matrices diagonalize orthogonally with real eigenvalues.'
        : `General linear algebra filler notes for section ${i}. `;
    longPages.push(`${i * 10} 0 obj << /Type /Page /Contents ${i * 10 + 1} 0 R >> endobj`);
    longPages.push(`${i * 10 + 1} 0 obj << /Length 40 >> stream\nBT (${topic.repeat(8)}) Tj ET\nendstream endobj`);
  }
  const bigPdf = Buffer.from(`%PDF-1.4\n${longPages.join('\n')}\n%%EOF`);
  const index = buildDocumentIndex(bigPdf, 'application/pdf');
  assert.ok(index.pageCount >= 24);
  const byTopic = retrieveChunks(index, 'spectral theorem orthogonal', 2200);
  assert.match(byTopic, /\[p\. 17\]/);
  assert.match(byTopic, /Spectral theorem/);

  const byPageHint = retrieveChunks(index, 'explain page 17 proof', 2200);
  assert.match(byPageHint, /\[p\. 17\]/);
});
