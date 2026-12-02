// Copies the newest installer into the site before each deploy, and records its size, version and SHA-256
// so the page can show them. The exe itself is not kept in Git (it is rebuilt by build.ps1).
import { createHash } from "node:crypto";
import { copyFileSync, readFileSync, statSync, writeFileSync } from "node:fs";

const src = new URL("../../installer/Orlune-Setup.exe", import.meta.url);
const dst = new URL("../public/download/Orlune-Setup.exe", import.meta.url);
copyFileSync(src, dst);
const bytes = readFileSync(dst);
const version = /VERSION = "([^"]+)"/.exec(readFileSync(new URL("../../version.py", import.meta.url), "utf8"))[1];
const info = { version, size: statSync(dst).size, sha256: createHash("sha256").update(bytes).digest("hex") };
writeFileSync(new URL("../public/download/latest.json", import.meta.url), JSON.stringify(info, null, 2) + "\n");
console.log("Setup", info.version, (info.size / 1048576).toFixed(1) + " MB", info.sha256);

// keep the fallback text in index.html (shown if scripts are blocked) in step with the installer
const htmlUrl = new URL("../public/index.html", import.meta.url);
let html = readFileSync(htmlUrl, "utf8");
html = html
  .replace(/(<(?:span|code)[^>]*data-dl="version"[^>]*>)[^<]*/g, `$1${info.version}`)
  .replace(/(<(?:span|code)[^>]*data-dl="size"[^>]*>)[^<]*/g, `$1${(info.size / 1048576).toFixed(1)} MB`)
  .replace(/(<(?:span|code)[^>]*data-dl="sha256"[^>]*>)[^<]*/g, `$1${info.sha256}`);
writeFileSync(htmlUrl, html);
