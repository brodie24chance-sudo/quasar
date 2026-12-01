"use strict";
// Extras: command palette (Ctrl+P), pinned chats, rename by double-click, regenerate, export chat, slash shortcuts.

// ---------- pinned chats (pinned ones stay on top) + pin button ----------
const baseRenderHistoryX = renderHistory;
renderHistory = function () {
  state.chats.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));   // stable: order inside each group is kept
  baseRenderHistoryX();
  const items = $("chat-list").children;
  state.chats.forEach((c, i) => {
    const d = items[i]; if (!d) return;
    d.classList.toggle("pinned", !!c.pinned);
    const b = document.createElement("button"); b.className = "pin"; b.title = c.pinned ? "Unpin" : "Pin to the top"; b.textContent = c.pinned ? "★" : "☆";
    b.onclick = (e) => { e.stopPropagation(); togglePin(c); };
    d.insertBefore(b, d.querySelector(".del"));
  });
};
function togglePin(c) { c = c || cur(); if (!c) return; c.pinned = !c.pinned; renderHistory(); save(); toast(c.pinned ? "Pinned" : "Unpinned"); }

// ---------- rename: double-click the chat title ----------
$("title").title = "Double-click to rename"; $("title").style.cursor = "text";
$("title").addEventListener("dblclick", () => renameChat());
function renameChat() {
  const c = cur(); if (!c || generating) return;
  const t = $("title"), old = c.title, inp = document.createElement("input");
  inp.className = "title-edit"; inp.value = old; inp.maxLength = 80; t.textContent = ""; t.appendChild(inp); inp.focus(); inp.select();
  let done = false;
  const finish = (ok) => { if (done) return; done = true; const v = inp.value.trim(); if (ok && v) { c.title = v; save(); } renderHistory(); };
  inp.onkeydown = (e) => { if (e.key === "Enter") finish(true); else if (e.key === "Escape") finish(false); e.stopPropagation(); };
  inp.onblur = () => finish(true);
}

// ---------- export / copy the whole chat ----------
function chatMarkdown(c) {
  const lines = ["# " + c.title, "", "_Exported from Orlune on " + new Date().toLocaleString() + "_", ""];
  c.messages.filter((m) => !m.kind || m.kind === "imagine").forEach((m) => {
    lines.push(m.role === "user" ? "## You" : "## Orlune" + (m.agentName ? " (" + m.agentName + ")" : ""), "", (m.content || "").trim(), "");
  });
  return lines.join("\n");
}
async function exportChat() {
  const c = cur(); if (!c || !c.messages.length) return toast("Nothing to export yet");
  const md = chatMarkdown(c), b64 = btoa(unescape(encodeURIComponent(md)));
  const name = c.title.replace(/[^\w\- ]+/g, "").trim().slice(0, 40).replace(/\s+/g, "-") || "chat";
  try { const r = await api().save_blob(name + ".md", b64); if (r && r.ok) { toast("Chat saved"); Mascot.happy(); } } catch (e) { toast("Could not save the chat"); }
}
function copyChat() {
  const c = cur(); if (!c || !c.messages.length) return toast("Nothing to copy yet");
  navigator.clipboard?.writeText(chatMarkdown(c)).then(() => toast("Chat copied")).catch(() => toast("Could not copy"));
}

// ---------- regenerate the last reply ----------
const baseUpdateAiX = updateAi;
updateAi = function (node, m) {
  baseUpdateAiX(node, m);
  const acts = node.querySelector(":scope .body > .msg-acts"); if (!acts) return;
  let b = acts.querySelector('[data-a="redo"]');
  const c = cur(), last = c && c.messages.at(-1) === m, prev = c && c.messages.at(-2);
  const ok = last && !generating && !m.kind && prev && prev.role === "user" && !(prev.images && prev.images.length) && !prev.kind;
  if (ok && !b) { b = document.createElement("button"); b.dataset.a = "redo"; b.textContent = "redo"; b.title = "Answer again"; acts.appendChild(b); }
  if (b) b.hidden = !ok;
};
function regenerate() {
  const c = cur(); if (!c || generating || c.messages.length < 2) return;
  const user = c.messages.at(-2); if (!user || user.role !== "user" || c.messages.at(-1).role !== "assistant") return;
  c.messages.splice(-2, 2); renderAll();
  $("input").value = user.content; send();
}
$("messages").addEventListener("click", (e) => { const b = e.target.closest('button[data-a="redo"]'); if (b) regenerate(); });

// ---------- slash shortcuts in the message box ----------
// the user's own saved prompts (Settings > My prompts) join the built-in ones
const slashList = () => SLASH.concat((state.settings.prompts || []).map((p) => ["/" + p.name, "My prompt", p.text]));
const SLASH = [
  ["/explain", "Explain this in simple words", "Explain this in simple words, with an example:\n\n"],
  ["/summarize", "Summarize some text", "Summarize this in 5 short bullet points:\n\n"],
  ["/fix", "Fix the bugs in code", "Find and fix the bugs in this code, then explain what was wrong:\n\n"],
  ["/translate", "Translate to English", "Translate this to English (say which language it was):\n\n"],
  ["/proofread", "Fix spelling and grammar", "Fix the spelling and grammar in this, keep my meaning and tone:\n\n"],
  ["/steps", "Step-by-step instructions", "Give me clear step-by-step instructions for: "],
  ["/pros", "Pros and cons", "List the pros and cons of: "],
  ["/graph", "Graph something", "Graph this and explain what the graph shows: "],
  ["/quiz", "Quiz me", "Quiz me on this, one question at a time, and tell me if I'm right:\n\n"],
  ["/eli5", "Explain like I'm five", "Explain like I'm five: "],
];
(function () {
  const box = document.createElement("div"); box.id = "slash"; box.hidden = true; $("composer").appendChild(box);
  const inp = $("input"); let items = [], sel = 0;
  const close = () => { box.hidden = true; items = []; };
  const pick = (i) => { const s = items[i]; if (!s) return; inp.value = s[2]; close(); inp.focus(); autosize(); inp.setSelectionRange(inp.value.length, inp.value.length); Mascot.emote("curious", 6); };
  const paint = () => {
    box.innerHTML = items.map((s, i) => `<div class="sl${i === sel ? " on" : ""}" data-i="${i}"><b>${esc(s[0])}</b><span>${esc(s[1])}</span></div>`).join("");
    box.querySelectorAll(".sl").forEach((d) => (d.onmousedown = (e) => { e.preventDefault(); pick(+d.dataset.i); }));
  };
  inp.addEventListener("input", () => {
    const v = inp.value;
    if (!/^\/\w*$/.test(v)) return close();
    items = slashList().filter((s) => s[0].startsWith(v.toLowerCase())); sel = 0;
    if (!items.length) return close();
    box.hidden = false; paint();
  });
  inp.addEventListener("keydown", (e) => {
    if (box.hidden) return;
    if (e.key === "ArrowDown") { e.preventDefault(); sel = (sel + 1) % items.length; paint(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); sel = (sel + items.length - 1) % items.length; paint(); }
    else if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); e.stopImmediatePropagation(); pick(sel); }
    else if (e.key === "Escape") { e.stopPropagation(); close(); }
  }, true);
  inp.addEventListener("blur", () => setTimeout(close, 120));
})();

// ---------- command palette (Ctrl+P) ----------
const PAL = { open: false, sel: 0, rows: [] };
function paletteActions() {
  const c = cur(), A = [];
  const act = (label, hint, fn) => A.push({ label, hint, run: fn, kind: "action" });
  act("New chat", "Ctrl+N", () => { newChat(); closePanels(); $("input").focus(); });
  act("Open Models", "Ctrl+M", () => openPanel("models"));
  act("Open Train", "Ctrl+K", () => openPanel("train"));
  act("Open Agents", "Ctrl+J", () => openPanel("agents"));
  act("Open Settings", "Ctrl+,", () => openPanel("settings"));
  act("Open Context usage", "Ctrl+U", () => openPanel("usage"));
  act("Check for updates", "", () => checkOnline(true));
  act("Turn thinking on or off", "Ctrl+T", () => toggleThink());
  act("Turn Math Solver on or off", "", () => $("math-toggle").click());
  act("Turn picture mode on or off", "Ctrl+I", () => setImageMode(!IMG.mode));
  act("Show or hide the sidebar", "Ctrl+B", () => toggleSidebar());
  if (c) {
    act(c.pinned ? "Unpin this chat" : "Pin this chat", "", () => togglePin(c));
    act("Rename this chat", "double-click the title", () => renameChat());
    act("Export this chat as Markdown", "", () => exportChat());
    act("Copy this chat", "", () => copyChat());
    act("Delete this chat", "", () => { if (generating || !confirm("Delete this chat?")) return; state.chats = state.chats.filter((x) => x.id !== c.id); state.current = state.chats[0]?.id || null; state.current ? (renderAll(), save()) : newChat(); });
  }
  return A;
}
function paletteRows(q) {
  q = q.trim().toLowerCase(); const out = [];
  const acts = paletteActions().filter((a) => !q || a.label.toLowerCase().includes(q));
  const chats = [];
  state.chats.forEach((c) => {
    if (!q) { chats.push({ label: c.title, hint: c.pinned ? "★ pinned" : "chat", kind: "chat", run: () => { if (generating) return; state.current = c.id; renderAll(); closePanels(); } }); return; }
    const inTitle = c.title.toLowerCase().includes(q);
    const hit = c.messages.find((m) => (m.content || "").toLowerCase().includes(q));
    if (inTitle || hit) {
      let snip = "";
      if (hit && !inTitle) { const t = hit.content, i = t.toLowerCase().indexOf(q); snip = "…" + t.slice(Math.max(0, i - 25), i + 55).replace(/\s+/g, " ") + "…"; }
      chats.push({ label: c.title, hint: snip || "chat", kind: "chat", run: () => { if (generating) return; state.current = c.id; renderAll(); closePanels(); } });
    }
  });
  return out.concat(q ? chats.slice(0, 8).concat(acts) : acts.concat(chats.slice(0, 8)));
}
function paletteOpen() {
  if (PAL.open) return paletteClose();
  const m = document.createElement("div"); m.id = "pal";
  m.innerHTML = `<div class="pal-card"><input id="pal-q" placeholder="Search chats or type a command…" spellcheck="false" autocomplete="off"><div id="pal-list"></div><div class="pal-foot">↑ ↓ to move · Enter to choose · Esc to close</div></div>`;
  document.body.appendChild(m); PAL.open = true; PAL.sel = 0;
  const q = $("pal-q"); q.focus();
  const paint = () => {
    PAL.rows = paletteRows(q.value); PAL.sel = Math.min(PAL.sel, Math.max(0, PAL.rows.length - 1));
    $("pal-list").innerHTML = PAL.rows.length ? PAL.rows.map((r, i) => `<div class="pr${i === PAL.sel ? " on" : ""}" data-i="${i}"><span class="pk ${r.kind}">${r.kind === "chat" ? "chat" : "do"}</span><span class="pl">${esc(r.label)}</span><span class="ph">${esc(r.hint || "")}</span></div>`).join("") : '<div class="pe">Nothing found</div>';
    $("pal-list").querySelectorAll(".pr").forEach((d) => { d.onmousedown = (e) => { e.preventDefault(); choose(+d.dataset.i); }; });
    const on = $("pal-list").querySelector(".pr.on"); on && on.scrollIntoView({ block: "nearest" });
  };
  const choose = (i) => { const r = PAL.rows[i]; if (!r) return; paletteClose(); setTimeout(() => r.run(), 30); };
  q.oninput = () => { PAL.sel = 0; paint(); };
  q.onkeydown = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); PAL.sel = (PAL.sel + 1) % Math.max(1, PAL.rows.length); paint(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); PAL.sel = (PAL.sel + PAL.rows.length - 1) % Math.max(1, PAL.rows.length); paint(); }
    else if (e.key === "Enter") { e.preventDefault(); choose(PAL.sel); }
    else if (e.key === "Escape") { e.preventDefault(); paletteClose(); }
  };
  m.onmousedown = (e) => { if (e.target === m) paletteClose(); };
  paint();
}
function paletteClose() { const m = $("pal"); if (m) m.remove(); PAL.open = false; $("input").focus(); }
document.addEventListener("keydown", (e) => { if (e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "p") { e.preventDefault(); paletteOpen(); } });
