//! How much memory every process uses. The engine reports only the five
//! processes that use the most CPU, so this list comes from macOS itself.

use std::{process::Command, time::Duration};

use tauri::AppHandle;

use crate::engine;

#[derive(Debug, PartialEq)]
pub struct Process {
    pub pid: i32,
    pub name: String,
    /// The app bundle it runs from.
    pub app: Option<String>,
    pub bytes: u64,
}

/// Every process, the largest first.
pub fn list(app: &AppHandle) -> Result<Vec<Process>, String> {
    let mut command = Command::new("/bin/ps");
    command.args(["-axww", "-o", "pid=,rss=,comm="]);
    engine::isolate(&mut command, &engine::home(app)?);
    let output = engine::run(command, Duration::from_secs(10))?;
    let mut processes: Vec<_> = String::from_utf8_lossy(&output).lines().filter_map(parse).collect();
    for process in &mut processes {
        // macOS tells only root about other users' processes; those keep the resident size from ps.
        if let Some(bytes) = footprint(process.pid) {
            process.bytes = bytes;
        }
    }
    processes.retain(|p| p.bytes > 0);
    processes.sort_by(|a, b| b.bytes.cmp(&a.bytes).then(a.pid.cmp(&b.pid)));
    Ok(processes)
}

fn parse(line: &str) -> Option<Process> {
    let (pid, rest) = line.trim_start().split_once(' ')?;
    let (kilobytes, path) = rest.trim_start().split_once(' ')?;
    let path = path.trim();
    // A login shell is listed as "-zsh".
    let name = path.rsplit('/').next()?.trim_start_matches('-');
    if name.is_empty() {
        return None;
    }
    // The outermost bundle: a helper belongs to the app that contains it.
    let app = path.starts_with('/').then(|| path.find(".app/")).flatten().map(|end| path[..end + 4].to_owned());
    Some(Process { pid: pid.parse().ok()?, name: name.to_owned(), app, bytes: kilobytes.parse::<u64>().ok()? * 1024 })
}

/// The number Activity Monitor shows in its Memory column.
fn footprint(pid: i32) -> Option<u64> {
    // SAFETY: all fields are plain numbers, so zero is a valid value for each.
    let mut usage: libc::rusage_info_v4 = unsafe { std::mem::zeroed() };
    // SAFETY: the buffer has the layout that this flavor names, and it outlives the call.
    let status = unsafe { libc::proc_pid_rusage(pid, libc::RUSAGE_INFO_V4, (&raw mut usage).cast()) };
    (status == 0).then_some(usage.ri_phys_footprint)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_the_process_and_the_outermost_app() {
        let helper = "/Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Helper.app/Contents/MacOS/Google Chrome Helper";
        assert_eq!(parse(&format!("  812  20480 {helper}")), Some(Process {
            pid: 812,
            name: "Google Chrome Helper".into(),
            app: Some("/Applications/Google Chrome.app".into()),
            bytes: 20480 * 1024,
        }));
        let shell = parse("99 10 -zsh").unwrap();
        assert_eq!((shell.name.as_str(), shell.app), ("zsh", None));
        assert_eq!(parse("1 5 /sbin/launchd").unwrap().name, "launchd");
        assert_eq!(parse(""), None);
        assert_eq!(parse("abc 5 /sbin/launchd"), None);
    }

    #[test]
    fn reads_the_footprint_of_its_own_process() {
        assert!(footprint(std::process::id() as i32).is_some_and(|bytes| bytes > 100_000));
    }
}
