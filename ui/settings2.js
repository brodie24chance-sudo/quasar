"use strict";
// Settings as a window over the chat (like Claude's): the chat stays visible and dimmed behind it, sections listed on
// the left with icons and a search box, one section shown at a time on the right.

const SX_ICONS = {
  "Answers": '<path d="M20 12a7.5 7.5 0 0 1-10.9 6.7L4.5 20l1.3-4.1A7.5 7.5 0 1 1 20 12z"/>',
  "Models and agents": '<rect x="5" y="5" width="14" height="14" rx="3"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/><path d="M9.5 2v3M14.5 2v3M9.5 19v3M14.5 19v3M2 9.5h3M2 14.5h3M19 9.5h3M19 14.5h3"/>',
  "Appearance": '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 0 0 17c1.4 0 1.8-1 1.3-2-.6-1.2.2-2.5 1.6-2.5h1.8a3.8 3.8 0 0 0 3.8-3.8"/><circle cx="8" cy="10.5" r="1" fill="currentColor"/><circle cx="11.5" cy="7.5" r="1" fill="currentColor"/><circle cx="15.5" cy="9" r="1" fill="currentColor"/>',
  "My prompts": '<path d="M5 4.5h14v15H5z"/><path d="M8.5 9h7M8.5 12.5h7M8.5 16h4"/>',
  "Updates": '<path d="M20 11.5A8 8 0 0 0 6.3 6.3L4 8.5"/><path d="M4 4v4.5h4.5"/><path d="M4 12.5a8 8 0 0 0 13.7 5.2L20 15.5"/><path d="M20 20v-4.5h-4.5"/>',
  "Memory": '<path d="M7 3.5h10a1 1 0 0 1 1 1V21l-6-4-6 4V4.5a1 1 0 0 1 1-1z"/>',
  "Scheduled tasks": '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  "Tools (MCP)": '<path d="M9 2.5V7M15 2.5V7M6.5 7h11v4a5.5 5.5 0 0 1-11 0z"/><path d="M12 16.5V21.5"/>',
  "Voice": '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
  "Danger zone": '<path d="M4.5 6.5h15M9.5 6.5V4.5h5v2M6.5 6.5l1 13h9l1-13"/>',
  "_": '<circle cx="12" cy="12" r="8.5"/><path d="M12 8v4.5M12 16h.01"/>',
};
// sections, in order, like Claude's: general first, the AI parts, then the app itself
const SX_ORDER = [["General", ["Answers", "Appearance", "My prompts"]], ["Quasar's AI", ["Models and agents", "Memory", "Voice", "Tools (MCP)", "Scheduled tasks"]], ["App", ["Updates", "Danger zone"]]];
const SX_RENAME = { "Danger zone": "Data" };
const sxSvg = (d, s = 17) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;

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
