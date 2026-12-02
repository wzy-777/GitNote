//! git2_remote 集成测试：用本地 bare 仓库模拟远端，验证 push/pull/sync 真实行为。

use std::path::Path;

use super::{clone_repo, pull, push, resolve_conflict_file, resolve_conflicts};
use crate::domain::error::AppError;
use crate::domain::remote::RemoteCredential;

/// 本地 bare 仓库模拟远端不需要认证，用户名与令牌留空即可。
fn cred() -> RemoteCredential {
    RemoteCredential::new("x-access-token", "")
}

fn sig() -> git2::Signature<'static> {
    git2::Signature::now("t", "t@t").unwrap()
}

/// 写一个文件的提交；`path` 支持一层目录，用来覆盖 `.gitnote/favorites.json` 这类仓库内部路径。
fn commit_file(repo: &git2::Repository, path: &str, content: &str, msg: &str) -> git2::Oid {
    let blob = repo.blob(content.as_bytes()).unwrap();
    let mut root = repo.treebuilder(None).unwrap();
    match path.split_once('/') {
        Some((dir, name)) => {
            let mut sub = repo.treebuilder(None).unwrap();
            sub.insert(name, blob, 0o100644).unwrap();
            let sub_tree = repo.find_tree(sub.write().unwrap()).unwrap();
            root.insert(dir, sub_tree.id(), 0o040000).unwrap();
        }
        None => {
            root.insert(path, blob, 0o100644).unwrap();
        }
    }
    let tree = repo.find_tree(root.write().unwrap()).unwrap();
    let sig = sig();
    let parents: Vec<git2::Commit> = repo
        .head()
        .ok()
        .and_then(|h| h.peel_to_commit().ok())
        .into_iter()
        .collect();
    let parent_refs: Vec<&git2::Commit> = parents.iter().collect();
    repo.commit(Some("HEAD"), &sig, &sig, msg, &tree, &parent_refs)
        .unwrap()
}

/// 在 HEAD 的现有 tree 上追加文件；用于构造不改动其他文件的远端/本地提交。
fn commit_file_preserving_tree(
    repo: &git2::Repository,
    path: &str,
    content: &str,
    msg: &str,
) -> git2::Oid {
    let blob = repo.blob(content.as_bytes()).unwrap();
    let parent = repo.head().ok().and_then(|head| head.peel_to_commit().ok());
    let parent_tree = parent.as_ref().map(|commit| commit.tree().unwrap());
    let mut root = repo.treebuilder(parent_tree.as_ref()).unwrap();
    root.insert(path, blob, 0o100644).unwrap();
    let tree = repo.find_tree(root.write().unwrap()).unwrap();
    let sig = sig();
    let parent_refs: Vec<&git2::Commit> = parent.iter().collect();
    repo.commit(Some("HEAD"), &sig, &sig, msg, &tree, &parent_refs)
        .unwrap()
}

/// 测试仓库统一关掉 autocrlf：否则开发者全局 `core.autocrlf=true` 时，
/// 检出到工作区的文本会被改写成 CRLF，断言"落盘内容"的用例会在本机必失败。
fn init_repo(dir: &Path) -> git2::Repository {
    let repo = git2::Repository::init(dir).unwrap();
    repo.config()
        .expect("读取仓库配置")
        .set_bool("core.autocrlf", false)
        .expect("关闭 autocrlf");
    repo
}

fn init_local(remote_url: &str) -> (tempfile::TempDir, std::path::PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let repo = init_repo(dir.path());
    repo.remote("origin", remote_url).unwrap();
    let path = dir.path().to_path_buf();
    (dir, path)
}

fn seed_bare(bare: &Path) {
    let repo = git2::Repository::init_bare(bare).unwrap();
    let blob = repo.blob(b"seed").unwrap();
    let mut tb = repo.treebuilder(None).unwrap();
    tb.insert("seed.md", blob, 0o100644).unwrap();
    let tree = repo.find_tree(tb.write().unwrap()).unwrap();
    let commit = repo
        .commit(
            Some("refs/heads/master"),
            &sig(),
            &sig(),
            "seed",
            &tree,
            &[],
        )
        .unwrap();
    repo.reference("refs/heads/master", commit, true, "seed")
        .unwrap();
    repo.set_head("refs/heads/master").unwrap();
}

#[test]
fn push_creates_branch_on_empty_remote() {
    let remote_dir = tempfile::tempdir().unwrap();
    let bare = remote_dir.path().join("remote.git");
    git2::Repository::init_bare(&bare).unwrap();

    let (_work, local) = init_local(&bare.to_string_lossy());
    {
        let repo = git2::Repository::open(&local).unwrap();
        commit_file(&repo, "a.md", "hi", "c1");
    }
    push(&local.to_string_lossy(), &cred()).unwrap();

    let remote_repo = git2::Repository::open(&bare).unwrap();
    assert!(remote_repo.find_reference("refs/heads/master").is_ok());
}

#[test]
fn pull_ok_when_remote_branch_absent() {
    let remote_dir = tempfile::tempdir().unwrap();
    let bare = remote_dir.path().join("remote.git");
    git2::Repository::init_bare(&bare).unwrap();

    let (_work, local) = init_local(&bare.to_string_lossy());
    {
        let repo = git2::Repository::open(&local).unwrap();
        commit_file(&repo, "a.md", "hi", "c1");
    }
    let res = pull(&local.to_string_lossy(), &cred());
    assert!(res.is_ok());
}

#[test]
fn clone_commit_pull_push_roundtrip() {
    let remote_dir = tempfile::tempdir().unwrap();
    let bare = remote_dir.path().join("remote.git");
    seed_bare(&bare);

    let work = tempfile::tempdir().unwrap();
    let local = work.path().join("repo");
    clone_repo(&bare.to_string_lossy(), &local, &cred()).unwrap();

    let repo = git2::Repository::open(&local).unwrap();
    commit_file(&repo, "note.md", "hello", "c2");

    pull(&local.to_string_lossy(), &cred()).unwrap();
    push(&local.to_string_lossy(), &cred()).unwrap();

    let remote_repo = git2::Repository::open(&bare).unwrap();
    let head = remote_repo.head().unwrap().peel_to_commit().unwrap();
    assert_eq!(head.message().unwrap(), "c2");
}

#[test]
fn fast_forward_keeps_local_modification_instead_of_overwriting_it() {
    let remote_dir = tempfile::tempdir().unwrap();
    let bare = remote_dir.path().join("remote.git");
    seed_bare(&bare);

    let work = tempfile::tempdir().unwrap();
    let local = work.path().join("repo");
    clone_repo(&bare.to_string_lossy(), &local, &cred()).unwrap();

    // 远端前进：修改 seed.md 的新提交
    {
        let remote_repo = git2::Repository::open(&bare).unwrap();
        commit_file(&remote_repo, "seed.md", "remote-change", "remote");
    }
    // 本地同一文件存在未提交修改
    std::fs::write(local.join("seed.md"), "local-change").unwrap();

    let error = pull(&local.to_string_lossy(), &cred()).unwrap_err();

    assert!(
        matches!(error, AppError::Git(_)),
        "检出冲突报错而不是静默覆盖"
    );
    assert_eq!(
        std::fs::read_to_string(local.join("seed.md")).unwrap(),
        "local-change",
        "本地未提交内容必须保留"
    );
    let repo = git2::Repository::open(&local).unwrap();
    assert_eq!(
        repo.head()
            .unwrap()
            .peel_to_commit()
            .unwrap()
            .message()
            .unwrap(),
        "seed",
        "检出失败时分支引用保持原状，不留下半完成状态"
    );
}

#[test]
fn fast_forward_preserves_uncommitted_changes_to_unrelated_files() {
    let remote_dir = tempfile::tempdir().unwrap();
    let bare = remote_dir.path().join("remote.git");
    seed_bare(&bare);

    let work = tempfile::tempdir().unwrap();
    let local = work.path().join("repo");
    clone_repo(&bare.to_string_lossy(), &local, &cred()).unwrap();

    {
        let remote_repo = git2::Repository::open(&bare).unwrap();
        commit_file_preserving_tree(&remote_repo, "remote.md", "remote", "remote");
    }
    std::fs::write(local.join("seed.md"), "local-change").unwrap();

    pull(&local.to_string_lossy(), &cred()).unwrap();

    assert_eq!(
        std::fs::read_to_string(local.join("remote.md")).unwrap(),
        "remote",
        "远端新增文件应同步到本地"
    );
    assert_eq!(
        std::fs::read_to_string(local.join("seed.md")).unwrap(),
        "local-change",
        "远端未改动的本地未提交内容必须保留"
    );
    let repo = git2::Repository::open(&local).unwrap();
    assert_eq!(
        repo.head()
            .unwrap()
            .peel_to_commit()
            .unwrap()
            .message()
            .unwrap(),
        "remote",
        "安全快进后本地分支应指向远端提交"
    );
}

#[test]
fn diverged_pull_rejects_dirty_worktree_without_finishing_merge() {
    let remote_dir = tempfile::tempdir().unwrap();
    let bare = remote_dir.path().join("remote.git");
    seed_bare(&bare);

    let work = tempfile::tempdir().unwrap();
    let local = work.path().join("repo");
    clone_repo(&bare.to_string_lossy(), &local, &cred()).unwrap();

    {
        let repo = git2::Repository::open(&local).unwrap();
        commit_file_preserving_tree(&repo, "local.md", "local", "local-commit");
        repo.checkout_head(Some(git2::build::CheckoutBuilder::new().force()))
            .unwrap();
    }
    {
        let remote_repo = git2::Repository::open(&bare).unwrap();
        commit_file_preserving_tree(&remote_repo, "remote.md", "remote", "remote-commit");
    }
    std::fs::write(local.join("seed.md"), "local-change").unwrap();

    let error = pull(&local.to_string_lossy(), &cred()).unwrap_err();

    assert!(matches!(error, AppError::Repo(_)), "提示先处理本地改动");
    assert_eq!(
        std::fs::read_to_string(local.join("seed.md")).unwrap(),
        "local-change"
    );
    assert!(!local.join("remote.md").exists(), "拒绝时不应改写工作区");
    let repo = git2::Repository::open(&local).unwrap();
    assert_eq!(
        repo.head()
            .unwrap()
            .peel_to_commit()
            .unwrap()
            .message()
            .unwrap(),
        "local-commit",
        "拒绝时本地分支保持原状"
    );
}

/// 夹具：base/本地/远端三侧内容各不相同，merge 必然在 `file` 上产生冲突。
/// 返回时仓库处于合并中状态，工作区 note.md 为冲突标记文本。
fn merge_conflict_repo_on(
    file: &str,
    base: &str,
    ours: &str,
    theirs: &str,
) -> (tempfile::TempDir, std::path::PathBuf) {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path().join("repo");
    std::fs::create_dir_all(&dir).unwrap();
    let repo = init_repo(&dir);
    commit_file(&repo, file, base, "base");
    let head_ref = repo.head().unwrap().name().unwrap().to_string();
    let base_commit = repo.head().unwrap().peel_to_commit().unwrap();
    repo.branch("side", &base_commit, false).unwrap();
    commit_file(&repo, file, ours, "ours");
    repo.set_head("refs/heads/side").unwrap();
    repo.checkout_head(Some(git2::build::CheckoutBuilder::new().force()))
        .unwrap();
    commit_file(&repo, file, theirs, "theirs");
    // commit_file 只写对象库不动工作区/索引；merge 前把两者重置到 HEAD（theirs）保持干净。
    repo.checkout_head(Some(git2::build::CheckoutBuilder::new().force()))
        .unwrap();
    let ours_oid = repo.refname_to_id(&head_ref).unwrap();
    let annotated = repo.find_annotated_commit(ours_oid).unwrap();
    let mut checkout = git2::build::CheckoutBuilder::new();
    checkout.force();
    repo.merge(&[&annotated], None, Some(&mut checkout))
        .unwrap();
    assert!(repo.index().unwrap().has_conflicts(), "夹具必须制造冲突");
    (tmp, dir)
}

fn merge_conflict_repo(
    base: &str,
    ours: &str,
    theirs: &str,
) -> (tempfile::TempDir, std::path::PathBuf) {
    merge_conflict_repo_on("note.md", base, ours, theirs)
}

/// 收藏索引这类仓库内部受管文件也会产生冲突（`.gitnote/favorites.json` 随仓库同步）。
/// 解决路径必须放行——此前复用笔记路径校验，会被 `.` 前缀规则挡成 `invalid path`。
#[test]
fn resolve_conflict_accepts_repository_internal_path() {
    let ours = "{\n  \"schemaVersion\": 1,\n  \"paths\": [\"本地.md\"]\n}\n";
    let theirs = "{\n  \"schemaVersion\": 1,\n  \"paths\": [\"远端.md\"]\n}\n";
    let merged = "{\n  \"schemaVersion\": 1,\n  \"paths\": [\"本地.md\", \"远端.md\"]\n}\n";
    let (_tmp, dir) = merge_conflict_repo_on(
        ".gitnote/favorites.json",
        "{\n  \"schemaVersion\": 1,\n  \"paths\": []\n}\n",
        ours,
        theirs,
    );

    resolve_conflict_file(dir.to_str().unwrap(), ".gitnote/favorites.json", merged).unwrap();

    assert_eq!(
        std::fs::read_to_string(dir.join(".gitnote/favorites.json")).unwrap(),
        merged
    );
}

/// 命令可被直接 invoke：不在冲突清单里的路径（含 `.git/`、路径穿越）必须一律拒绝。
#[test]
fn resolve_conflict_rejects_path_outside_conflict_list() {
    let (_tmp, dir) = merge_conflict_repo("base\n", "ours\n", "theirs\n");
    let repo = dir.to_str().unwrap();

    for path in [
        ".git/config",
        ".gitnote/favorites.json",
        "other.md",
        "../escape.md",
        "",
    ] {
        assert!(
            matches!(
                resolve_conflict_file(repo, path, "x").unwrap_err(),
                AppError::InvalidPath(_)
            ),
            "{path} 不在冲突清单里，必须拒绝"
        );
    }
}

#[test]
fn resolve_conflict_keeps_plaintext_flow_untouched() {
    // 明文笔记冲突：保持现状放行，合并结果正常落盘。
    let (_tmp, dir) = merge_conflict_repo("base\n", "ours\n", "theirs\n");
    resolve_conflict_file(dir.to_str().unwrap(), "note.md", "merged\n").unwrap();
    assert_eq!(
        std::fs::read_to_string(dir.join("note.md")).unwrap(),
        "merged\n"
    );
}

// 注意夹具 merge 方向：HEAD 在 side 分支（第三个参数），merge 进 master（第二个参数）。
// 因此 resolve_conflicts 视角下 本地 ours = 第三个参数，远端 theirs = 第二个参数。

#[test]
fn resolve_conflicts_keeps_plaintext_flow_untouched() {
    // 回归：两侧都明文时行为不变，保留本地侧并正常落盘提交。
    let (_tmp, dir) = merge_conflict_repo("base\n", "remote\n", "local\n");
    resolve_conflicts(dir.to_str().unwrap(), true).unwrap();
    assert_eq!(
        std::fs::read_to_string(dir.join("note.md")).unwrap(),
        "local\n"
    );
    let repo = git2::Repository::open(&dir).unwrap();
    assert_eq!(
        repo.head()
            .unwrap()
            .peel_to_commit()
            .unwrap()
            .parent_count(),
        2
    );
}
