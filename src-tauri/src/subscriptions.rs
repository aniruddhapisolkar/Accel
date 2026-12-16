use crate::{
    error::{AppError, AppResult},
    storage::{Connection, Storage},
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use reqwest::{Client, RequestBuilder};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::Duration,
};
use uuid::Uuid;

#[derive(Clone, Default)]
pub struct Accounts {
    pending: Arc<Mutex<HashMap<String, Value>>>,
    refresh: Arc<tokio::sync::Mutex<()>>,
}

fn failed() -> AppError {
    AppError::conflict("Subscription unavailable. Sign in again in Settings.")
}
fn now() -> i64 {
    chrono::Utc::now().timestamp_millis()
}
fn text<'a>(v: &'a Value, k: &str) -> AppResult<&'a str> {
    v[k].as_str().filter(|s| !s.is_empty()).ok_or_else(failed)
}
fn config(p: &str) -> AppResult<(&'static str, &'static str, &'static str)> {
    match p {
        "chatgpt" => Ok((
            "app_EMoamEEZ73f0CkXaXp7hrann",
            "https://auth.openai.com/api/accounts/deviceauth/usercode",
            "https://auth.openai.com/oauth/token",
        )),
        "copilot" => Ok((
            "Iv1.b507a08c87ecfe98",
            "https://github.com/login/device/code",
            "https://github.com/login/oauth/access_token",
        )),
        "grok" => Ok((
            "b1a00492-073a-47ea-816f-4c329264a828",
            "https://auth.x.ai/oauth2/device/code",
            "https://auth.x.ai/oauth2/token",
        )),
        _ => Err(AppError::bad_request("Unknown subscription.")),
    }
}

pub fn account_id(token: &str) -> AppResult<String> {
    let bytes = URL_SAFE_NO_PAD
        .decode(token.split('.').nth(1).ok_or_else(failed)?)
        .map_err(|_| failed())?;
    let data: Value = serde_json::from_slice(&bytes).map_err(|_| failed())?;
    Ok(text(&data["https://api.openai.com/auth"], "chatgpt_account_id")?.into())
}
async fn request(req: RequestBuilder, poll: bool, openai: bool) -> AppResult<Value> {
    let res = req
        .header("Accept", "application/json")
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(|_| failed())?;
    let status = res.status();
    if poll && openai && matches!(status.as_u16(), 403 | 404) {
        return Ok(Value::Null);
    }
    let body: Value = res.json().await.map_err(|_| failed())?;
    if poll
        && matches!(
            body["error"].as_str(),
            Some("authorization_pending" | "deviceauth_authorization_pending" | "slow_down")
        )
    {
        return Ok(Value::Null);
    }
    if !status.is_success() || !body["error"].is_null() {
        return Err(failed());
    }
    Ok(body)
}

async fn credentials(
    client: &Client,
    p: &str,
    data: Value,
    previous: Option<&str>,
) -> AppResult<Value> {
    let access = text(&data, "access_token")?;
    if p == "copilot" {
        let res = request(
            client
                .get("https://api.github.com/copilot_internal/v2/token")
                .bearer_auth(access)
                .header("User-Agent", "GitHubCopilotChat/0.35.0")
                .header("Editor-Version", "vscode/1.107.0")
                .header("Editor-Plugin-Version", "copilot-chat/0.35.0")
                .header("Copilot-Integration-Id", "vscode-chat"),
            false,
            false,
        )
        .await?;
        return Ok(
            json!({"accessToken":text(&res,"token")?,"refreshToken":access,"expiresAt":res["expires_at"].as_i64().ok_or_else(failed)?.saturating_mul(1000)}),
        );
    }
    if p == "chatgpt" {
        account_id(access)?;
    }
    let refresh = data["refresh_token"]
        .as_str()
        .or(previous)
        .ok_or_else(failed)?;
    Ok(
        json!({"accessToken":access,"refreshToken":refresh,"expiresAt":now()+data["expires_in"].as_i64().unwrap_or(3600).clamp(1,31536000)*1000}),
    )
}

fn stored(storage: &Storage, p: &str) -> AppResult<Value> {
    Ok(storage
        .settings()?
        .extra
        .get("subscriptionAccounts")
        .and_then(|v| v.get(p))
        .cloned()
        .unwrap_or_default())
}
fn save(storage: &Storage, p: &str, v: Value, old: Option<&Value>) -> AppResult<()> {
    storage.update_settings(|s| {
        let accounts = s
            .extra
            .entry("subscriptionAccounts")
            .or_insert_with(|| json!({}));
        if old.is_some_and(|expected| accounts[p] != *expected) {
            return Err(failed());
        }
        if v.is_null() {
            accounts.as_object_mut().ok_or_else(failed)?.remove(p);
        } else {
            accounts[p] = v;
        }
        Ok(())
    })?;
    Ok(())
}

impl Accounts {
    pub async fn action(
        &self,
        storage: &Storage,
        client: &Client,
        p: &str,
        op: &str,
        id: Option<&str>,
    ) -> AppResult<Value> {
        let (cid, start, token) = config(p)?;
        let account = stored(storage, p)?;
        let connected = account["accessToken"].is_string();
        let pending = || self.pending.lock().unwrap_or_else(|e| e.into_inner());
        match op {
            "cancel" | "disconnect" => {
                let mut map = pending();
                map.remove(p);
                if op == "disconnect" {
                    save(storage, p, Value::Null, None)?;
                }
                return Ok(json!({"connected":connected && op=="cancel"}));
            }
            "login" => {
                let req = client.post(start);
                let req = match p {
                    "chatgpt" => req.json(&json!({"client_id":cid})),
                    "copilot" => req.form(&[("client_id", cid), ("scope", "read:user")]),
                    _ => req.form(&[
                        ("client_id", cid),
                        (
                            "scope",
                            "openid profile email offline_access grok-cli:access api:access",
                        ),
                        ("referrer", "pi"),
                    ]),
                };
                let data = request(req, false, false).await?;
                let code = text(
                    &data,
                    if p == "chatgpt" {
                        "device_auth_id"
                    } else {
                        "device_code"
                    },
                )?;
                let user = text(&data, "user_code")?;
                let uri = match p {
                    "chatgpt" => "https://auth.openai.com/codex/device",
                    "copilot" => "https://github.com/login/device",
                    _ => {
                        let uri = text(&data, "verification_uri")?;
                        let url = url::Url::parse(uri).map_err(|_| failed())?;
                        if url.scheme() != "https"
                            || !url.host_str().is_some_and(|h| {
                                h == "x.ai"
                                    || h.ends_with(".x.ai")
                                    || h == "grok.com"
                                    || h.ends_with(".grok.com")
                            })
                        {
                            return Err(failed());
                        }
                        uri
                    }
                };
                let interval = data["interval"]
                    .as_u64()
                    .or_else(|| data["interval"].as_str()?.parse().ok())
                    .unwrap_or(5)
                    .clamp(2, 900);
                let attempt = Uuid::new_v4().to_string();
                pending().insert(p.into(),json!({"id":attempt,"code":code,"user":user,"expires":now()+data["expires_in"].as_i64().unwrap_or(900).clamp(1,900)*1000}));
                return Ok(
                    json!({"attemptId":attempt,"userCode":user,"verificationUri":uri,"interval":interval}),
                );
            }
            "status" if id.is_none() => {
                return Ok(json!({"connected":connected,"expiresAt":account["expiresAt"]}))
            }
            "status" => (),
            _ => return Err(AppError::bad_request("Unknown subscription action.")),
        }
        let a = pending().get(p).cloned().ok_or_else(failed)?;
        if a["id"].as_str() != id || a["expires"].as_i64().unwrap_or_default() <= now() {
            return Err(failed());
        }
        let req = if p == "chatgpt" {
            client
                .post("https://auth.openai.com/api/accounts/deviceauth/token")
                .json(&json!({"device_auth_id":a["code"],"user_code":a["user"]}))
        } else {
            client.post(token).form(&[
                ("client_id", cid),
                ("device_code", text(&a, "code")?),
                ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
            ])
        };
        let mut data = request(req, true, p == "chatgpt").await?;
        if data.is_null() {
            return Ok(json!({"connected":false,"pending":true}));
        }
        if p == "chatgpt" {
            data = request(
                client.post(token).form(&[
                    ("client_id", cid),
                    ("grant_type", "authorization_code"),
                    ("code", text(&data, "authorization_code")?),
                    ("code_verifier", text(&data, "code_verifier")?),
                    (
                        "redirect_uri",
                        "https://auth.openai.com/deviceauth/callback",
                    ),
                ]),
                false,
                false,
            )
            .await?;
        }
        let next = credentials(client, p, data, None).await?;
        let mut map = pending();
        if map.get(p) != Some(&a) {
            return Err(failed());
        }
        map.remove(p);
        let public = json!({"connected":true,"expiresAt":next["expiresAt"]});
        save(storage, p, next, None)?;
        Ok(public)
    }

    pub async fn authorize(
        &self,
        storage: &Storage,
        client: &Client,
        mut c: Connection,
    ) -> AppResult<Connection> {
        let p = c.provider.as_str();
        let Ok((cid, _, url)) = config(p) else {
            return Ok(c);
        };
        let _guard = self.refresh.lock().await;
        let mut current = stored(storage, p)?;
        if current["expiresAt"].as_i64().unwrap_or_default() < now() + 120000 {
            let refresh = text(&current, "refreshToken")?;
            let data = if p == "copilot" {
                json!({"access_token":refresh})
            } else {
                request(
                    client.post(url).form(&[
                        ("client_id", cid),
                        ("grant_type", "refresh_token"),
                        ("refresh_token", refresh),
                    ]),
                    false,
                    false,
                )
                .await?
            };
            let next = credentials(client, p, data, Some(refresh)).await?;
            save(storage, p, next.clone(), Some(&current))?;
            current = next;
        }
        c.api_key = text(&current, "accessToken")?.into();
        c.base_url = match p {
            "chatgpt" => "https://chatgpt.com/backend-api/codex".into(),
            "copilot" => {
                let proxy = c
                    .api_key
                    .split(';')
                    .find_map(|v| v.strip_prefix("proxy-ep=proxy."))
                    .and_then(|s| s.strip_suffix(".githubcopilot.com"))
                    .filter(|s| {
                        !s.is_empty() && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
                    })
                    .unwrap_or("individual");
                format!("https://api.{proxy}.githubcopilot.com")
            }
            _ => "https://api.x.ai/v1".into(),
        };
        Ok(c)
    }
}

#[tokio::test]
async fn status_and_disconnect_hide_tokens() {
    let dir = tempfile::tempdir().unwrap();
    let store = Storage::new(dir.path()).unwrap();
    let client = Client::new();
    let accounts = Accounts::default();
    save(
        &store,
        "grok",
        json!({"accessToken":"private","refreshToken":"secret","expiresAt":now()+3600000}),
        None,
    )
    .unwrap();
    let status = accounts
        .action(&store, &client, "grok", "status", None)
        .await
        .unwrap();
    assert_eq!(status["connected"], true);
    assert!(!status.to_string().contains("private"));
    accounts
        .action(&store, &client, "grok", "disconnect", None)
        .await
        .unwrap();
    assert!(stored(&store, "grok").unwrap().is_null());
}
