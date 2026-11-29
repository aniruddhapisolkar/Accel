import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { pdfText, streamText } from '../server/pdf.mjs';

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

test('keeps line breaks between text-showing operators', () => {
  const text = streamText(
    Buffer.from('BT (First line) Tj 0 -14 Td (Second line) Tj ET').toString('latin1'),
  );
  assert.match(text, /First line\n+Second line/);
});
