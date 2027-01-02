import { describe, expect, it } from "vitest";
import { createLowlight, common } from "lowlight";
import { languageForPath } from "./language";

describe("languageForPath", () => {
  it("按扩展名与文件名映射 lowlight 语言 id", () => {
    expect(languageForPath("README.md")).toBe("markdown");
    expect(languageForPath("src/App.TSX")).toBe("typescript");
    expect(languageForPath("main.rs")).toBe("rust");
    expect(languageForPath("script.mjs")).toBe("javascript");
    expect(languageForPath("data.jsonc")).toBe("json");
    expect(languageForPath("config.yml")).toBe("yaml");
    expect(languageForPath("Cargo.toml")).toBe("ini");
    expect(languageForPath("index.html")).toBe("xml");
    expect(languageForPath("style.scss")).toBe("scss");
    expect(languageForPath("run.sh")).toBe("bash");
    expect(languageForPath("schema.sql")).toBe("sql");
    expect(languageForPath("Dockerfile")).toBeNull();
    expect(languageForPath("Makefile")).toBe("makefile");
    expect(languageForPath(".env")).toBe("ini");
    expect(languageForPath(".editorconfig")).toBe("ini");
  });

  it("纯文本、隐藏文件与未知扩展名回退纯文本渲染", () => {
    expect(languageForPath("notes.txt")).toBeNull();
    expect(languageForPath("archive.zip")).toBeNull();
    expect(languageForPath("mystery.zzz")).toBeNull();
    expect(languageForPath(".gitignore")).toBeNull();
    expect(languageForPath("windows\\src\\lib.rs")).toBe("rust");
  });

  it("映射结果全部属于 lowlight common 语言集", () => {
    const lowlight = createLowlight(common);
    const paths = [
      "a.md", "a.ts", "a.tsx", "a.js", "a.jsx", "a.json", "a.yaml", "a.toml", "a.ini", "a.xml",
      "a.html", "a.svg", "a.vue", "a.css", "a.scss", "a.less", "a.rs", "a.go", "a.py", "a.rb",
      "a.java", "a.kt", "a.swift", "a.c", "a.h", "a.cpp", "a.cs", "a.php", "a.sh", "a.sql",
      "a.graphql", "a.lua", "a.r", "a.pl", "a.diff", "a.vb", "a.wasm", "a.ino", "Makefile",
    ];
    for (const path of paths) {
      const language = languageForPath(path);
      expect(language, path).not.toBeNull();
      expect(lowlight.listLanguages(), path).toContain(language);
    }
  });
});
