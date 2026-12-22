//! Runs the bundled Mole engine with fixed arguments and a fixed environment.

use std::{
    ffi::OsString,
    io::{BufRead, BufReader, Read},
    os::unix::process::CommandExt,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::Mutex,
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

fn run(mut command: Command, timeout: Duration) -> Result<Vec<u8>, String> {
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

/// The single live `status-go --watch` process.
#[derive(Default)]
pub struct StatusWatch(Mutex<Option<Child>>);

impl StatusWatch {
    pub fn start(&self, app: &AppHandle, channel: Channel<Value>) -> Result<(), String> {
        self.stop();
        let mut child = prepare(app, Tool::WatchStatus)?
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("engine_failed: {e}"))?;
        let stdout = child.stdout.take().ok_or("engine_failed: no stdout")?;
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = Some(child);
        // Killing the child closes the pipe, which ends this thread.
        thread::spawn(move || {
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                if let Ok(value) = serde_json::from_str(&line)
                    && channel.send(value).is_err()
                {
                    break;
                }
            }
        });
        Ok(())
    }

    pub fn stop(&self) {
        if let Some(mut child) = self.0.lock().unwrap_or_else(|e| e.into_inner()).take() {
            kill_tree(&mut child);
        }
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
