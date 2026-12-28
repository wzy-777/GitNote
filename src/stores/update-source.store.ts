import { create } from "zustand";

/** 软件更新源偏好（本机 localStorage，纯前端 UI 态）。 */
export const UPDATE_SOURCE_STORAGE_KEY = "gitnote.update-source";
export const UPDATE_SOURCE_OPTIONS = ["auto", "github", "gitee"] as const;
export type UpdateSourcePreference = (typeof UPDATE_SOURCE_OPTIONS)[number];

/** 解析更新源偏好；非法值一律回退自动（并发探测最快镜像）。 */
export function parseUpdateSource(value: string | null): UpdateSourcePreference {
  return value === "github" || value === "gitee" ? value : "auto";
}

function readStored(): UpdateSourcePreference {
  try {
    if (typeof localStorage === "undefined") return "auto";
    return parseUpdateSource(localStorage.getItem(UPDATE_SOURCE_STORAGE_KEY));
  } catch {
    return "auto";
  }
}

function writeStored(value: UpdateSourcePreference): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(UPDATE_SOURCE_STORAGE_KEY, value);
  } catch {
    // 存储不可用时仅保留内存态
  }
}

interface UpdateSourceState {
  source: UpdateSourcePreference;
  setSource: (source: string) => void;
}

export const useUpdateSourceStore = create<UpdateSourceState>((set) => ({
  source: readStored(),
  setSource: (source) => {
    const value = parseUpdateSource(source);
    writeStored(value);
    set({ source: value });
  },
}));
