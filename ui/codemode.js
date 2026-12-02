"use strict";
// Code mode: Orlune turns from a chatbot into a coding tool. A dedicated Code agent (run, read, search, edit with diffs,
// terminal, web), its own chats and project folder, a black / white / blue look, and a Moonshot-style loading screen
// that plays when you switch it on. Ctrl+Shift+C toggles it.

// ---------- the Code agent ----------
(function () {
  if (BUILTIN_AGENTS.some((a) => a.id === "code")) return;
  BUILTIN_AGENTS.push({
    id: "code", name: "Code", color: "#3b82f6", builtin: true, hidden: true, mode: "medium", steps: 24,
    tools: ["read_file", "list_files", "find_in_files", "folder_overview", "file_info", "edit_file", "write_file", "run_command", "run_python", "web_research"],
    about: "Code mode: reads your project, makes precise edits you approve, runs it and fixes what fails.",
    instructions:
      "You are Orlune in Code mode: a senior software engineer working in the user's own project on their PC. " +
      "Rules: 1) Never guess about code you can read. Before changing anything, look: folder_overview, find_in_files, read_file. " +
      "2) Make the smallest correct change. Use edit_file for existing files (exact, minimal replacements) and write_file only for new files. Keep the project's style, naming and libraries. " +
      "3) Verify. After a change, run the tests, the build or the program with run_command (or run_python for standalone snippets), read the output and fix failures before you answer. " +
      "4) When no folder is open, write complete, runnable code in code blocks and test it with run_python when it can run on its own. " +
      "5) Be direct. Start with the answer or the change, then one or two lines on why and what you verified. No filler, no apologies. " +
      "6) If something is ambiguous or risky (deleting files, rewriting large parts, installing things), say what you plan and ask first. " +
      "For Roblox and Luau: use Luau syntax and Roblox services correctly (game:GetService), and prefer server-authoritative code for anything players could exploit.",
  });
})();

const CODE = () => !!state.settings.codeMode;
const isCodeChat = (c) => !!(c && c.agent && c.agent.id === "code");

// ---------- the Chat | Code switch under the logo ----------
(function () {
  const seg = document.createElement("div"); seg.id = "cm-seg"; seg.setAttribute("role", "radiogroup"); seg.setAttribute("aria-label", "Mode");
  seg.innerHTML = `<i class="cm-ink" aria-hidden="true"></i>
    <button role="radio" data-m="chat" title="Chat mode">Chat</button>
    <button role="radio" data-m="code" title="Code mode (Ctrl+Shift+C)">Code</button>`;
  $("side-head").after(seg);
  seg.querySelectorAll("button").forEach((b) => {
    b.addEventListener("pointerdown", () => b.classList.add("pressed"));                 // feedback on press
    ["pointerup", "pointerleave", "pointercancel"].forEach((ev) => b.addEventListener(ev, () => b.classList.remove("pressed")));
    b.addEventListener("click", () => setCodeMode(b.dataset.m === "code"));
  });
})();
function paintSeg() {
  const on = CODE();
  document.querySelectorAll("#cm-seg button").forEach((b) => b.setAttribute("aria-checked", String((b.dataset.m === "code") === on)));
  $("cm-seg").classList.toggle("code", on);
}
document.addEventListener("keydown", (e) => {
  if (e.ctrlKey && e.shiftKey && !e.altKey && (e.key === "C" || e.key === "c")) { e.preventDefault(); e.stopImmediatePropagation(); setCodeMode(!CODE()); }
}, true);

// ---------- switching ----------
let cmBusy = false;
async function setCodeMode(on, quiet) {
  if (on === CODE() && !quiet) return;
  if (generating) return toast("Wait for the reply to finish first");
  if (cmBusy) return;
  cmBusy = true;
  try {
    state.settings.codeMode = on;
    // Code mode starts on medium thinking (faster); the usual setting comes back when you leave it
    if (on && !quiet) { if (state.settings.modeBeforeCode === undefined) state.settings.modeBeforeCode = state.settings.mode || ""; state.settings.mode = "medium"; }
    else if (!on && state.settings.modeBeforeCode !== undefined) { state.settings.mode = state.settings.modeBeforeCode || undefined; delete state.settings.modeBeforeCode; }
    save(); try { paintMode(); } catch (e) {}
    if (on && typeof IMG !== "undefined" && IMG.mode) setImageMode(false);
    const show = quiet ? null : (on ? playCodeIntro() : playChatOutro());
    applyCodeTheme(on);
    // each mode keeps its own chats: open the last one of this kind, or a fresh one
    const c = cur();
    if (on !== isCodeChat(c)) {
      const last = state.chats.find((x) => isCodeChat(x) === on && x.messages.length);
      if (last && !quiet) { state.current = last.id; renderAll(); }
      else newChat();
      // newChat may reuse an empty chat of the other kind: make it the right kind
      const n = cur();
      if (n && isCodeChat(n) !== on && !n.messages.length) { if (on) n.agent = { id: "code", ws: state.settings.codeWs || "", file: "" }; else delete n.agent; save(); renderAll(); }
    }
    paintSeg(); renderHistory(); paintAgentBar();
    if (show) await show;
    if (on && !quiet) coderModelTip();
    $("input").focus();
  } finally { cmBusy = false; }
}
function applyCodeTheme(on) {
  document.body.classList.toggle("code-mode", on);
  // the rainbow gradient used by some icons turns blue
  const stops = on ? ["#bfdbfe", "#93c5fd", "#60a5fa", "#3b82f6", "#2563eb"] : ["#ff7a6b", "#ffb547", "#5fd88f", "#4aa3ff", "#9a86ff"];
  document.querySelectorAll("#q-rain stop").forEach((s, i) => s.setAttribute("stop-color", stops[i] || stops[stops.length - 1]));
  const h = document.querySelector("#messages .greet h1");
  if (h) { h.textContent = on ? "What are we building?" : "What are we working on?"; h.dataset.fc = "1"; }
}

// new chats in Code mode are Code chats, in the last project folder
const baseNewChatCM = newChat;
newChat = function () {
  baseNewChatCM();
  const c = cur();
  if (c && CODE() && !c.agent) { c.agent = { id: "code", ws: state.settings.codeWs || "", file: "" }; save(); renderAll(); }
};
// remember the project folder for the next Code chat
const baseSendCM = send;
send = async function () {
  const c = cur();
  if (isCodeChat(c) && c.agent.ws) { state.settings.codeWs = c.agent.ws; }
  return baseSendCM();
};
// the greeting line under the title says what's set up
const baseRenderAllCM = renderAll;
renderAll = function () {
  baseRenderAllCM();
  const h = document.querySelector("#messages .greet h1");
  if (h && CODE()) { h.textContent = "What are we building?"; h.dataset.fc = "1"; }
};

// ---------- the sidebar shows this mode's chats only ----------
const baseRenderHistoryCM = renderHistory;
renderHistory = function () {
  baseRenderHistoryCM();
  const on = CODE(), byId = Object.fromEntries(state.chats.map((c) => [c.id, c]));
  document.querySelectorAll("#chat-list .item[data-cid]").forEach((d) => { const c = byId[d.dataset.cid]; if (c && isCodeChat(c) !== on) d.hidden = true; });
  // group headers with nothing left under them go too
  document.querySelectorAll("#chat-list .sb-gbox").forEach((box) => {
    const any = [...box.querySelectorAll(".item")].some((i) => !i.hidden), user = box.dataset.g && !box.dataset.g.startsWith("d:");
    const head = box.previousElementSibling;
    if (!user) { box.hidden = !any; if (head && head.classList.contains("sb-grp")) head.hidden = !any; }
  });
  const l = $("sb-chats-l"); if (l && l.textContent === "Chats" && on) l.textContent = "Code chats";
};

// ---------- a gentle tip when a Coder model is installed but not in use ----------
async function coderModelTip() {
  try {
    const { models, active } = await api().list_models();
    const now = (models.find((m) => m.path === active) || {}).name || "";
    if (/coder|code/i.test(now)) return;
    const coder = models.find((m) => /coder/i.test(m.name) && (!m.kind || m.kind === "chat"));
    if (coder) toast(`Tip: ${coder.name.replace(/[-_.]q\d.*$/i, "")} is installed and is better at code. Switch in Models.`);
  } catch (e) {}
}

// ---------- the loading screen ----------
function cmOverlay() {
  let o = $("cm-load");
  if (o) return o;
  o = document.createElement("div"); o.id = "cm-load"; o.setAttribute("role", "status"); o.setAttribute("aria-live", "polite");
  o.innerHTML = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="cm-hblur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur id="cm-hblur-g" stdDeviation="28 0"/></filter></svg>
    <div class="cm-stage">
      <div class="cm-logo" aria-hidden="true"></div>
      <div class="cm-word" aria-label="Orlune Code"><span class="w w-b" aria-hidden="true">Orlune Code</span><span class="w w-w" aria-hidden="true">Orlune Code</span><span class="w w-main">Orlune Code</span><i class="cm-lines" aria-hidden="true"></i></div>
    </div>
    <pre class="cm-term" id="cm-term"></pre>
    <div class="cm-skip">Click or press Esc to skip</div>`;
  document.body.appendChild(o);
  return o;
}
function wait(ms, sig) { return new Promise((r) => { const t = setTimeout(r, ms); sig && sig.then(() => { clearTimeout(t); r(); }); }); }
async function playCodeIntro() {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const o = cmOverlay(), term = $("cm-term"), g = $("cm-hblur-g");
  let skip; const skipped = new Promise((r) => (skip = r));
  const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); skip(); } };
  o.onclick = () => skip(); document.addEventListener("keydown", onKey, true);
  o.classList.remove("out", "chat"); o.classList.add("on"); term.textContent = "";
  const lg = o.querySelector(".cm-logo"); if (lg) { lg.style.animation = "none"; void lg.offsetWidth; lg.style.animation = ""; }
  // what the terminal says comes from the real setup
  let model = "none loaded", eng = "gpu";
  try { const s = lastStatus || {}; model = s.model || model; eng = (s.mode || "GPU").toLowerCase(); } catch (e) {}
  const ws = state.settings.codeWs ? state.settings.codeWs.split(/[\\/]/).filter(Boolean).pop() : "none, pick one in the chat";
  const lines = [
    ["cmd", "orlune ~ code --start"],
    ["k", "engine", `llama.cpp · ${eng}`],
    ["k", "model", model.replace(/\.gguf$/i, "")],
    ["k", "tools", "read · search · edit · run · terminal · web"],
    ["k", "project", ws],
    ["ok", "ready"],
  ];
  const t0 = performance.now();
  // the wordmark: streaked sideways, split blue / white, then it snaps sharp
  let raf;
  const sharpen = (now) => {
    const k = Math.min(1, (now - t0) / (reduce ? 1 : 1500)), e = 1 - Math.pow(1 - k, 3);
    g.setAttribute("stdDeviation", `${(28 * (1 - e)).toFixed(2)} 0`);
    o.style.setProperty("--split", (14 * (1 - e)).toFixed(2) + "px");
    o.style.setProperty("--lines", (0.9 * (1 - e)).toFixed(3));
    if (k < 1) raf = requestAnimationFrame(sharpen);
  };
  raf = requestAnimationFrame(sharpen);
  // the terminal types underneath
  for (const [kind, a, b] of lines) {
    const row = document.createElement("div"); row.className = "cm-row " + kind;
    if (kind === "cmd") row.innerHTML = `<span class="p">$</span> <span class="t"></span><span class="cur"></span>`;
    else if (kind === "ok") row.innerHTML = `<span class="ok">✓</span> <span class="t"></span>`;
    else row.innerHTML = `<span class="arr">▸</span> <span class="key">${esc(a)}</span><span class="t"></span>`;
    term.appendChild(row);
    const t = row.querySelector(".t"), text = kind === "k" ? b : a;
    if (reduce) { t.textContent = text; continue; }
    for (let i = 1; i <= text.length; i++) { t.textContent = text.slice(0, i); await wait(kind === "cmd" ? 26 : 9, skipped); }
    await wait(kind === "cmd" ? 180 : 110, skipped);
  }
  await wait(reduce ? 250 : Math.max(0, 2300 - (performance.now() - t0)), skipped);
  cancelAnimationFrame(raf); g.setAttribute("stdDeviation", "0 0"); o.style.setProperty("--split", "0px"); o.style.setProperty("--lines", "0");
  o.classList.add("out");
  await wait(reduce ? 120 : 420);
  o.classList.remove("on", "out");
  document.removeEventListener("keydown", onKey, true);
}
async function playChatOutro() {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const o = cmOverlay(), term = $("cm-term");
  term.innerHTML = `<div class="cm-row cmd"><span class="p">$</span> <span class="t">orlune ~ chat</span></div>`;
  o.classList.add("on", "chat"); o.classList.remove("out");
  await wait(reduce ? 120 : 520);
  o.classList.add("out");
  await wait(reduce ? 100 : 360);
  o.classList.remove("on", "out", "chat");
}

// ---------- palette, menu and start-up ----------
const basePaletteActionsCM = paletteActions;
paletteActions = function () {
  const A = basePaletteActionsCM();
  A.push({ label: CODE() ? "Switch to Chat mode" : "Switch to Code mode", hint: "Ctrl+Shift+C", run: () => setCodeMode(!CODE()), kind: "action" });
  return A;
};
// the Code agent is reached through Code mode, not the agents list
const baseAgentsList = typeof paintAgents === "function" ? paintAgents : null;
if (baseAgentsList) paintAgents = function () { const a = BUILTIN_AGENTS.findIndex((x) => x.id === "code"), ag = a >= 0 ? BUILTIN_AGENTS.splice(a, 1)[0] : null; try { baseAgentsList(); } finally { if (ag) BUILTIN_AGENTS.push(ag); } };
// saved settings arrive after start-up: re-apply Code mode's look once they do (no loading screen on launch)
const baseApplySettingsCM = applySettings;
applySettings = function () {
  baseApplySettingsCM();
  const on = CODE();
  if (on !== document.body.classList.contains("code-mode")) { applyCodeTheme(on); renderHistory(); paintAgentBar(); }
  paintSeg();
};
paintSeg();
if (CODE()) applyCodeTheme(true);
