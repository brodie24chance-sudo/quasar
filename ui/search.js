"use strict";
// Search inside every chat (Ctrl+Shift+F), pinned answers, and a Saved page that collects them.

function goToMessage(chatId, idx) {
  if (generating) return toast("Wait for the reply to finish first");
  closePanels(); const gs = $("gs"); if (gs) gs.remove();
  state.current = chatId; renderAll();
  setTimeout(() => {
    const el = $("messages").children[idx]; if (!el) return;
    el.scrollIntoView({ block: "center" }); el.classList.add("gs-flash"); setTimeout(() => el.classList.remove("gs-flash"), 1800);
  }, 120);
}
const gsPlain = (t) => String(t || "").replace(/```[\s\S]*?```/g, (m) => m.replace(/```\w*\n?/g, "")).replace(/[#*_>`|~]+/g, "").replace(/\s+/g, " ").trim();
function gsHighlight(text, words) {
  let s = esc(text); words.forEach((w) => { if (w.length > 1) s = s.replace(new RegExp("(" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "ig"), "<mark>$1</mark>"); }); return s;
}
function gsRun(q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean), out = [];
  if (!words.length) return out;
  state.chats.forEach((c) => {
    const title = (c.title || "").toLowerCase(), tHit = words.every((w) => title.includes(w));
    if (tHit) out.push({ kind: "chat", c, idx: 0, score: 100, snip: (c.messages[0] && gsPlain(c.messages[0].content).slice(0, 90)) || "" });
    c.messages.forEach((m, i) => {
      const text = gsPlain(m.content); if (!text) return; const low = text.toLowerCase();
      if (!words.every((w) => low.includes(w))) return;
      const at = low.indexOf(words[0]), a = Math.max(0, at - 50), snip = (a ? "…" : "") + text.slice(a, a + 150) + (text.length > a + 150 ? "…" : "");
      out.push({ kind: "msg", c, idx: i, m, score: (m.pinned ? 20 : 0) + (m.role === "user" ? 5 : 0) + (title.includes(words[0]) ? 5 : 0) + 10 / (1 + at / 100), snip });
    });
  });
  return out.sort((a, b) => b.score - a.score).slice(0, 60);
}
const GS = { sel: 0, rows: [] };
function gsOpen(prefill) {
  if ($("gs")) { $("gs").remove(); return; }
  const o = document.createElement("div"); o.id = "gs";
  o.innerHTML = `<div class="gs-card" role="dialog" aria-label="Search chats"><div class="gs-in"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input id="gs-q" placeholder="Search every chat" spellcheck="false" autocomplete="off"><kbd>Esc</kbd></div><div id="gs-list"></div><div class="gs-foot">↑ ↓ to move · Enter to open · pinned answers rank higher</div></div>`;
  document.body.appendChild(o); const q = $("gs-q"); q.value = prefill || ""; q.focus();
  const paint = () => {
    GS.rows = gsRun(q.value.trim()); GS.sel = 0; const words = q.value.toLowerCase().split(/\s+/).filter(Boolean);
    $("gs-list").innerHTML = !q.value.trim() ? `<div class="gs-empty">Type to search the words in all your chats.</div>` : GS.rows.length ? GS.rows.map((r, i) => `<button class="gs-r${i === 0 ? " on" : ""}" data-i="${i}"><span class="gs-t">${r.kind === "chat" ? "Chat" : r.m.role === "user" ? "You" : "Orlune"} · <b>${esc(r.c.title || "Chat")}</b>${r.m && r.m.pinned ? " · pinned" : ""}</span><span class="gs-s">${gsHighlight(r.snip, words)}</span></button>`).join("") : `<div class="gs-empty">Nothing matches "${esc(q.value)}".</div>`;
    $("gs-list").querySelectorAll(".gs-r").forEach((b) => { b.onclick = () => gsGo(+b.dataset.i); b.onmouseenter = () => gsSel(+b.dataset.i); });
  };
  q.oninput = paint; if (prefill) paint();
  o.addEventListener("pointerdown", (e) => { if (e.target === o) o.remove(); });
  q.onkeydown = (e) => {
    if (e.key === "Escape") { e.preventDefault(); o.remove(); $("input").focus(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); gsSel(Math.min(GS.rows.length - 1, GS.sel + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); gsSel(Math.max(0, GS.sel - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); gsGo(GS.sel); }
  };
}
function gsSel(i) { GS.sel = i; document.querySelectorAll("#gs-list .gs-r").forEach((b) => b.classList.toggle("on", +b.dataset.i === i)); document.querySelector("#gs-list .gs-r.on")?.scrollIntoView({ block: "nearest" }); }
function gsGo(i) { const r = GS.rows[i]; if (r) goToMessage(r.c.id, r.idx); }
document.addEventListener("keydown", (e) => { if (e.ctrlKey && e.shiftKey && !e.altKey && e.key.toLowerCase() === "f") { e.preventDefault(); gsOpen(); } }, true);

// ---------- pins ----------
const baseUpdateAiSR = updateAi;
updateAi = function (node, m) {
  baseUpdateAiSR(node, m);
  const acts = node.querySelector(":scope .body > .msg-acts"); if (!acts) return;
  let b = acts.querySelector('[data-a="pin"]');
  if (!b) { b = document.createElement("button"); b.dataset.a = "pin"; acts.appendChild(b); }
  b._m = m; b.textContent = m.pinned ? "pinned" : "pin"; b.classList.toggle("on", !!m.pinned); b.title = m.pinned ? "Remove from Saved" : "Keep this answer on the Saved page";
};
$("messages").addEventListener("click", (e) => {
  const b = e.target.closest('[data-a="pin"]'); if (!b || !b._m) return; e.stopPropagation();
  b._m.pinned = !b._m.pinned; if (b._m.pinned) b._m.pinnedAt = Date.now(); save(); b.textContent = b._m.pinned ? "pinned" : "pin"; b.classList.toggle("on", !!b._m.pinned); toast(b._m.pinned ? "Saved. Find it on the Saved page." : "Removed from Saved");
}, true);

// ---------- the Saved page ----------
(function () {
  fxPanel("saved", "Saved", `<p class="sub fx-lead">Answers you pinned, from every chat. Click one to jump to it.</p><div id="sv-list"></div>`);
  const nav = document.querySelector("#sidebar nav"), home = $("sb-home");
  if (nav && home) { Object.assign(SBI, { saved: '<path d="M7 3.5h10a1 1 0 0 1 1 1V21l-6-4-6 4V4.5a1 1 0 0 1 1-1z"/>' }); const b = document.createElement("button"); b.className = "nav sb-row"; b.id = "sb-saved"; b.title = "Answers you pinned"; b.innerHTML = sbSvg("saved") + '<span class="sb-l">Saved</span>'; b.onclick = () => openPanel("saved"); home.after(b); }
})();
function svPaint() {
  const rows = []; state.chats.forEach((c) => c.messages.forEach((m, i) => { if (m.pinned) rows.push({ c, m, i }); }));
  rows.sort((a, b) => (b.m.pinnedAt || 0) - (a.m.pinnedAt || 0));
  $("sv-list").innerHTML = rows.length ? rows.map((r, k) => `<div class="sv-i" style="--d:${k * 35}ms"><button class="sv-go" data-c="${esc(r.c.id)}" data-i="${r.i}"><span class="sv-t">${esc(r.c.title || "Chat")}${r.c.agent && r.c.agent.id === "code" ? " · Code" : ""}</span><span class="sv-s">${esc(gsPlain(r.m.content).slice(0, 220))}</span></button><button class="sv-x" data-c="${esc(r.c.id)}" data-i="${r.i}" title="Unpin" aria-label="Unpin">${fxSvg("close", 13)}</button></div>`).join("") : `<div class="gs-empty">Nothing saved yet. Press <b>pin</b> under any answer to keep it here.</div>`;
  $("sv-list").querySelectorAll(".sv-go").forEach((b) => (b.onclick = () => goToMessage(b.dataset.c, +b.dataset.i)));
  $("sv-list").querySelectorAll(".sv-x").forEach((b) => (b.onclick = () => { const c = state.chats.find((x) => x.id === b.dataset.c); if (c && c.messages[+b.dataset.i]) { c.messages[+b.dataset.i].pinned = false; save(); svPaint(); renderAll(); } }));
}
const baseOpenPanelSR = openPanel;
openPanel = function (name) { baseOpenPanelSR(name); if (name === "saved") svPaint(); };
const basePaletteActionsSR = paletteActions;
paletteActions = function () { const A = basePaletteActionsSR(); A.push({ label: "Search inside all chats", hint: "Ctrl+Shift+F", kind: "action", run: () => setTimeout(gsOpen, 60) }, { label: "Open the Saved page", hint: "", kind: "action", run: () => openPanel("saved") }); return A; };
