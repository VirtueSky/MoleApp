//! Runs bridge.sh, one job at a time, with progress, a deadline and cancelling.

use std::{
    fs::{self, OpenOptions},
    io::{BufReader, Read, Write},
    os::unix::fs::OpenOptionsExt,
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::{
        Arc, Mutex, MutexGuard,
        atomic::{AtomicU64, Ordering},
        mpsc::{self, RecvTimeoutError},
    },
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use crate::{
    engine::{isolate, kill_tree},
    plan::{Record, read_record},
};

/// How long a cancelled engine gets to stop cleanly.
const GRACE: Duration = Duration::from_secs(8);

#[derive(Default)]
enum State {
    #[default]
    Idle,
    Running { child: Child, stop_at: Option<Instant> },
    /// An app update is being installed.
    Reserved,
}

/// Keeps every job from starting until it is dropped.
pub struct Reservation<'a>(&'a Job);

impl Drop for Reservation<'_> {
    fn drop(&mut self) {
        *self.0.lock() = State::Idle;
    }
}

/// The one job that may run. Two engines at once could remove what the other
/// is still inspecting.
#[derive(Default)]
pub struct Job(Mutex<State>);

pub struct Outcome {
    pub records: Vec<Record>,
    pub cancelled: bool,
}

pub struct Request {
    pub command: Command,
    pub home: PathBuf,
    pub approved: Option<Vec<u8>>,
    pub timeout: Duration,
}

/// A private file with the approved list, deleted when dropped.
struct ApprovedFile(PathBuf);

impl ApprovedFile {
    fn create(content: &[u8]) -> Result<Self, String> {
        let path = std::env::temp_dir().join(format!("cleanmac-{}", unique_id()));
        let mut file = OpenOptions::new().write(true).create_new(true).mode(0o600).open(&path).map_err(|e| format!("engine_failed: {e}"))?;
        let guard = Self(path);
        file.write_all(content).map_err(|e| format!("engine_failed: {e}"))?;
        Ok(guard)
    }
}

impl Drop for ApprovedFile {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

pub fn unique_id() -> String {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_nanos());
    format!("{}-{nanos}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed))
}

impl Job {
    fn lock(&self) -> MutexGuard<'_, State> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn reserve(&self) -> Result<Reservation<'_>, String> {
        let mut state = self.lock();
        if !matches!(*state, State::Idle) {
            return Err("busy".into());
        }
        *state = State::Reserved;
        Ok(Reservation(self))
    }

    /// Asks the engine to stop. `run` returns what was finished until then.
    pub fn cancel(&self) {
        if let State::Running { child, stop_at } = &mut *self.lock()
            && stop_at.is_none()
        {
            *stop_at = Some(Instant::now() + GRACE);
            signal_group(child, libc::SIGTERM);
        }
    }

    /// Used when the app quits: nothing may keep deleting in the background.
    pub fn kill(&self) {
        if let State::Running { child, .. } = &mut *self.lock() {
            signal_group(child, libc::SIGKILL);
        }
    }

    pub fn run(&self, request: Request, mut on_record: impl FnMut(&Record)) -> Result<Outcome, String> {
        let Request { mut command, home, approved, timeout } = request;
        isolate(&mut command, &home);
        let approved = approved.map(|content| ApprovedFile::create(&content)).transpose()?;
        if let Some(file) = &approved {
            command.env("CLEANMAC_APPROVED", &file.0);
        }

        let (stdout, stderr) = {
            let mut state = self.lock();
            if !matches!(*state, State::Idle) {
                return Err("busy".into());
            }
            let mut child = command.stderr(Stdio::piped()).spawn().map_err(|e| format!("engine_failed: {e}"))?;
            let pipes = (child.stdout.take(), child.stderr.take());
            *state = State::Running { child, stop_at: None };
            pipes
        };
        // From here on every path must reach `finish`.
        let errors = Arc::new(Mutex::new(Vec::new()));
        if let Some(stderr) = stderr {
            keep_tail(stderr, errors.clone());
        }
        let (sender, receiver) = mpsc::channel();
        if let Some(stdout) = stdout {
            thread::spawn(move || {
                let mut input = BufReader::new(stdout);
                while let Ok(Some(record)) = read_record(&mut input) {
                    if sender.send(record).is_err() {
                        break;
                    }
                }
            });
        }

        let deadline = Instant::now() + timeout;
        let mut records: Vec<Record> = Vec::new();
        let mut timed_out = false;
        // The end record finishes the job: helpers the engine leaves in the
        // background may keep the pipe open for longer.
        loop {
            match receiver.recv_timeout(Duration::from_millis(100)) {
                Ok(record) => {
                    on_record(&record);
                    let last = record[0] == "E";
                    records.push(record);
                    if last {
                        break;
                    }
                }
                Err(RecvTimeoutError::Disconnected) => break,
                Err(RecvTimeoutError::Timeout) => {}
            }
            if self.stop_due() {
                break;
            }
            if Instant::now() >= deadline {
                timed_out = true;
                break;
            }
        }
        let cancelled = self.finish();
        let ended = records.last().is_some_and(|r| r[0] == "E");
        if timed_out && records.is_empty() {
            return Err("timeout: the engine took too long".into());
        }
        if records.is_empty() && !cancelled {
            let tail = errors.lock().unwrap_or_else(|e| e.into_inner());
            return Err(format!("engine_failed: {}", String::from_utf8_lossy(&tail).trim()));
        }
        Ok(Outcome { records, cancelled: cancelled && !ended })
    }

    fn stop_due(&self) -> bool {
        matches!(&*self.lock(), State::Running { stop_at: Some(at), .. } if Instant::now() >= *at)
    }

    /// Reaps the engine, killing it when it does not exit by itself. Returns
    /// whether it had been cancelled.
    fn finish(&self) -> bool {
        let until = Instant::now() + Duration::from_secs(3);
        loop {
            let mut state = self.lock();
            let State::Running { child, stop_at } = &mut *state else { return false };
            let cancelled = stop_at.is_some();
            let exited = matches!(child.try_wait(), Ok(Some(_)));
            if exited || Instant::now() >= until {
                if !exited {
                    kill_tree(child);
                }
                *state = State::Idle;
                return cancelled;
            }
            drop(state);
            thread::sleep(Duration::from_millis(20));
        }
    }
}

fn signal_group(child: &Child, signal: libc::c_int) {
    // SAFETY: the child leads its own process group, and it is reaped only
    // while the job lock, which the caller holds, is taken.
    unsafe { libc::killpg(child.id() as libc::pid_t, signal) };
}

/// Keeps the last few KB of an error stream for the error message.
fn keep_tail(mut pipe: impl Read + Send + 'static, tail: Arc<Mutex<Vec<u8>>>) {
    const LIMIT: usize = 4096;
    thread::spawn(move || {
        let mut chunk = [0; 1024];
        while let Ok(n @ 1..) = pipe.read(&mut chunk) {
            let mut tail = tail.lock().unwrap_or_else(|e| e.into_inner());
            tail.extend_from_slice(&chunk[..n]);
            let extra = tail.len().saturating_sub(LIMIT);
            tail.drain(..extra);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(script: &str, approved: Option<&[u8]>, timeout: Duration) -> Request {
        let mut command = Command::new("/bin/bash");
        command.args(["-c", script]);
        Request { command, home: "/tmp".into(), approved: approved.map(<[u8]>::to_vec), timeout }
    }
    const LONG: Duration = Duration::from_secs(20);

    #[test]
    fn passes_the_approved_list_and_removes_it_afterwards() {
        let script = r#"printf '3\0%s\0%s\0%s\0' D "$CLEANMAC_APPROVED" "$(tr '\0' '|' < "$CLEANMAC_APPROVED")"; printf '2\0E\0000\0'"#;
        let outcome = Job::default().run(request(script, Some(b"id\0/x\0"), LONG), |_| {}).unwrap();
        assert_eq!(outcome.records[0][2], "id|/x|");
        assert_eq!(outcome.records[1], ["E", "0"]);
        assert!(!PathBuf::from(&outcome.records[0][1]).exists());
    }

    #[test]
    fn ends_at_the_end_record_even_when_a_helper_keeps_the_pipe() {
        let started = Instant::now();
        let outcome = Job::default().run(request(r"printf '2\0E\0000\0'; sleep 15 & disown", None, LONG), |_| {}).unwrap();
        assert!(!outcome.cancelled && started.elapsed() < Duration::from_secs(10));
    }

    #[test]
    fn cancelling_keeps_finished_records_and_frees_the_job() {
        let job = Arc::new(Job::default());
        let other = job.clone();
        let script = r"trap 'exit 143' TERM; printf '2\0D\0/a\0'; sleep 15 & wait";
        let outcome = job
            .run(request(script, None, LONG), |_| {
                assert_eq!(other.run(request("true", None, LONG), |_| {}).err().as_deref(), Some("busy"));
                other.cancel();
            })
            .unwrap();
        assert!(outcome.cancelled);
        assert_eq!(outcome.records, [["D", "/a"]]);
        assert!(job.run(request(r"printf '2\0E\0000\0'", None, LONG), |_| {}).is_ok());
    }

    #[test]
    fn a_reservation_blocks_jobs_until_it_is_dropped() {
        let job = Job::default();
        let run = || job.run(request(r"printf '2\0E\0000\0'", None, LONG), |_| {}).err();
        let reserved = job.reserve().ok().unwrap();
        assert_eq!(run().as_deref(), Some("busy"));
        assert_eq!(job.reserve().err().as_deref(), Some("busy"));
        drop(reserved);
        assert_eq!(run(), None);
    }

    #[test]
    fn reports_failures_and_timeouts() {
        let failed = Job::default().run(request("echo broken >&2; sleep 0.2; exit 3", None, LONG), |_| {}).err().unwrap();
        assert!(failed.contains("broken"), "{failed}");
        let late = Job::default().run(request("sleep 15", None, Duration::from_millis(300)), |_| {}).err().unwrap();
        assert!(late.starts_with("timeout"), "{late}");
    }
}
