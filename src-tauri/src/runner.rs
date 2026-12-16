use crate::error::{AppError, AppResult};
use serde_json::{json, Value};
use std::process::Stdio;
use tokio::{
    io::AsyncReadExt,
    process::Command,
    time::{sleep, Duration},
};
use tokio_util::sync::CancellationToken;

pub async fn run(payload: Value, cancel: CancellationToken) -> AppResult<Value> {
    let invalid = || AppError::bad_request("Invalid code or language.");
    let language = payload["language"].as_str().ok_or_else(invalid)?;
    let (runtime, file) = match language {
        "python" => ("python3", "main.py"),
        "javascript" => ("node", "main.mjs"),
        _ => return Err(invalid()),
    };
    let code = payload["code"].as_str().ok_or_else(invalid)?;
    let tests = match payload.get("tests") {
        None => "",
        Some(v) => v.as_str().ok_or_else(invalid)?,
    };
    if code.chars().count() > 40000 || tests.chars().count() > 8000 {
        return Err(invalid());
    }
    let failure =
        |_: std::io::Error| AppError::bad_request("Could not run code. Check the local runtime.");
    let cwd = tempfile::tempdir().map_err(failure)?;
    std::fs::write(cwd.path().join(file), format!("{code}\n{tests}")).map_err(failure)?;
    let mut cmd = Command::new(runtime);
    cmd.arg(file)
        .current_dir(cwd.path())
        .env_clear()
        .env("PATH", std::env::var_os("PATH").unwrap_or_default())
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(unix)]
    cmd.process_group(0);
    let mut child = cmd.spawn().map_err(failure)?;
    let mut stdout = child.stdout.take().unwrap();
    let mut stderr = child.stderr.take().unwrap();
    let (mut out, mut err) = (Vec::new(), Vec::new());
    let (mut a, mut b) = ([0; 4096], [0; 4096]);
    let (mut read_out, mut read_err) = (true, true);
    let deadline = sleep(Duration::from_secs(5));
    tokio::pin!(deadline);
    let mut timed_out = false;
    let mut truncated = false;
    let status = loop {
        let left = 20480 - out.len() - err.len();
        if left == 0 {
            truncated = true;
            break None;
        }
        let size = left.min(4096);
        tokio::select! {
        _=cancel.cancelled()=>break None,
        _=&mut deadline=>{timed_out=true;break None},
        n=stdout.read(&mut a[..size]),if read_out=>{let n=n.map_err(failure)?;read_out=n!=0;out.extend_from_slice(&a[..n]);},
        n=stderr.read(&mut b[..size]),if read_err=>{let n=n.map_err(failure)?;read_err=n!=0;err.extend_from_slice(&b[..n]);},
        result=child.wait(),if !read_out && !read_err=>break Some(result.map_err(failure)?),
        }
    };
    if status.is_none() {
        #[cfg(unix)]
        if let Some(pid) = child.id() {
            // The child started a new process group. Stop its descendants as well.
            let _ = Command::new("/bin/kill")
                .args(["-KILL", "--", &format!("-{pid}")])
                .status()
                .await;
        }
        let _ = child.kill().await;
    }
    Ok(
        json!({"language":language,"ok":status.is_some_and(|s|s.success()),"exitCode":status.and_then(|s|s.code()),"timedOut":timed_out,"truncated":truncated,"stdout":String::from_utf8_lossy(&out),"stderr":String::from_utf8_lossy(&err)}),
    )
}

#[tokio::test]
async fn local_code() {
    let result = run(
        json!({"language":"python","code":"print(3)","tests":"assert 1"}),
        CancellationToken::new(),
    )
    .await
    .unwrap();
    assert_eq!(result["stdout"], "3\n");
    assert!(run(
        json!({"language":"shell","code":"exit"}),
        CancellationToken::new()
    )
    .await
    .is_err());
}
