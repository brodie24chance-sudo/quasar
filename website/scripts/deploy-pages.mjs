// Deploys the same site to Cloudflare Pages (orlune.pages.dev), next to the Worker that serves getorlune.one.
// Pages is deployed from a clean copy (public/ + pages/functions/) so Wrangler doesn't mix it up with the cf Worker project.
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const site = fileURLToPath(new URL("..", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "orlune-pages-"));
try {
  cpSync(join(site, "public"), join(dir, "public"), { recursive: true });
  cpSync(join(site, "pages", "functions"), join(dir, "functions"), { recursive: true });
  const wrangler = join(site, "node_modules", ".bin", process.platform === "win32" ? "wrangler.cmd" : "wrangler");
  execFileSync(wrangler, ["pages", "deploy", "public", "--project-name", "orlune", "--branch", "main", "--commit-dirty=true"],
    { cwd: dir, stdio: "inherit", shell: process.platform === "win32" });
} finally {
  rmSync(dir, { recursive: true, force: true });
}
