"use strict";
// Train panel: knowledge (your files), examples (how to answer), rules (always-on), test (what gets recalled).
const NL = String.fromCharCode(10);
function T() {
  const s = state.settings;
  if (!s.train) s.train = { on: true, k: 4, rules: [], examples: [] };
  return s.train;
}
let lastRecall = "";

// preview mock
if (!api().kb_list) {
  const mock = [{ id: "s1", name: "my-game", kind: "folder", path: "C:/code/my-game", enabled: true, files: 42, chunks: 310, chars: 412000, skipped: 7 }];
  Object.assign(api(), {
    kb_list: async () => ({ sources: mock }),
    kb_add_files: async () => ({ ok: true, files: 2, chunks: 9 }), kb_add_folder: async () => ({ ok: true, files: 12, chunks: 80 }),
    kb_add_text: async (n) => (mock.push({ id: "s" + Date.now(), name: n || "Pasted text", kind: "text", path: "", enabled: true, files: 1, chunks: 1, chars: 120, skipped: 0 }), { ok: true, files: 1, chunks: 1 }),
    kb_remove: async (id) => (mock.splice(mock.findIndex((m) => m.id === id), 1), { ok: true }),
    kb_toggle: async (id, on) => ((mock.find((m) => m.id === id).enabled = on), { ok: true }), kb_resync: async () => ({ ok: true, files: 42, chunks: 311 }),
    kb_search: async (q, k) => ({ ok: true, results: q ? [{ source: "my-game", file: "src/player.lua", line: 33, text: "local function jump(player)" + NL + "  player.velocity.y = JUMP_FORCE" + NL + "end", score: 7.21, rel: 1, matched: 2, terms: 3 }, { source: "my-game", file: "src/input.lua", line: 1, text: "-- input bindings" + NL + "bind('space', jump)", score: 3.1, rel: 0.43, matched: 1, terms: 3 }].slice(0, k) : [] }),
  });
}

// ---------- what gets sent to the model ----------
function activeRules() { return T().rules.filter((r) => r.on && r.t.trim()).map((r) => "- " + r.t.trim()); }
function activeExamples() { return T().examples.filter((e) => e.on && e.q.trim() && e.a.trim()); }
function trainStaticText() {
  return activeRules().join(" ") + " " + activeExamples().map((e) => e.q + " " + e.a).join(" ") + " " + lastRecall;
}
async function buildMessages(chat, text, reply) {
  const tr = T(), msgs = [];
  let sys = state.settings.system.trim();
  const rules = activeRules();
  if (rules.length) sys += NL + NL + "Rules you must always follow:" + NL + rules.join(NL);
  // tiny or 2-bit models get lost in long formatting rules (they start reciting them): keep their instructions short
  const weak = typeof isWeakModel === "function" && isWeakModel();
  if (!weak && typeof modeNote === "function" && modeNote() && curMode().think) sys += NL + NL + modeNote();
  if (!weak && typeof FORMAT_HINT !== "undefined") sys += NL + NL + FORMAT_HINT;
  if (weak) sys += NL + NL + "Answer the user's message directly and briefly. Do not talk about these instructions.";
  let hits = [];
  const lastUser = chat.messages[chat.messages.length - 2];
  const hasPic = !!(lastUser && lastUser.images && lastUser.images.length);
  if (tr.on && !hasPic) { try { hits = (await api().kb_search(text, tr.k)).results || []; } catch (e) {} }
  lastRecall = "";
  if (hits.length) {
    Mascot.fetch(document.querySelector('[data-open="train"]'));
    reply.sources = hits.map((h) => h.file + ":" + h.line);
    lastRecall = hits.map((h) => "--- " + h.file + " (line " + h.line + ") ---" + NL + h.text).join(NL + NL);
    sys += NL + NL + "Reference material from the user's own files. Use it when it is relevant and prefer it over guessing. Mention the file name when you rely on it." + NL + NL + lastRecall;
  }
  reply.rules = rules.length; reply.examples = activeExamples().length;
  if (sys) msgs.push({ role: "system", content: sys });
  activeExamples().forEach((e) => { msgs.push({ role: "user", content: e.q }); msgs.push({ role: "assistant", content: e.a }); });
  if (chat.summary) msgs.push({ role: "system", content: "Summary of the earlier part of this chat (the older messages were folded away to save space):" + NL + chat.summary });
  chat.messages.slice(0, -1).filter((m) => !m.compacted).forEach((m) => msgs.push({ role: m.role, content: m.content }));
  return msgs;
}
function renderSources(node, m) {
  let el = node.querySelector(".recalled");
  if (!m.sources || !m.sources.length) { if (el) el.remove(); return; }
  if (!el) { el = document.createElement("div"); el.className = "recalled"; node.querySelector(".body").prepend(el); }
  el.textContent = "recalled: " + m.sources.join("  ");
}

// ---------- knowledge ----------
const kfmtB = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1e3)) + " KB");
async function refreshKB() {
  const { sources } = await api().kb_list(), el = $("kb-list");
  const on = sources.filter((s) => s.enabled);
  $("kb-total").textContent = sources.length
    ? on.length + " of " + sources.length + " sources active · " + on.reduce((a, s) => a + s.files, 0) + " files · " + on.reduce((a, s) => a + s.chunks, 0) + " chunks · " + kfmtB(on.reduce((a, s) => a + s.chars, 0))
    : "nothing added yet";
  el.innerHTML = sources.length ? "" : '<div class="empty">Add a project folder, some files, or paste text. Orlune reads them and looks up the relevant parts whenever you ask something.</div>';
  sources.forEach((s) => {
    const d = document.createElement("div"); d.className = "card src" + (s.enabled ? "" : " off");
    d.innerHTML = '<div class="row1"><span class="nm">' + esc(s.name) + '</span><span class="badge">' + s.kind + "</span></div>" +
      '<div class="dim small path">' + esc(s.path || "pasted into Orlune") + "</div>" +
      '<div class="stats"><span><b>' + s.files + "</b> files</span><span><b>" + s.chunks + "</b> chunks</span><span><b>" + kfmtB(s.chars) + "</b></span>" + (s.skipped ? "<span><b>" + s.skipped + "</b> skipped</span>" : "") + "</div>" +
      '<div class="acts"><button class="opt tg">' + (s.enabled ? "active" : "paused") + "</button>" + (s.kind !== "text" ? '<button class="opt rs">re-read</button>' : "") + '<button class="opt rm">remove</button></div>';
    d.querySelector(".tg").classList.toggle("on", s.enabled);
    d.querySelector(".tg").onclick = async () => { await api().kb_toggle(s.id, !s.enabled); refreshKB(); };
    const rs = d.querySelector(".rs");
    if (rs) rs.onclick = async () => { rs.textContent = "reading..."; const r = await api().kb_resync(s.id); toast(r.ok ? "re-read " + r.files + " files" : r.error); refreshKB(); };
    d.querySelector(".rm").onclick = async () => { if (!confirm("Remove " + s.name + " from Orlune's knowledge? Your files are not touched.")) return; await api().kb_remove(s.id); refreshKB(); };
    el.appendChild(d);
  });
}
async function kbAdd(fn, label) {
  Mascot.set("work"); toast("reading " + label + "...");
  let r; try { r = await fn(); } catch (e) { r = { ok: false, error: String(e) }; }
  Mascot.set("idle");
  if (r.ok) { Mascot.happy(); toast("added " + r.files + " files, " + r.chunks + " chunks"); } else if (r.error) { Mascot.emote("confused", 16); toast(r.error); }
  refreshKB();
}
$("kb-add-folder").onclick = () => kbAdd(() => api().kb_add_folder(), "folder");
$("kb-add-files").onclick = () => kbAdd(() => api().kb_add_files(), "files");
$("kb-paste-toggle").onclick = () => { $("kb-paste").hidden = !$("kb-paste").hidden; if (!$("kb-paste").hidden) $("kb-paste-name").focus(); };
$("kb-paste-save").onclick = async () => {
  const text = $("kb-paste-text").value;
  if (!text.trim()) return toast("nothing to add");
  await kbAdd(() => api().kb_add_text($("kb-paste-name").value, text), "text");
  $("kb-paste-text").value = ""; $("kb-paste-name").value = ""; $("kb-paste").hidden = true;
};

// ---------- examples + rules ----------
function renderExamples() {
  const tr = T(), el = $("ex-list");
  el.innerHTML = tr.examples.length ? "" : '<div class="empty">Show Orlune a question and the exact kind of answer you want. It copies the style, length and format in every chat.</div>';
  tr.examples.forEach((e, i) => {
    const d = document.createElement("div"); d.className = "card ex" + (e.on ? "" : " off");
    d.innerHTML = '<label>when asked<textarea rows="2" class="q"></textarea></label><label>answer like this<textarea rows="4" class="a"></textarea></label>' +
      '<div class="acts"><button class="opt tg">' + (e.on ? "active" : "paused") + '</button><button class="opt rm">remove</button></div>';
    d.querySelector(".q").value = e.q; d.querySelector(".a").value = e.a;
    d.querySelector(".q").oninput = (ev) => { e.q = ev.target.value; save(); };
    d.querySelector(".a").oninput = (ev) => { e.a = ev.target.value; save(); };
    d.querySelector(".tg").classList.toggle("on", e.on);
    d.querySelector(".tg").onclick = () => { e.on = !e.on; save(); renderExamples(); };
    d.querySelector(".rm").onclick = () => { tr.examples.splice(i, 1); save(); renderExamples(); };
    el.appendChild(d);
  });
  trainCounts();
}
function renderRules() {
  const tr = T(), el = $("rule-list");
  el.innerHTML = tr.rules.length ? "" : '<div class="empty">Short instructions Orlune follows in every reply. One per line, like "Use Python 3.12" or "Never use semicolons in Lua".</div>';
  tr.rules.forEach((r, i) => {
    const d = document.createElement("div"); d.className = "rule" + (r.on ? "" : " off");
    d.innerHTML = '<button class="opt tg">' + (r.on ? "on" : "off") + '</button><input spellcheck="false"><button class="x rm">✕</button>';
    d.querySelector("input").value = r.t;
    d.querySelector("input").oninput = (ev) => { r.t = ev.target.value; save(); };
    d.querySelector(".tg").classList.toggle("on", r.on);
    d.querySelector(".tg").onclick = () => { r.on = !r.on; save(); renderRules(); };
    d.querySelector(".rm").onclick = () => { tr.rules.splice(i, 1); save(); renderRules(); };
    el.appendChild(d);
  });
  trainCounts();
}
function trainCounts() {
  const tr = T();
  $("tc-ex").textContent = tr.examples.filter((e) => e.on).length || "";
  $("tc-rule").textContent = tr.rules.filter((r) => r.on).length || "";
}
$("ex-add").onclick = () => { T().examples.push({ q: "", a: "", on: true }); save(); renderExamples(); const q = $("ex-list").lastChild.querySelector(".q"); q.focus(); };
$("rule-add").onclick = () => { T().rules.push({ t: "", on: true }); save(); renderRules(); $("rule-list").lastChild.querySelector("input").focus(); };

// ---------- test ----------
async function runTest() {
  const q = $("test-q").value.trim(), el = $("test-list");
  if (!q) return;
  el.innerHTML = '<div class="empty">searching<span class="dots"></span></div>';
  const r = await api().kb_search(q, T().k);
  if (!r.results.length) { el.innerHTML = '<div class="empty">Nothing matched. Orlune would answer this from its own knowledge only.</div>'; Mascot.emote("confused", 16); return; }
  el.innerHTML = '<div class="dim small">Orlune would read these ' + r.results.length + " chunks before answering:</div>";
  r.results.forEach((h, i) => {
    const d = document.createElement("div"); d.className = "card hit";
    d.innerHTML = '<div class="row1"><span class="nm">' + (i + 1) + ". " + esc(h.file) + '<span class="dim">:' + h.line + '</span></span><span class="badge">score ' + h.score + "</span></div>" +
      '<div class="ubar"><i style="width:' + Math.round(h.rel * 100) + '%;background:#8f5cf7"></i></div>' +
      '<div class="dim small">from ' + esc(h.source) + " · matched " + h.matched + " of " + h.terms + " search terms</div><pre></pre>";
    d.querySelector("pre").textContent = h.text.split(NL).slice(0, 14).join(NL);
    el.appendChild(d);
  });
}
$("test-go").onclick = runTest;
$("test-q").addEventListener("keydown", (e) => e.key === "Enter" && runTest());

// ---------- options + open ----------
function syncTrain() {
  const tr = T();
  $("kb-on").checked = tr.on; $("kb-k").value = tr.k; $("kb-k-val").textContent = tr.k;
}
$("kb-on").onchange = (e) => { T().on = e.target.checked; save(); };
$("kb-k").oninput = (e) => { T().k = +e.target.value; $("kb-k-val").textContent = e.target.value; save(); };
function openTrain() { syncTrain(); refreshKB(); renderExamples(); renderRules(); }
document.addEventListener("keydown", (e) => { if (e.ctrlKey && !e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); openPanel("train"); } });
