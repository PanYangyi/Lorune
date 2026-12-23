//! Debounced filesystem watching for every open workspace folder.
//!
//! Watchers only *notify* the frontend that something under a root changed.
//! All state-changing commands still go through the path fence in `workspace`.

use crate::workspace::is_ignored_dir;
use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::Mutex;
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

const DEBOUNCE: Duration = Duration::from_millis(220);
const EVENT_NAME: &str = "workspace-changed";

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceChange {
    pub root: String,
    pub paths: Vec<String>,
}

struct RootWatch {
    // Keeping the watcher alive keeps the channel (and its callback) alive.
    // Dropping it first disconnects the receiver so the thread can exit.
    watcher: Option<RecommendedWatcher>,
    thread: Option<JoinHandle<()>>,
}

impl Drop for RootWatch {
    fn drop(&mut self) {
        self.watcher.take();
        if let Some(handle) = self.thread.take() {
            let _ = handle.join();
        }
    }
}

pub struct WatchState {
    roots: Mutex<HashMap<PathBuf, RootWatch>>,
}

impl WatchState {
    pub fn new() -> Self {
        Self {
            roots: Mutex::new(HashMap::new()),
        }
    }

    pub fn watch(&self, app: &AppHandle, root: &Path) -> Result<(), String> {
        let mut roots = self
            .roots
            .lock()
            .map_err(|_| "文件监听状态暂时不可用。".to_string())?;
        if roots.contains_key(root) {
            return Ok(());
        }
        let root_text = root.to_string_lossy().to_string();
        let emit_root = root_text.clone();
        let app_handle = app.clone();
        let watcher = spawn_watch(root, move |paths| {
            let _ = app_handle.emit(
                EVENT_NAME,
                WorkspaceChange {
                    root: emit_root.clone(),
                    paths,
                },
            );
        })?;
        roots.insert(root.to_path_buf(), watcher);
        Ok(())
    }

    pub fn unwatch(&self, root: &Path) {
        let removed = self
            .roots
            .lock()
            .ok()
            .and_then(|mut roots| roots.remove(root));
        // Join outside the lock: the watch thread may still be emitting.
        drop(removed);
    }

    #[allow(dead_code)]
    pub fn clear(&self) {
        let removed = self
            .roots
            .lock()
            .ok()
            .map(|mut roots| roots.drain().map(|(_, watch)| watch).collect::<Vec<_>>());
        drop(removed);
    }
}

/// A testable watcher: `on_change` receives absolute paths affected by a
/// burst of filesystem events after a short quiet period.
fn spawn_watch<F>(root: &Path, on_change: F) -> Result<RootWatch, String>
where
    F: Fn(Vec<String>) + Send + 'static,
{
    let (tx, rx) = mpsc::channel::<notify::Result<Event>>();
    let mut watcher = notify::recommended_watcher(move |event| {
        let _ = tx.send(event);
    })
    .map_err(|error| format!("无法启动文件监听：{error}"))?;
    watcher
        .watch(root, RecursiveMode::Recursive)
        .map_err(|error| format!("无法监听文件夹：{error}"))?;

    let root = root.to_path_buf();
    let thread = thread::spawn(move || {
        while let Ok(first) = rx.recv() {
            let mut paths = Vec::new();
            collect_event(&root, first, &mut paths);
            let deadline = Instant::now() + DEBOUNCE;
            loop {
                let remaining = deadline.saturating_duration_since(Instant::now());
                if remaining.is_zero() {
                    break;
                }
                match rx.recv_timeout(remaining) {
                    Ok(event) => collect_event(&root, event, &mut paths),
                    Err(RecvTimeoutError::Timeout) => break,
                    Err(RecvTimeoutError::Disconnected) => return,
                }
            }
            paths.sort();
            paths.dedup();
            if !paths.is_empty() {
                on_change(paths);
            }
        }
    });

    Ok(RootWatch {
        watcher: Some(watcher),
        thread: Some(thread),
    })
}

fn collect_event(root: &Path, event: notify::Result<Event>, out: &mut Vec<String>) {
    let Ok(event) = event else {
        return;
    };
    // Reads/accesses are not changes and would cause refresh loops.
    if matches!(event.kind, EventKind::Access(_)) {
        return;
    }
    if event.paths.is_empty() {
        out.push(root.to_string_lossy().to_string());
        return;
    }
    for path in event.paths {
        if let Some(kept) = relevant_path(root, &path) {
            out.push(kept);
        }
    }
}

/// Keep events for files the tree actually shows. Noise from dotfolders,
/// dependency directories, the finder and our own atomic-save temp files is
/// ignored so a `cargo build` never floods the frontend with refreshes.
fn relevant_path(root: &Path, path: &Path) -> Option<String> {
    let relative = path.strip_prefix(root).ok()?;
    if relative.as_os_str().is_empty() {
        return Some(root.to_string_lossy().to_string());
    }
    for component in relative.components() {
        let Component::Normal(part) = component else {
            continue;
        };
        let text = part.to_string_lossy();
        if text == ".DS_Store" || text.starts_with(".lorune-save-") {
            return None;
        }
        if text.starts_with('.') && text != ".well-known" {
            return None;
        }
        if is_ignored_dir(&text) {
            return None;
        }
    }
    Some(path.to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::Duration;

    #[test]
    fn noise_paths_are_filtered() {
        let root = Path::new("/tmp/lorune-watch-test");
        assert!(relevant_path(root, &root.join("notes.md")).is_some());
        assert!(relevant_path(root, &root.join(".well-known/security.txt")).is_some());
        assert!(relevant_path(root, &root.join(".git/index")).is_none());
        assert!(relevant_path(root, &root.join("node_modules/pkg/index.js")).is_none());
        assert!(relevant_path(root, &root.join("target/debug/lorune")).is_none());
        assert!(relevant_path(root, &root.join(".DS_Store")).is_none());
        assert!(relevant_path(root, &root.join(".lorune-save-abc")).is_none());
    }

    #[test]
    fn a_new_file_produces_a_debounced_notification() {
        let dir = tempfile::tempdir().unwrap();
        let root = fs::canonicalize(dir.path()).unwrap();
        let (tx, rx) = mpsc::channel::<Vec<String>>();
        let watch = spawn_watch(&root, move |paths| {
            let _ = tx.send(paths);
        })
        .unwrap();
        let target = root.join("watcher-note.md");
        fs::write(&target, "hello").unwrap();

        let mut seen = false;
        let deadline = Instant::now() + Duration::from_secs(6);
        while Instant::now() < deadline {
            match rx.recv_timeout(Duration::from_millis(500)) {
                Ok(paths) => {
                    if paths.iter().any(|path| path.ends_with("watcher-note.md")) {
                        seen = true;
                        break;
                    }
                }
                Err(RecvTimeoutError::Timeout) => continue,
                Err(RecvTimeoutError::Disconnected) => break,
            }
        }
        drop(watch);
        assert!(
            seen,
            "expected a filesystem event for the new markdown file"
        );
    }
}
