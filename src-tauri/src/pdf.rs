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

use std::collections::{HashMap, HashSet};
use std::io::Read;
use std::sync::OnceLock;

use flate2::read::ZlibDecoder;
use regex::Regex;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

const STREAM_LIMIT: usize = 400;
const INFLATED_LIMIT: usize = 24 * 1024 * 1024;
pub const DOC_INDEX_VERSION: u32 = 1;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentChunk {
    pub index: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub heading: Option<String>,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentIndex {
    pub version: u32,
    pub sha256: String,
    pub mime: String,
    pub total_chars: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_count: Option<usize>,
    pub chunks: Vec<DocumentChunk>,
}

#[derive(Debug, Clone)]
pub struct PdfPage {
    pub page: usize,
    pub text: String,
}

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
    let mut decoder = ZlibDecoder::new(bytes).take(INFLATED_LIMIT as u64 + 1);
    match decoder.read_to_end(&mut out) {
        Ok(_) if !out.is_empty() => Some(out),
        _ => None,
    }
}

struct StreamObject<'a> {
    obj_num: Option<u32>,
    data: &'a [u8],
    dict: String,
}

fn stream_objects(buffer: &[u8]) -> Vec<StreamObject<'_>> {
    static OBJ_RE: OnceLock<Regex> = OnceLock::new();
    let obj_re = OBJ_RE.get_or_init(|| Regex::new(r"(?:^|[\r\n\s])(\d+)\s+\d+\s+obj$").unwrap());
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
        let num_start = dict_start.saturating_sub(24);
        let num_end = if find_last_before(buffer, b"obj", at).is_some() {
            dict_start + 3
        } else {
            at
        };
        let header = String::from_utf8_lossy(&buffer[num_start..num_end]);
        let obj_num = obj_re
            .captures(&header)
            .and_then(|c| c.get(1))
            .and_then(|m| m.as_str().parse::<u32>().ok());
        let dict = String::from_utf8_lossy(&buffer[dict_start..at]).into_owned();
        found.push(StreamObject {
            obj_num,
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
    let digits: Vec<u8> = value.bytes().filter(|b| b.is_ascii_hexdigit()).collect();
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

fn clean_extracted_text(raw: &str) -> String {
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

    cleaned.trim().to_string()
}

fn page_content_groups<'a>(
    bytes: &[u8],
    entries: &'a [StreamObject<'a>],
) -> Option<Vec<Vec<&'a StreamObject<'a>>>> {
    static OBJ_BLOCK_RE: OnceLock<Regex> = OnceLock::new();
    static PAGES_TYPE_RE: OnceLock<Regex> = OnceLock::new();
    static PAGE_TYPE_RE: OnceLock<Regex> = OnceLock::new();
    static KIDS_RE: OnceLock<Regex> = OnceLock::new();
    static CONTENTS_ARR_RE: OnceLock<Regex> = OnceLock::new();
    static CONTENTS_SINGLE_RE: OnceLock<Regex> = OnceLock::new();
    static REF_RE: OnceLock<Regex> = OnceLock::new();

    let obj_block_re = OBJ_BLOCK_RE.get_or_init(|| {
        Regex::new(r"(?s)(\d+)\s+\d+\s+obj\b(.{0,6000}?)(?:endobj|stream)").unwrap()
    });
    let pages_type_re = PAGES_TYPE_RE.get_or_init(|| Regex::new(r"/Type\s*/Pages\b").unwrap());
    let page_type_re =
        PAGE_TYPE_RE.get_or_init(|| Regex::new(r"/Type\s*/Page(?:[^a-zA-Z]|$)").unwrap());
    let kids_re = KIDS_RE.get_or_init(|| Regex::new(r"/Kids\s*\[([^\]]+)\]").unwrap());
    let contents_arr_re =
        CONTENTS_ARR_RE.get_or_init(|| Regex::new(r"/Contents\s*\[([^\]]+)\]").unwrap());
    let contents_single_re =
        CONTENTS_SINGLE_RE.get_or_init(|| Regex::new(r"/Contents\s+(\d+)\s+\d+\s+R").unwrap());
    let ref_re = REF_RE.get_or_init(|| Regex::new(r"(\d+)\s+\d+\s+R").unwrap());

    let mut by_obj: HashMap<u32, &StreamObject<'a>> = HashMap::new();
    for entry in entries {
        if let Some(n) = entry.obj_num {
            by_obj.entry(n).or_insert(entry);
        }
    }

    let src: String = bytes.iter().map(|&b| b as char).collect();
    let mut pages_tree: HashMap<u32, Vec<u32>> = HashMap::new();
    let mut page_contents: HashMap<u32, Vec<u32>> = HashMap::new();
    let mut page_order: Vec<u32> = Vec::new();

    for cap in obj_block_re.captures_iter(&src) {
        let Ok(obj_num) = cap[1].parse::<u32>() else {
            continue;
        };
        let dict = &cap[2];
        if pages_type_re.is_match(dict) {
            if let Some(kids) = kids_re.captures(dict).and_then(|k| k.get(1)) {
                let refs: Vec<u32> = ref_re
                    .captures_iter(kids.as_str())
                    .filter_map(|r| r[1].parse::<u32>().ok())
                    .collect();
                pages_tree.insert(obj_num, refs);
            }
        } else if page_type_re.is_match(dict) {
            let refs: Vec<u32> = if let Some(arr) =
                contents_arr_re.captures(dict).and_then(|c| c.get(1))
            {
                ref_re
                    .captures_iter(arr.as_str())
                    .filter_map(|r| r[1].parse::<u32>().ok())
                    .collect()
            } else if let Some(single) = contents_single_re.captures(dict).and_then(|c| c.get(1)) {
                single.as_str().parse::<u32>().into_iter().collect()
            } else {
                Vec::new()
            };
            if !refs.is_empty() {
                page_contents.insert(obj_num, refs);
                page_order.push(obj_num);
            }
        }
    }

    if page_order.is_empty() {
        return None;
    }

    let mut ordered_pages = Vec::new();
    if !pages_tree.is_empty() {
        let child_ids: HashSet<u32> = pages_tree.values().flatten().copied().collect();
        let mut roots: Vec<u32> = pages_tree
            .keys()
            .filter(|id| !child_ids.contains(id))
            .copied()
            .collect();
        if roots.is_empty() {
            roots = pages_tree.keys().copied().collect();
        }
        let mut visited = HashSet::new();
        fn walk(
            id: u32,
            pages_tree: &HashMap<u32, Vec<u32>>,
            page_contents: &HashMap<u32, Vec<u32>>,
            visited: &mut HashSet<u32>,
            ordered: &mut Vec<u32>,
        ) {
            if visited.contains(&id) || visited.len() > 4000 {
                return;
            }
            visited.insert(id);
            if page_contents.contains_key(&id) {
                ordered.push(id);
            } else if let Some(children) = pages_tree.get(&id) {
                for &child in children {
                    walk(child, pages_tree, page_contents, visited, ordered);
                }
            }
        }
        for r in roots {
            walk(
                r,
                &pages_tree,
                &page_contents,
                &mut visited,
                &mut ordered_pages,
            );
        }
    }
    if ordered_pages.is_empty() {
        ordered_pages = page_order;
    }

    let groups: Vec<Vec<&StreamObject<'a>>> = ordered_pages
        .into_iter()
        .filter_map(|id| {
            let group: Vec<&StreamObject<'a>> = page_contents
                .get(&id)?
                .iter()
                .filter_map(|r| by_obj.get(r).copied())
                .collect();
            if group.is_empty() {
                None
            } else {
                Some(group)
            }
        })
        .collect();

    if groups.is_empty() {
        None
    } else {
        Some(groups)
    }
}

pub fn pdf_pages(bytes: &[u8], max_total_chars: usize) -> Vec<PdfPage> {
    let entries = stream_objects(bytes);
    let groups = page_content_groups(bytes, &entries);
    let mut pages = Vec::new();
    let mut total = 0usize;

    let decode_group = |group: &[&StreamObject<'_>]| -> String {
        let mut raw = String::new();
        for entry in group {
            let Some(decoded) = decoded_stream(entry) else {
                continue;
            };
            raw.push_str(&stream_text(&decoded));
            raw.push('\n');
            if raw.chars().count() > max_total_chars.saturating_mul(4) {
                break;
            }
        }
        clean_extracted_text(&raw)
    };

    if let Some(groups) = groups {
        for group in groups {
            let text = decode_group(&group);
            if text.is_empty() {
                continue;
            }
            let room = max_total_chars.saturating_sub(total);
            if room == 0 {
                break;
            }
            let sliced: String = text.chars().take(room).collect();
            total += sliced.chars().count();
            pages.push(PdfPage {
                page: pages.len() + 1,
                text: sliced,
            });
        }
    }

    if pages.is_empty() {
        for entry in &entries {
            let text = decode_group(&[entry]);
            if text.is_empty() {
                continue;
            }
            let room = max_total_chars.saturating_sub(total);
            if room == 0 {
                break;
            }
            let sliced: String = text.chars().take(room).collect();
            total += sliced.chars().count();
            pages.push(PdfPage {
                page: pages.len() + 1,
                text: sliced,
            });
        }
    }

    pages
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

    clean_extracted_text(&raw).chars().take(max_chars).collect()
}

fn detect_heading(paragraph: &str) -> Option<String> {
    static MD_HEADING_RE: OnceLock<Regex> = OnceLock::new();
    static SEC_HEADING_RE: OnceLock<Regex> = OnceLock::new();
    let md_re = MD_HEADING_RE.get_or_init(|| Regex::new(r"^#{1,6}\s+(\S.*)$").unwrap());
    let sec_re = SEC_HEADING_RE.get_or_init(|| {
        Regex::new(r"(?i)^(?:chapter|section|part|module|\d+(?:\.\d+)*)[.:\s]+[a-z].{2,80}$")
            .unwrap()
    });
    let first = paragraph.lines().next()?.trim();
    if let Some(cap) = md_re.captures(first) {
        return Some(cap[1].trim().chars().take(100).collect());
    }
    if sec_re.is_match(first) {
        return Some(first.chars().take(100).collect());
    }
    None
}

fn split_sections_into_chunks(
    pages: &[(Option<usize>, String)],
    target_size: usize,
    max_chunks: usize,
) -> Vec<DocumentChunk> {
    let mut chunks = Vec::new();
    let mut heading: Option<String> = None;

    for (page, text) in pages {
        let mut current = String::new();
        let mut chunk_heading = heading.clone();

        let flush = |chunks: &mut Vec<DocumentChunk>,
                     current: &mut String,
                     chunk_heading: &mut Option<String>,
                     heading: &Option<String>| {
            let clean = current.trim();
            if !clean.is_empty() && chunks.len() < max_chunks {
                chunks.push(DocumentChunk {
                    index: chunks.len(),
                    page: *page,
                    heading: chunk_heading.clone(),
                    text: clean.to_string(),
                });
            }
            current.clear();
            *chunk_heading = heading.clone();
        };

        for raw_para in text.split("\n\n") {
            let para = raw_para.trim();
            if para.is_empty() {
                continue;
            }
            if let Some(found) = detect_heading(para) {
                if current.chars().count() > 250 {
                    flush(&mut chunks, &mut current, &mut chunk_heading, &heading);
                }
                heading = Some(found.clone());
                chunk_heading = Some(found);
            }
            let para_chars: Vec<char> = para.chars().collect();
            if para_chars.len() > target_size + 250 {
                if !current.is_empty() {
                    flush(&mut chunks, &mut current, &mut chunk_heading, &heading);
                }
                let step = target_size.saturating_sub(120).max(100);
                let mut start = 0usize;
                while start < para_chars.len() && chunks.len() < max_chunks {
                    let end = (start + target_size + 100).min(para_chars.len());
                    let piece: String = para_chars[start..end].iter().collect();
                    let trimmed = piece.trim();
                    if !trimmed.is_empty() {
                        chunks.push(DocumentChunk {
                            index: chunks.len(),
                            page: *page,
                            heading: chunk_heading.clone(),
                            text: trimmed.to_string(),
                        });
                    }
                    if end >= para_chars.len() {
                        break;
                    }
                    start += step;
                }
                continue;
            }
            if !current.is_empty()
                && current.chars().count() + para_chars.len() + 2 > target_size + 250
            {
                flush(&mut chunks, &mut current, &mut chunk_heading, &heading);
            }
            if !current.is_empty() {
                current.push_str("\n\n");
            }
            current.push_str(para);
        }
        flush(&mut chunks, &mut current, &mut chunk_heading, &heading);
        if chunks.len() >= max_chunks {
            break;
        }
    }
    chunks
}

pub fn build_document_index(bytes: &[u8], mime: &str, sha256: Option<&str>) -> DocumentIndex {
    let hash = match sha256 {
        Some(h) if !h.is_empty() => h.to_string(),
        _ => hex::encode(Sha256::digest(bytes)),
    };
    let pages: Vec<(Option<usize>, String)> = if mime == "application/pdf" {
        pdf_pages(bytes, 400_000)
            .into_iter()
            .map(|p| (Some(p.page), p.text))
            .collect()
    } else {
        let decoded: String = String::from_utf8_lossy(bytes)
            .chars()
            .take(400_000)
            .collect();
        vec![(None, decoded)]
    };
    let total_chars = pages.iter().map(|(_, t)| t.chars().count()).sum();
    let page_count = if mime == "application/pdf" {
        Some(pages.len())
    } else {
        None
    };
    let chunks = split_sections_into_chunks(&pages, 1100, 500);
    DocumentIndex {
        version: DOC_INDEX_VERSION,
        sha256: hash,
        mime: mime.to_string(),
        total_chars,
        page_count,
        chunks,
    }
}

fn is_stopword(term: &str) -> bool {
    matches!(
        term,
        "the"
            | "and"
            | "for"
            | "that"
            | "this"
            | "with"
            | "are"
            | "was"
            | "were"
            | "from"
            | "into"
            | "have"
            | "has"
            | "not"
            | "you"
            | "your"
            | "our"
            | "can"
            | "will"
            | "use"
            | "one"
            | "all"
            | "any"
            | "but"
            | "what"
            | "when"
            | "how"
            | "why"
            | "which"
            | "their"
            | "they"
            | "then"
            | "than"
            | "also"
            | "each"
    )
}

fn tokenize_terms(text: &str) -> Vec<String> {
    static WORD_RE: OnceLock<Regex> = OnceLock::new();
    let re = WORD_RE.get_or_init(|| Regex::new(r"[a-z0-9_]{2,}").unwrap());
    let lower = text.to_lowercase();
    re.find_iter(&lower)
        .map(|m| m.as_str())
        .filter(|t| !is_stopword(t))
        .map(str::to_string)
        .collect()
}

fn select_chunk_records(
    index: &DocumentIndex,
    query: &str,
    max_chars: usize,
) -> Vec<(DocumentChunk, String)> {
    static PAGE_HINT_RE: OnceLock<Regex> = OnceLock::new();
    let page_hint_re = PAGE_HINT_RE
        .get_or_init(|| Regex::new(r"(?i)\b(?:pages?|pp?\.?|pg\.?)\s*(\d{1,4})\b").unwrap());
    let chunks = &index.chunks;
    if chunks.is_empty() || max_chars == 0 {
        return Vec::new();
    }

    let page_hints: HashSet<usize> = page_hint_re
        .captures_iter(query)
        .filter_map(|c| c.get(1)?.as_str().parse::<usize>().ok())
        .collect();

    let mut seen_q = HashSet::new();
    let mut q_terms = Vec::new();
    for t in tokenize_terms(query) {
        if seen_q.insert(t.clone()) {
            q_terms.push(t);
        }
    }

    let n = chunks.len() as f64;
    let doc_tokens: Vec<Vec<String>> = chunks.iter().map(|c| tokenize_terms(&c.text)).collect();
    let total_tokens: usize = doc_tokens.iter().map(Vec::len).sum();
    let avgdl = (total_tokens as f64 / n.max(1.0)).max(1.0);

    let mut df: HashMap<&str, usize> = HashMap::new();
    for term in &q_terms {
        let count = doc_tokens
            .iter()
            .filter(|toks| toks.iter().any(|t| t == term))
            .count();
        df.insert(term.as_str(), count);
    }

    let k1 = 1.5_f64;
    let b = 0.75_f64;
    struct Scored<'a> {
        chunk: &'a DocumentChunk,
        score: f64,
    }

    let mut scored: Vec<Scored<'_>> = chunks
        .iter()
        .enumerate()
        .map(|(i, chunk)| {
            let toks = &doc_tokens[i];
            let dl = (toks.len() as f64).max(1.0);
            let mut freq: HashMap<&str, usize> = HashMap::new();
            for t in toks {
                *freq.entry(t.as_str()).or_insert(0) += 1;
            }
            let heading_lower = chunk.heading.as_deref().unwrap_or("").to_lowercase();
            let mut score = 0.0_f64;
            for term in &q_terms {
                let tf = *freq.get(term.as_str()).unwrap_or(&0) as f64;
                if tf > 0.0 {
                    let doc_freq = *df.get(term.as_str()).unwrap_or(&0) as f64;
                    let idf = (1.0 + (n - doc_freq + 0.5) / (doc_freq + 0.5)).ln();
                    score += idf * ((tf * (k1 + 1.0)) / (tf + k1 * (1.0 - b + b * dl / avgdl)));
                }
                if !heading_lower.is_empty() && heading_lower.contains(term.as_str()) {
                    score += 1.5;
                }
            }
            if let Some(p) = chunk.page {
                if page_hints.contains(&p) {
                    score += 25.0;
                }
            }
            Scored { chunk, score }
        })
        .collect();

    let has_signal = scored.iter().any(|s| s.score > 0.0);
    if !has_signal {
        let step = (chunks.len() / 8).max(1);
        for (i, item) in scored.iter_mut().enumerate() {
            item.score = if i == 0 || i % step == 0 { 1.0 } else { 0.0 };
        }
    }
    scored.sort_by(|a, b| {
        b.score
            .total_cmp(&a.score)
            .then_with(|| a.chunk.index.cmp(&b.chunk.index))
    });

    let mut selected: Vec<(DocumentChunk, String)> = Vec::new();
    let mut used = 0usize;
    for item in scored {
        let mut labels = Vec::new();
        if let Some(p) = item.chunk.page {
            labels.push(format!("[p. {p}]"));
        }
        if let Some(ref h) = item.chunk.heading {
            labels.push(format!("[Section: {h}]"));
        }
        let block = if labels.is_empty() {
            item.chunk.text.clone()
        } else {
            format!("{}\n{}", labels.join(" "), item.chunk.text)
        };
        let block_len = block.chars().count();
        if !selected.is_empty() && used + block_len + 2 > max_chars {
            break;
        }
        let clipped: String = block.chars().take(max_chars).collect();
        used += clipped.chars().count() + 2;
        selected.push((item.chunk.clone(), clipped));
        if used >= max_chars {
            break;
        }
    }
    selected.sort_by_key(|(chunk, _)| chunk.index);
    selected
}

pub fn retrieve_chunks(index: &DocumentIndex, query: &str, max_chars: usize) -> String {
    select_chunk_records(index, query, max_chars)
        .into_iter()
        .map(|(_, s)| s)
        .collect::<Vec<_>>()
        .join("\n\n")
}

pub fn retrieve_chunk_records(
    index: &DocumentIndex,
    query: &str,
    max_chars: usize,
) -> Vec<DocumentChunk> {
    select_chunk_records(index, query, max_chars)
        .into_iter()
        .map(|(chunk, _)| chunk)
        .collect()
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
        assert_eq!(pdf_text(&pdf, 10_000), "Span is every linear combination");
    }

    #[test]
    fn rejects_flate_streams_past_the_inflated_limit() {
        let mut encoder = ZlibEncoder::new(Vec::new(), Compression::default());
        encoder
            .write_all(&vec![b'A'; INFLATED_LIMIT + 1024 * 1024])
            .unwrap();
        let compressed = encoder.finish().unwrap();
        let pdf = document(&compressed, "/Filter /FlateDecode");
        assert_eq!(pdf_text(&pdf, 10_000), "");
    }

    #[test]
    fn ignores_images_and_returns_nothing_for_scanned_pages() {
        let pdf = document(
            b"\x00\x01\x02 binary image data",
            "/Subtype /Image /Filter /DCTDecode",
        );
        assert_eq!(pdf_text(&pdf, 10_000), "");
    }

    #[test]
    fn extracts_page_indexed_pdf_sections_and_retrieves_bm25_chunks() {
        let multi = [
            "%PDF-1.4",
            "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj",
            "2 0 obj << /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >> endobj",
            "3 0 obj << /Type /Page /Parent 2 0 R /Contents 4 0 R >> endobj",
            "4 0 obj << /Length 44 >> stream",
            "BT (Eigenvalues and characteristic roots) Tj ET",
            "endstream endobj",
            "5 0 obj << /Type /Page /Parent 2 0 R /Contents 6 0 R >> endobj",
            "6 0 obj << /Length 48 >> stream",
            "BT (Singular value decomposition and pseudoinverse) Tj ET",
            "endstream endobj",
            "%%EOF",
        ]
        .join("\n");
        let pages = pdf_pages(multi.as_bytes(), 100_000);
        assert_eq!(pages.len(), 2);
        assert_eq!(pages[0].page, 1);
        assert!(pages[0].text.contains("Eigenvalues"));
        assert_eq!(pages[1].page, 2);
        assert!(pages[1].text.contains("Singular value"));

        let mut big_parts = vec!["%PDF-1.4".to_string()];
        for i in 1..=24 {
            let topic = if i == 17 {
                "Spectral theorem proves symmetric matrices diagonalize orthogonally with real eigenvalues."
            } else {
                "General linear algebra notes on vector subspaces. "
            };
            big_parts.push(format!(
                "{} 0 obj << /Type /Page /Contents {} 0 R >> endobj",
                i * 10,
                i * 10 + 1
            ));
            big_parts.push(format!(
                "{} 0 obj << /Length 80 >> stream\nBT ({}) Tj ET\nendstream endobj",
                i * 10 + 1,
                topic.repeat(8)
            ));
        }
        big_parts.push("%%EOF".to_string());
        let index = build_document_index(big_parts.join("\n").as_bytes(), "application/pdf", None);
        assert!(index.page_count.unwrap_or(0) >= 24);
        let by_topic = retrieve_chunks(&index, "spectral theorem orthogonal", 2200);
        assert!(by_topic.contains("[p. 17]"));
        assert!(by_topic.contains("Spectral theorem"));

        let by_page = retrieve_chunks(&index, "explain page 17 proof", 2200);
        assert!(by_page.contains("[p. 17]"));
    }
}
