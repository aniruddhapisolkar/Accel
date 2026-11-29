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

use std::io::Read;

use flate2::read::ZlibDecoder;

const STREAM_LIMIT: usize = 400;
const INFLATED_LIMIT: usize = 24 * 1024 * 1024;

fn find_from(haystack: &[u8], needle: &[u8], from: usize) -> Option<usize> {
    if needle.is_empty() || from >= haystack.len() {
        return None;
    }
    haystack[from..]
        .windows(needle.len())
        .position(|window| window == needle)
        .map(|offset| offset + from)
}

fn find_last_before(haystack: &[u8], needle: &[u8], before: usize) -> Option<usize> {
    let end = before.min(haystack.len());
    if needle.is_empty() || end < needle.len() {
        return None;
    }
    haystack[..end]
        .windows(needle.len())
        .rposition(|window| window == needle)
}

fn inflate(bytes: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    let mut decoder = ZlibDecoder::new(bytes);
    match decoder.read_to_end(&mut out) {
        Ok(_) if !out.is_empty() => Some(out),
        _ => None,
    }
}

struct StreamObject<'a> {
    data: &'a [u8],
    dict: String,
}

fn stream_objects(buffer: &[u8]) -> Vec<StreamObject<'_>> {
    let mut found = Vec::new();
    let mut index = 0usize;
    while found.len() < STREAM_LIMIT {
        let Some(at) = find_from(buffer, b"stream", index) else {
            break;
        };
        let mut from = at + b"stream".len();
        if buffer.get(from) == Some(&0x0d) {
            from += 1;
        }
        if buffer.get(from) == Some(&0x0a) {
            from += 1;
        }
        let Some(stop) = find_from(buffer, b"endstream", from) else {
            break;
        };
        let dict_start = find_last_before(buffer, b"obj", at).unwrap_or(at.saturating_sub(2000));
        let dict = String::from_utf8_lossy(&buffer[dict_start..at]).into_owned();
        found.push(StreamObject {
            data: &buffer[from..stop],
            dict,
        });
        index = stop + b"endstream".len();
    }
    found
}

fn decoded_stream(object: &StreamObject<'_>) -> Option<Vec<u8>> {
    let skip_dict = ["/Image", "/ObjStm", "/XRef", "/Metadata", "/EmbeddedFile"]
        .iter()
        .any(|marker| object.dict.contains(marker));
    let skip_filter = [
        "DCTDecode",
        "JPXDecode",
        "CCITTFaxDecode",
        "JBIG2Decode",
        "ASCII85Decode",
        "LZWDecode",
    ]
    .iter()
    .any(|filter| object.dict.contains(filter));
    if skip_dict || skip_filter {
        return None;
    }
    if object.dict.contains("FlateDecode") {
        let inflated = inflate(object.data)?;
        if inflated.len() > INFLATED_LIMIT {
            return None;
        }
        return Some(inflated);
    }
    if object.dict.contains("/Filter") {
        return None;
    }
    Some(object.data.to_vec())
}

fn hex_string(value: &str) -> String {
    let digits: Vec<u8> = value
        .bytes()
        .filter(|b| b.is_ascii_hexdigit())
        .collect();
    let mut out = String::new();
    let mut i = 0;
    while i + 1 < digits.len() {
        let pair = String::from_utf8_lossy(&digits[i..i + 2]).to_string();
        if let Ok(code) = u8::from_str_radix(&pair, 16) {
            if code == 9 || code == 10 || code >= 32 {
                out.push(code as char);
            }
        }
        i += 2;
    }
    out
}

fn literal_string(source: &[u8], start: usize) -> (String, usize) {
    let mut out = String::new();
    let mut depth = 1usize;
    let mut i = start + 1;
    while i < source.len() && depth > 0 {
        let ch = source[i];
        if ch == b'\\' {
            let next = source.get(i + 1).copied();
            i += 2;
            match next {
                Some(b'n') | Some(b'r') => out.push('\n'),
                Some(b't') => out.push('\t'),
                Some(b'b') | Some(b'f') => out.push(' '),
                Some(digit @ b'0'..=b'7') => {
                    let mut digits = vec![digit];
                    while digits.len() < 3 {
                        match source.get(i) {
                            Some(value @ b'0'..=b'7') => {
                                digits.push(*value);
                                i += 1;
                            }
                            _ => break,
                        }
                    }
                    let text = String::from_utf8_lossy(&digits).to_string();
                    if let Ok(code) = u8::from_str_radix(&text, 8) {
                        out.push(code as char);
                    }
                }
                Some(b'\n') => {}
                Some(b'\r') => {
                    if source.get(i) == Some(&b'\n') {
                        i += 1;
                    }
                }
                Some(other) => out.push(other as char),
                None => break,
            }
            continue;
        }
        if ch == b'(' {
            depth += 1;
            out.push('(');
            i += 1;
            continue;
        }
        if ch == b')' {
            depth -= 1;
            i += 1;
            if depth == 0 {
                break;
            }
            out.push(')');
            continue;
        }
        out.push(ch as char);
        i += 1;
    }
    (out, i)
}

pub fn stream_text(source: &[u8]) -> String {
    let mut out = String::new();
    let mut i = 0usize;
    while i < source.len() {
        let ch = source[i];
        let next = source.get(i + 1).copied();
        if ch == b'(' {
            let (text, after) = literal_string(source, i);
            out.push_str(&text);
            i = after;
            continue;
        }
        if ch == b'<' && next != Some(b'<') {
            let Some(end) = find_from(source, b">", i) else {
                i += 1;
                continue;
            };
            let value = String::from_utf8_lossy(&source[i + 1..end]).to_string();
            out.push_str(&hex_string(&value));
            i = end + 1;
            continue;
        }
        if ch == b'T' && matches!(next, Some(b'd' | b'D' | b'*')) {
            out.push('\n');
            i += 2;
            continue;
        }
        if ch == b'E' && next == Some(b'T') {
            out.push('\n');
            i += 2;
            continue;
        }
        if ch == b'\'' || ch == b'"' {
            out.push('\n');
            i += 1;
            continue;
        }
        i += 1;
    }
    out
}

pub fn pdf_text(bytes: &[u8], max_chars: usize) -> String {
    let mut raw = String::new();
    for object in stream_objects(bytes) {
        let Some(decoded) = decoded_stream(&object) else {
            continue;
        };
        raw.push_str(&stream_text(&decoded));
        raw.push('\n');
        if raw.chars().count() > max_chars * 12 {
            break;
        }
    }

    let mut cleaned = String::with_capacity(raw.len());
    let mut last_space = false;
    let mut last_newline = false;
    let mut newlines = 0usize;
    for ch in raw.chars() {
        if ch == '\r' {
            continue;
        }
        if ch == '\n' {
            newlines += 1;
            last_space = false;
            if newlines > 2 {
                continue;
            }
            cleaned.push('\n');
            last_newline = true;
            continue;
        }
        newlines = 0;
        if ch.is_control() {
            continue;
        }
        if ch == ' ' || ch == '\t' {
            if last_space || last_newline {
                continue;
            }
            last_space = true;
            cleaned.push(' ');
            continue;
        }
        last_space = false;
        last_newline = false;
        cleaned.push(ch);
    }

    cleaned.trim().chars().take(max_chars).collect()
}


#[cfg(test)]
mod tests {
    use super::*;
    use flate2::write::ZlibEncoder;
    use flate2::Compression;
    use std::io::Write;

    fn document(stream: &[u8], filter: &str) -> Vec<u8> {
        let mut pdf = Vec::new();
        pdf.extend_from_slice(b"%PDF-1.4\n1 0 obj\n<<");
        pdf.extend_from_slice(filter.as_bytes());
        pdf.extend_from_slice(format!(" /Length {} >>\nstream\n", stream.len()).as_bytes());
        pdf.extend_from_slice(stream);
        pdf.extend_from_slice(b"\nendstream\nendobj\n%%EOF\n");
        pdf
    }

    #[test]
    fn reads_plain_content_streams() {
        let pdf = document(
            b"BT /F1 12 Tf 72 720 Td (Vector spaces are closed) Tj ET",
            "",
        );
        assert_eq!(pdf_text(&pdf, 10_000), "Vector spaces are closed");
    }

    #[test]
    fn inflates_flate_encoded_streams() {
        let mut encoder = ZlibEncoder::new(Vec::new(), Compression::default());
        encoder
            .write_all(b"BT (Span is every linear combination) Tj ET")
            .unwrap();
        let compressed = encoder.finish().unwrap();
        let pdf = document(&compressed, "/Filter /FlateDecode");
        assert_eq!(
            pdf_text(&pdf, 10_000),
            "Span is every linear combination"
        );
    }

    #[test]
    fn ignores_images_and_returns_nothing_for_scanned_pages() {
        let pdf = document(b"\x00\x01\x02 binary image data", "/Subtype /Image /Filter /DCTDecode");
        assert_eq!(pdf_text(&pdf, 10_000), "");
    }
}
