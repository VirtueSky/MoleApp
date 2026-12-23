//! Runs the bundled Mole engine with fixed arguments and a fixed environment.

use std::{
    collections::HashMap,
    ffi::OsString,
    io::{BufRead, BufReader, Read},
    os::unix::process::CommandExt,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{Arc, Mutex, MutexGuard},
    thread,
    time::{Duration, Instant},
};

use serde_json::Value;
use tauri::{AppHandle, Manager, ipc::Channel};

#[derive(Clone)]
pub enum Tool {
    WatchStatus,
    /// The folder must come from home or from an earlier result.
    Analyze(PathBuf),
    ListApps,
    History,
}

impl Tool {
    /// The engine programs the app starts directly. None of these can delete;
    /// everything else goes through bridge.sh.
    fn command(self, root: &Path) -> Command {
        let script = |name: &str, args: &[&str]| {
            let mut command = Command::new("/bin/bash");
            command.arg(root.join("bin").join(name)).args(args);
            command
        };
        match self {
            Tool::WatchStatus => {
                let mut command = Command::new(root.join("bin/status-go"));
                command.args(["--watch", "--interval", "1s"]);
                command
            }
            Tool::Analyze(folder) => {
                let mut command = Command::new(root.join("bin/analyze-go"));
                command.arg("--json").arg(folder);
                command
            }
            Tool::ListApps => script("uninstall.sh", &["--list"]),
            Tool::History => script("history.sh", &["--json", "--limit", "100"]),
        }
    }
}

fn prepare(app: &AppHandle, tool: Tool) -> Result<Command, String> {
    let mut command = tool.command(&resources(app)?.join("mole"));
    isolate(&mut command, &home(app)?);
    Ok(command)
}

pub fn home(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().home_dir().map_err(|e| e.to_string())
}

fn resources(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().resource_dir().map_err(|e| e.to_string())?.join("resources"))
}

/// bridge.sh is the only way the app can change anything on disk.
pub fn bridge(app: &AppHandle, mode: &str, module: &str, args: &[String]) -> Result<Command, String> {
    let resources = resources(app)?;
    let mut command = Command::new("/bin/bash");
    command.arg(resources.join("bridge.sh")).arg(resources.join("mole")).args([mode, module]).args(args);
    Ok(command)
}

/// Apps opened from Finder get a minimal PATH, and inherited MOLE_* variables
/// could change what the engine does, so the environment is built from scratch.
pub fn isolate(command: &mut Command, home: &Path) {
    let kept: Vec<(&str, OsString)> = ["USER", "LOGNAME", "TMPDIR"]
        .into_iter()
        .filter_map(|name| std::env::var_os(name).map(|value| (name, value)))
        .collect();
    command
        .env_clear()
        .envs(kept)
        .env("HOME", home)
        .env("LANG", "en_US.UTF-8")
        .env("PATH", "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin")
        .current_dir(home)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .process_group(0);
}

/// Stops the child and everything it started, then reaps it.
pub fn kill_tree(child: &mut Child) {
    // SAFETY: the child leads its own process group and has not been reaped.
    unsafe { libc::killpg(child.id() as libc::pid_t, libc::SIGKILL) };
    let _ = child.wait();
}

pub fn run_json(app: &AppHandle, tool: Tool, timeout: Duration) -> Result<Value, String> {
    let output = run(prepare(app, tool)?, timeout)?;
    serde_json::from_slice(&output).map_err(|e| format!("engine_failed: invalid JSON ({e})"))
}

pub fn run(mut command: Command, timeout: Duration) -> Result<Vec<u8>, String> {
    let mut child = command
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("engine_failed: {e}"))?;
    let drain = |mut pipe: Box<dyn Read + Send>| {
        thread::spawn(move || {
            let mut bytes = Vec::new();
            pipe.read_to_end(&mut bytes).map(|_| bytes)
        })
    };
    let stdout = drain(Box::new(child.stdout.take().ok_or("engine_failed: no stdout")?));
    let stderr = drain(Box::new(child.stderr.take().ok_or("engine_failed: no stderr")?));

    let deadline = Instant::now() + timeout;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(25)),
            Ok(None) => {
                kill_tree(&mut child);
                return Err("timeout: the engine took too long".into());
            }
            Err(e) => {
                kill_tree(&mut child);
                return Err(format!("engine_failed: {e}"));
            }
        }
    };
    let read = |handle: thread::JoinHandle<std::io::Result<Vec<u8>>>| {
        handle.join().map_err(|_| "engine_failed: reader stopped".to_string())?.map_err(|e| format!("engine_failed: {e}"))
    };
    let (stdout, stderr) = (read(stdout)?, read(stderr)?);
    if !status.success() {
        return Err(format!("engine_failed: {status}: {}", String::from_utf8_lossy(&stderr).trim()));
    }
    Ok(stdout)
}

/// The single live `status-go --watch` process, shared by every window that shows it.
#[derive(Default)]
pub struct StatusWatch(Arc<Mutex<Watch>>);

#[derive(Default)]
struct Watch {
    child: Option<Child>,
    /// Tells a reader thread that its process has been replaced.
    run: u64,
    /// By window label.
    viewers: HashMap<String, Channel<Value>>,
    /// So a second window does not start out empty.
    last: Option<Value>,
}

impl Watch {
    fn end(&mut self) {
        self.run += 1;
        self.last = None;
        if let Some(mut child) = self.child.take() {
            kill_tree(&mut child);
        }
    }
}

fn lock(watch: &Mutex<Watch>) -> MutexGuard<'_, Watch> {
    watch.lock().unwrap_or_else(|e| e.into_inner())
}

impl StatusWatch {
    pub fn start(&self, app: &AppHandle, viewer: &str, channel: Channel<Value>) -> Result<(), String> {
        self.watch(viewer, channel, || prepare(app, Tool::WatchStatus))
    }

    fn watch(&self, viewer: &str, channel: Channel<Value>, command: impl FnOnce() -> Result<Command, String>) -> Result<(), String> {
        let mut watch = lock(&self.0);
        if watch.child.is_none() {
            let mut child = command()?.stderr(Stdio::null()).spawn().map_err(|e| format!("engine_failed: {e}"))?;
            let stdout = child.stdout.take().ok_or("engine_failed: no stdout")?;
            watch.child = Some(child);
            watch.run += 1;
            let (shared, run) = (self.0.clone(), watch.run);
            // Killing the child closes the pipe, which ends this thread.
            thread::spawn(move || relay(&shared, run, BufReader::new(stdout)));
        } else if let Some(last) = &watch.last {
            let _ = channel.send(last.clone());
        }
        watch.viewers.insert(viewer.into(), channel);
        Ok(())
    }

    /// The process ends with its last viewer.
    pub fn stop(&self, viewer: &str) {
        let mut watch = lock(&self.0);
        watch.viewers.remove(viewer);
        if watch.viewers.is_empty() {
            watch.end();
        }
    }

    pub fn stop_all(&self) {
        let mut watch = lock(&self.0);
        watch.viewers.clear();
        watch.end();
    }
}

fn relay(shared: &Mutex<Watch>, run: u64, output: impl BufRead) {
    for line in output.lines().map_while(Result::ok) {
        let Ok(value) = serde_json::from_str::<Value>(&line) else { continue };
        let viewers: Vec<_> = {
            let mut watch = lock(shared);
            if watch.run != run {
                return;
            }
            watch.last = Some(value.clone());
            watch.viewers.values().cloned().collect()
        };
        for viewer in viewers {
            let _ = viewer.send(value.clone());
        }
    }
    // The engine stopped by itself: clear it, so the next viewer starts a new one.
    let mut watch = lock(shared);
    if watch.run == run {
        watch.end();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn shell(script: &str) -> Command {
        let mut command = Command::new("/bin/bash");
        command.args(["-c", script]);
        isolate(&mut command, Path::new("/tmp"));
        command
    }

    #[test]
    fn returns_output_and_reports_failure() {
        assert_eq!(run(shell("printf ok"), Duration::from_secs(5)).unwrap(), b"ok");
        let error = run(shell("echo broken >&2; exit 3"), Duration::from_secs(5)).unwrap_err();
        assert!(error.contains("broken"), "{error}");
    }

    #[test]
    fn timeout_stops_the_whole_process_tree() {
        let started = Instant::now();
        let error = run(shell("sleep 30 & wait"), Duration::from_millis(200)).unwrap_err();
        assert!(error.starts_with("timeout"), "{error}");
        assert!(started.elapsed() < Duration::from_secs(5));
    }

    #[test]
    fn viewers_share_one_process_that_ends_with_the_last_of_them() {
        let watch = StatusWatch::default();
        let viewer = || {
            let (sender, receiver) = std::sync::mpsc::channel();
            let channel = Channel::new(move |_| {
                let _ = sender.send(());
                Ok(())
            });
            (channel, receiver)
        };
        let next = |receiver: &std::sync::mpsc::Receiver<()>| receiver.recv_timeout(Duration::from_secs(5)).unwrap();
        let ((main, main_values), (menu, menu_values)) = (viewer(), viewer());

        watch.watch("main", main, || Ok(shell("while :; do echo 1; sleep 0.1; done"))).unwrap();
        next(&main_values);
        watch.watch("menu", menu, || panic!("a second process was started")).unwrap();
        next(&menu_values);

        watch.stop("main");
        while menu_values.try_recv().is_ok() {}
        next(&menu_values);
        assert!(lock(&watch.0).child.is_some());
        watch.stop("menu");
        assert!(lock(&watch.0).child.is_none());
    }

    #[test]
    fn a_process_that_ended_by_itself_is_started_again() {
        let watch = StatusWatch::default();
        let quiet = || Channel::new(|_| Ok(()));
        watch.watch("main", quiet(), || Ok(shell("echo 1"))).unwrap();
        let started = Instant::now();
        while lock(&watch.0).child.is_some() {
            assert!(started.elapsed() < Duration::from_secs(5));
            thread::sleep(Duration::from_millis(10));
        }
        watch.watch("main", quiet(), || Ok(shell("sleep 30"))).unwrap();
        assert!(lock(&watch.0).child.is_some());
        watch.stop_all();
    }

    #[test]
    fn engine_commands_never_reach_a_destructive_entry_point() {
        let root = Path::new("/engine");
        let line = |tool: Tool| {
            let command = tool.command(root);
            std::iter::once(command.get_program())
                .chain(command.get_args())
                .map(|part| part.to_string_lossy().into_owned())
                .collect::<Vec<_>>()
                .join(" ")
        };
        assert_eq!(line(Tool::WatchStatus), "/engine/bin/status-go --watch --interval 1s");
        assert_eq!(line(Tool::Analyze("/Users/me".into())), "/engine/bin/analyze-go --json /Users/me");
        assert_eq!(line(Tool::ListApps), "/bin/bash /engine/bin/uninstall.sh --list");
        assert_eq!(line(Tool::History), "/bin/bash /engine/bin/history.sh --json --limit 100");
    }
}
