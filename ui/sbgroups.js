"use strict";
// Sidebar tabs and groups: tabs above the chat list (All, Pinned, Agents, Pictures), your own groups (like projects)
// that fold open and shut, date groups that fold too, and moving chats by dragging or right-clicking.

const SBG = () => (state.settings.groups = state.settings.groups || []);
const SBC = () => (state.settings.sbCollapsed = state.settings.sbCollapsed || {});
const sbgId = () => "g" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const SBG_TABS = [["all", "All"], ["pinned", "Pinned"], ["agents", "Agents"], ["images", "Pictures"]];

(function buildTabs() {
  const head = document.querySelector(".sb-chats"); if (!head) return;
  $("sb-filter")?.remove();
  const add = document.createElement("button"); add.id = "sb-newgrp"; add.className = "fc-ico"; add.title = "New group";
  add.innerHTML = sbSvg("plus", 15); add.onclick = (e) => { e.stopPropagation(); newGroup(); };
  head.appendChild(add);
  const tabs = document.createElement("div"); tabs.id = "sb-tabs"; tabs.setAttribute("role", "tablist");
  tabs.innerHTML = SBG_TABS.map(([k, l]) => `<button role="tab" data-k="${k}">${l}</button>`).join("");
  tabs.querySelectorAll("button").forEach((b) => (b.onclick = () => { sbFilter = b.dataset.k; try { localStorage.setItem("sb-filter", sbFilter); } catch (e) {} renderHistory(); }));
  head.after(tabs);
})();

function newGroup(withChat) {
  const g = { id: sbgId(), name: "New group" }; SBG().unshift(g);
  if (withChat) withChat.group = g.id;
  save(); if (sbFilter !== "all") sbFilter = "all"; renderHistory();
  setTimeout(() => renameGroup(g.id), 30);
}
function renameGroup(id) {
  const h = document.querySelector(`.sb-grp[data-g="${id}"] .sb-gn`); if (!h) return;
  h.contentEditable = "true"; h.spellcheck = false; h.focus();
  const r = document.createRange(); r.selectNodeContents(h); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  const done = (keep) => {
    h.contentEditable = "false"; const g = SBG().find((x) => x.id === id); if (!g) return;
    const v = h.textContent.trim().slice(0, 40); if (keep && v) g.name = v; save(); renderHistory();
  };
  h.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); h.onblur = null; done(true); } else if (e.key === "Escape") { e.preventDefault(); h.onblur = null; done(false); } e.stopPropagation(); };
  h.onblur = () => done(true);
  h.onclick = (e) => e.stopPropagation();
}
function deleteGroup(id) {
  state.chats.forEach((c) => { if (c.group === id) delete c.group; });
  state.settings.groups = SBG().filter((g) => g.id !== id); save(); renderHistory();
}
function moveChat(c, gid) { if (!c) return; if (gid) c.group = gid; else delete c.group; save(); renderHistory(); toast(gid ? "Moved to " + (SBG().find((g) => g.id === gid) || {}).name : "Removed from the group"); }

// ---------- the list: your groups first, then the date groups ----------
const baseRenderHistoryG = renderHistory;
renderHistory = function () {
  baseRenderHistoryG();
  document.querySelectorAll("#sb-tabs button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.k === sbFilter)));
  const list = $("chat-list"), items = [];
  let i = 0;
  [...list.children].forEach((d) => { if (d.classList.contains("item")) { const c = state.chats[i++]; if (c) items.push([c, d]); } });
  items.forEach(([c, d]) => { d.draggable = true; d.dataset.cid = c.id; });
  if (sbFilter !== "all") return; // tabs show a flat list
  const known = new Set(SBG().map((g) => g.id));
  list.querySelectorAll(".chat-grp").forEach((h) => h.remove());
  const frag = document.createDocumentFragment(), col = SBC();
  const header = (key, name, count, user) => {
    const h = document.createElement("div"); h.className = "sb-grp" + (user ? " user" : "") + (col[key] ? " shut" : ""); h.dataset.g = key;
    h.innerHTML = `<span class="sb-chev">${sbSvg("chev", 13)}</span>${user ? sbSvg("folder", 15) : ""}<span class="sb-gn">${esc(name)}</span><span class="sb-gc">${count || ""}</span>${user ? `<button class="sb-gm" title="Group options">${sbSvg("more", 15)}</button>` : ""}`;
    h.onclick = () => { col[key] = !col[key]; save(); renderHistory(); };
    h.querySelector(".sb-gm")?.addEventListener("click", (e) => { e.stopPropagation(); groupMenu(key, e.currentTarget); });
    if (user) h.ondblclick = (e) => { e.stopPropagation(); renameGroup(key); };
    return h;
  };
  const put = (key, name, rows, user) => {
    if (!rows.length && !user) return;
    const h = header(key, name, rows.length, user); frag.appendChild(h);
    const box = document.createElement("div"); box.className = "sb-gbox" + (col[key] ? " shut" : ""); box.dataset.g = key;
    rows.forEach(([, d]) => box.appendChild(d));
    if (user && !rows.length) box.innerHTML = '<div class="sb-gempty">Drag chats here</div>';
    frag.appendChild(box);
    if (user) dropTarget(h, key), dropTarget(box, key);
  };
  SBG().forEach((g) => put(g.id, g.name, items.filter(([c]) => c.group === g.id), true));
  const loose = items.filter(([c]) => !c.group || !known.has(c.group));
  const now = new Date(), day = 864e5, today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const when = (c) => { if (c.pinned) return "Pinned"; const t = parseInt(c.id, 36); if (!t || t < 1e12) return "Older"; return t >= today ? "Today" : t >= today - day ? "Yesterday" : t >= today - 7 * day ? "Previous 7 days" : "Older"; };
  ["Pinned", "Today", "Yesterday", "Previous 7 days", "Older"].forEach((k) => put("d:" + k, k, loose.filter(([c]) => when(c) === k), false));
  if (SBG().length) { const z = frag.querySelector('.sb-grp:not(.user)'); if (z) dropTarget(z, null); }
  list.innerHTML = ""; list.appendChild(frag);
};

// ---------- drag a chat onto a group ----------
let sbDrag = null;
document.addEventListener("dragstart", (e) => { const d = e.target.closest && e.target.closest("#chat-list .item"); if (!d) return; sbDrag = d.dataset.cid; e.dataTransfer.effectAllowed = "move"; d.classList.add("dragging"); document.body.classList.add("sb-dragging"); });
document.addEventListener("dragend", () => { sbDrag = null; document.body.classList.remove("sb-dragging"); document.querySelectorAll(".dragging,.sb-drop").forEach((x) => x.classList.remove("dragging", "sb-drop")); });
function dropTarget(el, gid) {
  el.addEventListener("dragover", (e) => { if (!sbDrag) return; e.preventDefault(); el.classList.add("sb-drop"); });
  el.addEventListener("dragleave", () => el.classList.remove("sb-drop"));
  el.addEventListener("drop", (e) => { if (!sbDrag) return; e.preventDefault(); const c = state.chats.find((x) => x.id === sbDrag); if (c && (c.group || null) !== gid) moveChat(c, gid); });
}

// ---------- right-click a chat, or a group's ⋯ button ----------
function sbPopup(x, y, rows) {
  $("sb-ctx")?.remove();
  const m = document.createElement("div"); m.id = "sb-ctx"; m.className = "sb-menu sb-float";
  m.innerHTML = rows.map((r, n) => r === "-" ? '<i class="sb-hr"></i>' : `<button data-n="${n}" class="${r[3] || ""}">${sbSvg(r[0], 15)}<span><b>${esc(r[1])}</b></span></button>`).join("");
  m.querySelectorAll("button").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); m.remove(); rows[+b.dataset.n][2](); }));
  document.body.appendChild(m);
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(x, innerWidth - r.width - 8) + "px"; m.style.top = Math.min(y, innerHeight - r.height - 8) + "px";
}
document.addEventListener("click", (e) => { if (!e.target.closest("#sb-ctx")) $("sb-ctx")?.remove(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") $("sb-ctx")?.remove(); });
$("chat-list").addEventListener("contextmenu", (e) => {
  const d = e.target.closest(".item"); if (!d) return; e.preventDefault();
  const c = state.chats.find((x) => x.id === d.dataset.cid); if (!c) return;
  const rows = [];
  SBG().filter((g) => g.id !== c.group).forEach((g) => rows.push(["folder", "Move to " + g.name, () => moveChat(c, g.id)]));
  rows.push(["plus", "New group with this chat", () => newGroup(c)]);
  if (c.group) rows.push(["logout", "Remove from group", () => moveChat(c, null)]);
  rows.push("-");
  rows.push(["pin", c.pinned ? "Unpin" : "Pin to the top", () => togglePin(c)]);
  sbPopup(e.clientX, e.clientY, rows);
});
function groupMenu(id, btn) {
  const r = btn.getBoundingClientRect();
  sbPopup(r.left, r.bottom + 4, [["edit", "Rename", () => renameGroup(id)], ["trash", "Delete group (keeps the chats)", () => deleteGroup(id), "danger"]]);
}
Object.assign(SBI, {
  chev: '<path d="m7 9.5 5 5 5-5"/>',
  pin: '<path d="M9 3.5h6l-1 5 3.5 3.5h-11L10 8.5z"/><path d="M12 12v8.5"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  trash: '<path d="M4.5 6.5h15M9.5 6.5V4.5h5v2M6.5 6.5l1 13h9l1-13"/>',
});
// the palette can move chats too
const basePaletteActionsSbg = paletteActions;
paletteActions = function () {
  const A = basePaletteActionsSbg(), c = cur();
  A.push({ label: "New chat group", hint: "Sidebar", run: () => newGroup(), kind: "action" });
  if (c) SBG().filter((g) => g.id !== c.group).forEach((g) => A.push({ label: "Move this chat to " + g.name, hint: "Group", run: () => moveChat(c, g.id), kind: "action" }));
  return A;
};
renderHistory();
