"use strict";
// Settings as a window over the chat (like Claude's): the chat stays visible and dimmed behind it, sections listed on
// the left with icons and a search box, one section shown at a time on the right.

const SX_ICONS = {
  "Answers": lu("message-circle"),
  "Models and agents": lu("cpu"),
  "Appearance": lu("palette"),
  "My prompts": lu("file-text"),
  "Updates": lu("refresh-cw"),
  "Memory": lu("bookmark"),
  "Scheduled tasks": lu("clock"),
  "Plugins / MCPs": lu("plug"),
  "Voice": lu("mic"),
  "Danger zone": lu("trash-2"),
  "_": lu("circle-help"),
};
// sections, in order, like Claude's: general first, the AI parts, then the app itself
const SX_ORDER = [["General", ["Answers", "Appearance", "My prompts"]], ["Orlune's AI", ["Models and agents", "Memory", "Voice", "Plugins / MCPs", "Scheduled tasks"]], ["App", ["Updates", "Danger zone"]]];
const SX_RENAME = { "Danger zone": "Data" };
const sxSvg = (d, s = 17) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;

let sxCur = (() => { try { return localStorage.getItem("sx-page") || "Answers"; } catch (e) { return "Answers"; } })();
(function buildSettingsWindow() {
  const p = $("p-settings"); if (!p) return;
  p.classList.add("sx");
  const scrim = document.createElement("div"); scrim.id = "sx-scrim"; scrim.onclick = () => closePanels(); document.body.appendChild(scrim);

  const head = p.querySelector(".p-head");
  const body = document.createElement("div"); body.className = "sx-body";
  body.innerHTML = `<nav class="sx-nav"><label class="sx-search">${sxSvg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', 15)}<input id="sx-q" placeholder="Search" spellcheck="false"></label><div id="sx-links"></div></nav><div class="sx-page" id="sx-page"></div>`;
  head.after(body);
  const page = $("sx-page");
  [...p.querySelectorAll(":scope > .grp, :scope > label")].forEach((g) => page.appendChild(g));
  p.querySelectorAll(".grp").forEach(sxPrep);
  sxNav();
  // groups added later by other scripts land in the panel: move them in and redo the list
  new MutationObserver((ms) => {
    let changed = false;
    ms.forEach((m) => m.addedNodes.forEach((n) => { if (n.nodeType === 1 && n.classList.contains("grp") && n.parentElement === p) { page.appendChild(n); sxPrep(n); changed = true; } }));
    if (changed) sxNav();
  }).observe(p, { childList: true });
  $("sx-q").oninput = () => sxSearch($("sx-q").value);
  $("sx-q").onkeydown = (e) => { if (e.key === "Escape" && $("sx-q").value) { e.stopPropagation(); $("sx-q").value = ""; sxSearch(""); } };
})();

function sxPrep(g) {
  const h = g.querySelector("h4"), note = g.querySelector(".grp-note");
  if (!h) return;
  const name = h.textContent.trim(); g.dataset.sx = name;
  h.textContent = SX_RENAME[name] || name;
  if (note && note.previousElementSibling !== h) h.after(note); // the description sits under the title, like a page intro
}
function sxNav() {
  const groups = [...document.querySelectorAll("#sx-page .grp")], names = groups.map((g) => g.dataset.sx);
  const placed = new Set(SX_ORDER.flatMap((s) => s[1]));
  const extra = names.filter((n) => !placed.has(n));
  const sections = SX_ORDER.map(([t, list]) => [t, list.filter((n) => names.includes(n))]);
  if (extra.length) sections[1][1].push(...extra);
  $("sx-links").innerHTML = sections.filter((s) => s[1].length).map(([t, list]) =>
    `<div class="sx-gl">${t}</div>` + list.map((n) => `<button class="sx-link" data-g="${esc(n)}">${sxSvg(SX_ICONS[n] || SX_ICONS._)}<span>${esc(SX_RENAME[n] || n)}</span></button>`).join("")).join("");
  $("sx-links").querySelectorAll(".sx-link").forEach((b) => (b.onclick = () => { $("sx-q").value = ""; sxShow(b.dataset.g); }));
  sxShow(names.includes(sxCur) ? sxCur : names[0]);
}
function sxShow(name) {
  if (name && typeof name !== "string") name = name.dataset.sx;
  sxCur = name; try { localStorage.setItem("sx-page", name); } catch (e) {}
  document.body.classList.remove("sx-searching");
  document.querySelectorAll("#sx-page .grp").forEach((g) => { g.hidden = g.dataset.sx !== name; g.querySelectorAll(".grp-card > *").forEach((r) => (r.hidden = false)); });
  document.querySelectorAll(".sx-link").forEach((b) => b.classList.toggle("on", b.dataset.g === name));
  $("sx-page").scrollTop = 0;
  $("sx-none")?.remove();
}
// search: every section at once, only the rows that match
function sxSearch(q) {
  q = q.trim().toLowerCase();
  if (!q) return sxShow(sxCur);
  document.body.classList.add("sx-searching");
  let hits = 0;
  document.querySelectorAll("#sx-page .grp").forEach((g) => {
    const inTitle = g.querySelector("h4").textContent.toLowerCase().includes(q);
    let any = false;
    g.querySelectorAll(".grp-card > *").forEach((r) => { const ok = inTitle || r.textContent.toLowerCase().includes(q); r.hidden = !ok; if (ok) any = true; });
    g.hidden = !any; if (any) hits++;
  });
  document.querySelectorAll(".sx-link").forEach((b) => b.classList.remove("on"));
  let none = $("sx-none");
  if (!hits) { if (!none) { none = document.createElement("div"); none.id = "sx-none"; $("sx-page").appendChild(none); } none.textContent = `Nothing matches "${q}"`; }
  else none?.remove();
}
// anything that scrolls to a setting (palette, sidebar, voice, tools) opens its section first
(function () {
  const o = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (...a) {
    const g = this.closest && this.closest("#sx-page .grp");
    if (g && g.hidden && !document.body.classList.contains("sx-searching")) sxShow(g);
    return o.apply(this, a);
  };
})();
const baseOpenPanelSx = openPanel;
openPanel = function (name) {
  baseOpenPanelSx(name);
  document.body.classList.toggle("sx-open", name === "settings");
  if (name === "settings") setTimeout(() => { if (!document.querySelector(".sx-link.on") && !document.body.classList.contains("sx-searching")) sxShow(sxCur); }, 0);
};
const baseClosePanelsSx = closePanels;
closePanels = function () { baseClosePanelsSx(); document.body.classList.remove("sx-open"); };
