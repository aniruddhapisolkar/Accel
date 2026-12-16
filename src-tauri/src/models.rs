use std::sync::{Arc, OnceLock};
use std::time::Duration;

use futures_util::StreamExt;
use regex::Regex;
use reqwest::header::{HeaderMap, HeaderValue, AUTHORIZATION, CONTENT_TYPE, USER_AGENT};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tokio_util::sync::CancellationToken;
use url::Url;
use uuid::Uuid;

use crate::error::{AppError, AppResult};
use crate::storage::{required_text, Connection, Storage};

const PROVIDERS: [(&str, &str, &str); 11] = [
    (
        "chatgpt",
        "ChatGPT subscription",
        "https://chatgpt.com/backend-api/codex",
    ),
    (
        "copilot",
        "GitHub Copilot",
        "https://api.individual.githubcopilot.com",
    ),
    ("grok", "Grok subscription", "https://api.x.ai/v1"),
    ("claude-code", "Claude Code (local CLI)", ""),
    ("antigravity", "Antigravity (local CLI)", ""),
    ("openai", "OpenAI", "https://api.openai.com/v1"),
    ("anthropic", "Anthropic", "https://api.anthropic.com/v1"),
    (
        "google",
        "Google Gemini",
        "https://generativelanguage.googleapis.com/v1beta",
    ),
    (
        "opencode",
        "OpenCode (pay-as-you-go)",
        "https://opencode.ai/inference",
    ),
    (
        "opencode-go",
        "OpenCode Go",
        "https://opencode.ai/inference/go",
    ),
    ("custom", "OpenAI-compatible", "http://localhost:11434/v1"),
];

const USER_AGENT_VALUE: &str = "accel/0.2.0";
const DISCOVER_TIMEOUT_MS: u64 = 20_000;
const GENERATE_TIMEOUT_MS: u64 = 180_000;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PublicConnection {
    pub id: String,
    pub provider: String,
    pub label: String,
    pub base_url: String,
    pub model: String,
    pub has_key: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ModelInfo {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Attachment {
    pub mime: String,
    pub name: String,
    pub data: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
    pub attachments: Vec<Attachment>,
}

fn provider_entry(id: &str) -> Option<(&'static str, &'static str)> {
    PROVIDERS
        .iter()
        .find(|(key, _, _)| *key == id)
        .map(|(_, name, url)| (*name, *url))
}

fn provider_names() -> Value {
    let mut map = serde_json::Map::new();
    for (key, name, _) in PROVIDERS {
        map.insert(key.to_string(), Value::String(name.to_string()));
    }
    Value::Object(map)
}

pub fn normalize_connection(
    input: &Value,
    previous: Option<&Connection>,
    need_model: bool,
) -> AppResult<Connection> {
    let Some(obj) = input.as_object() else {
        return Err(AppError::bad_request("Choose a supported provider."));
    };
    let Some(provider) = obj.get("provider").and_then(|v| v.as_str()) else {
        return Err(AppError::bad_request("Choose a supported provider."));
    };
    let Some((default_label, default_url)) = provider_entry(provider) else {
        return Err(AppError::bad_request("Choose a supported provider."));
    };

    let local = matches!(
        provider,
        "antigravity" | "claude-code" | "chatgpt" | "copilot" | "grok"
    );
    let api_key = match obj.get("apiKey") {
        _ if local => String::new(),
        None => previous
            .map(|p| p.api_key.trim().to_string())
            .unwrap_or_default(),
        Some(v) => v.as_str().map(|s| s.trim().to_string()).unwrap_or_default(),
    };
    if api_key.encode_utf16().count() > 12_000
        || api_key.chars().any(|c| !matches!(c as u32, 0x20..=0x7E))
    {
        return Err(AppError::bad_request("Invalid API key."));
    }
    if !local && provider != "custom" && api_key.is_empty() {
        return Err(AppError::bad_request("Enter your API key."));
    }

    let mut base_url = default_url.to_string();
    if provider == "custom" {
        let raw_url = obj
            .get("baseUrl")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(default_url);
        let invalid_url = || {
            AppError::bad_request(
                "Enter a valid HTTP or HTTPS API base URL, such as http://localhost:11434/v1.",
            )
        };
        let mut parsed = Url::parse(raw_url).map_err(|_| invalid_url())?;
        if !matches!(parsed.scheme(), "http" | "https")
            || !parsed.username().is_empty()
            || parsed.password().is_some()
            || parsed.query().is_some_and(|q| !q.is_empty())
            || parsed.fragment().is_some_and(|f| !f.is_empty())
            || parsed.host_str().is_none()
        {
            return Err(invalid_url());
        }
        if parsed.path() == "/" {
            parsed.set_path("/v1");
        }
        base_url = parsed.as_str().trim_end_matches('/').to_string();
    }

    let model = if need_model {
        required_text(obj.get("model").and_then(|v| v.as_str()), "Model", 300)?
    } else {
        String::new()
    };

    let id = previous
        .map(|p| p.id.clone())
        .unwrap_or_else(|| Uuid::new_v4().to_string());
    let label = obj
        .get("label")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(100).collect::<String>())
        .unwrap_or_else(|| default_label.to_string());

    Ok(Connection {
        id,
        provider: provider.to_string(),
        label,
        api_key,
        base_url,
        model,
    })
}

pub fn public_connection(c: &Connection) -> PublicConnection {
    PublicConnection {
        id: c.id.clone(),
        provider: c.provider.clone(),
        label: c.label.clone(),
        base_url: c.base_url.clone(),
        model: c.model.clone(),
        has_key: !c.api_key.is_empty(),
    }
}

pub fn get_connections(storage: &Storage) -> AppResult<Value> {
    let s = storage.settings()?;
    let connections: Vec<PublicConnection> = s.connections.iter().map(public_connection).collect();
    Ok(json!({
        "activeConnection": s.active_connection,
        "connections": connections,
        "providers": provider_names(),
    }))
}

pub fn selected_connection(storage: &Storage) -> AppResult<Connection> {
    let s = storage.settings()?;
    let Some(active) = s.active_connection.as_deref() else {
        return Err(AppError::conflict(
            "Connect an AI model in Settings before continuing.",
        ));
    };
    s.connections
        .into_iter()
        .find(|c| c.id == active)
        .ok_or_else(|| AppError::conflict("Connect an AI model in Settings before continuing."))
}

fn native_opencode(c: &Connection) -> bool {
    c.provider == "opencode" || c.provider == "opencode-go"
}

fn opencode_custom_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"^https://opencode\.ai/(?:zen(?:/go)?/v1|inference(?:/go)?/openai/v1)$")
            .unwrap()
    })
}

fn excluded_model_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?i)embedding|moderation|whisper|^tts|dall-e|^gpt-image|audio|realtime|rerank")
            .unwrap()
    })
}

fn is_opencode(c: &Connection) -> bool {
    // Also support existing custom connections to documented OpenCode URLs.
    // Never attach OpenCode-specific routing data to unrelated custom hosts.
    native_opencode(c) || (c.provider == "custom" && opencode_custom_re().is_match(&c.base_url))
}

fn request_headers(c: &Connection, conversation_id: Option<&str>) -> AppResult<HeaderMap> {
    let mut headers = HeaderMap::new();
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));

    if c.provider == "anthropic" {
        headers.insert(
            "x-api-key",
            HeaderValue::from_str(&c.api_key)
                .map_err(|_| AppError::bad_request("Invalid API key."))?,
        );
        headers.insert("anthropic-version", HeaderValue::from_static("2023-06-01"));
    } else if c.provider == "google" {
        headers.insert(
            "x-goog-api-key",
            HeaderValue::from_str(&c.api_key)
                .map_err(|_| AppError::bad_request("Invalid API key."))?,
        );
    } else if !c.api_key.is_empty() {
        headers.insert(
            AUTHORIZATION,
            HeaderValue::from_str(&format!("Bearer {}", c.api_key))
                .map_err(|_| AppError::bad_request("Invalid API key."))?,
        );
    }

    if c.provider == "copilot" {
        headers.insert(
            USER_AGENT,
            HeaderValue::from_static("GitHubCopilotChat/0.35.0"),
        );
        headers.insert("editor-version", HeaderValue::from_static("vscode/1.107.0"));
        headers.insert(
            "editor-plugin-version",
            HeaderValue::from_static("copilot-chat/0.35.0"),
        );
        headers.insert(
            "copilot-integration-id",
            HeaderValue::from_static("vscode-chat"),
        );
    }
    if c.provider == "chatgpt" {
        let id = crate::subscriptions::account_id(&c.api_key)?;
        headers.insert(
            "chatgpt-account-id",
            HeaderValue::from_str(&id)
                .map_err(|_| AppError::bad_request("Invalid subscription."))?,
        );
        headers.insert(
            "openai-beta",
            HeaderValue::from_static("responses=experimental"),
        );
        headers.insert("accept", HeaderValue::from_static("text/event-stream"));
    }
    if is_opencode(c) {
        headers.insert(USER_AGENT, HeaderValue::from_static(USER_AGENT_VALUE));
        // Opaque, stable within this connection and conversation; no learner data
        // or raw project identifiers need to be sent as routing metadata.
        let conv = match conversation_id {
            Some(id) => id.to_string(),
            None => Uuid::new_v4().to_string(),
        };
        let input = serde_json::to_string(&(&c.id, &conv))
            .map_err(|e| AppError::internal(e.to_string()))?;
        let digest = hex::encode(Sha256::digest(input.as_bytes()));
        headers.insert(
            "x-opencode-session",
            HeaderValue::from_str(&format!("ses_{digest}"))
                .map_err(|e| AppError::internal(e.to_string()))?,
        );
    }

    Ok(headers)
}

// Providers fail transiently: short rate limits, overloaded upstreams, and
// connections dropped mid-flight. Retrying the same request quietly is the
// difference between one send and five. Cancellation still wins immediately.
const RETRY_STATUS: [u16; 11] = [408, 409, 425, 429, 500, 502, 503, 504, 522, 524, 529];
const REQUEST_ATTEMPTS: usize = 3;

#[derive(Debug, Clone)]
pub enum StreamEvent {
    Status(String),
    Delta(String),
    Reset,
}

pub type StreamCallback = Arc<dyn Fn(StreamEvent) + Send + Sync>;

struct RequestOpts<'a> {
    body: Option<&'a Value>,
    conversation_id: Option<&'a str>,
    timeout_ms: u64,
    on_event: Option<&'a StreamCallback>,
}
/// A failed attempt either ends the request or is worth trying again.
enum AttemptError {
    Fatal(AppError),
    Transient {
        error: AppError,
        retry_after: Option<u64>,
    },
}

fn redact_api_key(c: &Connection, mut message: String) -> String {
    if !c.api_key.is_empty() {
        message = message.replace(&c.api_key, "[redacted]");
    }
    message.chars().take(600).collect()
}

fn extract_delta_from_sse(provider: &str, payload: &Value) -> Result<String, AppError> {
    if provider == "chatgpt" {
        return match payload["type"].as_str() {
            Some("response.output_text.delta") => {
                Ok(payload["delta"].as_str().unwrap_or_default().into())
            }
            Some("error" | "response.failed" | "response.incomplete") => {
                Err(AppError::bad_gateway("Subscription response failed."))
            }
            _ => Ok(String::new()),
        };
    }
    if provider == "anthropic" {
        if payload.get("type").and_then(Value::as_str) == Some("error") {
            let msg = payload
                .get("error")
                .and_then(|e| e.get("message"))
                .and_then(Value::as_str)
                .unwrap_or("Provider streaming error.");
            return Err(AppError::bad_gateway(msg));
        }
        if payload.get("type").and_then(Value::as_str) == Some("content_block_delta") {
            let delta = payload.get("delta");
            if delta.and_then(|d| d.get("type")).and_then(Value::as_str) == Some("text_delta") {
                if let Some(text) = delta.and_then(|d| d.get("text")).and_then(Value::as_str) {
                    return Ok(text.to_string());
                }
            }
        }
        return Ok(String::new());
    }
    if provider == "google" {
        if let Some(msg) = payload
            .get("error")
            .and_then(|e| e.get("message"))
            .and_then(Value::as_str)
        {
            return Err(AppError::bad_gateway(msg));
        }
        if let Some(parts) = payload
            .get("candidates")
            .and_then(Value::as_array)
            .and_then(|c| c.first())
            .and_then(|c| c.get("content"))
            .and_then(|c| c.get("parts"))
            .and_then(Value::as_array)
        {
            let text = parts
                .iter()
                .filter(|p| !is_truthy(p.get("thought")))
                .filter_map(|p| p.get("text").and_then(Value::as_str))
                .collect::<Vec<_>>()
                .join("");
            return Ok(text);
        }
        return Ok(String::new());
    }
    if let Some(msg) = payload
        .get("error")
        .and_then(|e| e.get("message"))
        .and_then(Value::as_str)
    {
        return Err(AppError::bad_gateway(msg));
    }
    let choice = payload
        .get("choices")
        .and_then(Value::as_array)
        .and_then(|c| c.first());
    if let Some(delta_content) = choice
        .and_then(|c| c.get("delta"))
        .and_then(|d| d.get("content"))
    {
        return match delta_content {
            Value::String(s) => Ok(s.clone()),
            Value::Array(arr) => Ok(arr
                .iter()
                .filter_map(|p| p.get("text").and_then(Value::as_str))
                .collect::<Vec<_>>()
                .join("")),
            _ => Ok(String::new()),
        };
    }
    if let Some(msg_content) = choice
        .and_then(|c| c.get("message"))
        .and_then(|m| m.get("content"))
    {
        return match msg_content {
            Value::String(s) => Ok(s.clone()),
            Value::Array(arr) => Ok(arr
                .iter()
                .filter_map(|p| p.get("text").and_then(Value::as_str))
                .collect::<Vec<_>>()
                .join("\n")),
            _ => Ok(String::new()),
        };
    }
    Ok(String::new())
}

tokio::task_local! {
 pub(crate) static USAGE: std::cell::RefCell<Vec<(u64,u64)>>;
}
fn account(data: &Value) {
    let Some(u) = data
        .get("usage")
        .or_else(|| data.get("usageMetadata"))
        .or_else(|| data.pointer("/message/usage"))
    else {
        return;
    };
    let count = |keys: &[&str]| keys.iter().find_map(|k| u[*k].as_u64()).unwrap_or_default();
    let _ = USAGE.try_with(|scope| {
        if let Some((input, output)) = scope.borrow_mut().last_mut() {
            *input = (*input).max(
                count(&["prompt_tokens", "input_tokens", "promptTokenCount"])
                    .saturating_add(count(&["cache_read_input_tokens"]))
                    .saturating_add(count(&["cache_creation_input_tokens"])),
            );
            *output = (*output).max(count(&[
                "completion_tokens",
                "output_tokens",
                "candidatesTokenCount",
            ]));
        }
    });
}

async fn read_sse_answer(
    c: &Connection,
    response: reqwest::Response,
    timeout_ms: u64,
    deadline: tokio::time::Instant,
    on_event: &StreamCallback,
    cancel: &CancellationToken,
) -> Result<String, AttemptError> {
    let idle_ms = timeout_ms.min(90_000);
    let mut stream = response.bytes_stream();
    let mut raw_buf = Vec::<u8>::new();
    let mut full = String::new();

    let consume_line = |line: &str, full: &mut String| -> Result<bool, AttemptError> {
        let trimmed = line.strip_suffix('\r').unwrap_or(line);
        let Some(rest) = trimmed.strip_prefix("data:") else {
            return Ok(false);
        };
        let data = rest.trim_start();
        if data.is_empty() {
            return Ok(false);
        }
        if data == "[DONE]" {
            return Ok(true);
        }
        let Ok(parsed) = serde_json::from_str::<Value>(data) else {
            return Ok(false);
        };
        if c.provider == "chatgpt" && parsed["type"] == "response.completed" {
            account(&parsed["response"]);
            if full.is_empty() {
                for item in parsed["response"]["output"]
                    .as_array()
                    .into_iter()
                    .flatten()
                {
                    for part in item["content"].as_array().into_iter().flatten() {
                        if part["type"] == "output_text" {
                            full.push_str(part["text"].as_str().unwrap_or_default());
                        }
                    }
                }
                if !full.is_empty() {
                    on_event(StreamEvent::Delta(full.clone()));
                }
            }
            return Ok(true);
        }
        account(&parsed);
        match extract_delta_from_sse(&c.provider, &parsed) {
            Ok(piece) => {
                if !piece.is_empty() {
                    full.push_str(&piece);
                    on_event(StreamEvent::Delta(piece));
                }
                Ok(false)
            }
            Err(err) => {
                let error = AppError::bad_gateway(redact_api_key(c, err.message));
                if full.is_empty() {
                    Err(AttemptError::Transient {
                        error,
                        retry_after: None,
                    })
                } else {
                    Err(AttemptError::Fatal(error))
                }
            }
        }
    };

    loop {
        let next_chunk = tokio::select! {
            biased;
            _ = cancel.cancelled() => return Err(AttemptError::Fatal(AppError::cancelled())),
            _ = tokio::time::sleep_until(deadline) => {
                return Err(AttemptError::Fatal(AppError::bad_gateway("The model did not respond in time.")));
            }
            _ = tokio::time::sleep(Duration::from_millis(idle_ms)) => {
                return Err(AttemptError::Fatal(AppError::bad_gateway("The model did not respond in time.")));
            }
            item = stream.next() => item,
        };
        let Some(chunk_res) = next_chunk else {
            break;
        };
        let chunk = match chunk_res {
            Ok(b) => b,
            Err(err) => {
                if cancel.is_cancelled() {
                    return Err(AttemptError::Fatal(AppError::cancelled()));
                }
                if err.is_timeout() {
                    return Err(AttemptError::Fatal(AppError::bad_gateway(
                        "The model did not respond in time.",
                    )));
                }
                let drop_err = AppError::bad_gateway(
                    "The provider connection dropped before the response finished.",
                );
                return Err(if full.is_empty() {
                    AttemptError::Transient {
                        error: drop_err,
                        retry_after: None,
                    }
                } else {
                    AttemptError::Fatal(drop_err)
                });
            }
        };
        raw_buf.extend_from_slice(&chunk);
        while let Some(pos) = raw_buf.iter().position(|&b| b == b'\n') {
            let line_bytes: Vec<u8> = raw_buf.drain(..=pos).collect();
            let line = String::from_utf8_lossy(&line_bytes[..line_bytes.len() - 1]);
            if consume_line(&line, &mut full)? {
                return Ok(full);
            }
        }
    }

    if !raw_buf.is_empty() {
        let line = String::from_utf8_lossy(&raw_buf);
        let _ = consume_line(&line, &mut full)?;
    }

    Ok(full)
}

fn retry_delay(attempt: usize, retry_after: Option<u64>) -> Duration {
    if let Some(seconds) = retry_after.filter(|value| *value > 0) {
        return Duration::from_millis(seconds.saturating_mul(1000).min(15_000));
    }
    let base = 600u64.saturating_mul(1u64 << attempt.min(4)).min(8_000);
    let jitter = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|value| u64::from(value.subsec_nanos() % 300))
        .unwrap_or(0);
    Duration::from_millis(base + jitter)
}

async fn request_once(
    client: &reqwest::Client,
    c: &Connection,
    endpoint: &str,
    opts: &RequestOpts<'_>,
    cancel: &CancellationToken,
) -> Result<Value, AttemptError> {
    if cancel.is_cancelled() {
        return Err(AttemptError::Fatal(AppError::cancelled()));
    }

    let url = format!("{}{}", c.base_url, endpoint);
    let headers = request_headers(c, opts.conversation_id).map_err(AttemptError::Fatal)?;
    let deadline = tokio::time::Instant::now() + Duration::from_millis(opts.timeout_ms);
    let mut req = match opts.body {
        Some(payload) => client.post(&url).headers(headers).json(payload),
        None => client.get(&url).headers(headers),
    };
    req = req.timeout(Duration::from_millis(opts.timeout_ms));

    let response = tokio::select! {
        biased;
        _ = cancel.cancelled() => return Err(AttemptError::Fatal(AppError::cancelled())),
        _ = tokio::time::sleep_until(deadline) => {
            return Err(AttemptError::Fatal(AppError::bad_gateway("The model did not respond in time.")));
        }
        res = req.send() => match res {
            Ok(r) => r,
            Err(err) => {
                if cancel.is_cancelled() {
                    return Err(AttemptError::Fatal(AppError::cancelled()));
                }
                if err.is_timeout() {
                    return Err(AttemptError::Fatal(AppError::bad_gateway("The model did not respond in time.")));
                }
                // A dropped connection is worth another try.
                return Err(AttemptError::Transient {
                    error: AppError::bad_gateway(
                        "Could not reach the provider. Check the API URL, key, and network connection.",
                    ),
                    retry_after: None,
                });
            }
        }
    };

    let status = response.status();
    let retry_after = response
        .headers()
        .get("retry-after")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.trim().parse::<u64>().ok());
    let is_sse = response
        .headers()
        .get(CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|ct| ct.to_ascii_lowercase().contains("text/event-stream"));
    let retryable_status = RETRY_STATUS.contains(&status.as_u16());
    let unexpected = || {
        AppError::bad_gateway(format!(
            "The provider returned an unexpected response ({}).",
            status.as_u16()
        ))
    };

    if status.is_success() && is_sse {
        if let Some(cb) = opts.on_event {
            let streamed =
                read_sse_answer(c, response, opts.timeout_ms, deadline, cb, cancel).await?;
            return Ok(json!({ "__streamedText": streamed }));
        }
    }

    let bytes = tokio::select! {
        biased;
        _ = cancel.cancelled() => return Err(AttemptError::Fatal(AppError::cancelled())),
        _ = tokio::time::sleep_until(deadline) => {
            return Err(AttemptError::Fatal(AppError::bad_gateway("The model did not respond in time.")));
        }
        res = response.bytes() => match res {
            Ok(b) => b,
            Err(err) => {
                if cancel.is_cancelled() {
                    return Err(AttemptError::Fatal(AppError::cancelled()));
                }
                if err.is_timeout() {
                    return Err(AttemptError::Fatal(AppError::bad_gateway("The model did not respond in time.")));
                }
                return Err(AttemptError::Transient {
                    error: unexpected(),
                    retry_after,
                });
            }
        }
    };

    let result: Value = match serde_json::from_slice(&bytes) {
        Ok(v) => v,
        Err(_) => {
            if cancel.is_cancelled() {
                return Err(AttemptError::Fatal(AppError::cancelled()));
            }
            let error = unexpected();
            return Err(if retryable_status {
                AttemptError::Transient { error, retry_after }
            } else {
                AttemptError::Fatal(error)
            });
        }
    };

    if !status.is_success() {
        let message = result
            .get("error")
            .and_then(|e| e.get("message"))
            .and_then(|m| m.as_str())
            .filter(|s| !s.is_empty())
            .or_else(|| {
                result
                    .get("message")
                    .and_then(|m| m.as_str())
                    .filter(|s| !s.is_empty())
            })
            .map(str::to_string)
            .unwrap_or_else(|| format!("Provider returned HTTP {}.", status.as_u16()));
        let error = AppError::bad_gateway(redact_api_key(c, message));
        return Err(if retryable_status {
            AttemptError::Transient { error, retry_after }
        } else {
            AttemptError::Fatal(error)
        });
    }

    Ok(result)
}

async fn request(
    client: &reqwest::Client,
    c: &Connection,
    endpoint: &str,
    opts: RequestOpts<'_>,
    cancel: &CancellationToken,
) -> AppResult<Value> {
    let mut attempt = 0usize;
    loop {
        match request_once(client, c, endpoint, &opts, cancel).await {
            Ok(value) => return Ok(value),
            Err(AttemptError::Fatal(error)) => return Err(error),
            Err(AttemptError::Transient { error, retry_after }) => {
                if attempt + 1 >= REQUEST_ATTEMPTS {
                    return Err(error);
                }
                if let Some(cb) = opts.on_event {
                    cb(StreamEvent::Reset);
                }
                let delay = retry_delay(attempt, retry_after);
                attempt += 1;
                tokio::select! {
                    biased;
                    _ = cancel.cancelled() => return Err(AppError::cancelled()),
                    _ = tokio::time::sleep(delay) => {}
                }
            }
        }
    }
}

pub async fn discover_models(
    client: &reqwest::Client,
    connection: &Connection,
    cancel: &CancellationToken,
) -> AppResult<Vec<ModelInfo>> {
    let fallback = || {
        let ids = match connection.provider.as_str() {
            "chatgpt" => ["gpt-5.4", "gpt-5.3-codex"],
            "copilot" => ["gpt-4.1", "gpt-5-mini"],
            _ => ["grok-4", "grok-4-fast-reasoning"],
        };
        ids.into_iter()
            .map(|id| ModelInfo {
                id: id.into(),
                name: id.into(),
            })
            .collect::<Vec<_>>()
    };
    if connection.provider == "chatgpt" {
        return Ok(fallback());
    }
    if connection.provider == "claude-code" {
        return Ok(["sonnet", "opus", "haiku"]
            .into_iter()
            .map(|id| ModelInfo {
                id: id.into(),
                name: id.into(),
            })
            .collect());
    }
    if connection.provider == "antigravity" {
        return Ok(vec![ModelInfo {
            id: "default".into(),
            name: "Antigravity default".into(),
        }]);
    }
    if connection.provider == "google" {
        let data = request(
            client,
            connection,
            "/models?pageSize=100",
            RequestOpts {
                body: None,
                conversation_id: None,
                timeout_ms: DISCOVER_TIMEOUT_MS,
                on_event: None,
            },
            cancel,
        )
        .await?;
        let mut models: Vec<ModelInfo> = data
            .get("models")
            .and_then(|v| v.as_array())
            .into_iter()
            .flatten()
            .filter(|m| {
                m.get("supportedGenerationMethods")
                    .and_then(|v| v.as_array())
                    .is_some_and(|arr| {
                        arr.iter()
                            .any(|item| item.as_str() == Some("generateContent"))
                    })
            })
            .filter_map(|m| {
                let raw_name = m.get("name").and_then(|v| v.as_str())?;
                let id = raw_name
                    .strip_prefix("models/")
                    .unwrap_or(raw_name)
                    .to_string();
                let name = m
                    .get("displayName")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.is_empty())
                    .unwrap_or(raw_name)
                    .to_string();
                Some(ModelInfo { id, name })
            })
            .collect();
        models.sort_by(|a, b| a.id.cmp(&b.id));
        return Ok(models);
    }

    let endpoint = if native_opencode(connection) {
        "/v1/models"
    } else if connection.provider == "anthropic" {
        "/models?limit=100"
    } else {
        "/models"
    };

    let data = request(
        client,
        connection,
        endpoint,
        RequestOpts {
            body: None,
            conversation_id: None,
            timeout_ms: DISCOVER_TIMEOUT_MS,
            on_event: None,
        },
        cancel,
    )
    .await;
    let keyed = matches!(connection.provider.as_str(), "copilot" | "grok");
    if keyed && data.is_err() && !cancel.is_cancelled() {
        return Ok(fallback());
    }
    let data = data?;
    let is_native_oc = native_opencode(connection);
    let mut models: Vec<ModelInfo> = data
        .get("data")
        .and_then(|v| v.as_array())
        .into_iter()
        .flatten()
        .filter_map(|m| {
            let id = m.get("id").and_then(|v| v.as_str())?;
            if keyed
                && (m["model_picker_enabled"] == false
                    || m.pointer("/policy/state").is_some_and(|v| v != "enabled"))
            {
                return None;
            }
            let type_ok = !is_native_oc
                || matches!(
                    m.get("type").and_then(|v| v.as_str()),
                    None | Some("") | Some("chat")
                );
            if !type_ok || excluded_model_re().is_match(id) {
                return None;
            }
            let name = m
                .get("display_name")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .or_else(|| {
                    if is_native_oc {
                        m.get("name")
                            .and_then(|v| v.as_str())
                            .filter(|s| !s.is_empty())
                    } else {
                        None
                    }
                })
                .unwrap_or(id)
                .to_string();
            Some(ModelInfo {
                id: id.to_string(),
                name,
            })
        })
        .collect();
    models.sort_by(|a, b| a.id.cmp(&b.id));
    Ok(models)
}

/// Which providers can receive a PDF as a native document. Everything else gets
/// the document's extracted text instead, so a selected file never makes a
/// whole request fail: OpenAI-compatible servers, gateways, and OpenCode accept
/// images but not PDF file parts.
pub fn accepts_native_pdf(c: &Connection) -> bool {
    matches!(c.provider.as_str(), "openai" | "anthropic" | "google")
}

fn openai_content(message: &ChatMessage) -> Value {
    if message.attachments.is_empty() {
        return Value::String(message.content.clone());
    }
    let mut parts = Vec::new();
    if !message.content.trim().is_empty() {
        parts.push(json!({ "type": "text", "text": message.content }));
    }
    for f in &message.attachments {
        let data = format!("data:{};base64,{}", f.mime, f.data);
        if f.mime == "application/pdf" {
            parts.push(json!({
                "type": "file",
                "file": { "filename": f.name, "file_data": data },
            }));
        } else {
            parts.push(json!({
                "type": "image_url",
                "image_url": { "url": data },
            }));
        }
    }
    Value::Array(parts)
}

fn anthropic_content(message: &ChatMessage) -> Value {
    if message.attachments.is_empty() {
        return Value::String(message.content.clone());
    }
    let mut parts = Vec::new();
    if !message.content.trim().is_empty() {
        parts.push(json!({ "type": "text", "text": message.content }));
    }
    for f in &message.attachments {
        let block_type = if f.mime == "application/pdf" {
            "document"
        } else {
            "image"
        };
        parts.push(json!({
            "type": block_type,
            "source": {
                "type": "base64",
                "media_type": f.mime,
                "data": f.data,
            },
        }));
    }
    Value::Array(parts)
}

fn gemini_content(message: &ChatMessage) -> Value {
    let role = if message.role == "assistant" {
        "model"
    } else {
        "user"
    };
    let mut parts = vec![json!({ "text": message.content })];
    for f in &message.attachments {
        parts.push(json!({
            "inlineData": {
                "mimeType": f.mime,
                "data": f.data,
            },
        }));
    }
    json!({ "role": role, "parts": parts })
}

fn encode_uri_component(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.as_bytes() {
        let unescaped = matches!(
            *byte,
            b'A'..=b'Z'
                | b'a'..=b'z'
                | b'0'..=b'9'
                | b'-'
                | b'_'
                | b'.'
                | b'!'
                | b'~'
                | b'*'
                | b'\''
                | b'('
                | b')'
        );
        if unescaped {
            out.push(*byte as char);
        } else {
            out.push_str(&format!("%{:02X}", byte));
        }
    }
    out
}

fn is_truthy(v: Option<&Value>) -> bool {
    match v {
        None | Some(Value::Null) | Some(Value::Bool(false)) => false,
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0) != 0.0,
        Some(Value::String(s)) => !s.is_empty(),
        _ => true,
    }
}

fn extract_json_answer(provider: &str, result: &Value) -> Option<String> {
    if provider == "anthropic" {
        result.get("content").and_then(|v| v.as_array()).map(|arr| {
            arr.iter()
                .filter(|b| b.get("type").and_then(|t| t.as_str()) == Some("text"))
                .filter_map(|b| b.get("text").and_then(|t| t.as_str()))
                .collect::<Vec<_>>()
                .join("\n")
        })
    } else if provider == "google" {
        result
            .get("candidates")
            .and_then(|c| c.as_array())
            .and_then(|c| c.first())
            .and_then(|c| c.get("content"))
            .and_then(|c| c.get("parts"))
            .and_then(|p| p.as_array())
            .map(|parts| {
                parts
                    .iter()
                    .filter(|p| !is_truthy(p.get("thought")))
                    .filter_map(|p| p.get("text").and_then(|t| t.as_str()))
                    .collect::<Vec<_>>()
                    .join("\n")
            })
    } else {
        let content = result
            .get("choices")
            .and_then(|c| c.as_array())
            .and_then(|c| c.first())
            .and_then(|c| c.get("message"))
            .and_then(|m| m.get("content"));
        match content {
            Some(Value::String(s)) => Some(s.clone()),
            Some(Value::Array(arr)) => Some(
                arr.iter()
                    .filter_map(|p| p.get("text").and_then(|t| t.as_str()))
                    .collect::<Vec<_>>()
                    .join("\n"),
            ),
            _ => None,
        }
    }
}

#[derive(Default)]
pub(crate) struct GenerateOpts<'a> {
    pub test: bool,
    pub conversation_id: Option<&'a str>,
    pub on_event: Option<&'a StreamCallback>,
}

async fn generate_once(
    client: &reqwest::Client,
    connection: &Connection,
    system: &str,
    messages: &[ChatMessage],
    opts: &GenerateOpts<'_>,
    cancel: &CancellationToken,
) -> AppResult<String> {
    let model = &connection.model;
    let _ = USAGE.try_with(|scope| scope.borrow_mut().push((0, 0)));
    if matches!(connection.provider.as_str(), "antigravity" | "claude-code") {
        return crate::cli::generate(connection, system, messages, cancel).await;
    }
    let stream = opts.on_event.is_some() && !opts.test;
    let result = if connection.provider == "chatgpt" {
        let mut input = vec![json!({"role":"developer","content":system})];
        for m in messages {
            let content = if m.attachments.is_empty() {
                json!(m.content)
            } else {
                let mut parts = vec![json!({"type":"input_text","text":m.content})];
                parts.extend(m.attachments.iter().map(|a|json!({"type":"input_image","image_url":format!("data:{};base64,{}",a.mime,a.data)})));
                Value::Array(parts)
            };
            input.push(json!({"role":m.role,"content":content}));
        }
        let body = json!({"model":model,"store":false,"stream":true,"input":input,"include":["reasoning.encrypted_content"]});
        let noop: StreamCallback = Arc::new(|_| {});
        request(
            client,
            connection,
            "/responses",
            RequestOpts {
                body: Some(&body),
                conversation_id: None,
                timeout_ms: GENERATE_TIMEOUT_MS,
                on_event: Some(opts.on_event.unwrap_or(&noop)),
            },
            cancel,
        )
        .await?
    } else if connection.provider == "anthropic" {
        let msgs: Vec<Value> = messages
            .iter()
            .map(|m| json!({ "role": m.role, "content": anthropic_content(m) }))
            .collect();
        let mut body = json!({
            "model": model,
            "system": system,
            "max_tokens": if opts.test { 128 } else { 8192 },
            "messages": msgs,
        });
        if stream {
            body.as_object_mut()
                .unwrap()
                .insert("stream".to_string(), json!(true));
        }
        request(
            client,
            connection,
            "/messages",
            RequestOpts {
                body: Some(&body),
                conversation_id: None,
                timeout_ms: GENERATE_TIMEOUT_MS,
                on_event: if stream { opts.on_event } else { None },
            },
            cancel,
        )
        .await?
    } else if connection.provider == "google" {
        let stripped = model.strip_prefix("models/").unwrap_or(model);
        let method = if stream {
            "streamGenerateContent?alt=sse"
        } else {
            "generateContent"
        };
        let endpoint = format!("/models/{}:{method}", encode_uri_component(stripped));
        let contents: Vec<Value> = messages.iter().map(gemini_content).collect();
        let body = json!({
            "systemInstruction": { "parts": [{ "text": system }] },
            "contents": contents,
            "generationConfig": { "maxOutputTokens": if opts.test { 512 } else { 8192 } },
        });
        request(
            client,
            connection,
            &endpoint,
            RequestOpts {
                body: Some(&body),
                conversation_id: None,
                timeout_ms: GENERATE_TIMEOUT_MS,
                on_event: if stream { opts.on_event } else { None },
            },
            cancel,
        )
        .await?
    } else {
        let endpoint = if native_opencode(connection) {
            "/openai/v1/chat/completions"
        } else {
            "/chat/completions"
        };
        let mut msgs = vec![json!({ "role": "system", "content": system })];
        for m in messages {
            msgs.push(json!({ "role": m.role, "content": openai_content(m) }));
        }
        let mut body = json!({
            "model": model,
            "messages": msgs,
        });
        if stream {
            body.as_object_mut()
                .unwrap()
                .insert("stream".to_string(), json!(true));
        }
        if stream && connection.provider == "openai" {
            body["stream_options"] = json!({"include_usage":true});
        }
        if opts.test {
            let map = body.as_object_mut().unwrap();
            if connection.provider == "openai" {
                map.insert("max_completion_tokens".to_string(), json!(512));
            } else {
                let limit = if is_opencode(connection) { 1024 } else { 128 };
                map.insert("max_tokens".to_string(), json!(limit));
            }
        }
        request(
            client,
            connection,
            endpoint,
            RequestOpts {
                body: Some(&body),
                conversation_id: opts.conversation_id,
                timeout_ms: GENERATE_TIMEOUT_MS,
                on_event: if stream { opts.on_event } else { None },
            },
            cancel,
        )
        .await?
    };

    account(&result);
    let answer = if let Some(streamed) = result.get("__streamedText").and_then(Value::as_str) {
        Some(streamed.to_string())
    } else {
        let extracted = extract_json_answer(&connection.provider, &result);
        if stream {
            if let Some(ref text) = extracted {
                if !text.trim().is_empty() {
                    if let Some(cb) = opts.on_event {
                        cb(StreamEvent::Delta(text.clone()));
                    }
                }
            }
        }
        extracted
    };

    let trimmed = answer.as_deref().map(str::trim).filter(|s| !s.is_empty());
    match trimmed {
        Some(text) => Ok(text.to_string()),
        None => Err(AppError::bad_gateway(
            "The model returned an empty response. Check that the selected model supports text generation.",
        )),
    }
}

const EMPTY_ANSWER: &str = "The model returned an empty response";

/// Reasoning models occasionally spend their whole budget internally and answer
/// with nothing. Retrying once turns that one-off into a normal reply instead of
/// an error the learner has to notice and resend.
pub async fn generate(
    client: &reqwest::Client,
    connection: &Connection,
    system: &str,
    messages: &[ChatMessage],
    test: bool,
    conversation_id: Option<&str>,
    cancel: &CancellationToken,
) -> AppResult<String> {
    generate_with_stream(
        client,
        connection,
        system,
        messages,
        GenerateOpts {
            test,
            conversation_id,
            on_event: None,
        },
        cancel,
    )
    .await
}

pub(crate) async fn generate_with_stream(
    client: &reqwest::Client,
    connection: &Connection,
    system: &str,
    messages: &[ChatMessage],
    opts: GenerateOpts<'_>,
    cancel: &CancellationToken,
) -> AppResult<String> {
    match generate_once(client, connection, system, messages, &opts, cancel).await {
        Ok(answer) => Ok(answer),
        Err(error)
            if !opts.test && !cancel.is_cancelled() && error.message.starts_with(EMPTY_ANSWER) =>
        {
            if let Some(cb) = opts.on_event {
                cb(StreamEvent::Reset);
            }
            generate_once(client, connection, system, messages, &opts, cancel).await
        }
        Err(error) => Err(error),
    }
}

pub async fn connect(
    client: &reqwest::Client,
    storage: &Storage,
    input: &Value,
    cancel: &CancellationToken,
) -> AppResult<PublicConnection> {
    let settings = storage.settings()?;
    let requested_id = input
        .get("id")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty());
    let previous = match requested_id {
        Some(id) => {
            let found = settings.connections.iter().find(|c| c.id == id);
            if found.is_none() {
                return Err(AppError::not_found("Connection not found."));
            }
            found
        }
        None => None,
    };

    let c = normalize_connection(input, previous, true)?;
    let authorized = crate::subscriptions::Accounts::default()
        .authorize(storage, client, c.clone())
        .await?;
    let should_test = input.get("test").and_then(|v| v.as_bool()) != Some(false);
    if should_test {
        let test_msg = [ChatMessage {
            role: "user".to_string(),
            content: "Say OK.".to_string(),
            attachments: Vec::new(),
        }];
        generate(
            client,
            &authorized,
            "You are testing a connection. Reply with OK.",
            &test_msg,
            true,
            None,
            cancel,
        )
        .await?;
    }

    // Reread and update atomically under the settings lock.
    storage.update_settings(|fresh| {
        fresh.connections.retain(|v| v.id != c.id);
        fresh.connections.push(c.clone());
        fresh.active_connection = Some(c.id.clone());
        Ok(())
    })?;
    Ok(public_connection(&c))
}

pub fn activate_connection(storage: &Storage, connection_id: &str) -> AppResult<Value> {
    storage.update_settings(|settings| {
        if !settings.connections.iter().any(|c| c.id == connection_id) {
            return Err(AppError::not_found("Connection not found."));
        }
        settings.active_connection = Some(connection_id.to_string());
        Ok(())
    })?;
    get_connections(storage)
}

pub fn delete_connection(storage: &Storage, connection_id: &str) -> AppResult<Value> {
    storage.update_settings(|settings| {
        settings.connections.retain(|c| c.id != connection_id);
        if settings.active_connection.as_deref() == Some(connection_id) {
            settings.active_connection = settings.connections.first().map(|c| c.id.clone());
        }
        Ok(())
    })?;
    get_connections(storage)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::Settings;
    use crate::tutor::{run_planner, run_tutor};
    use std::sync::{Arc, Mutex};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    fn test_client() -> reqwest::Client {
        reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .unwrap()
    }

    fn temp_dir(label: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("accel-{label}-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[derive(Clone)]
    struct RecordedRequest {
        method: String,
        path: String,
        headers: Vec<(String, String)>,
        body: String,
    }

    impl RecordedRequest {
        fn header(&self, name: &str) -> Option<&str> {
            let lower = name.to_ascii_lowercase();
            self.headers
                .iter()
                .find(|(k, _)| k.to_ascii_lowercase() == lower)
                .map(|(_, v)| v.as_str())
        }
    }

    async fn read_http_request(socket: &mut tokio::net::TcpStream) -> Option<RecordedRequest> {
        let mut buf = Vec::new();
        let mut tmp = [0u8; 4096];
        let header_end;
        loop {
            let n = socket.read(&mut tmp).await.ok()?;
            if n == 0 {
                return None;
            }
            buf.extend_from_slice(&tmp[..n]);
            if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                header_end = pos + 4;
                break;
            }
        }
        let head = String::from_utf8_lossy(&buf[..header_end - 4]);
        let mut lines = head.split("\r\n");
        let first = lines.next()?;
        let mut parts = first.split_whitespace();
        let method = parts.next()?.to_string();
        let path = parts.next()?.to_string();
        let mut headers = Vec::new();
        let mut content_length = 0usize;
        for line in lines {
            if let Some((k, v)) = line.split_once(':') {
                let key = k.trim().to_string();
                let val = v.trim().to_string();
                if key.eq_ignore_ascii_case("content-length") {
                    content_length = val.parse().unwrap_or(0);
                }
                headers.push((key, val));
            }
        }
        while buf.len() - header_end < content_length {
            let n = socket.read(&mut tmp).await.ok()?;
            if n == 0 {
                break;
            }
            buf.extend_from_slice(&tmp[..n]);
        }
        let body_bytes = &buf[header_end..header_end + content_length];
        Some(RecordedRequest {
            method,
            path,
            headers,
            body: String::from_utf8_lossy(body_bytes).into_owned(),
        })
    }

    async fn spawn_mock_server<F>(handler: F) -> String
    where
        F: Fn(RecordedRequest) -> (u16, Value) + Send + Sync + 'static,
    {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let handler = Arc::new(handler);
        tokio::spawn(async move {
            loop {
                let Ok((mut socket, _)) = listener.accept().await else {
                    break;
                };
                let handler = handler.clone();
                tokio::spawn(async move {
                    if let Some(req) = read_http_request(&mut socket).await {
                        let (status, val) = handler(req);
                        let body = serde_json::to_vec(&val).unwrap();
                        let resp = format!(
                            "HTTP/1.1 {status} OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                            body.len()
                        );
                        let _ = socket.write_all(resp.as_bytes()).await;
                        let _ = socket.write_all(&body).await;
                    }
                });
            }
        });
        format!("http://127.0.0.1:{}", addr.port())
    }

    #[tokio::test]
    async fn provider_adapters_discover_and_generate_with_correct_formats() {
        let calls = Arc::new(Mutex::new(Vec::<RecordedRequest>::new()));
        let calls_ref = calls.clone();
        let base = spawn_mock_server(move |req| {
            calls_ref.lock().unwrap().push(req.clone());
            if req.path.starts_with("/anthropic") {
                if req.method == "GET" {
                    return (
                        200,
                        json!({ "data": [{ "id": "claude-test", "display_name": "Claude" }] }),
                    );
                }
                return (
                    200,
                    json!({ "content": [{ "type": "text", "text": "Anthropic reply" }] }),
                );
            }
            if req.path.starts_with("/google") {
                if req.method == "GET" {
                    return (
                        200,
                        json!({
                            "models": [{
                                "name": "models/gemini-test",
                                "supportedGenerationMethods": ["generateContent"],
                            }]
                        }),
                    );
                }
                return (
                    200,
                    json!({
                        "candidates": [{
                            "content": {
                                "parts": [
                                    { "thought": true, "text": "Hidden reasoning" },
                                    { "text": "Gemini reply" },
                                ]
                            }
                        }]
                    }),
                );
            }
            if req.method == "GET" {
                return (
                    200,
                    json!({ "data": [{ "id": "gpt-test" }, { "id": "text-embedding-test" }] }),
                );
            }
            (
                200,
                json!({ "choices": [{ "message": { "content": "OpenAI reply" } }] }),
            )
        })
        .await;

        let client = test_client();
        let cancel = CancellationToken::new();
        let user_msg = [ChatMessage {
            role: "user".to_string(),
            content: "hello".to_string(),
            attachments: Vec::new(),
        }];

        let mut openai = normalize_connection(
            &json!({ "provider": "openai", "apiKey": "fake", "model": "gpt-test" }),
            None,
            true,
        )
        .unwrap();
        openai.base_url = format!("{base}/openai");
        let openai_models = discover_models(&client, &openai, &cancel).await.unwrap();
        assert_eq!(
            openai_models.into_iter().map(|m| m.id).collect::<Vec<_>>(),
            vec!["gpt-test"]
        );
        assert_eq!(
            generate(&client, &openai, "system", &user_msg, false, None, &cancel)
                .await
                .unwrap(),
            "OpenAI reply"
        );
        assert_eq!(
            calls
                .lock()
                .unwrap()
                .last()
                .unwrap()
                .header("authorization"),
            Some("Bearer fake")
        );

        let mut anthropic = normalize_connection(
            &json!({ "provider": "anthropic", "apiKey": "fake", "model": "claude-test" }),
            None,
            true,
        )
        .unwrap();
        anthropic.base_url = format!("{base}/anthropic");
        assert_eq!(
            discover_models(&client, &anthropic, &cancel).await.unwrap()[0].id,
            "claude-test"
        );
        assert_eq!(
            generate(&client, &anthropic, "system", &user_msg, false, None, &cancel)
                .await
                .unwrap(),
            "Anthropic reply"
        );
        {
            let guard = calls.lock().unwrap();
            let last = guard.last().unwrap();
            let payload: Value = serde_json::from_str(&last.body).unwrap();
            assert_eq!(payload["system"], "system");
            assert_eq!(last.header("x-api-key"), Some("fake"));
        }

        let mut google = normalize_connection(
            &json!({ "provider": "google", "apiKey": "fake", "model": "gemini-test" }),
            None,
            true,
        )
        .unwrap();
        google.base_url = format!("{base}/google");
        assert_eq!(
            discover_models(&client, &google, &cancel).await.unwrap()[0].id,
            "gemini-test"
        );
        assert_eq!(
            generate(&client, &google, "system", &user_msg, false, None, &cancel)
                .await
                .unwrap(),
            "Gemini reply"
        );
        {
            let guard = calls.lock().unwrap();
            let last = guard.last().unwrap();
            let payload: Value = serde_json::from_str(&last.body).unwrap();
            assert_eq!(payload["contents"][0]["parts"][0]["text"], "hello");
            assert_eq!(last.header("x-goog-api-key"), Some("fake"));
        }

        let local = normalize_connection(
            &json!({ "provider": "custom", "baseUrl": "http://127.0.0.1:1234", "model": "local" }),
            None,
            true,
        )
        .unwrap();
        assert_eq!(local.base_url, "http://127.0.0.1:1234/v1");
        assert_eq!(local.api_key, "");
    }

    #[tokio::test]
    async fn opencode_endpoints_and_conversation_scoped_session_headers() {
        let dir = temp_dir("opencode");
        let storage = Storage::new(&dir).unwrap();
        let requests = Arc::new(Mutex::new(Vec::<RecordedRequest>::new()));
        let req_ref = requests.clone();

        let base = spawn_mock_server(move |req| {
            req_ref.lock().unwrap().push(req.clone());
            if req.path.starts_with("/oc") {
                assert_eq!(req.header("authorization"), Some("Bearer fake-key"));
                assert!(req
                    .header("user-agent")
                    .is_some_and(|ua| ua.starts_with("accel/")));
                match req.header("x-opencode-session") {
                    None => {
                        return (
                            400,
                            json!({ "error": { "message": "Request is missing x-opencode-session" } }),
                        )
                    }
                    Some(ses) => {
                        assert!(ses.starts_with("ses_") && ses.len() == 68);
                        assert!(ses[4..].chars().all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase()));
                    }
                }
            }
            if req.method == "GET" {
                return (
                    200,
                    json!({
                        "data": [
                            { "id": "model-test", "name": "Test Model", "type": "chat" },
                            { "id": "decision-test", "type": "decision" },
                        ]
                    }),
                );
            }
            (
                200,
                json!({
                    "choices": [{
                        "message": {
                            "content": serde_json::to_string(&json!({
                                "reply": "Hello",
                                "curriculum": null,
                                "knowledge": [],
                            })).unwrap()
                        }
                    }]
                }),
            )
        })
        .await;

        let client = test_client();
        let cancel = CancellationToken::new();
        for (provider, expected_base) in [
            ("opencode-go", "https://opencode.ai/inference/go"),
            ("opencode", "https://opencode.ai/inference"),
        ] {
            let mut c = normalize_connection(
                &json!({ "provider": provider, "apiKey": "fake-key", "model": "model-test" }),
                None,
                true,
            )
            .unwrap();
            assert_eq!(c.base_url, expected_base);
            c.base_url = format!("{base}/oc");
            let models = discover_models(&client, &c, &cancel).await.unwrap();
            assert_eq!(
                models,
                vec![ModelInfo {
                    id: "model-test".into(),
                    name: "Test Model".into()
                }]
            );
            assert_eq!(
                requests.lock().unwrap().last().unwrap().path,
                "/oc/v1/models"
            );
            generate(
                &client,
                &c,
                "sys",
                &[ChatMessage {
                    role: "user".into(),
                    content: "Say OK.".into(),
                    attachments: Vec::new(),
                }],
                true,
                None,
                &cancel,
            )
            .await
            .unwrap();
            assert_eq!(
                requests.lock().unwrap().last().unwrap().path,
                "/oc/openai/v1/chat/completions"
            );
        }

        // Persist a custom connection routed to mock server to test connect() + conversation routing.
        let mut c = normalize_connection(
            &json!({ "provider": "opencode-go", "apiKey": "fake-key", "model": "model-test" }),
            None,
            true,
        )
        .unwrap();
        c.base_url = format!("{base}/oc");
        storage
            .save_settings(&Settings {
                extra: Default::default(),
                connections: vec![c.clone()],
                active_connection: Some(c.id.clone()),
            })
            .unwrap();
        let c = selected_connection(&storage).unwrap();

        let route = || {
            requests
                .lock()
                .unwrap()
                .last()
                .unwrap()
                .header("x-opencode-session")
                .map(str::to_string)
        };

        generate(
            &client,
            &c,
            "sys",
            &[ChatMessage {
                role: "user".into(),
                content: "Hi".into(),
                attachments: Vec::new(),
            }],
            true,
            None,
            &cancel,
        )
        .await
        .unwrap();
        let test_route = route().unwrap();

        let project = storage.create(Some("Linear Algebra")).unwrap();
        let lesson = project
            .save_curriculum(json!([{ "title": "Vectors", "lessons": [{ "title": "Span" }] }]))
            .unwrap()[0]
            .lessons[0]
            .clone();
        let session = project
            .new_session(Some(&lesson.id), Some("learn"))
            .unwrap();
        run_tutor(
            &client,
            &project,
            &c,
            &session.id,
            &json!({ "message": "Teach me" }),
            &cancel,
        )
        .await
        .unwrap();
        let tutor_route = route().unwrap();
        assert_ne!(tutor_route, test_route);

        let reopened = storage.project(project.id()).unwrap();
        run_tutor(
            &client,
            &reopened,
            &c,
            &session.id,
            &json!({ "message": "Continue" }),
            &cancel,
        )
        .await
        .unwrap();
        assert_eq!(route().unwrap(), tutor_route);

        let another = project
            .new_session(Some(&lesson.id), Some("practice"))
            .unwrap();
        run_tutor(
            &client,
            &project,
            &c,
            &another.id,
            &json!({ "message": "Practice" }),
            &cancel,
        )
        .await
        .unwrap();
        assert_ne!(route().unwrap(), tutor_route);

        run_planner(&client, &project, &c, Some("Plan vectors"), false, &cancel)
            .await
            .unwrap();
        let planner_route = route().unwrap();
        assert_ne!(planner_route, tutor_route);

        let reopened2 = storage.project(project.id()).unwrap();
        run_planner(
            &client,
            &reopened2,
            &c,
            Some("Continue planning"),
            false,
            &cancel,
        )
        .await
        .unwrap();
        assert_eq!(route().unwrap(), planner_route);

        project.clear_planner().unwrap();
        run_planner(&client, &project, &c, Some("New plan"), false, &cancel)
            .await
            .unwrap();
        assert_ne!(route().unwrap(), planner_route);

        let other = storage.create(Some("Another subject")).unwrap();
        run_planner(&client, &other, &c, Some("New plan"), false, &cancel)
            .await
            .unwrap();
        assert_ne!(route().unwrap(), planner_route);

        // Legacy custom OpenCode URL matches is_opencode; unrelated custom hosts do not.
        let legacy = normalize_connection(
            &json!({
                "provider": "custom",
                "baseUrl": "https://opencode.ai/zen/go/v1",
                "apiKey": "fake-key",
                "model": "model-test",
            }),
            None,
            true,
        )
        .unwrap();
        assert!(is_opencode(&legacy));
        let h1 = request_headers(&legacy, Some("conversation")).unwrap();
        let h2 = request_headers(&legacy, Some("conversation")).unwrap();
        assert_eq!(h1.get("x-opencode-session"), h2.get("x-opencode-session"));

        let local = normalize_connection(
            &json!({
                "provider": "custom",
                "baseUrl": format!("{base}/local/v1"),
                "model": "local",
            }),
            None,
            true,
        )
        .unwrap();
        assert!(!is_opencode(&local));
        generate(
            &client,
            &local,
            "system",
            &[ChatMessage {
                role: "user".into(),
                content: "Hi".into(),
                attachments: Vec::new(),
            }],
            false,
            Some("conversation"),
            &cancel,
        )
        .await
        .unwrap();
        assert!(route().is_none());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn error_redacts_api_key_and_connect_persists_without_exposing_key() {
        let dir = temp_dir("connect");
        let storage = Storage::new(&dir).unwrap();
        let base = spawn_mock_server(|req| {
            if req.path == "/fail/chat/completions" {
                return (
                    401,
                    json!({ "error": { "message": "Invalid token super-secret-key provided" } }),
                );
            }
            (
                200,
                json!({ "choices": [{ "message": { "content": "OK" } }] }),
            )
        })
        .await;

        let client = test_client();
        let cancel = CancellationToken::new();

        let err = connect(
            &client,
            &storage,
            &json!({
                "provider": "custom",
                "baseUrl": format!("{base}/fail"),
                "apiKey": "super-secret-key",
                "model": "m",
            }),
            &cancel,
        )
        .await
        .unwrap_err();
        assert_eq!(err.status, 502);
        assert!(!err.message.contains("super-secret-key"));
        assert!(err.message.contains("[redacted]"));

        let pub_conn = connect(
            &client,
            &storage,
            &json!({
                "provider": "custom",
                "baseUrl": format!("{base}/ok"),
                "apiKey": "super-secret-key",
                "model": "m",
            }),
            &cancel,
        )
        .await
        .unwrap();
        assert!(pub_conn.has_key);
        let json_pub = serde_json::to_string(&get_connections(&storage).unwrap()).unwrap();
        assert!(!json_pub.contains("super-secret-key"));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn normalize_connection_validation_and_connection_lifecycle() {
        let dir = temp_dir("lifecycle");
        let storage = Storage::new(&dir).unwrap();

        assert_eq!(selected_connection(&storage).unwrap_err().status, 409);
        assert!(normalize_connection(&json!({ "provider": "unknown" }), None, true).is_err());
        assert!(normalize_connection(
            &json!({ "provider": "openai", "model": "gpt-4o" }),
            None,
            true
        )
        .is_err());
        assert!(normalize_connection(
            &json!({ "provider": "openai", "apiKey": "bad\nkey", "model": "gpt-4o" }),
            None,
            true
        )
        .is_err());
        assert!(normalize_connection(
            &json!({ "provider": "custom", "baseUrl": "https://user:pass@example.com/v1", "model": "x" }),
            None,
            true
        )
        .is_err());
        assert!(normalize_connection(
            &json!({ "provider": "custom", "baseUrl": "ftp://example.com/v1", "model": "x" }),
            None,
            true
        )
        .is_err());

        let c1 = normalize_connection(
            &json!({ "provider": "custom", "baseUrl": "http://127.0.0.1:11434/", "model": "m1" }),
            None,
            true,
        )
        .unwrap();
        assert_eq!(c1.base_url, "http://127.0.0.1:11434/v1");
        let c2 = normalize_connection(
            &json!({ "provider": "custom", "baseUrl": "http://127.0.0.1:1234/v1/", "model": "m2" }),
            None,
            true,
        )
        .unwrap();
        storage
            .save_settings(&Settings {
                extra: Default::default(),
                connections: vec![c1.clone(), c2.clone()],
                active_connection: Some(c1.id.clone()),
            })
            .unwrap();

        assert_eq!(
            activate_connection(&storage, "missing").unwrap_err().status,
            404
        );
        activate_connection(&storage, &c2.id).unwrap();
        assert_eq!(selected_connection(&storage).unwrap().id, c2.id);

        delete_connection(&storage, &c2.id).unwrap();
        assert_eq!(selected_connection(&storage).unwrap().id, c1.id);
        delete_connection(&storage, &c1.id).unwrap();
        assert_eq!(selected_connection(&storage).unwrap_err().status, 409);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn multimodal_payload_builders_format_pdf_and_images_correctly() {
        let msg = ChatMessage {
            role: "user".into(),
            content: "Check these".into(),
            attachments: vec![
                Attachment {
                    mime: "application/pdf".into(),
                    name: "notes.pdf".into(),
                    data: "JVBERi0=".into(),
                },
                Attachment {
                    mime: "image/png".into(),
                    name: "diag.png".into(),
                    data: "iVBORw==".into(),
                },
            ],
        };
        let oa = openai_content(&msg);
        assert_eq!(oa[0]["type"], "text");
        assert_eq!(oa[1]["type"], "file");
        assert_eq!(oa[1]["file"]["filename"], "notes.pdf");
        assert_eq!(oa[2]["type"], "image_url");

        let ant = anthropic_content(&msg);
        assert_eq!(ant[1]["type"], "document");
        assert_eq!(ant[2]["type"], "image");
        assert_eq!(ant[1]["source"]["media_type"], "application/pdf");

        let gem = gemini_content(&msg);
        assert_eq!(gem["role"], "user");
        assert_eq!(gem["parts"][1]["inlineData"]["mimeType"], "application/pdf");
        assert_eq!(gem["parts"][2]["inlineData"]["mimeType"], "image/png");
    }

    #[tokio::test]
    async fn generate_respects_pre_cancelled_token() {
        let client = test_client();
        let cancel = CancellationToken::new();
        cancel.cancel();
        let c = normalize_connection(
            &json!({ "provider": "custom", "baseUrl": "http://127.0.0.1:1/v1", "model": "m" }),
            None,
            true,
        )
        .unwrap();
        let err = generate(
            &client,
            &c,
            "sys",
            &[ChatMessage {
                role: "user".into(),
                content: "hi".into(),
                attachments: Vec::new(),
            }],
            false,
            None,
            &cancel,
        )
        .await
        .unwrap_err();
        assert_eq!(err.status, 499);
    }

    #[tokio::test]
    async fn sse_streaming_and_api_key_ascii_validation() {
        let bad = normalize_connection(
            &json!({ "provider": "openai", "apiKey": "bad\u{2014}key", "model": "gpt-test" }),
            None,
            false,
        )
        .unwrap_err();
        assert_eq!(bad.status, 400);

        async fn sse_openai() -> impl axum::response::IntoResponse {
            (
                axum::http::StatusCode::OK,
                [(axum::http::header::CONTENT_TYPE, "text/event-stream")],
                "data: {\"choices\":[{\"delta\":{\"content\":\"Hel\"}}]}\n\ndata: {\"choices\":[{\"delta\":{\"content\":\"lo\"}}]}\n\ndata: [DONE]\n\n",
            )
        }
        async fn sse_anthropic() -> impl axum::response::IntoResponse {
            (
                axum::http::StatusCode::OK,
                [(axum::http::header::CONTENT_TYPE, "text/event-stream")],
                "event: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"index\":0,\"delta\":{\"type\":\"text_delta\",\"text\":\"Ant\"}}\n\n",
            )
        }
        async fn sse_gemini() -> impl axum::response::IntoResponse {
            (
                axum::http::StatusCode::OK,
                [(axum::http::header::CONTENT_TYPE, "text/event-stream")],
                "data: {\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"Gem\"}]}}]}\n\n",
            )
        }

        let app = axum::Router::new()
            .route("/v1/chat/completions", axum::routing::post(sse_openai))
            .route("/v1/messages", axum::routing::post(sse_anthropic))
            .route(
                "/v1/models/g1:streamGenerateContent",
                axum::routing::post(sse_gemini),
            );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let (tx, rx) = tokio::sync::oneshot::channel::<()>();
        tokio::spawn(async move {
            let _ = axum::serve(listener, app)
                .with_graceful_shutdown(async {
                    let _ = rx.await;
                })
                .await;
        });

        let base = format!("http://127.0.0.1:{}/v1", addr.port());
        let client = test_client();
        let cancel = CancellationToken::new();
        let deltas = Arc::new(Mutex::new(Vec::new()));
        let deltas_cb = deltas.clone();
        let cb: StreamCallback = Arc::new(move |ev| {
            if let StreamEvent::Delta(d) = ev {
                deltas_cb.lock().unwrap().push(d);
            }
        });
        let msg = vec![ChatMessage {
            role: "user".into(),
            content: "hi".into(),
            attachments: Vec::new(),
        }];

        let mut c = normalize_connection(
            &json!({ "provider": "custom", "baseUrl": base, "model": "m" }),
            None,
            false,
        )
        .unwrap();
        let reply = generate_with_stream(
            &client,
            &c,
            "sys",
            &msg,
            GenerateOpts {
                on_event: Some(&cb),
                ..Default::default()
            },
            &cancel,
        )
        .await
        .unwrap();
        assert_eq!(reply, "Hello");
        assert_eq!(*deltas.lock().unwrap(), vec!["Hel", "lo"]);

        c.provider = "anthropic".into();
        c.api_key = "sk-ant".into();
        deltas.lock().unwrap().clear();
        let reply = generate_with_stream(
            &client,
            &c,
            "sys",
            &msg,
            GenerateOpts {
                on_event: Some(&cb),
                ..Default::default()
            },
            &cancel,
        )
        .await
        .unwrap();
        assert_eq!(reply, "Ant");

        c.provider = "google".into();
        c.model = "g1".into();
        deltas.lock().unwrap().clear();
        let reply = generate_with_stream(
            &client,
            &c,
            "sys",
            &msg,
            GenerateOpts {
                on_event: Some(&cb),
                ..Default::default()
            },
            &cancel,
        )
        .await
        .unwrap();
        assert_eq!(reply, "Gem");

        let _ = tx.send(());
    }
}

#[tokio::test]
async fn token_usage_formats() {
    USAGE
        .scope(std::cell::RefCell::new(vec![(0, 0)]), async {
            account(&json!({"usage":{"prompt_tokens":10,"completion_tokens":1}}));
            account(&json!({"usageMetadata":{"promptTokenCount":11,"candidatesTokenCount":2}}));
            account(
                &json!({"usage":{"input_tokens":8,"cache_read_input_tokens":5,"output_tokens":3}}),
            );
            USAGE.with(|v| assert_eq!(v.borrow()[0], (13, 3)));
        })
        .await
}
