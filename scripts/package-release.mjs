// P014 打包脚本（T013）。生成 SOURCE_MANIFEST.csv、分批 REVIEW_PACK_XX.md、
// REVIEW_INDEX.md、release/source.zip、release/SHA256SUMS.txt、
// release/RELEASE_METADATA.json。
//
// 受控文件范围（第一方）：根目录的规格与配置文件 + src/、tests/、docs/、
// handoffs/、ADR/、scripts/；排除 node_modules/、dist/、.git/、evidence/、
// test-results/、release/、*.tsbuildinfo、.DS_Store。
// 文本文件全文进审查包；二进制文件（.docx/.zip/.png 等）只列路径、字节数
// 与 SHA-256，不贴全文。文本扩展名文件含 NUL 字节时直接失败（不得静默
// 丢全文，见 P013 FINDING-T013-02 的教训）。
//
// zip 为确定性打包：条目按路径排序、固定时间戳 1980-01-01、deflate 等级 9。
//
// 用法：
//   node scripts/package-release.mjs --snapshot <基线标签，默认 A>
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(join(fileURLToPath(import.meta.url), "..", ".."));
const MAX_FILES_PER_PACK = 25;
const TEXT_EXTENSIONS = new Set([
  ".md",
  ".ts",
  ".tsx",
  ".js",
  ".mjs",
  ".cjs",
  ".json",
  ".css",
  ".html",
  ".txt",
  ".csv",
  ".yml",
  ".yaml",
]);
const INCLUDE_DIRS = ["src", "tests", "docs", "handoffs", "ADR", "scripts"];
const EXCLUDE_DIRS = new Set([
  "node_modules",
  "dist",
  ".git",
  "evidence",
  "test-results",
  "release",
  "playwright-report",
  "blob-report",
  "coverage",
]);
const ROOT_FILES = [
  ".gitignore",
  "README.md",
  "LICENSE",
  "THIRD_PARTY_NOTICES.md",
  "PROJECT_BOOK.md",
  "PROJECT_BOOK.docx",
  "IMPLEMENTATION_PLAN.md",
  "IMPLEMENTATION_PLAN.docx",
  "IDEATION_REPORT.md",
  "P014_SPEC_BUNDLE.zip",
  "SPEC_MANIFEST.json",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "vite.config.ts",
  "vitest.config.ts",
  "playwright.config.ts",
  "index.html",
];

function parseArgs() {
  const args = process.argv.slice(2);
  let snapshot = "A";
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--snapshot" && args[i + 1]) snapshot = args[++i];
  }
  return { snapshot };
}

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

function collectFiles() {
  const files = [];
  for (const name of ROOT_FILES) {
    const p = join(ROOT, name);
    if (existsSync(p)) files.push(name);
  }
  const walk = (dir, prefix) => {
    const entries = readdirSync(dir, { withFileTypes: true });
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      const rel = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (EXCLUDE_DIRS.has(e.name)) continue;
        walk(join(dir, e.name), rel);
      } else if (e.isFile()) {
        if (e.name === ".DS_Store" || e.name.endsWith(".tsbuildinfo")) continue;
        files.push(rel);
      }
    }
  };
  for (const d of INCLUDE_DIRS) {
    const p = join(ROOT, d);
    if (existsSync(p)) walk(p, d);
  }
  return files.sort();
}

function isText(rel) {
  const base = rel.split("/").pop();
  const dot = base.lastIndexOf(".");
  // 无扩展名（LICENSE），或以点开头的 dotfile（.gitignore）：按文本处理。
  if (dot <= 0) return true;
  return TEXT_EXTENSIONS.has(base.slice(dot).toLowerCase());
}

function main() {
  const { snapshot } = parseArgs();
  const relFiles = collectFiles();
  const entries = [];
  const nulOffenders = [];
  for (const rel of relFiles) {
    const buf = readFileSync(join(ROOT, rel));
    if (isText(rel) && buf.includes(0)) nulOffenders.push(rel);
    entries.push({ path: rel, bytes: buf.length, sha256: sha256(buf), text: isText(rel) });
  }
  if (nulOffenders.length > 0) {
    console.error(
      `FAIL: ${nulOffenders.length} 个文本文件含 NUL 字节（不得静默丢全文）: ${nulOffenders.join(", ")}`,
    );
    process.exit(1);
  }

  // 整树指纹：全部 "SHA-256 + 路径" 行按路径排序后的 SHA-256。
  const fingerprint = sha256(
    entries.map((e) => `${e.sha256}  ${e.path}`).join("\n") + "\n",
  );
  const totalBytes = entries.reduce((s, e) => s + e.bytes, 0);
  const generatedAtUtc = new Date().toISOString();

  // --- release/SOURCE_MANIFEST.csv ---
  const releaseDir = join(ROOT, "release");
  mkdirSync(releaseDir, { recursive: true });
  const manifestCsv =
    "path,bytes,sha256\n" +
    entries.map((e) => `${e.path},${e.bytes},${e.sha256}`).join("\n") +
    "\n";
  writeFileSync(join(releaseDir, "SOURCE_MANIFEST.csv"), manifestCsv);

  // --- evidence/REVIEW_PACK_XX.md + REVIEW_INDEX.md ---
  const evidenceDir = join(ROOT, "evidence");
  mkdirSync(evidenceDir, { recursive: true });
  const packs = [];
  for (let i = 0; i < entries.length; i += MAX_FILES_PER_PACK) {
    packs.push(entries.slice(i, i + MAX_FILES_PER_PACK));
  }
  const packInfos = [];
  packs.forEach((pack, idx) => {
    const num = String(idx + 1).padStart(2, "0");
    const start = idx * MAX_FILES_PER_PACK + 1;
    const end = start + pack.length - 1;
    let md = `# REVIEW_PACK_${num}\n\n`;
    md += `- 基线标签：${snapshot}\n`;
    md += `- 来源：工作树（本仓库无 Git，文件取自工作树，每文件 SHA-256 见 release/SOURCE_MANIFEST.csv）\n`;
    md += `- 整树指纹：${fingerprint}\n`;
    md += `- 本批文件：${pack.length} 个（累计 ${entries.length} 个中的第 ${start}–${end} 个）\n`;
    md += `- 文本文件全文在下；二进制文件只列哈希，不贴全文。\n`;
    for (const e of pack) {
      md += `\n## ${e.path}\n\n- 字节数：${e.bytes}\n- SHA-256：${e.sha256}\n`;
      if (e.text) {
        const text = readFileSync(join(ROOT, e.path), "utf8");
        md += `\n\`\`\`\n${text}${text.endsWith("\n") ? "" : "\n"}\`\`\`\n`;
      } else {
        md += `\n（二进制文件，只列哈希。）\n`;
      }
    }
    const fileName = `REVIEW_PACK_${num}.md`;
    writeFileSync(join(evidenceDir, fileName), md);
    packInfos.push({
      file: fileName,
      count: pack.length,
      bytes: Buffer.byteLength(md, "utf8"),
      sha256: sha256(md),
    });
  });
  let index = `# REVIEW_INDEX\n\n`;
  index += `- 基线标签：${snapshot}\n`;
  index += `- 来源：工作树（本仓库无 Git，文件取自工作树，每文件 SHA-256 见 release/SOURCE_MANIFEST.csv）\n`;
  index += `- 整树指纹：${fingerprint}\n`;
  index += `- 覆盖总数：${entries.length} 个文件，共 ${totalBytes} 字节；文本文件全文在审查包内，二进制文件只列哈希（见各分批文件头的“二进制文件，只列哈希”标注）。\n`;
  index += `- 分批：${packs.length} 批，每批最多 ${MAX_FILES_PER_PACK} 个文件。\n`;
  index += `- 冻结快照：${snapshot}；源码包 SHA-256 见 release/SHA256SUMS.txt。\n`;
  index += `- 生成时间（UTC）：${generatedAtUtc}\n`;
  index += `\n## 分批\n\n`;
  index += `| 分批文件 | 文件数 | 字节数 | SHA-256 |\n| --- | ---: | ---: | --- |\n`;
  for (const p of packInfos) {
    index += `| ${p.file} | ${p.count} | ${p.bytes} | ${p.sha256} |\n`;
  }
  writeFileSync(join(evidenceDir, "REVIEW_INDEX.md"), index);

  // --- release/source.zip（确定性打包，经 python3 zipfile） ---
  const zipPath = join(releaseDir, "source.zip");
  const manifestJson = JSON.stringify({ files: entries.map((e) => e.path) });
  const py = `
import json, sys, zipfile
files = json.loads(sys.argv[1])["files"]
with zipfile.ZipFile(sys.argv[2], "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for rel in files:
        zi = zipfile.ZipInfo(rel.replace("/", "/"), date_time=(1980, 1, 1, 0, 0, 0))
        zi.compress_type = zipfile.ZIP_DEFLATED
        zi.external_attr = 0o644 << 16
        with open(rel, "rb") as fh:
            z.writestr(zi, fh.read())
`;
  const res = spawnSync(
    "python3",
    ["-c", py, manifestJson, zipPath],
    { cwd: ROOT, encoding: "utf8" },
  );
  if (res.status !== 0) {
    console.error("FAIL: source.zip 打包失败", res.stderr);
    process.exit(1);
  }
  const zipBuf = readFileSync(zipPath);
  const zipSha = sha256(zipBuf);

  // --- release/RELEASE_METADATA.json ---
  const nodeVer = spawnSync("node", ["-v"], { encoding: "utf8" }).stdout.trim();
  const npmVer = spawnSync("npm", ["-v"], { encoding: "utf8" }).stdout.trim();
  const osInfo = spawnSync("uname", ["-a"], { encoding: "utf8" }).stdout.trim();
  const metadata = {
    projectId: "P014",
    snapshot,
    specVersion: "1.0.0",
    appVersion: JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version,
    generatedAtUtc,
    treeFingerprint: fingerprint,
    files: entries.length,
    totalBytes,
    packs: packs.length,
    sourceZip: { name: "source.zip", bytes: zipBuf.length, sha256: zipSha },
    environment: { node: nodeVer, npm: npmVer, os: osInfo },
  };
  writeFileSync(
    join(releaseDir, "RELEASE_METADATA.json"),
    JSON.stringify(metadata, null, 2) + "\n",
  );

  // --- release/SHA256SUMS.txt（覆盖 release 内除自身外的全部文件 + 审查包） ---
  const sumTargets = [
    "source.zip",
    "SOURCE_MANIFEST.csv",
    "RELEASE_METADATA.json",
    "REVIEW_INDEX.md",
    ...packInfos.map((p) => p.file),
  ];
  const sumLines = [];
  for (const name of sumTargets) {
    const p =
      name === "REVIEW_INDEX.md" || name.startsWith("REVIEW_PACK_")
        ? join(evidenceDir, name)
        : join(releaseDir, name);
    sumLines.push(`${sha256(readFileSync(p))}  ${name}`);
  }
  writeFileSync(join(releaseDir, "SHA256SUMS.txt"), sumLines.join("\n") + "\n");

  console.log(`files=${entries.length} totalBytes=${totalBytes} packs=${packs.length}`);
  console.log(`treeFingerprint=${fingerprint}`);
  console.log(`source.zip bytes=${zipBuf.length} sha256=${zipSha}`);
  console.log(`review packs: ${packInfos.map((p) => p.file).join(", ")}`);
}

main();
