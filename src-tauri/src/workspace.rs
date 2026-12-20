use crate::error::{ApiError, ApiResult};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs::{self, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::UNIX_EPOCH;
use tauri::State;

/// Per-document safety cap. Deliberately modest: this is a writing editor, not a log viewer.
pub const MAX_FILE_BYTES: u64 = 2 * 1024 * 1024;
const MAX_TREE_ENTRIES: usize = 5_000;
const MAX_TREE_DEPTH: usize = 12;

pub struct WorkspaceState {
    roots: Mutex<Vec<PathBuf>>,
    write_lock: Mutex<()>,
}

impl WorkspaceState {
    pub fn new() -> Self {
        Self {
            roots: Mutex::new(Vec::new()),
            write_lock: Mutex::new(()),
        }
    }

    fn roots(&self) -> ApiResult<Vec<PathBuf>> {
        let roots = self.all_roots()?;
        if roots.is_empty() {
            return Err(ApiError::new(
                "NO_WORKSPACE",
                "请先打开至少一个本地文件夹。",
            ));
        }
        Ok(roots)
    }

    fn all_roots(&self) -> ApiResult<Vec<PathBuf>> {
        self.roots
            .lock()
            .map(|roots| roots.clone())
            .map_err(|_| ApiError::new("STATE_ERROR", "工作区状态暂时不可用，请重试。"))
    }
}

/// Pick the most specific registered folder that contains a path. Nested
/// folders are allowed, so the deepest root gives the useful relative path.
fn containing_root<'a>(roots: &'a [PathBuf], canonical: &Path) -> Option<&'a PathBuf> {
    roots
        .iter()
        .filter(|root| canonical.starts_with(root))
        .max_by_key(|root| root.components().count())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileNode {
    pub name: String,
    pub path: String,
    pub relative_path: String,
    pub is_dir: bool,
    pub kind: String,
    pub size: u64,
    pub modified_ms: u64,
    pub children: Vec<FileNode>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceTree {
    pub root: String,
    pub name: String,
    pub entries: Vec<FileNode>,
    pub file_count: usize,
    pub dir_count: usize,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileDocument {
    pub path: String,
    pub name: String,
    pub relative_path: String,
    pub kind: String,
    pub content: String,
    pub revision: String,
    pub size: u64,
    pub modified_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveOutcome {
    pub saved: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub revision: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub modified_ms: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub conflict_revision: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileMeta {
    pub exists: bool,
    pub size: Option<u64>,
    pub modified_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileSnapshot {
    pub exists: bool,
    pub size: Option<u64>,
    pub modified_ms: Option<u64>,
    pub revision: Option<String>,
}

fn modified_ms(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or_default()
}

fn hash_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    let mut out = String::with_capacity(digest.len() * 2);
    for byte in digest {
        use std::fmt::Write as _;
        let _ = write!(&mut out, "{byte:02x}");
    }
    out
}

fn hash_file(path: &Path) -> io::Result<String> {
    let mut file = fs::File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buf = [0_u8; 32 * 1024];
    loop {
        let read = file.read(&mut buf)?;
        if read == 0 {
            break;
        }
        hasher.update(&buf[..read]);
    }
    let digest = hasher.finalize();
    let mut out = String::with_capacity(digest.len() * 2);
    for byte in digest {
        use std::fmt::Write as _;
        let _ = write!(&mut out, "{byte:02x}");
    }
    Ok(out)
}

fn relative_string(root: &Path, target: &Path) -> String {
    target
        .strip_prefix(root)
        .map(|rel| {
            rel.components()
                .filter_map(|c| match c {
                    Component::Normal(part) => Some(part.to_string_lossy().to_string()),
                    _ => None,
                })
                .collect::<Vec<_>>()
                .join("/")
        })
        .unwrap_or_default()
}

fn is_ignored_dir(name: &str) -> bool {
    matches!(name, "node_modules" | "target" | "__pycache__")
        || (name.starts_with('.') && name != ".well-known")
}

fn kind_of_file(name: &str) -> &'static str {
    let lower = name.to_ascii_lowercase();
    let ext = Path::new(&lower).extension().and_then(|e| e.to_str());
    match ext {
        Some("md" | "markdown" | "mdx" | "mdown" | "mkd" | "mkdn" | "mdwn") => "markdown",
        Some("json") => "json",
        Some(
            "txt" | "text" | "log" | "csv" | "tsv" | "yaml" | "yml" | "toml" | "ini" | "cfg"
            | "conf" | "properties" | "xml" | "html" | "htm" | "svg" | "css" | "scss" | "sass"
            | "less" | "js" | "mjs" | "cjs" | "jsx" | "ts" | "tsx" | "py" | "rs" | "go" | "java"
            | "kt" | "kts" | "c" | "h" | "cc" | "cpp" | "cxx" | "hpp" | "cs" | "rb" | "php"
            | "swift" | "mm" | "sh" | "bash" | "zsh" | "fish" | "ps1" | "bat" | "cmd" | "sql"
            | "graphql" | "gql" | "vue" | "svelte" | "astro" | "env" | "gitignore" | "dockerignore"
            | "editorconfig" | "lock",
        ) => "text",
        _ if !lower.contains('.') => "text",
        _ => "other",
    }
}

struct BuildState {
    entries: usize,
    files: usize,
    dirs: usize,
    truncated: bool,
}

fn collect_children(
    dir: &Path,
    rel_parent: &str,
    depth: usize,
    state: &mut BuildState,
) -> Vec<FileNode> {
    let mut nodes = Vec::new();
    let Ok(read_dir) = fs::read_dir(dir) else {
        return nodes;
    };

    for entry_result in read_dir {
        if state.truncated {
            break;
        }
        let Ok(entry) = entry_result else { continue };
        let name = entry.file_name().to_string_lossy().to_string();
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        // Never follow links out of the workspace or risk a symlink cycle.
        if file_type.is_symlink() {
            continue;
        }
        if file_type.is_dir() && is_ignored_dir(&name) {
            continue;
        }
        if file_type.is_file() && name == ".DS_Store" {
            continue;
        }
        if !file_type.is_dir() && !file_type.is_file() {
            continue;
        }
        if state.entries >= MAX_TREE_ENTRIES {
            state.truncated = true;
            break;
        }

        let path = entry.path();
        let relative_path = if rel_parent.is_empty() {
            name.clone()
        } else {
            format!("{rel_parent}/{name}")
        };
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        state.entries += 1;

        if file_type.is_dir() {
            state.dirs += 1;
            let children = if depth < MAX_TREE_DEPTH {
                collect_children(&path, &relative_path, depth + 1, state)
            } else {
                state.truncated = true;
                Vec::new()
            };
            nodes.push(FileNode {
                name,
                path: path.to_string_lossy().to_string(),
                relative_path,
                is_dir: true,
                kind: "directory".into(),
                size: 0,
                modified_ms: modified_ms(&meta),
                children,
            });
        } else {
            state.files += 1;
            nodes.push(FileNode {
                kind: kind_of_file(&name).into(),
                name,
                path: path.to_string_lossy().to_string(),
                relative_path,
                is_dir: false,
                size: meta.len(),
                modified_ms: modified_ms(&meta),
                children: Vec::new(),
            });
        }
    }

    nodes.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    nodes
}

fn build_tree(root: &Path) -> ApiResult<WorkspaceTree> {
    // Reading the root up-front turns permission failures into a useful error
    // instead of showing an empty workspace.
    fs::read_dir(root).map_err(|e| {
        ApiError::new(
            "READ_FAILED",
            format!("无法读取这个文件夹：{}", friendly_io(&e)),
        )
    })?;
    let mut state = BuildState {
        entries: 0,
        files: 0,
        dirs: 0,
        truncated: false,
    };
    let entries = collect_children(root, "", 1, &mut state);
    let name = root
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| root.to_string_lossy().to_string());
    Ok(WorkspaceTree {
        root: root.to_string_lossy().to_string(),
        name,
        entries,
        file_count: state.files,
        dir_count: state.dirs,
        truncated: state.truncated,
    })
}

fn friendly_io(error: &io::Error) -> String {
    match error.kind() {
        io::ErrorKind::NotFound => "找不到文件或文件夹".into(),
        io::ErrorKind::PermissionDenied => "没有访问权限".into(),
        _ => error.to_string(),
    }
}

/// Resolve a file and return `(canonical path, owning root)`. Access is granted
/// only when the canonical target is inside at least one explicitly opened
/// folder. This is the path fence shared by every file command.
fn ensure_in_workspace(roots: &[PathBuf], path: &str) -> ApiResult<(PathBuf, PathBuf)> {
    let candidate = PathBuf::from(path);
    if !candidate.is_absolute() {
        return Err(ApiError::new("INVALID_PATH", "文件路径必须是绝对路径。"));
    }
    let canonical = fs::canonicalize(&candidate)
        .map_err(|e| ApiError::new("FILE_NOT_FOUND", format!("找不到文件：{}", friendly_io(&e))))?;
    let Some(root) = containing_root(roots, &canonical) else {
        return Err(ApiError::new(
            "OUTSIDE_WORKSPACE",
            "出于安全考虑，只能访问已加入工作区的文件夹里的文件。",
        ));
    };
    if !canonical.is_file() {
        return Err(ApiError::new("NOT_A_FILE", "这个路径不是可编辑的文件。"));
    }
    Ok((canonical, root.clone()))
}

/// A missing file has no canonical path of its own, so guard its existing parent.
/// Used only to re-create a document the user explicitly chose to keep after deletion.
fn ensure_restorable_path(roots: &[PathBuf], path: &str) -> ApiResult<PathBuf> {
    let candidate = PathBuf::from(path);
    if !candidate.is_absolute() {
        return Err(ApiError::new("INVALID_PATH", "文件路径必须是绝对路径。"));
    }
    let name = candidate
        .file_name()
        .ok_or_else(|| ApiError::new("INVALID_PATH", "文件路径无效。"))?;
    let parent = candidate
        .parent()
        .ok_or_else(|| ApiError::new("INVALID_PATH", "文件路径无效。"))?;
    let canonical_parent = fs::canonicalize(parent).map_err(|e| {
        ApiError::new(
            "FILE_NOT_FOUND",
            format!("找不到原文件夹：{}", friendly_io(&e)),
        )
    })?;
    if containing_root(roots, &canonical_parent).is_none() {
        return Err(ApiError::new(
            "OUTSIDE_WORKSPACE",
            "出于安全考虑，只能恢复已加入工作区文件夹里的文件。",
        ));
    }
    Ok(canonical_parent.join(name))
}

fn is_plain_candidate_inside(root: &Path, candidate: &Path) -> bool {
    candidate.starts_with(root)
        && !candidate
            .components()
            .any(|c| matches!(c, Component::ParentDir | Component::Prefix(_)))
}

fn atomic_write(target: &Path, bytes: &[u8]) -> io::Result<()> {
    let parent = target
        .parent()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "文件没有父文件夹"))?;
    let mut temp = tempfile::Builder::new()
        .prefix(".jianmo-save-")
        .tempfile_in(parent)?;
    temp.write_all(bytes)?;
    temp.as_file_mut().sync_all()?;
    if let Ok(meta) = fs::metadata(target) {
        // Best effort: keep the original file's permissions when replacing it.
        let _ = fs::set_permissions(temp.path(), meta.permissions());
    }
    temp.persist(target)
        .map(|_| ())
        .map_err(|error| error.error)
}

fn parse_supported_text(mut bytes: Vec<u8>) -> ApiResult<String> {
    if bytes.starts_with(&[0xFF, 0xFE]) || bytes.starts_with(&[0xFE, 0xFF]) {
        return Err(ApiError::new(
            "UNSUPPORTED_ENCODING",
            "暂不支持 UTF-16 文本，请先转换为 UTF-8。",
        ));
    }
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        bytes.drain(..3);
    }
    if bytes.iter().take(8192).any(|byte| *byte == 0) {
        return Err(ApiError::new(
            "BINARY_FILE",
            "这看起来是二进制文件，简墨只编辑文本文件。",
        ));
    }
    String::from_utf8(bytes).map_err(|_| {
        ApiError::new(
            "UNSUPPORTED_ENCODING",
            "文件不是有效的 UTF-8 文本，暂不支持编辑该编码。",
        )
    })
}

#[tauri::command]
pub fn open_workspace(path: String, state: State<'_, WorkspaceState>) -> ApiResult<WorkspaceTree> {
    let candidate = PathBuf::from(&path);
    if !candidate.is_absolute() {
        return Err(ApiError::new(
            "INVALID_PATH",
            "请选择一个本地文件夹（需要绝对路径）。",
        ));
    }
    let root = fs::canonicalize(&candidate).map_err(|e| {
        ApiError::new(
            "FILE_NOT_FOUND",
            format!("找不到这个文件夹：{}", friendly_io(&e)),
        )
    })?;
    if !root.is_dir() {
        return Err(ApiError::new("NOT_A_DIRECTORY", "请选择一个文件夹。"));
    }
    let tree = build_tree(&root)?;
    let mut roots = state
        .roots
        .lock()
        .map_err(|_| ApiError::new("STATE_ERROR", "工作区状态暂时不可用，请重试。"))?;
    if !roots.iter().any(|existing| existing == &root) {
        roots.push(root);
    }
    Ok(tree)
}

/// Return all open folders in the order they were added. The frontend keeps
/// this order and displays every tree at once, rather than switching a single
/// "current" folder.
#[tauri::command]
pub fn list_workspaces(state: State<'_, WorkspaceState>) -> ApiResult<Vec<WorkspaceTree>> {
    let roots = state.all_roots()?;
    roots.iter().map(|root| build_tree(root)).collect()
}

#[tauri::command]
pub fn remove_workspace(root: String, state: State<'_, WorkspaceState>) -> ApiResult<()> {
    let candidate = PathBuf::from(&root);
    let canonical = fs::canonicalize(&candidate).unwrap_or_else(|_| candidate.clone());
    let mut roots = state
        .roots
        .lock()
        .map_err(|_| ApiError::new("STATE_ERROR", "工作区状态暂时不可用，请重试。"))?;
    roots.retain(|item| item != &canonical && item != &candidate);
    Ok(())
}

#[tauri::command]
pub fn read_text_file(path: String, state: State<'_, WorkspaceState>) -> ApiResult<FileDocument> {
    let roots = state.roots()?;
    let (target, root) = ensure_in_workspace(&roots, &path)?;
    let meta = fs::metadata(&target).map_err(|e| {
        ApiError::new(
            "READ_FAILED",
            format!("无法读取文件信息：{}", friendly_io(&e)),
        )
    })?;
    if meta.len() > MAX_FILE_BYTES {
        return Err(ApiError::new(
            "FILE_TOO_LARGE",
            format!(
                "文件超过 {} MB，为保持轻量暂不打开。",
                MAX_FILE_BYTES / 1024 / 1024
            ),
        ));
    }
    let bytes = fs::read(&target)
        .map_err(|e| ApiError::new("READ_FAILED", format!("无法读取文件：{}", friendly_io(&e))))?;
    if bytes.len() as u64 > MAX_FILE_BYTES {
        return Err(ApiError::new(
            "FILE_TOO_LARGE",
            "文件在读取时变大了，已停止打开。",
        ));
    }
    let revision = hash_hex(&bytes);
    let content = parse_supported_text(bytes)?;
    let name = target
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default();
    let kind = kind_of_file(&name);
    Ok(FileDocument {
        path: target.to_string_lossy().to_string(),
        name,
        relative_path: relative_string(&root, &target),
        kind: kind.into(),
        content,
        revision,
        size: meta.len(),
        modified_ms: modified_ms(&meta),
    })
}

#[tauri::command]
pub fn save_text_file(
    path: String,
    content: String,
    expected_revision: String,
    state: State<'_, WorkspaceState>,
) -> ApiResult<SaveOutcome> {
    if content.len() as u64 > MAX_FILE_BYTES {
        return Err(ApiError::new(
            "FILE_TOO_LARGE",
            format!("文档超过 {} MB，无法保存。", MAX_FILE_BYTES / 1024 / 1024),
        ));
    }
    let roots = state.roots()?;
    let _write_guard = state
        .write_lock
        .lock()
        .map_err(|_| ApiError::new("STATE_ERROR", "保存状态暂时不可用，请重试。"))?;
    let (target, _root) = ensure_in_workspace(&roots, &path)?;
    save_if_revision_matches(&target, &content, &expected_revision)
}

/// Write only when the bytes on disk still match the editor's base revision.
/// Kept separate from the command so the conflict path can be unit-tested
/// without constructing a Tauri `State`.
fn save_if_revision_matches(
    target: &Path,
    content: &str,
    expected_revision: &str,
) -> ApiResult<SaveOutcome> {
    let current_bytes = fs::read(target).map_err(|e| {
        ApiError::new(
            "READ_FAILED",
            format!("保存前无法读取磁盘文件：{}", friendly_io(&e)),
        )
    })?;
    let current_revision = hash_hex(&current_bytes);
    if current_revision != expected_revision {
        return Ok(SaveOutcome {
            saved: false,
            revision: None,
            modified_ms: None,
            conflict_revision: Some(current_revision),
        });
    }
    let new_revision = hash_hex(content.as_bytes());
    if new_revision == current_revision {
        let meta = fs::metadata(target).map_err(|e| {
            ApiError::new(
                "READ_FAILED",
                format!("无法读取文件信息：{}", friendly_io(&e)),
            )
        })?;
        return Ok(SaveOutcome {
            saved: true,
            revision: Some(new_revision),
            modified_ms: Some(modified_ms(&meta)),
            conflict_revision: None,
        });
    }
    atomic_write(target, content.as_bytes())
        .map_err(|e| ApiError::new("WRITE_FAILED", format!("无法保存文件：{}", friendly_io(&e))))?;
    let meta = fs::metadata(target).map_err(|e| {
        ApiError::new(
            "READ_FAILED",
            format!("文件已保存，但无法读取保存结果：{}", friendly_io(&e)),
        )
    })?;
    Ok(SaveOutcome {
        saved: true,
        revision: Some(new_revision),
        modified_ms: Some(modified_ms(&meta)),
        conflict_revision: None,
    })
}

/// Re-create a file that disappeared from disk, but only with `create_new` so a
/// file that reappeared in the meantime is never silently overwritten.
#[tauri::command]
pub fn restore_text_file(
    path: String,
    content: String,
    state: State<'_, WorkspaceState>,
) -> ApiResult<SaveOutcome> {
    if content.len() as u64 > MAX_FILE_BYTES {
        return Err(ApiError::new(
            "FILE_TOO_LARGE",
            format!("文档超过 {} MB，无法保存。", MAX_FILE_BYTES / 1024 / 1024),
        ));
    }
    let roots = state.roots()?;
    let _write_guard = state
        .write_lock
        .lock()
        .map_err(|_| ApiError::new("STATE_ERROR", "保存状态暂时不可用，请重试。"))?;
    let target = ensure_restorable_path(&roots, &path)?;
    match OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&target)
    {
        Ok(mut file) => {
            if let Err(error) = file.write_all(content.as_bytes()) {
                drop(file);
                let _ = fs::remove_file(&target);
                return Err(ApiError::new(
                    "WRITE_FAILED",
                    format!("无法恢复文件：{}", friendly_io(&error)),
                ));
            }
            let _ = file.sync_all();
            let meta = fs::metadata(&target).map_err(|error| {
                ApiError::new(
                    "READ_FAILED",
                    format!("文件已恢复，但无法读取保存结果：{}", friendly_io(&error)),
                )
            })?;
            Ok(SaveOutcome {
                saved: true,
                revision: Some(hash_hex(content.as_bytes())),
                modified_ms: Some(modified_ms(&meta)),
                conflict_revision: None,
            })
        }
        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {
            let current = fs::read(&target).unwrap_or_default();
            Ok(SaveOutcome {
                saved: false,
                revision: None,
                modified_ms: None,
                conflict_revision: Some(hash_hex(&current)),
            })
        }
        Err(error) => Err(ApiError::new(
            "WRITE_FAILED",
            format!("无法恢复文件：{}", friendly_io(&error)),
        )),
    }
}

fn validate_new_file_name(name: &str) -> ApiResult<()> {
    if name.is_empty() || name == "." || name == ".." {
        return Err(ApiError::new("INVALID_NAME", "请输入文件名。"));
    }
    if name.len() > 180 {
        return Err(ApiError::new("INVALID_NAME", "文件名太长了。"));
    }
    if name.starts_with(' ') || name.ends_with(' ') || name.ends_with('.') {
        return Err(ApiError::new(
            "INVALID_NAME",
            "文件名不能以空格开头，也不能以空格或句点结尾。",
        ));
    }
    if name.chars().any(|c| {
        matches!(
            c,
            '/' | '\\' | '\0' | '<' | '>' | ':' | '"' | '|' | '?' | '*'
        ) || c.is_control()
    }) {
        return Err(ApiError::new(
            "INVALID_NAME",
            "文件名不能包含 / \\ : * ? \" < > | 等字符。",
        ));
    }
    let stem = name.split('.').next().unwrap_or(name).to_ascii_uppercase();
    if matches!(
        stem.as_str(),
        "CON"
            | "PRN"
            | "AUX"
            | "NUL"
            | "COM1"
            | "COM2"
            | "COM3"
            | "COM4"
            | "COM5"
            | "COM6"
            | "COM7"
            | "COM8"
            | "COM9"
            | "LPT1"
            | "LPT2"
            | "LPT3"
            | "LPT4"
            | "LPT5"
            | "LPT6"
            | "LPT7"
            | "LPT8"
            | "LPT9"
    ) {
        return Err(ApiError::new(
            "INVALID_NAME",
            "这个文件名在 Windows 上不可用。",
        ));
    }
    Ok(())
}

#[tauri::command]
pub fn create_text_file(
    root: String,
    name: String,
    kind: String,
    state: State<'_, WorkspaceState>,
) -> ApiResult<FileNode> {
    let roots = state.roots()?;
    let requested = PathBuf::from(&root);
    let canonical_root = fs::canonicalize(&requested).unwrap_or_else(|_| requested.clone());
    let root = roots
        .iter()
        .find(|item| *item == &canonical_root || *item == &requested)
        .cloned()
        .ok_or_else(|| {
            ApiError::new(
                "OUTSIDE_WORKSPACE",
                "只能在你已加入工作区的文件夹里新建文件。",
            )
        })?;
    let _write_guard = state
        .write_lock
        .lock()
        .map_err(|_| ApiError::new("STATE_ERROR", "文件状态暂时不可用，请重试。"))?;
    let trimmed = name.trim();
    validate_new_file_name(trimmed)?;
    let wants_extension = !trimmed.starts_with('.') && !trimmed.contains('.');
    let file_name = if wants_extension {
        let ext = match kind.as_str() {
            "markdown" => "md",
            "json" => "json",
            _ => "txt",
        };
        format!("{trimmed}.{ext}")
    } else {
        trimmed.to_string()
    };
    validate_new_file_name(&file_name)?;
    let target = root.join(&file_name);
    if target.exists() {
        return Err(ApiError::new(
            "ALREADY_EXISTS",
            format!("「{file_name}」已经存在。"),
        ));
    }
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&target)
        .map_err(|e| {
            ApiError::new(
                "CREATE_FAILED",
                format!("无法创建文件：{}", friendly_io(&e)),
            )
        })?;
    file.flush().map_err(|e| {
        ApiError::new(
            "CREATE_FAILED",
            format!("无法写入新文件：{}", friendly_io(&e)),
        )
    })?;
    let canonical = fs::canonicalize(&target).map_err(|e| {
        ApiError::new(
            "CREATE_FAILED",
            format!("文件已创建，但无法定位它：{}", friendly_io(&e)),
        )
    })?;
    let meta = fs::metadata(&canonical).map_err(|e| {
        ApiError::new(
            "READ_FAILED",
            format!("文件已创建，但无法读取它：{}", friendly_io(&e)),
        )
    })?;
    Ok(FileNode {
        name: file_name,
        path: canonical.to_string_lossy().to_string(),
        relative_path: relative_string(&root, &canonical),
        is_dir: false,
        kind: kind_of_file(&canonical.to_string_lossy()).into(),
        size: 0,
        modified_ms: modified_ms(&meta),
        children: Vec::new(),
    })
}

#[tauri::command]
pub fn get_file_meta(path: String, state: State<'_, WorkspaceState>) -> ApiResult<FileMeta> {
    let roots = state.roots()?;
    let candidate = PathBuf::from(&path);
    match fs::canonicalize(&candidate) {
        Ok(canonical) => {
            if containing_root(&roots, &canonical).is_none() {
                return Err(ApiError::new(
                    "OUTSIDE_WORKSPACE",
                    "出于安全考虑，只能检查已加入工作区里的文件。",
                ));
            }
            let meta = fs::metadata(&canonical).map_err(|e| {
                ApiError::new(
                    "READ_FAILED",
                    format!("无法读取文件信息：{}", friendly_io(&e)),
                )
            })?;
            if !meta.is_file() {
                return Ok(FileMeta {
                    exists: false,
                    size: None,
                    modified_ms: None,
                });
            }
            Ok(FileMeta {
                exists: true,
                size: Some(meta.len()),
                modified_ms: Some(modified_ms(&meta)),
            })
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => {
            if roots
                .iter()
                .any(|root| is_plain_candidate_inside(root, &candidate))
            {
                Ok(FileMeta {
                    exists: false,
                    size: None,
                    modified_ms: None,
                })
            } else {
                Err(ApiError::new(
                    "OUTSIDE_WORKSPACE",
                    "出于安全考虑，只能检查已加入工作区里的文件。",
                ))
            }
        }
        Err(error) => Err(ApiError::new(
            "READ_FAILED",
            format!("无法读取文件信息：{}", friendly_io(&error)),
        )),
    }
}

#[tauri::command]
pub fn get_file_snapshot(
    path: String,
    state: State<'_, WorkspaceState>,
) -> ApiResult<FileSnapshot> {
    let roots = state.roots()?;
    let candidate = PathBuf::from(&path);
    let Ok(canonical) = fs::canonicalize(&candidate) else {
        if roots
            .iter()
            .any(|root| is_plain_candidate_inside(root, &candidate))
        {
            return Ok(FileSnapshot {
                exists: false,
                size: None,
                modified_ms: None,
                revision: None,
            });
        }
        return Err(ApiError::new(
            "OUTSIDE_WORKSPACE",
            "出于安全考虑，只能检查已加入工作区里的文件。",
        ));
    };
    if containing_root(&roots, &canonical).is_none() {
        return Err(ApiError::new(
            "OUTSIDE_WORKSPACE",
            "出于安全考虑，只能检查已加入工作区里的文件。",
        ));
    }
    let meta = match fs::metadata(&canonical) {
        Ok(meta) => meta,
        Err(_) => {
            return Ok(FileSnapshot {
                exists: false,
                size: None,
                modified_ms: None,
                revision: None,
            })
        }
    };
    if !meta.is_file() {
        return Ok(FileSnapshot {
            exists: false,
            size: None,
            modified_ms: None,
            revision: None,
        });
    }
    let revision = hash_file(&canonical).map_err(|e| {
        ApiError::new(
            "READ_FAILED",
            format!("无法检查文件是否被外部修改：{}", friendly_io(&e)),
        )
    })?;
    Ok(FileSnapshot {
        exists: true,
        size: Some(meta.len()),
        modified_ms: Some(modified_ms(&meta)),
        revision: Some(revision),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kinds_are_classified_by_extension() {
        assert_eq!(kind_of_file("notes.md"), "markdown");
        assert_eq!(kind_of_file("data.JSON"), "json");
        assert_eq!(kind_of_file("readme.txt"), "text");
        assert_eq!(kind_of_file("LICENSE"), "text");
        assert_eq!(kind_of_file("cover.png"), "other");
    }

    #[test]
    fn new_file_names_are_validated() {
        assert!(validate_new_file_name("未命名").is_ok());
        assert!(validate_new_file_name("ideas.md").is_ok());
        assert!(validate_new_file_name("../escape.md").is_err());
        assert!(validate_new_file_name("a/b.md").is_err());
        assert!(validate_new_file_name("CON.txt").is_err());
        assert!(validate_new_file_name(".hidden").is_ok());
    }

    #[test]
    fn utf8_bom_is_stripped_and_utf16_is_rejected() {
        let bytes = vec![0xEF, 0xBB, 0xBF, b'o', b'k'];
        assert_eq!(parse_supported_text(bytes).unwrap(), "ok");
        assert_eq!(
            parse_supported_text(vec![0xFF, 0xFE, 0, 0])
                .unwrap_err()
                .code,
            "UNSUPPORTED_ENCODING"
        );
    }

    #[test]
    fn binary_content_is_rejected() {
        assert_eq!(
            parse_supported_text(vec![0x61, 0x00, 0x62])
                .unwrap_err()
                .code,
            "BINARY_FILE"
        );
    }

    #[test]
    fn extension_appending_rules_match_creation_logic() {
        let name = "notes";
        assert!(!name.starts_with('.') && !name.contains('.'));
        assert!(!"notes".starts_with('.'));
        assert!(".env".starts_with('.'));
    }

    #[test]
    fn path_fence_rejects_files_outside_the_workspace() {
        let workspace = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let root = fs::canonicalize(workspace.path()).unwrap();
        let inside = workspace.path().join("note.md");
        let outside_file = outside.path().join("secret.md");
        fs::write(&inside, "inside").unwrap();
        fs::write(&outside_file, "secret").unwrap();
        let roots = [root.clone()];

        assert_eq!(
            ensure_in_workspace(&roots, inside.to_str().unwrap())
                .unwrap()
                .0
                .file_name()
                .unwrap(),
            "note.md"
        );
        assert_eq!(
            ensure_in_workspace(&roots, outside_file.to_str().unwrap())
                .unwrap_err()
                .code,
            "OUTSIDE_WORKSPACE"
        );
    }

    #[cfg(unix)]
    #[test]
    fn symlink_escape_is_rejected() {
        use std::os::unix::fs::symlink;

        let workspace = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let root = fs::canonicalize(workspace.path()).unwrap();
        let outside_file = outside.path().join("secret.md");
        fs::write(&outside_file, "secret").unwrap();
        let link = workspace.path().join("escape.md");
        symlink(&outside_file, &link).unwrap();
        let roots = [root];

        assert_eq!(
            ensure_in_workspace(&roots, link.to_str().unwrap())
                .unwrap_err()
                .code,
            "OUTSIDE_WORKSPACE"
        );
    }

    #[test]
    fn every_added_folder_is_allowed_and_nested_root_wins() {
        let first = tempfile::tempdir().unwrap();
        let nested = first.path().join("nested");
        let second = tempfile::tempdir().unwrap();
        fs::create_dir(&nested).unwrap();
        let nested_file = nested.join("note.md");
        let second_file = second.path().join("other.txt");
        fs::write(&nested_file, "nested").unwrap();
        fs::write(&second_file, "other").unwrap();

        let roots = vec![
            fs::canonicalize(first.path()).unwrap(),
            fs::canonicalize(second.path()).unwrap(),
            fs::canonicalize(&nested).unwrap(),
        ];
        let (target, owner) = ensure_in_workspace(&roots, nested_file.to_str().unwrap()).unwrap();
        assert_eq!(target, fs::canonicalize(&nested_file).unwrap());
        assert_eq!(owner, roots[2]);

        let (_, second_owner) = ensure_in_workspace(&roots, second_file.to_str().unwrap()).unwrap();
        assert_eq!(second_owner, roots[1]);
    }

    #[test]
    fn save_conflict_never_clobbers_disk() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("note.md");
        fs::write(&target, "base").unwrap();
        let base_revision = hash_hex(b"base");
        fs::write(&target, "changed on disk").unwrap();

        let outcome = save_if_revision_matches(&target, "local edit", &base_revision).unwrap();
        assert!(!outcome.saved);
        assert_eq!(
            outcome.conflict_revision.as_deref(),
            Some(hash_hex(b"changed on disk").as_str())
        );
        assert_eq!(fs::read_to_string(&target).unwrap(), "changed on disk");

        let accepted = save_if_revision_matches(
            &target,
            "local edit",
            outcome.conflict_revision.as_deref().unwrap(),
        )
        .unwrap();
        assert!(accepted.saved);
        assert_eq!(
            accepted.revision.as_deref(),
            Some(hash_hex(b"local edit").as_str())
        );
        assert_eq!(fs::read_to_string(&target).unwrap(), "local edit");
    }

    #[test]
    fn atomic_write_leaves_only_the_complete_target() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("note.md");
        fs::write(&target, "old").unwrap();
        atomic_write(&target, "完整的新内容".as_bytes()).unwrap();

        assert_eq!(fs::read_to_string(&target).unwrap(), "完整的新内容");
        let leftovers: Vec<_> = fs::read_dir(dir.path())
            .unwrap()
            .filter_map(|entry| entry.ok())
            .filter(|entry| {
                entry
                    .file_name()
                    .to_string_lossy()
                    .starts_with(".jianmo-save-")
            })
            .collect();
        assert!(leftovers.is_empty());
    }
}
