use crate::job_object::JobGuard;
use flate2::read::GzDecoder;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{self, BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::sync::oneshot;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const EMBEDDED_ENGINE_GZ: &[u8] = include_bytes!("../binaries/steroids-engine.exe.gz");

type PendingMap = Arc<Mutex<HashMap<String, oneshot::Sender<Result<Value, String>>>>>;

pub struct SidecarManager {
    stdin: Mutex<Option<ChildStdin>>,
    child: Mutex<Option<Child>>,
    _job: Option<JobGuard>,
    pending: PendingMap,
    next_id: AtomicU64,
}

fn ensure_extracted_engine() -> Result<PathBuf, String> {
    // Allow local override next to the executable if present
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let direct = dir.join("steroids-engine.exe");
            if direct.exists() {
                return Ok(direct);
            }
        }
    }

    let base = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    let engine_dir = base.join("AI Steroids").join("engine");
    fs::create_dir_all(&engine_dir)
        .map_err(|e| format!("Failed to create engine cache directory: {}", e))?;

    let target = engine_dir.join(format!(
        "steroids-engine-v{}-{}.exe",
        env!("CARGO_PKG_VERSION"),
        EMBEDDED_ENGINE_GZ.len()
    ));

    if target.exists() && fs::metadata(&target).map(|m| m.len() > 10_000_000).unwrap_or(false) {
        return Ok(target);
    }

    let tmp = engine_dir.join(format!("steroids-engine-{}.tmp", std::process::id()));
    let mut decoder = GzDecoder::new(EMBEDDED_ENGINE_GZ);
    let mut out = File::create(&tmp)
        .map_err(|e| format!("Failed to create temporary engine file: {}", e))?;
    io::copy(&mut decoder, &mut out)
        .map_err(|e| format!("Failed to extract embedded engine: {}", e))?;
    drop(out);

    if let Err(_) = fs::rename(&tmp, &target) {
        // Another instance might have just finished extracting it
        let _ = fs::remove_file(&tmp);
        if !target.exists() {
            return Err("Failed to finalize extracted engine binary".to_string());
        }
    }
    Ok(target)
}

impl SidecarManager {
    pub fn spawn(app: AppHandle) -> Result<Arc<Self>, String> {
        let engine_exe = ensure_extracted_engine()?;
        let mut cmd = Command::new(engine_exe);

        cmd.stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());

        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed to start sidecar: {}", e))?;

        let job = JobGuard::new();
        if let Some(ref j) = job {
            j.assign(&child);
        }

        let stdin = child.stdin.take();
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "Failed to open sidecar stdout".to_string())?;

        let pending: PendingMap = Arc::new(Mutex::new(HashMap::new()));
        let pending_reader = Arc::clone(&pending);

        std::thread::spawn(move || {
            let reader = BufReader::new(stdout);
            for line in reader.lines() {
                let Ok(text) = line else { break };
                let trimmed = text.trim();
                if trimmed.is_empty() {
                    continue;
                }
                let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
                    continue;
                };
                match val.get("type").and_then(|v| v.as_str()) {
                    Some("reply") => {
                        if let Some(req_id) = val.get("reqId").and_then(|v| v.as_str()) {
                            let tx = pending_reader.lock().ok().and_then(|mut m| m.remove(req_id));
                            if let Some(tx) = tx {
                                let ok = val.get("ok").and_then(|v| v.as_bool()).unwrap_or(false);
                                if ok {
                                    let _ = tx.send(Ok(val.get("data").cloned().unwrap_or(Value::Null)));
                                } else {
                                    let err = val
                                        .get("error")
                                        .and_then(|v| v.as_str())
                                        .unwrap_or("Unknown engine error")
                                        .to_string();
                                    let _ = tx.send(Err(err));
                                }
                            }
                        }
                    }
                    Some("event") => {
                        let _ = app.emit("steroids:event", val);
                    }
                    _ => {}
                }
            }
        });

        Ok(Arc::new(Self {
            stdin: Mutex::new(stdin),
            child: Mutex::new(Some(child)),
            _job: job,
            pending,
            next_id: AtomicU64::new(1),
        }))
    }

    pub async fn send_command(&self, cmd: String, args: Value) -> Result<Value, String> {
        let req_id = format!("r{}", self.next_id.fetch_add(1, Ordering::Relaxed));
        let (tx, rx) = oneshot::channel();
        {
            let mut map = self.pending.lock().map_err(|_| "Pending map lock poisoned")?;
            map.insert(req_id.clone(), tx);
        }

        let payload = json!({
            "reqId": req_id,
            "cmd": cmd,
            "args": args,
        });

        {
            let mut guard = self.stdin.lock().map_err(|_| "Stdin lock poisoned")?;
            if let Some(stdin) = guard.as_mut() {
                let line = format!("{}\n", payload);
                if let Err(e) = stdin.write_all(line.as_bytes()).and_then(|_| stdin.flush()) {
                    let _ = self.pending.lock().map(|mut m| m.remove(&req_id));
                    return Err(format!("Engine communication error: {}", e));
                }
            } else {
                let _ = self.pending.lock().map(|mut m| m.remove(&req_id));
                return Err("Bridge engine is stopped".to_string());
            }
        }

        match tokio::time::timeout(Duration::from_secs(35), rx).await {
            Ok(Ok(res)) => res,
            Ok(Err(_)) => Err("Bridge engine closed before replying".to_string()),
            Err(_) => {
                let _ = self.pending.lock().map(|mut m| m.remove(&req_id));
                Err("Bridge engine request timed out".to_string())
            }
        }
    }

    pub fn shutdown_graceful(&self) {
        if let Ok(mut guard) = self.stdin.lock() {
            if let Some(mut stdin) = guard.take() {
                let _ = stdin.write_all(b"{\"reqId\":\"shutdown\",\"cmd\":\"engine.shutdown\",\"args\":{}}\n");
                let _ = stdin.flush();
            }
        }

        if let Ok(mut guard) = self.child.lock() {
            if let Some(mut child) = guard.take() {
                let deadline = Instant::now() + Duration::from_millis(1200);
                while Instant::now() < deadline {
                    if let Ok(Some(_)) = child.try_wait() {
                        return;
                    }
                    std::thread::sleep(Duration::from_millis(40));
                }
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }
}

impl Drop for SidecarManager {
    fn drop(&mut self) {
        self.shutdown_graceful();
    }
}
