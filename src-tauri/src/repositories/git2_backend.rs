use std::path::Path;

use git2::{Repository, Signature, StatusOptions};

use crate::domain::discard::DiscardReport;
use crate::domain::error::AppError;
use crate::domain::history::{CommitInfo, FileDiff, RepoCommit};
use crate::domain::remote::RemoteCredential;
use crate::domain::sync::{ChangedFile, ChangedFileStatus};

use super::git2_discard;
use super::git2_graph;
use super::git2_history;
use super::git2_remote;
use super::git2_working;
use super::git_backend::GitBackend;

/// libgit2 实现的本地操作；网络操作委托给 git2_remote。
pub struct Git2Backend;

pub(crate) fn to_git(err: git2::Error) -> AppError {
    AppError::Git(crate::config::logging::redact(err.message()))
}

pub(crate) fn open(path: &str) -> Result<Repository, AppError> {
    Repository::open(path).map_err(to_git)
}

/// 提交签名：优先读仓库 config，缺省回退到应用内置身份。
pub(crate) fn signature(repo: &Repository) -> Result<Signature<'static>, AppError> {
    let cfg = repo.config().map_err(to_git)?;
    let name = cfg
        .get_string("user.name")
        .unwrap_or_else(|_| "GitNote".into());
    let email = cfg
        .get_string("user.email")
        .unwrap_or_else(|_| "gitnote@localhost".into());
    Signature::now(&name, &email).map_err(to_git)
}

/// 当前分支 shorthand（如 "main"）。
pub(crate) fn current_branch(repo: &Repository) -> Result<String, AppError> {
    let head = repo.head().map_err(to_git)?;
    head.shorthand()
        .map(str::to_owned)
        .ok_or_else(|| AppError::Git("HEAD 不是有效分支引用".into()))
}

/// 读取 origin 默认分支上的文本文件；只读本地引用，不发起网络请求。
fn read_remote_file(repo_path: &str, rel: &str) -> Result<Option<String>, AppError> {
    let repo = open(repo_path)?;
    let Some(commit) = origin_head_commit(&repo)? else {
        return Ok(None);
    };
    let tree = commit.tree().map_err(to_git)?;
    let Ok(entry) = tree.get_path(std::path::Path::new(rel)) else {
        return Ok(None);
    };
    let blob = repo.find_blob(entry.id()).map_err(to_git)?;
    String::from_utf8(blob.content().to_vec())
        .map(Some)
        .map_err(|_| AppError::Space("远端身份文件不是 UTF-8 文本".into()))
}

fn origin_head_commit(repo: &Repository) -> Result<Option<git2::Commit<'_>>, AppError> {
    if let Ok(reference) = repo.find_reference("refs/remotes/origin/HEAD") {
        return Ok(Some(reference.peel_to_commit().map_err(to_git)?));
    }
    for name in ["refs/remotes/origin/main", "refs/remotes/origin/master"] {
        if let Ok(reference) = repo.find_reference(name) {
            return Ok(Some(reference.peel_to_commit().map_err(to_git)?));
        }
    }
    Ok(None)
}

fn commit_paths(
    repo_path: &str,
    message: &str,
    paths: &[String],
) -> Result<Option<String>, AppError> {
    let repo = open(repo_path)?;
    let mut index = repo.index().map_err(to_git)?;
    for rel in paths {
        index
            .add_path(std::path::Path::new(rel))
            .map_err(to_git)?;
    }
    index.write().map_err(to_git)?;
    let tree_id = index.write_tree().map_err(to_git)?;
    let tree = repo.find_tree(tree_id).map_err(to_git)?;
    let parents = parents_of(&repo)?;
    if let Some(parent) = parents.first() {
        if parent.tree_id() == tree_id {
            return Ok(None);
        }
    }
    for rel in paths {
        if tree.get_path(std::path::Path::new(rel)).is_err() {
            return Err(AppError::Git(format!(
                "提交树中缺少指定路径: {rel}"
            )));
        }
    }
    let sig = signature(&repo)?;
    let parent_refs: Vec<&git2::Commit> = parents.iter().collect();
    let oid = repo
        .commit(Some("HEAD"), &sig, &sig, message, &tree, &parent_refs)
        .map_err(to_git)?;
    Ok(Some(oid.to_string()))
}

fn commit_all(repo_path: &str, message: &str) -> Result<Option<String>, AppError> {
    let repo = open(repo_path)?;
    if !has_uncommitted(&repo)? {
        return Ok(None);
    }
    let mut index = repo.index().map_err(to_git)?;
    index
        .add_all(["*"], git2::IndexAddOption::DEFAULT, None)
        .map_err(to_git)?;
    index.write().map_err(to_git)?;
    let tree = repo
        .find_tree(index.write_tree().map_err(to_git)?)
        .map_err(to_git)?;
    let sig = signature(&repo)?;
    let parents = parents_of(&repo)?;
    let parent_refs: Vec<&git2::Commit> = parents.iter().collect();
    let oid = repo
        .commit(Some("HEAD"), &sig, &sig, message, &tree, &parent_refs)
        .map_err(to_git)?;
    Ok(Some(oid.to_string()))
}

fn parents_of(repo: &Repository) -> Result<Vec<git2::Commit<'_>>, AppError> {
    match repo.head() {
        Ok(head) => Ok(vec![head.peel_to_commit().map_err(to_git)?]),
        Err(_) => Ok(vec![]), // unborn HEAD：首个提交无父
    }
}

pub(crate) fn has_uncommitted(repo: &Repository) -> Result<bool, AppError> {
    let mut opts = StatusOptions::new();
    opts.include_untracked(true);
    Ok(!repo.statuses(Some(&mut opts)).map_err(to_git)?.is_empty())
}

/// 工作区待提交变更：增/改/删 + 相对仓库根路径，按路径排序保证确定性输出。
fn changed_files(repo_path: &str) -> Result<Vec<ChangedFile>, AppError> {
    let repo = open(repo_path)?;
    let mut opts = StatusOptions::new();
    opts.include_untracked(true)
        .recurse_untracked_dirs(true)
        .include_ignored(false);
    let statuses = repo.statuses(Some(&mut opts)).map_err(to_git)?;
    let mut files: Vec<ChangedFile> = statuses
        .iter()
        .filter_map(|entry| {
            let path = entry.path()?.to_string();
            Some(ChangedFile {
                path,
                status: status_of(entry.status()),
            })
        })
        .collect();
    files.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(files)
}

fn status_of(status: git2::Status) -> ChangedFileStatus {
    if status.contains(git2::Status::INDEX_NEW) || status.contains(git2::Status::WT_NEW) {
        return ChangedFileStatus::Added;
    }
    if status.contains(git2::Status::INDEX_DELETED) || status.contains(git2::Status::WT_DELETED) {
        return ChangedFileStatus::Deleted;
    }
    ChangedFileStatus::Modified
}

fn ahead_behind(repo_path: &str) -> Result<(u32, u32), AppError> {
    let repo = open(repo_path)?;
    let local = match repo.head().and_then(|h| h.peel_to_commit()) {
        Ok(c) => c.id(),
        Err(_) => return Ok((0, 0)),
    };
    let upstream = format!("refs/remotes/origin/{}", current_branch(&repo)?);
    match repo.refname_to_id(&upstream) {
        Ok(remote) => {
            let (a, b) = repo.graph_ahead_behind(local, remote).map_err(to_git)?;
            Ok((a as u32, b as u32))
        }
        Err(_) => count_all_commits(&repo, local).map(|n| (n, 0)),
    }
}

fn count_all_commits(repo: &Repository, from: git2::Oid) -> Result<u32, AppError> {
    let mut walk = repo.revwalk().map_err(to_git)?;
    walk.push(from).map_err(to_git)?;
    Ok(walk.count() as u32)
}

impl GitBackend for Git2Backend {
    fn is_git_repo(&self, path: &str) -> Result<bool, AppError> {
        Ok(Repository::discover(path).is_ok())
    }

    fn clone_repo(&self, url: &str, dest: &Path, cred: &RemoteCredential) -> Result<(), AppError> {
        git2_remote::clone_repo(url, dest, cred)
    }

    fn ls_remote(&self, url: &str, cred: &RemoteCredential) -> Result<(), AppError> {
        git2_remote::ls_remote(url, cred)
    }

    fn commit_all(&self, path: &str, message: &str) -> Result<Option<String>, AppError> {
        commit_all(path, message)
    }

    fn commit_paths(
        &self,
        path: &str,
        message: &str,
        paths: &[String],
    ) -> Result<Option<String>, AppError> {
        commit_paths(path, message, paths)
    }

    fn is_path_tracked(&self, path: &str, rel: &str) -> Result<bool, AppError> {
        let repo = open(path)?;
        let index = repo.index().map_err(to_git)?;
        Ok(index.get_path(std::path::Path::new(rel), 0).is_some())
    }

    fn read_remote_file(&self, path: &str, rel: &str) -> Result<Option<String>, AppError> {
        read_remote_file(path, rel)
    }

    fn fetch(&self, path: &str, cred: &RemoteCredential) -> Result<(), AppError> {
        git2_remote::fetch(path, cred)
    }

    fn pull(&self, path: &str, cred: &RemoteCredential) -> Result<(), AppError> {
        git2_remote::pull(path, cred)
    }

    fn push(&self, path: &str, cred: &RemoteCredential) -> Result<(), AppError> {
        git2_remote::push(path, cred)
    }

    fn ahead_behind(&self, path: &str) -> Result<(u32, u32), AppError> {
        ahead_behind(path)
    }

    fn has_uncommitted(&self, path: &str) -> Result<bool, AppError> {
        has_uncommitted(&open(path)?)
    }

    fn changed_files(&self, path: &str) -> Result<Vec<ChangedFile>, AppError> {
        changed_files(path)
    }

    fn working_diff(
        &self,
        path: &str,
        file: &str,
    ) -> Result<crate::domain::working_diff::WorkingDiff, AppError> {
        git2_working::working_diff(path, file)
    }

    fn discard_working(&self, path: &str, files: &[String]) -> Result<DiscardReport, AppError> {
        git2_discard::discard_working(path, files)
    }

    fn is_merging(&self, path: &str) -> Result<bool, AppError> {
        Ok(open(path)?.state() == git2::RepositoryState::Merge)
    }

    fn resolve_conflict_ours(&self, path: &str) -> Result<(), AppError> {
        git2_remote::resolve_conflicts(path, true)
    }

    fn resolve_conflict_theirs(&self, path: &str) -> Result<(), AppError> {
        git2_remote::resolve_conflicts(path, false)
    }

    fn conflict_files(
        &self,
        path: &str,
    ) -> Result<Vec<crate::domain::sync::ConflictFile>, AppError> {
        git2_remote::conflict_files(path)
    }

    fn resolve_conflict_file(
        &self,
        path: &str,
        rel: &str,
        content: &str,
    ) -> Result<bool, AppError> {
        git2_remote::resolve_conflict_file(path, rel, content)
    }

    fn complete_merge(&self, path: &str, message: &str) -> Result<(), AppError> {
        git2_remote::complete_merge(path, message)
    }

    fn file_history(
        &self,
        path: &str,
        file: &str,
        limit: usize,
    ) -> Result<Vec<CommitInfo>, AppError> {
        git2_history::file_history(path, file, limit)
    }

    fn repo_history(&self, path: &str, limit: usize) -> Result<Vec<RepoCommit>, AppError> {
        git2_graph::repo_history(path, limit)
    }

    fn file_diff(&self, path: &str, file: &str, commit_id: &str) -> Result<FileDiff, AppError> {
        git2_history::file_diff(path, file, commit_id)
    }

    fn restore_file(&self, path: &str, file: &str, commit_id: &str) -> Result<(), AppError> {
        git2_history::restore_file(path, file, commit_id)
    }
}

#[cfg(test)]
#[path = "git2_status_tests.rs"]
mod git2_status_tests;
