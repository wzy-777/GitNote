/** 公开分发镜像标识：auto 表示并发探测后优先使用最先响应的镜像。 */
export type UpdateSource = "github" | "gitee";
export type RequestedUpdateSource = UpdateSource | "auto";

/** 公开分发仓库（仅含签名安装包与更新清单，不含源码）；源码仓库可保持私有。 */
export const DIST_GITHUB_REPO = "wzy-777/GitNote-Releases";
export const DIST_GITEE_OWNER = "Zhiyuan_WZY";
export const DIST_GITEE_REPO = "GitNote-Releases";

export const DIST_GITHUB_RELEASES_URL = `https://github.com/${DIST_GITHUB_REPO}/releases`;
export const DIST_GITHUB_API_LATEST = `https://api.github.com/repos/${DIST_GITHUB_REPO}/releases/latest`;
export const DIST_GITHUB_API_TAG_BASE = `https://api.github.com/repos/${DIST_GITHUB_REPO}/releases/tags`;
export const DIST_GITHUB_TAG_BASE = `${DIST_GITHUB_RELEASES_URL}/tag`;

export const DIST_GITEE_REPOSITORY_URL = `https://gitee.com/${DIST_GITEE_OWNER}/${DIST_GITEE_REPO}`;
export const DIST_GITEE_API_BASE = `https://gitee.com/api/v5/repos/${DIST_GITEE_OWNER}/${DIST_GITEE_REPO}`;
export const DIST_GITEE_RELEASES_URL = `${DIST_GITEE_REPOSITORY_URL}/releases`;
export const DIST_GITEE_TAG_BASE = `${DIST_GITEE_RELEASES_URL}/tag`;
