//! The whole IPC surface. The UI names items it was shown earlier; it can never
//! make the app act on a path the engine did not report first.

use std::{
    collections::{HashMap, HashSet},
    fs,
    os::unix::fs::MetadataExt,
    path::Path,
    process::Command,
    sync::{Mutex, MutexGuard},
    time::{Duration, Instant},
};

use serde_json::{Value, json};
use tauri::{AppHandle, Manager, State, WebviewWindow, ipc::Channel};

use crate::{
    engine::{self, StatusWatch, Tool},
    icon,
    job::{Job, Outcome, Request, unique_id},
    plan::{self, Module, Plan, Record},
    processes,
};

const SCAN_LIMIT: Duration = Duration::from_secs(20 * 60);
const APPLY_LIMIT: Duration = Duration::from_secs(60 * 60);

struct Entry {
    identity: String,
    bytes: Option<u64>,
    is_folder: bool,
}

/// What the engine has reported since the app started.
#[derive(Default)]
pub struct Session {
    plans: Mutex<HashMap<Module, Plan>>,
    entries: Mutex<HashMap<String, Entry>>,
    apps: Mutex<Vec<String>>,
    /// Apps that running processes belong to. Only their icons can be asked for.
    running: Mutex<HashSet<String>>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|e| e.to_string())?
}

async fn json(app: AppHandle, tool: Tool, timeout: Duration) -> Result<Value, String> {
    blocking(move || engine::run_json(&app, tool, timeout)).await
}

// The two status commands are synchronous on purpose: Tauri then runs them in
// call order, so a stop can never overtake the start that follows it.
#[tauri::command]
pub fn watch_status(window: WebviewWindow, watch: State<'_, StatusWatch>, channel: Channel<Value>) -> Result<(), String> {
    watch.start(window.app_handle(), window.label(), channel)
}

#[tauri::command]
pub fn stop_status(window: WebviewWindow, watch: State<'_, StatusWatch>) {
    watch.stop(window.label());
}

/// Lists a folder: home by default, otherwise one that an earlier list showed.
#[tauri::command]
pub async fn analyze(app: AppHandle, path: Option<String>) -> Result<Value, String> {
    let home = engine::home(&app)?;
    let folder = match path {
        None => home.clone(),
        Some(path) => {
            let known = Path::new(&path) == home || lock(&app.state::<Session>().entries).get(&path).is_some_and(|e| e.is_folder);
            if !known {
                return Err("unknown_path".into());
            }
            path.into()
        }
    };
    let result = json(app.clone(), Tool::Analyze(folder), Duration::from_secs(600)).await?;
    let session = app.state::<Session>();
    let mut entries = lock(&session.entries);
    for entry in result["entries"].as_array().into_iter().flatten() {
        let Some(path) = entry["path"].as_str() else { continue };
        if let Some(identity) = identity(Path::new(path)) {
            let is_folder = entry["is_dir"].as_bool().unwrap_or(false);
            entries.insert(path.to_owned(), Entry { identity, bytes: entry["size"].as_u64(), is_folder });
        }
    }
    Ok(result)
}

/// The same form as the engine's `mole_path_identity`.
fn identity(path: &Path) -> Option<String> {
    let metadata = fs::metadata(path).or_else(|_| fs::symlink_metadata(path)).ok()?;
    Some(format!("inode:{}:{}", metadata.dev(), metadata.ino()))
}

#[tauri::command]
pub async fn list_apps(app: AppHandle) -> Result<Value, String> {
    let result = json(app.clone(), Tool::ListApps, Duration::from_secs(180)).await?;
    let paths = result.as_array().into_iter().flatten().filter_map(|a| a["path"].as_str()).map(String::from).collect();
    *lock(&app.state::<Session>().apps) = paths;
    Ok(result)
}

/// The icon of an app that a list showed, or nothing if macOS has none.
#[tauri::command]
pub async fn app_icon(app: AppHandle, path: String) -> Result<Option<String>, String> {
    let session = app.state::<Session>();
    if !lock(&session.apps).contains(&path) && !lock(&session.running).contains(&path) {
        return Err("unknown_path".into());
    }
    blocking(move || Ok(icon::data_url(&path))).await
}

#[tauri::command]
pub async fn list_processes(app: AppHandle) -> Result<Value, String> {
    let handle = app.clone();
    let list = blocking(move || processes::list(&handle)).await?;
    lock(&app.state::<Session>().running).extend(list.iter().filter_map(|p| p.app.clone()));
    Ok(list.iter().map(|p| json!({ "pid": p.pid, "name": p.name, "app": p.app, "bytes": p.bytes })).collect())
}

#[tauri::command]
pub async fn get_history(app: AppHandle) -> Result<Value, String> {
    json(app, Tool::History, Duration::from_secs(30)).await
}

/// Runs bridge.sh and streams `{ count, bytes, text }` at most ten times a second.
fn run_bridge(
    app: &AppHandle,
    (mode, module): (&str, &str),
    args: &[String],
    approved: Option<Vec<u8>>,
    timeout: Duration,
    progress: &Channel<Value>,
) -> Result<Outcome, String> {
    let request = Request { command: engine::bridge(app, mode, module, args)?, home: engine::home(app)?, approved, timeout };
    let (mut count, mut bytes, mut sent) = (0_u64, 0_u64, None::<Instant>);
    app.state::<Job>().run(request, |record: &Record| {
        let text = match record[0].as_str() {
            "R" => record.get(6),
            "D" | "S" | "O" => record.get(1),
            _ => return,
        };
        count += 1;
        if record[0] == "R" {
            bytes += record.get(4).and_then(|b| b.parse::<u64>().ok()).unwrap_or(0);
        }
        if sent.is_none_or(|at| at.elapsed() >= Duration::from_millis(100)) {
            sent = Some(Instant::now());
            // A closed window only means nobody is watching.
            let _ = progress.send(json!({ "count": count, "bytes": bytes, "text": text }));
        }
    })
}

#[tauri::command]
pub async fn scan(app: AppHandle, module: String, target: Option<String>, progress: Channel<Value>) -> Result<Value, String> {
    let module = Module::parse(&module).ok_or("unknown_module")?;
    // Only uninstall takes a target, and only an app from the list.
    let known = target.as_ref().is_some_and(|path| lock(&app.state::<Session>().apps).contains(path));
    if (module == Module::Uninstall) != target.is_some() || (target.is_some() && !known) {
        return Err("unknown_path".into());
    }
    blocking(move || {
        let args: Vec<String> = target.iter().cloned().collect();
        let outcome = run_bridge(&app, ("scan", module.name()), &args, None, SCAN_LIMIT, &progress)?;
        if outcome.cancelled {
            return Err("cancelled".into());
        }
        let plan = Plan::new(module, target, unique_id(), &outcome.records);
        let value = plan.to_json(&engine::home(&app)?.to_string_lossy());
        lock(&app.state::<Session>().plans).insert(module, plan);
        Ok(value)
    })
    .await
}

/// Applies a scan once. Trying again needs a new scan.
#[tauri::command]
pub async fn apply(app: AppHandle, module: String, scan_id: String, ids: Vec<usize>, progress: Channel<Value>) -> Result<Value, String> {
    let module = Module::parse(&module).ok_or("unknown_module")?;
    blocking(move || {
        let session = app.state::<Session>();
        let plan = {
            let mut plans = lock(&session.plans);
            if !plans.get(&module).is_some_and(|plan| plan.matches(&scan_id)) {
                return Err("stale_scan".into());
            }
            plans.remove(&module).ok_or("stale_scan")?
        };
        let approved = match plan.approve(&ids) {
            Ok(approved) => approved,
            Err(error) => {
                lock(&session.plans).insert(module, plan);
                return Err(error);
            }
        };
        let args: Vec<String> = plan.target.iter().cloned().collect();
        let outcome = match run_bridge(&app, ("apply", module.name()), &args, Some(approved), APPLY_LIMIT, &progress) {
            // Nothing started, so the scan is still good.
            Err(error) if error == "busy" => {
                lock(&session.plans).insert(module, plan);
                return Err(error);
            }
            other => other?,
        };
        let mut report = plan.report(&ids, &outcome.records, &engine::home(&app)?.to_string_lossy());
        report["cancelled"] = outcome.cancelled.into();
        Ok(report)
    })
    .await
}

#[tauri::command]
pub fn cancel(job: State<'_, Job>) {
    job.cancel();
}

/// Moves one item from the disk view to the Trash.
#[tauri::command]
pub async fn trash(app: AppHandle, path: String, progress: Channel<Value>) -> Result<Value, String> {
    blocking(move || {
        let session = app.state::<Session>();
        let (approved, bytes) = {
            let entries = lock(&session.entries);
            let entry = entries.get(&path).ok_or("unknown_path")?;
            (plan::approval(&entry.identity, &path), entry.bytes)
        };
        let outcome = run_bridge(&app, ("apply", "trash"), &[], Some(approved), Duration::from_secs(600), &progress)?;
        Ok(plan::report(&[(&path, bytes)], &outcome.records, &engine::home(&app)?.to_string_lossy(), false))
    })
    .await
}

#[tauri::command]
pub async fn optimize_tasks(app: AppHandle) -> Result<Value, String> {
    blocking(move || {
        let request =
            Request { command: engine::bridge(&app, "scan", "optimize", &[])?, home: engine::home(&app)?, approved: None, timeout: Duration::from_secs(60) };
        let outcome = app.state::<Job>().run(request, |_| {})?;
        Ok(outcome
            .records
            .iter()
            .filter(|r| r[0] == "T" && r.len() == 5)
            .map(|r| json!({ "id": r[1], "name": r[2], "description": r[3], "needsAdmin": r[4] == "true" }))
            .collect())
    })
    .await
}

#[tauri::command]
pub async fn optimize(app: AppHandle, tasks: Vec<String>, progress: Channel<Value>) -> Result<Value, String> {
    // bridge.sh also checks every name against the engine's own task list.
    let valid = |task: &String| !task.is_empty() && task.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_');
    if tasks.is_empty() || !tasks.iter().all(valid) {
        return Err("invalid_selection".into());
    }
    blocking(move || {
        let outcome = run_bridge(&app, ("apply", "optimize"), &tasks, None, APPLY_LIMIT, &progress)?;
        let results: Vec<Value> = outcome
            .records
            .iter()
            .filter(|r| r[0] == "O" && r.len() == 4)
            .map(|r| json!({ "id": r[1], "outcome": r[2], "detail": r[3].trim() }))
            .collect();
        Ok(json!({ "results": results, "cancelled": outcome.cancelled }))
    })
    .await
}

fn open(args: &[&str]) -> Result<(), String> {
    let status = Command::new("/usr/bin/open").args(args).status().map_err(|e| e.to_string())?;
    if status.success() { Ok(()) } else { Err("open_failed".into()) }
}

/// Shows a reported item in Finder.
#[tauri::command]
pub fn reveal(session: State<'_, Session>, path: String) -> Result<(), String> {
    let known = lock(&session.entries).contains_key(&path)
        || lock(&session.apps).contains(&path)
        || lock(&session.plans).values().any(|plan| plan.contains_path(&path));
    if !known {
        return Err("unknown_path".into());
    }
    open(&["-R", &path])
}

/// Reading this database is what Full Disk Access allows, and trying it never
/// shows a prompt.
#[tauri::command]
pub fn full_disk_access(app: AppHandle) -> Result<bool, String> {
    Ok(fs::File::open(engine::home(&app)?.join("Library/Application Support/com.apple.TCC/TCC.db")).is_ok())
}

#[tauri::command]
pub fn open_page(page: &str) -> Result<(), String> {
    open(&[match page {
        "full-disk-access" => "x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles",
        "releases" => "https://github.com/VirtueSky/MoleApp/releases",
        _ => return Err("unknown_page".into()),
    }])
}
