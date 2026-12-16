use crate::{
    error::{AppError, AppResult},
    models::ChatMessage,
    storage::Connection,
};
use serde_json::{json, Value};
use std::process::Stdio;
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    process::{ChildStdin, Command},
    time::{timeout, Duration},
};
use tokio_util::sync::CancellationToken;

fn fail() -> AppError {
    AppError::bad_gateway("Local model failed. Check the CLI installation and sign-in.")
}
async fn send(input: &mut ChildStdin, mut v: Value) -> AppResult<()> {
    v["jsonrpc"] = json!("2.0");
    input
        .write_all(format!("{v}\n").as_bytes())
        .await
        .map_err(|_| fail())
}

fn chunk<'a>(msg: &'a Value, session: &str) -> Option<&'a str> {
    let u = &msg["params"]["update"];
    if !session.is_empty()
        && msg["method"] == "session/update"
        && msg["params"]["sessionId"] == session
        && u["sessionUpdate"] == "agent_message_chunk"
        && u["content"]["type"] == "text"
    {
        u["content"]["text"].as_str()
    } else {
        None
    }
}

pub async fn generate(
    connection: &Connection,
    system: &str,
    messages: &[ChatMessage],
    cancel: &CancellationToken,
) -> AppResult<String> {
    if messages.iter().any(|m| !m.attachments.is_empty()) {
        return Err(AppError::bad_request(
            "The local CLI requires text-only input.",
        ));
    }
    let prompt = Value::Array(
        messages
            .iter()
            .map(|m| json!({"role":m.role,"content":m.content}))
            .collect(),
    )
    .to_string();
    let cwd = tempfile::tempdir().map_err(|_| fail())?;
    let claude = connection.provider == "claude-code";
    let mut cmd = if claude {
        let mut cmd =
            Command::new(std::env::var_os("ACCEL_CLAUDE_PATH").unwrap_or_else(|| "claude".into()));
        cmd.args([
            "-p",
            "--output-format",
            "json",
            "--no-session-persistence",
            "--disable-slash-commands",
            "--tools",
            "",
            "--strict-mcp-config",
            "--setting-sources",
            "",
            "--model",
            &connection.model,
        ]);
        cmd
    } else {
        let mut cmd =
            Command::new(std::env::var_os("ACCEL_AGY_PATH").unwrap_or_else(|| "agy".into()));
        cmd.args([
            "acp",
            "--stdio",
            "--include-default-customizations=false",
            "--sandbox",
            "--process-per-session",
        ]);
        cmd
    };
    cmd.env_clear().env("AGY_CLI_DISABLE_AUTO_UPDATE", "true");
    for key in [
        "HOME",
        "USER",
        "TMPDIR",
        "LANG",
        "SystemRoot",
        "APPDATA",
        "USERPROFILE",
    ] {
        if let Some(value) = std::env::var_os(key) {
            cmd.env(key, value);
        }
    }
    let mut paths: Vec<_> =
        std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default()).collect();
    if let Some(home) = dirs::home_dir() {
        paths.push(home.join(".local/bin"));
    }
    paths.extend(["/opt/homebrew/bin".into(), "/usr/local/bin".into()]);
    cmd.env("PATH", std::env::join_paths(paths).map_err(|_| fail())?);
    let mut child = cmd
        .current_dir(cwd.path())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|_| fail())?;
    let mut input = child.stdin.take().ok_or_else(fail)?;
    let mut output = child.stdout.take().ok_or_else(fail)?.take(4194304);
    let task = async {
        if claude {
            input
                .write_all(format!("{system}\n\nConversation (JSON):\n{prompt}").as_bytes())
                .await
                .map_err(|_| fail())?;
            drop(input);
            let mut response = String::new();
            output
                .read_to_string(&mut response)
                .await
                .map_err(|_| fail())?;
            return claude_result(&response);
        }
        let mut lines = BufReader::new(output).lines();
        send(&mut input,json!({"id":1,"method":"initialize","params":{"protocolVersion":1,"clientCapabilities":{},"clientInfo":{"name":"Accel","version":"0.2.0"}}})).await?;
        let mut stage = 1;
        let mut session = String::new();
        let mut answer = String::new();
        while let Some(line) = lines.next_line().await.map_err(|_| fail())? {
            if line.trim().is_empty() {
                continue;
            }
            let msg: Value = serde_json::from_str(&line).map_err(|_| fail())?;
            if let Some(method) = msg["method"].as_str() {
                if !msg["id"].is_null() {
                    let reply = if method == "session/request_permission" {
                        json!({"id":msg["id"],"result":{"outcome":{"outcome":"cancelled"}}})
                    } else {
                        json!({"id":msg["id"],"error":{"code":-32601,"message":"Unsupported"}})
                    };
                    send(&mut input, reply).await?;
                } else if let Some(text) = chunk(&msg, &session) {
                    answer.push_str(text)
                }
                continue;
            }
            if !msg["error"].is_null() || msg["id"] != stage {
                return Err(fail());
            }
            match stage{
 1=>send(&mut input,json!({"id":2,"method":"session/new","params":{"cwd":cwd.path(),"mcpServers":[],"_meta":{"antigravity":{"systemPrompt":{"append":system}}}}})).await?,
 2=>{session=msg["result"]["sessionId"].as_str().filter(|s|!s.is_empty()).ok_or_else(fail)?.to_owned();
 send(&mut input,json!({"id":3,"method":"session/prompt","params":{"sessionId":session,"prompt":[{"type":"text","text":prompt}]}})).await?;}
 _ if !answer.trim().is_empty()=>return Ok(answer.trim().to_owned()),
 _=>return Err(fail())
 }
            stage += 1;
        }
        Err(fail())
    };
    let result = tokio::select! {_=cancel.cancelled()=>Err(AppError::cancelled()),r=timeout(Duration::from_secs(180),task)=>r.unwrap_or_else(|_|Err(fail()))};
    let _ = child.kill().await;
    result
}

#[test]
fn scoped_text() {
    let msg = json!({"method":"session/update","params":{"sessionId":"s","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"hi"}}}});
    assert_eq!(chunk(&msg, "s"), Some("hi"));
    assert_eq!(chunk(&msg, "other"), None);
}

fn claude_result(raw: &str) -> AppResult<String> {
    let data: Value = serde_json::from_str(raw).map_err(|_| fail())?;
    if data["is_error"] == true {
        return Err(fail());
    }
    data.get("result")
        .or_else(|| data.get("text"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
        .ok_or_else(fail)
}
#[test]
fn read_claude() {
    assert_eq!(claude_result(r#"{"result":"OK"}"#).unwrap(), "OK");
    assert!(claude_result(r#"{"result":"no","is_error":true}"#).is_err());
}
