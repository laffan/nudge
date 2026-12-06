//! Folder sources: a folder on this computer attached to a document. The
//! guide is given the whole list of its files (path, size, date, and for
//! text files their first line) every turn, and reads a file only when the
//! writer's request points to it (src/lib/folders.ts). So the folder is
//! read where it is, not copied in: the list is taken again as the
//! conversation goes, and files added to the folder later are seen.

use crate::{Error, Result};
use serde::Serialize;
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::time::UNIX_EPOCH;

/// Enough for a large folder of notes, without a whole disk.
const MAX_FILES: usize = 4000;
const MAX_DEPTH: usize = 12;
/// Larger files are listed but not read.
const MAX_READ: u64 = 60 * 1024 * 1024;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderEntry {
    /// Relative to the folder, with `/` between parts.
    pub path: String,
    pub size: u64,
    pub modified_ms: u64,
    /// A text file's first non-empty line, as a hint to what it is about.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub first_line: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderListing {
    pub entries: Vec<FolderEntry>,
    /// More files than MAX_FILES: the list stops there.
    pub truncated: bool,
}

const TEXT_EXT: &[&str] = &[
    "md", "markdown", "txt", "text", "org", "tex", "rst", "csv", "tsv", "json", "html", "htm",
    "xml", "yaml", "yml", "fountain",
];

fn is_text(p: &Path) -> bool {
    p.extension()
        .and_then(|e| e.to_str())
        .map(|e| TEXT_EXT.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

/// Skipped: hidden files and folders, and the folders tools fill.
fn skipped(name: &str) -> bool {
    name.starts_with('.') || matches!(name, "node_modules" | "__pycache__" | "target")
}

fn first_line(p: &Path) -> Option<String> {
    let mut buf = vec![0u8; 600];
    let n = std::fs::File::open(p).ok()?.read(&mut buf).ok()?;
    let text = String::from_utf8_lossy(&buf[..n]);
    let line = text
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty() && *l != "---")?;
    let line: String = line
        .trim_start_matches('#')
        .trim()
        .chars()
        .take(100)
        .collect();
    (!line.is_empty()).then_some(line)
}

fn walk(root: &Path, dir: &Path, depth: usize, out: &mut Vec<FolderEntry>, truncated: &mut bool) {
    if depth > MAX_DEPTH {
        return;
    }
    let Ok(read) = std::fs::read_dir(dir) else {
        return;
    };
    let mut items: Vec<_> = read.flatten().collect();
    items.sort_by_key(|e| e.file_name());
    for entry in items {
        if out.len() >= MAX_FILES {
            *truncated = true;
            return;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if skipped(&name) {
            continue;
        }
        let p = entry.path();
        let Ok(meta) = entry.metadata() else { continue };
        if meta.is_dir() {
            walk(root, &p, depth + 1, out, truncated);
        } else if meta.is_file() {
            let rel = p.strip_prefix(root).unwrap_or(&p);
            let rel = rel
                .components()
                .map(|c| c.as_os_str().to_string_lossy().to_string())
                .collect::<Vec<_>>()
                .join("/");
            let modified_ms = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            out.push(FolderEntry {
                path: rel,
                size: meta.len(),
                modified_ms,
                first_line: if is_text(&p) { first_line(&p) } else { None },
            });
        }
    }
}

pub fn list_folder(path: &str) -> Result<FolderListing> {
    let root = PathBuf::from(path);
    if !root.is_dir() {
        return Err(Error::msg(format!("The folder “{path}” can't be found")));
    }
    let mut entries = Vec::new();
    let mut truncated = false;
    walk(&root, &root, 0, &mut entries, &mut truncated);
    Ok(FolderListing { entries, truncated })
}

/// One file of the folder, by its path in the listing. The path may not
/// leave the folder.
pub fn read_folder_file(root: &str, rel: &str) -> Result<Vec<u8>> {
    let rel_path = Path::new(rel);
    if rel.is_empty()
        || rel_path
            .components()
            .any(|c| !matches!(c, Component::Normal(_)))
    {
        return Err(Error::msg(format!("Invalid path “{rel}”")));
    }
    let root = std::fs::canonicalize(root)?;
    let full = std::fs::canonicalize(root.join(rel_path))?;
    if !full.starts_with(&root) {
        return Err(Error::msg(format!("“{rel}” is outside the folder")));
    }
    let meta = std::fs::metadata(&full)?;
    if !meta.is_file() || meta.len() > MAX_READ {
        return Err(Error::msg(format!("“{rel}” is too large to read")));
    }
    Ok(std::fs::read(full)?)
}
