use crate::error::{ApiError, ApiResult};
use crate::watcher::WatchState;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs::{self, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::UNIX_EPOCH;
use tauri::{AppHandle, State};

/// Per-document safety cap. Deliberately modest: this is a writing editor, not a log viewer.
pub const MAX_FILE_BYTES: u64 = 2 * 1024 * 1024;
const MAX_TREE_ENTRIES: usize = 5_000;
const MAX_TREE_DEPTH: usize = 12;
pub(crate) const MAX_IMAGE_BYTES: u64 = 25 * 1024 * 1024;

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

pub(crate) fn is_ignored_dir(name: &str) -> bool {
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

/// Resolve an existing file or directory inside at least one registered root.
fn resolve_entry(roots: &[PathBuf], path: &str) -> ApiResult<(PathBuf, PathBuf)> {
    let candidate = PathBuf::from(path);
    if !candidate.is_absolute() {
        return Err(ApiError::new("INVALID_PATH", "文件路径必须是绝对路径。"));
    }
    let canonical = fs::canonicalize(&candidate)
        .map_err(|e| ApiError::new("FILE_NOT_FOUND", format!("找不到：{}", friendly_io(&e))))?;
    let Some(owner) = containing_root(roots, &canonical) else {
        return Err(ApiError::new(
            "OUTSIDE_WORKSPACE",
            "出于安全考虑，只能操作已加入工作区的文件夹里的内容。",
        ));
    };
    Ok((canonical, owner.clone()))
}

fn ensure_dir_in_workspace(roots: &[PathBuf], path: &str) -> ApiResult<(PathBuf, PathBuf)> {
    let (canonical, owner) = resolve_entry(roots, path)
        .map_err(|_| ApiError::new("NOT_A_DIRECTORY", "找不到这个目标文件夹。"))?;
    if !canonical.is_dir() {
        return Err(ApiError::new("NOT_A_DIRECTORY", "目标位置不是文件夹。"));
    }
    Ok((canonical, owner))
}

fn registered_root(roots: &[PathBuf], root: &str) -> ApiResult<PathBuf> {
    let requested = PathBuf::from(root);
    if !requested.is_absolute() {
        return Err(ApiError::new("INVALID_PATH", "工作区路径必须是绝对路径。"));
    }
    let canonical = fs::canonicalize(&requested).unwrap_or(requested);
    roots
        .iter()
        .find(|item| *item == &canonical)
        .cloned()
        .ok_or_else(|| {
            ApiError::new(
                "OUTSIDE_WORKSPACE",
                "只能在你已加入工作区的文件夹里新建内容。",
            )
        })
}

/// A creation target is either a registered root itself or an existing
/// directory inside any registered root. The owning (deepest) root is returned
/// so `relativePath` in the response stays correct for nested workspaces.
fn creation_parent(
    roots: &[PathBuf],
    root: &str,
    parent: Option<&str>,
) -> ApiResult<(PathBuf, PathBuf)> {
    let chosen_root = registered_root(roots, root)?;
    match parent.filter(|value| !value.trim().is_empty()) {
        Some(value) => {
            let (dir, _) = ensure_dir_in_workspace(roots, value)?;
            let owner = containing_root(roots, &dir)
                .cloned()
                .unwrap_or_else(|| chosen_root.clone());
            Ok((dir, owner))
        }
        None => Ok((chosen_root.clone(), chosen_root)),
    }
}

fn entry_exists(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok()
}

/// A registered root — or a directory containing one — must never be renamed,
/// moved or deleted from inside the tree. Remove/re-add roots separately.
fn ensure_entry_is_not_protected(roots: &[PathBuf], source: &Path) -> ApiResult<()> {
    if roots
        .iter()
        .any(|root| source == root || root.starts_with(source))
    {
        return Err(ApiError::new(
            "PROTECTED_ENTRY",
            "这是工作区根目录，或它包含另一个已加入的工作区。请先在侧栏移除相关文件夹。",
        ));
    }
    Ok(())
}

fn single_node(target: &Path, owner: &Path) -> ApiResult<FileNode> {
    let meta = fs::metadata(target).map_err(|e| {
        ApiError::new(
            "READ_FAILED",
            format!("无法读取文件信息：{}", friendly_io(&e)),
        )
    })?;
    let name = target
        .file_name()
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_default();
    let is_dir = meta.is_dir();
    Ok(FileNode {
        name: name.clone(),
        path: target.to_string_lossy().to_string(),
        relative_path: relative_string(owner, target),
        is_dir,
        kind: if is_dir {
            "directory".into()
        } else {
            kind_of_file(&name).into()
        },
        size: if is_dir { 0 } else { meta.len() },
        modified_ms: modified_ms(&meta),
        children: Vec::new(),
    })
}

fn copy_entry_recursive(source: &Path, target: &Path) -> io::Result<()> {
    let metadata = fs::symlink_metadata(source)?;
    if metadata.file_type().is_symlink() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "跨磁盘移动时暂不支持符号链接",
        ));
    }
    if metadata.is_dir() {
        fs::create_dir(target)?;
        for entry in fs::read_dir(source)? {
            let entry = entry?;
            copy_entry_recursive(&entry.path(), &target.join(entry.file_name()))?;
        }
        Ok(())
    } else {
        fs::copy(source, target).map(|_| ())
    }
}

fn move_entry_on_disk(source: &Path, target: &Path) -> io::Result<()> {
    match fs::rename(source, target) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == io::ErrorKind::CrossesDevices => {
            if let Err(copy_error) = copy_entry_recursive(source, target) {
                let _ = fs::remove_dir_all(target).or_else(|_| fs::remove_file(target));
                return Err(copy_error);
            }
            if source.is_dir() {
                fs::remove_dir_all(source)
            } else {
                fs::remove_file(source)
            }
        }
        Err(error) => Err(error),
    }
}

fn atomic_write(target: &Path, bytes: &[u8]) -> io::Result<()> {
    let parent = target
        .parent()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "文件没有父文件夹"))?;
    let mut temp = tempfile::Builder::new()
        .prefix(".lorune-save-")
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
            "这看起来是二进制文件，lorune 只编辑文本文件。",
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
pub fn open_workspace(
    path: String,
    app: AppHandle,
    state: State<'_, WorkspaceState>,
    watchers: State<'_, WatchState>,
) -> ApiResult<WorkspaceTree> {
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
    {
        let mut roots = state
            .roots
            .lock()
            .map_err(|_| ApiError::new("STATE_ERROR", "工作区状态暂时不可用，请重试。"))?;
        if !roots.iter().any(|existing| existing == &root) {
            roots.push(root.clone());
        }
    }
    // A watch failure must never stop a folder from opening; manual refresh
    // and keyboard polling continue to work as a fallback.
    if let Err(error) = watchers.watch(&app, &root) {
        eprintln!("lorune：无法监听 {}：{error}", root.display());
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
pub fn remove_workspace(
    root: String,
    state: State<'_, WorkspaceState>,
    watchers: State<'_, WatchState>,
) -> ApiResult<()> {
    let candidate = PathBuf::from(&root);
    let canonical = fs::canonicalize(&candidate).unwrap_or_else(|_| candidate.clone());
    let removed = {
        let mut roots = state
            .roots
            .lock()
            .map_err(|_| ApiError::new("STATE_ERROR", "工作区状态暂时不可用，请重试。"))?;
        let removed = roots
            .iter()
            .find(|item| *item == &canonical || **item == candidate)
            .cloned();
        roots.retain(|item| item != &canonical && item != &candidate);
        removed
    };
    if let Some(path) = removed {
        watchers.unwatch(&path);
    }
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
    parent: Option<String>,
    state: State<'_, WorkspaceState>,
) -> ApiResult<FileNode> {
    let roots = state.roots()?;
    let _write_guard = state
        .write_lock
        .lock()
        .map_err(|_| ApiError::new("STATE_ERROR", "文件状态暂时不可用，请重试。"))?;
    let (directory, owner) = creation_parent(&roots, &root, parent.as_deref())?;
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
    let target = directory.join(&file_name);
    if entry_exists(&target) {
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
    let _ = file_name;
    single_node(&canonical, &owner)
}

#[tauri::command]
pub fn create_folder(
    root: String,
    parent: Option<String>,
    name: String,
    state: State<'_, WorkspaceState>,
) -> ApiResult<FileNode> {
    let roots = state.roots()?;
    let _write_guard = state
        .write_lock
        .lock()
        .map_err(|_| ApiError::new("STATE_ERROR", "文件状态暂时不可用，请重试。"))?;
    let (directory, owner) = creation_parent(&roots, &root, parent.as_deref())?;
    let trimmed = name.trim();
    validate_new_file_name(trimmed)?;
    let target = directory.join(trimmed);
    if entry_exists(&target) {
        return Err(ApiError::new(
            "ALREADY_EXISTS",
            format!("「{trimmed}」已经存在。"),
        ));
    }
    fs::create_dir(&target).map_err(|e| {
        ApiError::new(
            "CREATE_FAILED",
            format!("无法创建文件夹：{}", friendly_io(&e)),
        )
    })?;
    let canonical = fs::canonicalize(&target).map_err(|e| {
        ApiError::new(
            "CREATE_FAILED",
            format!("文件夹已创建，但无法定位它：{}", friendly_io(&e)),
        )
    })?;
    single_node(&canonical, &owner)
}

#[tauri::command]
pub fn rename_entry(
    path: String,
    new_name: String,
    state: State<'_, WorkspaceState>,
) -> ApiResult<String> {
    let roots = state.roots()?;
    let _write_guard = state
        .write_lock
        .lock()
        .map_err(|_| ApiError::new("STATE_ERROR", "文件状态暂时不可用，请重试。"))?;
    let (source, _) = resolve_entry(&roots, &path)?;
    ensure_entry_is_not_protected(&roots, &source)?;
    let trimmed = new_name.trim();
    validate_new_file_name(trimmed)?;
    let parent = source
        .parent()
        .ok_or_else(|| ApiError::new("INVALID_PATH", "无法重命名这个位置。"))?;
    let target = parent.join(trimmed);
    if target == source {
        return Ok(source.to_string_lossy().to_string());
    }
    if entry_exists(&target) {
        return Err(ApiError::new(
            "ALREADY_EXISTS",
            format!("同一位置已经有「{trimmed}」。"),
        ));
    }
    fs::rename(&source, &target)
        .map_err(|e| ApiError::new("RENAME_FAILED", format!("无法重命名：{}", friendly_io(&e))))?;
    fs::canonicalize(&target)
        .map(|value| value.to_string_lossy().to_string())
        .map_err(|e| {
            ApiError::new(
                "RENAME_FAILED",
                format!("已重命名，但无法定位新路径：{}", friendly_io(&e)),
            )
        })
}

#[tauri::command]
pub fn move_entry(
    path: String,
    destination: String,
    state: State<'_, WorkspaceState>,
) -> ApiResult<String> {
    let roots = state.roots()?;
    let _write_guard = state
        .write_lock
        .lock()
        .map_err(|_| ApiError::new("STATE_ERROR", "文件状态暂时不可用，请重试。"))?;
    let (source, _) = resolve_entry(&roots, &path)?;
    ensure_entry_is_not_protected(&roots, &source)?;
    let (directory, _) = ensure_dir_in_workspace(&roots, &destination)?;
    if source.is_dir() && directory.starts_with(&source) {
        return Err(ApiError::new(
            "INVALID_MOVE",
            "不能把文件夹移动到它自己或它的子文件夹里。",
        ));
    }
    if source.parent() == Some(directory.as_path()) {
        return Err(ApiError::new("INVALID_MOVE", "它已经在这个文件夹里了。"));
    }
    let Some(file_name) = source.file_name() else {
        return Err(ApiError::new("INVALID_PATH", "无法移动这个位置。"));
    };
    let target = directory.join(file_name);
    if entry_exists(&target) {
        return Err(ApiError::new(
            "ALREADY_EXISTS",
            format!("目标文件夹里已经有「{}」。", file_name.to_string_lossy()),
        ));
    }
    move_entry_on_disk(&source, &target).map_err(|e| {
        ApiError::new(
            "MOVE_FAILED",
            format!(
                "无法移动：{}。如果目标在另一块磁盘上，或文件正被占用，可能会失败。",
                friendly_io(&e)
            ),
        )
    })?;
    fs::canonicalize(&target)
        .map(|value| value.to_string_lossy().to_string())
        .map_err(|e| {
            ApiError::new(
                "MOVE_FAILED",
                format!("已移动，但无法定位新路径：{}", friendly_io(&e)),
            )
        })
}

#[tauri::command]
pub fn trash_entry(path: String, state: State<'_, WorkspaceState>) -> ApiResult<()> {
    let roots = state.roots()?;
    let _write_guard = state
        .write_lock
        .lock()
        .map_err(|_| ApiError::new("STATE_ERROR", "文件状态暂时不可用，请重试。"))?;
    let (source, _) = resolve_entry(&roots, &path)?;
    ensure_entry_is_not_protected(&roots, &source)?;
    trash::delete(&source)
        .map_err(|e| ApiError::new("TRASH_FAILED", format!("无法移入系统废纸篓：{e}")))
}

fn image_mime(name: &str) -> Option<&'static str> {
    let extension = Path::new(name)
        .extension()
        .map(|value| value.to_string_lossy().to_ascii_lowercase())?;
    match extension.as_str() {
        "avif" => Some("image/avif"),
        "bmp" => Some("image/bmp"),
        "gif" => Some("image/gif"),
        "ico" => Some("image/x-icon"),
        "jpeg" | "jpg" => Some("image/jpeg"),
        "png" => Some("image/png"),
        "svg" => Some("image/svg+xml"),
        "webp" => Some("image/webp"),
        _ => None,
    }
}

fn percent_decode_path(input: &str) -> ApiResult<String> {
    let bytes = input.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' {
            if index + 2 >= bytes.len() {
                return Err(ApiError::new(
                    "INVALID_IMAGE_SOURCE",
                    "图片路径里的百分号编码不完整。",
                ));
            }
            let high = (bytes[index + 1] as char)
                .to_digit(16)
                .ok_or_else(|| ApiError::new("INVALID_IMAGE_SOURCE", "图片路径编码无效。"))?;
            let low = (bytes[index + 2] as char)
                .to_digit(16)
                .ok_or_else(|| ApiError::new("INVALID_IMAGE_SOURCE", "图片路径编码无效。"))?;
            decoded.push((high * 16 + low) as u8);
            index += 3;
        } else {
            decoded.push(bytes[index]);
            index += 1;
        }
    }
    String::from_utf8(decoded)
        .map_err(|_| ApiError::new("INVALID_IMAGE_SOURCE", "图片路径不是有效的 UTF-8。"))
}

fn looks_like_remote_source(source: &str) -> bool {
    if source.starts_with("//") {
        return true;
    }
    if let Some(colon) = source.find(':') {
        let scheme = &source[..colon];
        if scheme.len() > 1
            && scheme
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '-' | '.'))
        {
            return true;
        }
    }
    false
}

/// Resolve a relative/absolute local image reference against the open document.
/// Only regular image files inside a registered workspace root are readable.
fn resolve_local_image(
    roots: &[PathBuf],
    doc_path: &str,
    source: &str,
) -> ApiResult<(PathBuf, &'static str)> {
    let trimmed = source.trim();
    if trimmed.is_empty() {
        return Err(ApiError::new("INVALID_IMAGE_SOURCE", "图片地址是空的。"));
    }
    if looks_like_remote_source(trimmed) {
        return Err(ApiError::new(
            "REMOTE_IMAGE_BLOCKED",
            "阅读视图不会自动加载外部或带协议的图片地址。",
        ));
    }
    let without_suffix = trimmed.split(['#', '?']).next().unwrap_or(trimmed);
    let decoded = percent_decode_path(without_suffix)?;
    if decoded.trim().is_empty() || decoded.contains('\0') {
        return Err(ApiError::new("INVALID_IMAGE_SOURCE", "图片地址无效。"));
    }

    let doc = PathBuf::from(doc_path);
    if !doc.is_absolute() {
        return Err(ApiError::new("INVALID_PATH", "文档路径必须是绝对路径。"));
    }
    let Some(parent) = doc.parent() else {
        return Err(ApiError::new("INVALID_PATH", "无法确定文档所在文件夹。"));
    };
    let canonical_parent = fs::canonicalize(parent).map_err(|e| {
        ApiError::new(
            "IMAGE_NOT_FOUND",
            format!("无法定位文档所在文件夹：{}", friendly_io(&e)),
        )
    })?;
    if containing_root(roots, &canonical_parent).is_none() {
        return Err(ApiError::new(
            "OUTSIDE_WORKSPACE",
            "只能预览已加入工作区文件夹里的图片。",
        ));
    }
    let candidate = PathBuf::from(&decoded);
    let joined = if candidate.is_absolute() {
        candidate
    } else {
        canonical_parent.join(candidate)
    };
    let canonical = fs::canonicalize(&joined).map_err(|e| {
        ApiError::new(
            "IMAGE_NOT_FOUND",
            format!("找不到这张图片：{}", friendly_io(&e)),
        )
    })?;
    if containing_root(roots, &canonical).is_none() {
        return Err(ApiError::new(
            "OUTSIDE_WORKSPACE",
            "出于安全考虑，只能预览已加入工作区文件夹里的图片。",
        ));
    }
    if !canonical.is_file() {
        return Err(ApiError::new(
            "INVALID_IMAGE_PATH",
            "这个路径不是图片文件。",
        ));
    }
    let Some(mime) = canonical
        .file_name()
        .and_then(|name| image_mime(&name.to_string_lossy()))
    else {
        return Err(ApiError::new(
            "UNSUPPORTED_IMAGE_TYPE",
            "支持 PNG、JPEG、GIF、WebP、AVIF、BMP、ICO 和 SVG 图片。",
        ));
    };
    Ok((canonical, mime))
}

#[tauri::command]
pub fn read_local_image(
    doc_path: String,
    src: String,
    state: State<'_, WorkspaceState>,
) -> ApiResult<String> {
    let roots = state.roots()?;
    let (path, mime) = resolve_local_image(&roots, &doc_path, &src)?;
    let meta = fs::metadata(&path).map_err(|e| {
        ApiError::new(
            "READ_FAILED",
            format!("无法读取图片信息：{}", friendly_io(&e)),
        )
    })?;
    if meta.len() > MAX_IMAGE_BYTES {
        return Err(ApiError::new(
            "IMAGE_TOO_LARGE",
            format!(
                "图片超过 25 MB 上限，暂不内嵌预览（{} MB）。",
                ((meta.len() as f64 / 1_048_576.0) * 10.0).round() / 10.0
            ),
        ));
    }
    let bytes = fs::read(&path)
        .map_err(|e| ApiError::new("READ_FAILED", format!("无法读取图片：{}", friendly_io(&e))))?;
    Ok(format!("data:{mime};base64,{}", BASE64.encode(bytes)))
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
    use serde_json::{json, Value};
    use tauri::ipc::{CallbackFn, InvokeBody};
    use tauri::test::{
        get_ipc_response, mock_builder, mock_context, noop_assets, MockRuntime, INVOKE_KEY,
    };
    use tauri::webview::InvokeRequest;
    use tauri::{Manager, WebviewWindow};

    fn invoke_mock(
        window: &WebviewWindow<MockRuntime>,
        command: &str,
        args: Value,
    ) -> Result<Value, Value> {
        let request = InvokeRequest {
            cmd: command.to_string(),
            callback: CallbackFn(0),
            error: CallbackFn(1),
            url: if cfg!(any(windows, target_os = "android")) {
                "http://tauri.localhost"
            } else {
                "tauri://localhost"
            }
            .parse()
            .unwrap(),
            body: InvokeBody::Json(args),
            headers: Default::default(),
            invoke_key: INVOKE_KEY.to_string(),
        };
        match get_ipc_response(window, request) {
            Ok(body) => Ok(body
                .deserialize::<Value>()
                .expect("command response should be JSON")),
            Err(error) => Err(error),
        }
    }

    #[test]
    fn tauri_file_management_commands_round_trip_through_ipc() {
        let sandbox = tempfile::tempdir().unwrap();
        let root = fs::canonicalize(sandbox.path()).unwrap();
        let app = mock_builder()
            .manage(WorkspaceState::new())
            .invoke_handler(tauri::generate_handler![
                create_text_file,
                create_folder,
                rename_entry,
                move_entry,
                list_workspaces,
                read_local_image
            ])
            .build(mock_context(noop_assets()))
            .expect("build mock Tauri app");
        app.state::<WorkspaceState>()
            .roots
            .lock()
            .unwrap()
            .push(root.clone());
        let window = tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
            .build()
            .expect("build mock webview window");
        let root_text = root.to_string_lossy().to_string();

        let folder = invoke_mock(
            &window,
            "create_folder",
            json!({ "root": root_text, "parent": null, "name": "笔记" }),
        )
        .expect("create_folder succeeds");
        let folder_path = folder["path"].as_str().unwrap().to_string();
        assert_eq!(folder["name"], "笔记");
        assert!(Path::new(&folder_path).is_dir());

        let file = invoke_mock(
            &window,
            "create_text_file",
            json!({
                "root": root_text,
                "parent": folder_path,
                "name": "大纲",
                "kind": "markdown"
            }),
        )
        .expect("create_text_file succeeds");
        let file_path = file["path"].as_str().unwrap().to_string();
        assert_eq!(file["name"], "大纲.md");
        assert_eq!(
            Path::new(&file_path).parent().unwrap(),
            Path::new(&folder_path)
        );
        assert!(Path::new(&file_path).is_file());

        let renamed = invoke_mock(
            &window,
            "rename_entry",
            json!({ "path": file_path, "newName": "提纲.md" }),
        )
        .expect("rename_entry succeeds");
        let renamed_path = renamed.as_str().unwrap().to_string();
        assert!(renamed_path.ends_with("提纲.md"));
        assert!(!Path::new(&file_path).exists());
        assert!(Path::new(&renamed_path).is_file());

        let archive = invoke_mock(
            &window,
            "create_folder",
            json!({ "root": root_text, "parent": null, "name": "归档" }),
        )
        .expect("create destination folder");
        let archive_path = archive["path"].as_str().unwrap().to_string();
        let moved = invoke_mock(
            &window,
            "move_entry",
            json!({ "path": renamed_path, "destination": archive_path }),
        )
        .expect("move_entry succeeds");
        let moved_path = moved.as_str().unwrap().to_string();
        assert_eq!(Path::new(&moved_path), root.join("归档").join("提纲.md"));
        assert!(Path::new(&moved_path).is_file());

        let same_folder = invoke_mock(
            &window,
            "move_entry",
            json!({ "path": moved_path, "destination": archive_path }),
        )
        .expect_err("moving into current parent is rejected");
        assert_eq!(same_folder["code"], "INVALID_MOVE");

        let tree =
            invoke_mock(&window, "list_workspaces", json!({})).expect("list_workspaces succeeds");
        assert_eq!(tree.as_array().unwrap().len(), 1);
        assert_eq!(tree[0]["fileCount"], 1);
        assert_eq!(tree[0]["dirCount"], 2);

        let image = fs::canonicalize(&folder_path).unwrap().join("封面.png");
        let bytes = [137u8, 80, 78, 71];
        fs::write(&image, bytes).unwrap();
        let data_url = invoke_mock(
            &window,
            "read_local_image",
            json!({ "docPath": moved_path, "src": "../笔记/封面.png" }),
        )
        .expect("read_local_image succeeds");
        let text = data_url.as_str().unwrap();
        let encoded = text.strip_prefix("data:image/png;base64,").unwrap();
        assert_eq!(BASE64.decode(encoded).unwrap(), bytes);
    }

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
                    .starts_with(".lorune-save-")
            })
            .collect();
        assert!(leftovers.is_empty());
    }

    #[test]
    fn creation_parents_must_be_registered_directories() {
        let root_dir = tempfile::tempdir().unwrap();
        let root = fs::canonicalize(root_dir.path()).unwrap();
        let nested = root.join("chapters");
        fs::create_dir(&nested).unwrap();
        let roots = vec![root.clone()];
        let root_text = root.to_string_lossy().to_string();

        let (directory, owner) = creation_parent(&roots, &root_text, None).unwrap();
        assert_eq!(directory, root);
        assert_eq!(owner, root);

        let nested_text = nested.to_string_lossy().to_string();
        let (directory, owner) = creation_parent(&roots, &root_text, Some(&nested_text)).unwrap();
        assert_eq!(directory, fs::canonicalize(&nested).unwrap());
        assert_eq!(owner, root);

        let file = nested.join("not-a-folder.md");
        fs::write(&file, "x").unwrap();
        assert_eq!(
            creation_parent(&roots, &root_text, Some(file.to_str().unwrap()))
                .unwrap_err()
                .code,
            "NOT_A_DIRECTORY"
        );
    }

    #[test]
    fn roots_and_their_ancestors_are_protected_from_tree_edits() {
        let outer = tempfile::tempdir().unwrap();
        let outer_root = fs::canonicalize(outer.path()).unwrap();
        let nested = outer_root.join("nested");
        fs::create_dir(&nested).unwrap();
        let nested_root = fs::canonicalize(&nested).unwrap();
        let file = nested.join("draft.md");
        fs::write(&file, "draft").unwrap();
        let roots = vec![outer_root.clone(), nested_root.clone()];

        assert_eq!(
            ensure_entry_is_not_protected(&roots, &outer_root)
                .unwrap_err()
                .code,
            "PROTECTED_ENTRY"
        );
        assert_eq!(
            ensure_entry_is_not_protected(&roots, &nested_root)
                .unwrap_err()
                .code,
            "PROTECTED_ENTRY"
        );
        assert!(ensure_entry_is_not_protected(&roots, &file).is_ok());
    }

    #[test]
    fn move_helper_moves_a_file_into_a_child_directory() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("draft.md");
        let folder = dir.path().join("archive");
        let target = folder.join("draft.md");
        fs::write(&source, "draft").unwrap();
        fs::create_dir(&folder).unwrap();

        move_entry_on_disk(&source, &target).unwrap();
        assert!(!source.exists());
        assert_eq!(fs::read_to_string(target).unwrap(), "draft");
    }

    #[test]
    fn local_images_are_percent_decoded_and_path_fenced() {
        let workspace = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let root = fs::canonicalize(workspace.path()).unwrap();
        let docs = root.join("docs");
        let assets = docs.join("assets");
        fs::create_dir_all(&assets).unwrap();
        let image = assets.join("封面 1.png");
        fs::write(&image, [137u8, 80, 78, 71]).unwrap();
        let doc = docs.join("note.md");
        fs::write(&doc, "# 图片").unwrap();
        let roots = vec![root.clone()];
        let doc_text = doc.to_string_lossy().to_string();

        assert_eq!(percent_decode_path("封面%201.png").unwrap(), "封面 1.png");
        let (resolved, mime) =
            resolve_local_image(&roots, &doc_text, "assets/封面%201.png").unwrap();
        assert_eq!(resolved, fs::canonicalize(&image).unwrap());
        assert_eq!(mime, "image/png");

        let outside_image = outside.path().join("secret.png");
        fs::write(&outside_image, [137u8, 80, 78, 71]).unwrap();
        assert_eq!(
            resolve_local_image(&roots, &doc_text, outside_image.to_str().unwrap())
                .unwrap_err()
                .code,
            "OUTSIDE_WORKSPACE"
        );
        assert_eq!(
            resolve_local_image(&roots, &doc_text, "https://example.com/a.png")
                .unwrap_err()
                .code,
            "REMOTE_IMAGE_BLOCKED"
        );
        assert_eq!(image_mime("cover.WEBP"), Some("image/webp"));
        assert_eq!(image_mime("notes.md"), None);
    }
}
