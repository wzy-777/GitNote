import { describe, expect, it } from "vitest";
import { baseNameOf, fileVisualFor } from "./fileVisual";

describe("fileVisualFor", () => {
  it("按扩展名映射 VS Code 风格分类与色系", () => {
    expect(fileVisualFor("README.md")).toEqual({ category: "markdown", tone: "accent" });
    expect(fileVisualFor("notes.txt")).toEqual({ category: "text", tone: "secondary" });
    expect(fileVisualFor("src/App.tsx")).toEqual({ category: "code", tone: "accent" });
    expect(fileVisualFor("main.rs")).toEqual({ category: "code", tone: "accent" });
    expect(fileVisualFor("index.html")).toEqual({ category: "web", tone: "warning" });
    expect(fileVisualFor("theme.scss")).toEqual({ category: "style", tone: "accent" });
    expect(fileVisualFor("package.json")).toEqual({ category: "data", tone: "warning" });
    expect(fileVisualFor("config.yaml")).toEqual({ category: "data", tone: "warning" });
    expect(fileVisualFor("settings.ini")).toEqual({ category: "config", tone: "secondary" });
    expect(fileVisualFor("logo.PNG")).toEqual({ category: "image", tone: "success" });
    expect(fileVisualFor("song.flac")).toEqual({ category: "audio", tone: "success" });
    expect(fileVisualFor("clip.mp4")).toEqual({ category: "video", tone: "success" });
    expect(fileVisualFor("bundle.tar.gz")).toEqual({ category: "archive", tone: "warning" });
    expect(fileVisualFor("manual.pdf")).toEqual({ category: "pdf", tone: "danger" });
    expect(fileVisualFor("budget.xlsx")).toEqual({ category: "spreadsheet", tone: "success" });
    expect(fileVisualFor("report.docx")).toEqual({ category: "document", tone: "accent" });
    expect(fileVisualFor("deck.pptx")).toEqual({ category: "slides", tone: "warning" });
    expect(fileVisualFor("app.exe")).toEqual({ category: "binary", tone: "tertiary" });
    expect(fileVisualFor("server.pem")).toEqual({ category: "secret", tone: "warning" });
    expect(fileVisualFor("mystery.zzz")).toEqual({ category: "unknown", tone: "tertiary" });
    expect(fileVisualFor("no-extension")).toEqual({ category: "unknown", tone: "tertiary" });
  });

  it("识别无扩展名的常见文本与隐藏文件", () => {
    expect(fileVisualFor("Makefile")).toEqual({ category: "config", tone: "secondary" });
    expect(fileVisualFor("Dockerfile.prod")).toEqual({ category: "config", tone: "secondary" });
    expect(fileVisualFor("LICENSE")).toEqual({ category: "text", tone: "secondary" });
    expect(fileVisualFor(".gitignore")).toEqual({ category: "config", tone: "secondary" });
    expect(fileVisualFor(".env.local")).toEqual({ category: "config", tone: "secondary" });
  });

  it("兼容 Windows 路径分隔符", () => {
    expect(fileVisualFor("D:\\notes\\cover.jpeg")).toEqual({ category: "image", tone: "success" });
  });
});

describe("baseNameOf", () => {
  it("提取文件名并兼容两种分隔符", () => {
    expect(baseNameOf("docs/a.md")).toBe("a.md");
    expect(baseNameOf("docs\\nested\\b.txt")).toBe("b.txt");
    expect(baseNameOf("root.txt")).toBe("root.txt");
    expect(baseNameOf("trailing/")).toBe("");
  });
});
