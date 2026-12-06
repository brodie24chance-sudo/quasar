"use strict";
// More extras: edit your last message, read aloud, focus mode, jump-to-bottom, saved prompts, drafts that survive switching chats.

// ---------- edit the last message / read aloud (buttons next to copy, summarize, redo) ----------
const baseUpdateAiX2 = updateAi;
updateAi = function (node, m) {
  baseUpdateAiX2(node, m);
  const acts = node.querySelector(":scope .body > .msg-acts"); if (!acts) return;
  const c = cur(), last = c && c.messages.at(-1) === m, prev = c && c.messages.at(-2);
  const canEdit = last && !generating && !m.kind && prev && prev.role === "user" && !prev.kind && !(prev.images && prev.images.length);
  let e = acts.querySelector('[data-a="edit"]');
  if (canEdit && !e) { e = document.createElement("button"); e.dataset.a = "edit"; e.textContent = "edit"; e.title = "Change your message and ask again"; acts.appendChild(e); }
  if (e) e.hidden = !canEdit;
  let sp = acts.querySelector('[data-a="speak"]');
  if (window.speechSynthesis && !sp && (m.content || "").trim()) { sp = document.createElement("button"); sp.dataset.a = "speak"; sp.textContent = "read aloud"; sp.title = "Read this reply out loud (works offline)"; acts.appendChild(sp); }
};
function editLast() {
  const c = cur(); if (!c || generating || c.messages.length < 2) return;
  const user = c.messages.at(-2); if (!user || user.role !== "user" || c.messages.at(-1).role !== "assistant") return;
  c.messages.splice(-2, 2); renderAll(); save();
  const i = $("input"); i.value = user.content; autosize(); i.focus(); i.setSelectionRange(i.value.length, i.value.length); toast("Edit your message, then send");
}
function speakText(md) {
  const synth = window.speechSynthesis; if (!synth) return;
  if (synth.speaking) { synth.cancel(); return; }
  const plain = String(md || "").replace(/```[\s\S]*?```/g, " (code) ").replace(/\$\$[\s\S]*?\$\$|\$[^$\n]+\$/g, " formula ").replace(/<\/?[a-z][^>]*>/gi, " ").replace(/[*_#>`|~]/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\s+/g, " ").trim();
  if (!plain) return;
  const u = new SpeechSynthesisUtterance(plain.slice(0, 6000)); u.rate = 1.02; u.onstart = () => Mascot.set("type"); u.onend = u.onerror = () => Mascot.set("idle");
  synth.speak(u);
}
$("messages").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-a]"); if (!b) return;
  if (b.dataset.a === "edit") editLast();
  else if (b.dataset.a === "speak") { const n = b.closest(".line.ai"); if (n && n._m) speakText(n._m.content); }
});
window.addEventListener("beforeunload", () => window.speechSynthesis && window.speechSynthesis.cancel());

// ---------- focus mode (Ctrl+.) ----------
function toggleFocus() { document.body.classList.toggle("focusmode"); toast(document.body.classList.contains("focusmode") ? "Focus mode on (Ctrl+. to leave)" : "Focus mode off"); }
document.addEventListener("keydown", (e) => { if (e.ctrlKey && !e.altKey && e.key === ".") { e.preventDefault(); toggleFocus(); } });

// ---------- jump to the latest message ----------
(function () {
  const b = document.createElement("button"); b.id = "tobottom"; b.title = "Jump to the latest message"; b.hidden = true; b.innerHTML = "↓"; document.body.appendChild(b);
  const sc = $("screen");
  const place = () => {
    const c = $("composer").getBoundingClientRect(), m = $("main").getBoundingClientRect();
    b.style.bottom = Math.max(70, window.innerHeight - c.top + 14) + "px"; b.style.left = Math.round(m.left + m.width / 2 - 18) + "px";
  };
  const check = () => { const far = sc.scrollHeight - sc.scrollTop - sc.clientHeight > 320; if (far) place(); b.hidden = !far; };
  sc.addEventListener("scroll", check, { passive: true });
  new MutationObserver(check).observe($("messages"), { childList: true, subtree: true });
  b.onclick = () => sc.scrollTo({ top: sc.scrollHeight, behavior: "smooth" });
})();

// ---------- drafts: what you were typing stays with each chat ----------
(function () {
  const inp = $("input"); let t = 0;
  inp.addEventListener("input", () => { const c = cur(); if (!c) return; c.draft = inp.value; clearTimeout(t); t = setTimeout(save, 800); });
  const baseRenderAllX = renderAll;
  let lastId = null;
  renderAll = function () {
    baseRenderAllX(); const c = cur();
    if (c && !generating && (c.id !== lastId || document.activeElement !== inp)) { inp.value = c.draft || ""; autosize(); }   // a different chat: swap the draft
    lastId = c ? c.id : null;
  };
  const baseSetGenX = setGenerating;
  setGenerating = function (g) { if (g) { const c = cur(); if (c) c.draft = ""; } baseSetGenX(g); };
})();

// ---------- my prompts: your own /shortcuts (Settings) ----------
(function () {
  const sec = document.createElement("div"); sec.className = "sec"; sec.id = "prm-sec";
  sec.innerHTML = `<div class="sec-h">My prompts</div>
    <p class="sub small" style="margin:0 0 8px">Save text you use a lot. Type <b>/name</b> in the message box to insert it.</p>
    <div id="prm-list"></div>
    <input id="prm-name" class="upd-src" placeholder="name, one word (e.g. email)" maxlength="20" spellcheck="false">
    <textarea id="prm-text" class="upd-src" rows="3" placeholder="The text to insert" style="resize:vertical"></textarea>
    <button class="btn" id="prm-add" style="margin-top:8px">Save prompt</button>`;
  $("p-settings").insertBefore(sec, $("delete-all"));
  const paint = () => {
    const L = state.settings.prompts || [];
    $("prm-list").innerHTML = L.length ? L.map((p, i) => `<div class="kv"><span><b>/${esc(p.name)}</b> <span class="dim small">${esc(p.text.slice(0, 46))}${p.text.length > 46 ? "…" : ""}</span></span><button class="btn stop prm-del" data-i="${i}">Delete</button></div>`).join("") : '<p class="dim small">None yet.</p>';
    $("prm-list").querySelectorAll(".prm-del").forEach((d) => (d.onclick = () => { state.settings.prompts.splice(+d.dataset.i, 1); save(); paint(); }));
  };
  $("prm-add").onclick = () => {
    const name = $("prm-name").value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, ""), text = $("prm-text").value;
    if (!name || !text.trim()) return toast("Give it a name and some text");
    if (slashList().some((s) => s[0] === "/" + name && s[1] !== "My prompt")) return toast("/" + name + " is already a built-in shortcut");
    const L = (state.settings.prompts = (state.settings.prompts || []).filter((p) => p.name !== name)); L.push({ name, text });
    save(); paint(); $("prm-name").value = ""; $("prm-text").value = ""; toast("Saved. Type /" + name + " to use it"); Mascot.happy();
  };
  const baseApplyX2 = applySettings; applySettings = function () { baseApplyX2(); paint(); };
  window.saveBoxAsPrompt = () => { openPanel("settings"); $("prm-text").value = $("input").value; $("prm-name").focus(); };
})();

// ---------- add the new actions to the command palette ----------
const basePaletteActionsX2 = paletteActions;
paletteActions = function () {
  const A = basePaletteActionsX2(), act = (label, hint, fn) => A.push({ label, hint, run: fn, kind: "action" });
  act("Focus mode: hide everything but the chat", "Ctrl+.", toggleFocus);
  act("Save the message box as my prompt", "", () => saveBoxAsPrompt());
  const c = cur(); if (c && c.messages.length >= 2 && !generating) act("Edit my last message", "", editLast);
  if (window.speechSynthesis) act("Stop reading aloud", "", () => window.speechSynthesis.cancel());
  return A;
};

// ---------- keep my model: Orlune never swaps the chat model by itself ----------
(function () {
  const l = document.createElement("label"); l.className = "row wide";
  l.innerHTML = `<input id="set-lock" type="checkbox"><span>Never switch models by itself<small>Orlune always uses the model you picked. If it can't load, you get a message instead of a silent swap to another model. Orlune never chooses a model from how hard your question is.</small></span>`;
  $("p-settings").insertBefore(l, $("delete-all"));
  $("set-lock").onchange = (e) => { state.settings.lock = e.target.checked; api().set_model_lock && api().set_model_lock(e.target.checked); save(); };
  const baseApplyLock = applySettings;
  applySettings = function () { baseApplyLock(); const on = state.settings.lock !== false; $("set-lock").checked = on; api().set_model_lock && api().set_model_lock(on); };
})();

// ---------- point Orlune at a file or folder (File Helper agent) ----------
async function pointAt(kind) {
  if (generating) return toast("Wait for the reply to finish first");
  const agent = agentById("files"); if (!agent) return toast("The File Helper agent is missing");
  if (kind === "file") {
    const r = await api().ws_pick_file(); if (!r || !r.ok) return;
    startAgentChat(agent, r.dir, r.name);
    $("input").value = "Look at this file and tell me what it is and what's in it."; autosize();
  } else {
    const p = await wsPick(); if (!p) return;
    startAgentChat(agent, p, "");
    $("input").value = "Give me an overview of this folder: what's in it and anything worth knowing."; autosize();
  }
  $("input").focus(); Mascot.emote("curious", 10);
}
(function () {
  const b = document.createElement("button"); b.id = "files-btn"; b.className = "pill icon"; b.title = "Work with a file or folder (Ctrl+O)";
  b.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
  $("attach-btn").after(b);
  const menu = document.createElement("div"); menu.id = "point-menu"; menu.hidden = true;
  menu.innerHTML = `<div class="pm-h">Work with…</div><button data-k="file">A file…<span>PDF, Word, Excel, text, code, logs, any size</span></button><button data-k="folder">A folder…<span>explore, search and summarize, any size</span></button><div class="pm-f">Orlune reads it. It asks before it changes anything.</div>`;
  document.body.appendChild(menu);
  const show = () => { const r = b.getBoundingClientRect(); menu.style.left = Math.max(8, r.left) + "px"; menu.style.bottom = (window.innerHeight - r.top + 8) + "px"; menu.hidden = !menu.hidden; };
  b.onclick = (e) => { e.stopPropagation(); show(); };
  menu.querySelectorAll("button").forEach((x) => (x.onclick = () => { menu.hidden = true; pointAt(x.dataset.k); }));
  document.addEventListener("click", (e) => { if (!menu.hidden && !menu.contains(e.target)) menu.hidden = true; });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") menu.hidden = true; if (e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "o") { e.preventDefault(); show(); } });
})();
const basePaletteActionsX3 = paletteActions;
paletteActions = function () {
  const A = basePaletteActionsX3(), act = (label, hint, fn) => A.push({ label, hint, run: fn, kind: "action" });
  act("Work with a file…", "Ctrl+O", () => pointAt("file"));
  act("Work with a folder…", "Ctrl+O", () => pointAt("folder"));
  return A;
};
