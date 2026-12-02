"use strict";
// Code mode tools in the dock: the project's git state (branch, changed files, a commit message the model drafts that you
// can edit, one button to commit) and a Run tests button that finds the project's test command and can hand failures to
// the agent. Both run only when you press their buttons, inside the folder you picked.

const CT = { git: null, tests: null, cmd: "", busy: false, ws: "" };
const ctWs = () => { const c = cur(); return (c && c.agent && c.agent.ws) || state.settings.codeWs || ""; };

(function buildTools() {
  const dock = $("ctx-dock"); if (!dock) return;
  const git = document.createElement("section"); git.className = "cd-card ct-card"; git.id = "ct-git";
  git.innerHTML = `<div class="ct-h"><span class="cd-k">PROJECT</span><button class="ct-ref" id="ct-ref" type="button" aria-label="Refresh" title="Refresh">↻</button></div>
    <div class="ct-proj" id="ct-proj"></div><div class="ct-files" id="ct-files"></div>
    <div class="ct-commit" id="ct-commit" hidden><textarea id="ct-msg" rows="3" placeholder="Commit message" spellcheck="false"></textarea>
      <div class="ct-row"><button class="ct-b" id="ct-write" type="button">Write it for me</button><button class="ct-b go" id="ct-go" type="button">Commit all changes</button></div><div class="ct-note" id="ct-note"></div></div>`;
  const tests = document.createElement("section"); tests.className = "cd-card ct-card"; tests.id = "ct-tests";
  tests.innerHTML = `<div class="ct-h"><span class="cd-k">TESTS</span><span class="ct-badge" id="ct-badge" hidden></span></div>
    <div class="ct-row"><input id="ct-cmd" class="ct-in" spellcheck="false" placeholder="Test command"><button class="ct-b go" id="ct-run" type="button">Run tests</button></div>
    <pre class="ct-out" id="ct-out" hidden></pre><div class="ct-row" id="ct-fixrow" hidden><button class="ct-b" id="ct-fix" type="button">Ask Orlune to fix the failures</button></div>`;
  const tryCard = $("cd-try"); dock.insertBefore(git, tryCard); dock.insertBefore(tests, tryCard); // project and tests sit above the what-if card
  $("ct-ref").onclick = ctRefresh; $("ct-write").onclick = ctWrite; $("ct-go").onclick = ctCommit; $("ct-run").onclick = ctRunTests; $("ct-fix").onclick = ctFix;
  $("ct-msg").addEventListener("input", () => { $("ct-go").disabled = !$("ct-msg").value.trim(); });
  setInterval(() => { if (document.body.classList.contains("code-mode") && !document.hidden) ctRefresh(true); }, 9000);
  let was = false; setInterval(() => { const g = typeof generating !== "undefined" && generating; if (was && !g) ctRefresh(true); was = g; }, 1200);
  new MutationObserver(() => { if (document.body.classList.contains("code-mode")) ctRefresh(true); }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
})();

async function ctRefresh(quiet) {
  const ws = ctWs(), proj = $("ct-proj"); if (!proj) return;
  if (!ws) { proj.innerHTML = `<div class="ct-dim">Pick a project folder to see its git changes and run its tests.</div>`; $("ct-files").innerHTML = ""; $("ct-commit").hidden = true; return; }
  if (ws !== CT.ws) { CT.ws = ws; CT.cmd = ""; $("ct-out").hidden = true; $("ct-badge").hidden = true; $("ct-fixrow").hidden = true; await ctDetect(); }
  let r; try { r = await api().git_info(ws); } catch (e) { r = { ok: false, error: "Git is not available." }; }
  CT.git = r; const name = ws.split(/[\\/]/).filter(Boolean).pop();
  if (!r.ok) { proj.innerHTML = `<b>${esc(name)}</b><div class="ct-dim">${esc(r.error || "Not a git project")}</div>`; $("ct-files").innerHTML = ""; $("ct-commit").hidden = true; return; }
  proj.innerHTML = `<b>${esc(name)}</b><span class="ct-br">${fxSvg("branch", 12)}${esc(r.branch || "no branch")}</span>${r.stat ? `<div class="ct-dim">${esc(r.stat)}</div>` : ""}`;
  const files = r.files || [];
  $("ct-files").innerHTML = files.length ? files.slice(0, 40).map((f) => `<div class="ct-f"><i class="s-${f.s[0] === "?" ? "u" : f.s[0].toLowerCase()}">${esc(f.s === "??" ? "U" : f.s[0])}</i><span title="${esc(f.path)}">${esc(f.path)}</span></div>`).join("") + (files.length > 40 ? `<div class="ct-dim">and ${files.length - 40 + (r.more || 0)} more</div>` : "") : `<div class="ct-dim">No changes. Everything is committed.</div>`;
  $("ct-commit").hidden = !files.length; $("ct-go").disabled = !$("ct-msg").value.trim();
}
async function ctModelAsk(system, user, max = 300) {
  if (!(await ensureText())) throw new Error("The model is not ready");
  const r = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ stream: false, temperature: 0.3, max_tokens: max, chat_template_kwargs: { enable_thinking: false }, messages: [{ role: "system", content: system }, { role: "user", content: user }] }) });
  if (!r.ok) throw new Error("The model answered " + r.status);
  return String((await r.json()).choices?.[0]?.message?.content || "").trim();
}
async function ctWrite() {
  if (generating) return toast("Wait for the reply to finish first");
  const ws = ctWs(), b = $("ct-write"); b.disabled = true; b.textContent = "Reading the changes…";
  try {
    const d = await api().git_diff(ws, ""); const text = (d.text || "").slice(0, 9000);
    const files = (CT.git && CT.git.files || []).map((f) => f.s + " " + f.path).join("\n");
    const msg = await ctModelAsk("You write git commit messages. Output only the message: a subject line of at most 60 characters in the imperative mood, then a blank line, then 2 to 4 short bullet points saying what changed and why. No quotes, no code fences.", `Changed files:\n${files}\n\nDiff:\n${text || "(new or untracked files only)"}`, 220);
    $("ct-msg").value = msg.replace(/^```\w*\n?|```$/g, "").trim(); $("ct-go").disabled = !$("ct-msg").value.trim(); $("ct-note").textContent = "Drafted by the model. Read it and edit if you like.";
  } catch (e) { toast("Could not draft a message: " + (e.message || e)); } finally { b.disabled = false; b.textContent = "Write it for me"; }
}
async function ctCommit() {
  const ws = ctWs(), msg = $("ct-msg").value.trim(); if (!msg) return;
  const n = (CT.git && CT.git.files || []).length;
  if (!confirm(`Commit ${n} changed file${n === 1 ? "" : "s"} in this project with this message?\n\n${msg}`)) return;
  const b = $("ct-go"); b.disabled = true; b.textContent = "Committing…";
  try { const r = await api().git_commit(ws, msg); if (r.ok) { $("ct-msg").value = ""; $("ct-note").textContent = ""; toast("Committed"); } else toast("Commit failed: " + (r.text || r.error || "")); }
  finally { b.textContent = "Commit all changes"; await ctRefresh(true); }
}
// find the project's test command from the files in it
async function ctDetect() {
  const ws = ctWs(); let items = []; try { const r = await api().ws_list(ws, "."); items = r.ok ? r.items.map((x) => x.replace(/ \(.*\)$/, "").replace(/\/$/, "")) : []; } catch (e) {}
  const has = (n) => items.includes(n); let cmd = "";
  if (has("package.json")) cmd = "npm test"; else if (has("Cargo.toml")) cmd = "cargo test"; else if (has("go.mod")) cmd = "go test ./...";
  else if (has("pytest.ini") || has("pyproject.toml") || has("tests") || has("test") || items.some((n) => /^test_.*\.py$/.test(n))) cmd = "python -m pytest -q";
  else if (has("pom.xml")) cmd = "mvn -q test"; else if (has("build.gradle") || has("build.gradle.kts")) cmd = "gradle test";
  CT.cmd = cmd; $("ct-cmd").value = cmd; $("ct-cmd").placeholder = cmd ? "Test command" : "No tests found. Type a command to run";
}
async function ctRunTests() {
  const ws = ctWs(), cmd = $("ct-cmd").value.trim(); if (!ws) return toast("Pick a project folder first"); if (!cmd) return toast("Type the command that runs your tests");
  if (CT.busy) return; CT.busy = true; const b = $("ct-run"); b.disabled = true; b.textContent = "Running…"; $("ct-badge").hidden = false; $("ct-badge").className = "ct-badge run"; $("ct-badge").textContent = "running"; $("ct-out").hidden = true; $("ct-fixrow").hidden = true;
  try {
    const r = await api().run_command(ws, cmd, 180), pass = r.code === 0 && !r.timed_out;
    CT.tests = { cmd, pass, out: r.output || "" };
    $("ct-badge").className = "ct-badge " + (pass ? "ok" : "bad"); $("ct-badge").textContent = pass ? "passed" : r.timed_out ? "timed out" : "failed";
    const o = $("ct-out"); o.textContent = String(r.output || "(no output)").split("\n").slice(-40).join("\n"); o.hidden = false; o.scrollTop = o.scrollHeight;
    $("ct-fixrow").hidden = pass;
  } catch (e) { $("ct-badge").className = "ct-badge bad"; $("ct-badge").textContent = "error"; toast("Could not run the tests"); }
  finally { CT.busy = false; b.disabled = false; b.textContent = "Run tests"; }
}
function ctFix() {
  if (generating) return toast("Wait for the reply to finish first"); if (!CT.tests) return;
  const tail = CT.tests.out.split("\n").slice(-60).join("\n");
  $("input").value = `The tests failed when I ran \`${CT.tests.cmd}\`. Find the cause and fix it, then run the tests again.\n\n\`\`\`\n${tail}\n\`\`\``; autosize(); $("input").focus(); send();
}
