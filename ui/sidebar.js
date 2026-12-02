"use strict";
// Sidebar, laid out like a modern assistant: brand + search + collapse, one column of icon rows, a Folders section,
// then the chat list under a "Chats" header with a filter. One new icon set (18px, 1.6 stroke), rainbow on the brand.

const SBI = {
  newchat: '<path d="M11 4H6.5A2.5 2.5 0 0 0 4 6.5v11A2.5 2.5 0 0 0 6.5 20h11a2.5 2.5 0 0 0 2.5-2.5V13"/><path d="M18.3 3.7a2 2 0 0 1 2.9 2.9L12.5 15.3 9 16l.7-3.5z"/>',
  models: '<rect x="5" y="5" width="14" height="14" rx="3"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/><path d="M9.5 2v3M14.5 2v3M9.5 19v3M14.5 19v3M2 9.5h3M2 14.5h3M19 9.5h3M19 14.5h3"/>',
  agents: '<path d="M11 3.5l1.7 4.8 4.8 1.7-4.8 1.7L11 16.5l-1.7-4.8L4.5 10l4.8-1.7z"/><path d="M18 14.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
  images: '<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><circle cx="9" cy="10" r="1.7"/><path d="m20.5 15.5-4.5-4.5-8.5 8.5"/>',
  sched: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  train: '<path d="m21.5 9-9.5-4.5L2.5 9l9.5 4.5z"/><path d="M6.5 11v4.5c3 2.5 8 2.5 11 0V11"/><path d="M21.5 9v5"/>',
  more: '<circle cx="5.5" cy="12" r="1.2" fill="currentColor"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/><circle cx="18.5" cy="12" r="1.2" fill="currentColor"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  folder: '<path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h3.6l2 2h7.4a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  filter: '<path d="M4 5.5h16l-6 7v5.5l-4 1.5v-7z"/>',
  memory: '<path d="M7 3.5h10a1 1 0 0 1 1 1V21l-6-4-6 4V4.5a1 1 0 0 1 1-1z"/>',
  voice: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
  tools: '<path d="M9 2.5V7M15 2.5V7M6.5 7h11v4a5.5 5.5 0 0 1-11 0z"/><path d="M12 16.5V21.5"/>',
  context: '<path d="M4 17.5a8 8 0 1 1 16 0"/><path d="m12 17.5 3.5-5"/>',
  settings: '<path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="17" r="2"/>',
  logout: '<path d="M14 4.5h3.5a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H14"/><path d="M10 16.5 5.5 12 10 7.5M5.5 12H15"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
};
const sbSvg = (k, s = 18) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${SBI[k]}</svg>`;

(function buildSidebar() {
  const sb = $("sidebar"); if (!sb) return;
  // rainbow gradient for icons that want it
  const defs = document.createElementNS("http://www.w3.org/2000/svg", "svg"); defs.setAttribute("width", 0); defs.setAttribute("height", 0); defs.style.position = "absolute";
  defs.innerHTML = '<defs><linearGradient id="q-rain" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff7a6b"/><stop offset=".3" stop-color="#ffb547"/><stop offset=".55" stop-color="#5fd88f"/><stop offset=".8" stop-color="#4aa3ff"/><stop offset="1" stop-color="#9a86ff"/></linearGradient></defs>';
  document.body.appendChild(defs);

  // brand name in the rainbow
  const brand = sb.querySelector(".brand");
  if (brand) [...brand.childNodes].forEach((n) => { if (n.nodeType === 3 && n.textContent.trim()) { const s = document.createElement("span"); s.className = "sb-name"; s.textContent = n.textContent.trim(); n.replaceWith(s); } });

  // the extra "Search" row duplicates the search icon in the header
  [...sb.querySelectorAll(":scope > button.nav")].forEach((b) => { if (/^Search/.test(b.title || "")) b.remove(); });

  const row = (btn, icon, label) => { const k = btn.querySelector("kbd"); btn.innerHTML = sbSvg(icon) + `<span class="sb-l">${label}</span>`; if (k) btn.appendChild(k); btn.classList.add("sb-row"); return btn; };
  row($("new-chat"), "newchat", "New chat").classList.add("sb-new");

  const nav = sb.querySelector("nav");
  const mk = (id, icon, label, title, fn) => { const b = document.createElement("button"); b.className = "nav"; b.id = id; b.title = title; row(b, icon, label); b.onclick = fn; return b; };
  const get = (k) => nav.querySelector(`[data-open="${k}"]`);
  const models = get("models"), agents = get("agents"), train = get("train");
  if (models) { row(models, "models", "Models"); models.title = "Your models and downloads (Ctrl+M)"; }
  if (agents) { row(agents, "agents", "Agents"); agents.title = "Agents that use tools (Ctrl+J)"; }
  if (train) { row(train, "train", "Train"); train.title = "Teach Orlune your files, examples and rules (Ctrl+K)"; }
  const images = mk("sb-images", "images", "Images", "Make a picture from a description", () => {
    if (generating) return toast("Wait for the reply to finish first");
    const c = cur(); if (!c || c.messages.length || c.agent) newChat(); closePanels();
    if (typeof setImageMode === "function") setImageMode(true); $("input").focus(); toast("Describe the picture you want");
  });
  const sched = mk("sb-sched", "sched", "Scheduled", "Tasks that run on a schedule", () => jumpSettings("sched-list"));
  const more = mk("sb-more", "more", "More", "Memory, voice, tools and settings", (e) => { e.stopPropagation(); toggleMore(); });
  [models, agents, images, sched, train, more].filter(Boolean).forEach((b) => nav.appendChild(b));

  // Folders section (like notebooks): open a folder to work on
  const fl = document.createElement("div"); fl.className = "sb-sec"; fl.innerHTML = '<span>Folders</span>';
  const open = mk("sb-folder", "plus", "Open a folder", "Let Orlune read and work on a folder", () => (typeof pointAt === "function" ? pointAt("folder") : null));
  nav.after(fl); fl.after(open);

  // Chats header with a filter
  const ch = document.createElement("div"); ch.className = "sb-sec sb-chats";
  ch.innerHTML = `<span id="sb-chats-l">Chats</span><button id="sb-filter" class="fc-ico" title="Filter chats">${sbSvg("filter", 15)}</button>`;
  $("chat-list").before(ch);
  $("sb-filter").onclick = (e) => { e.stopPropagation(); toggleFilter(); };

  // account row icons
  const acc = $("account");
  acc.querySelectorAll(".nav-ico").forEach((b) => { const k = b.dataset.open; if (k === "usage" || k === "settings") b.innerHTML = sbSvg(k === "usage" ? "context" : "settings", 17) + `<span>${k === "usage" ? "Context" : "Settings"}</span>`; });
  const lo = $("logout"); if (lo) lo.innerHTML = sbSvg("logout", 17);
})();

function jumpSettings(id) {
  openPanel("settings");
  setTimeout(() => { const el = $(id); if (!el) return; el.scrollIntoView({ block: "center", behavior: "smooth" }); const g = el.closest(".grp"); if (g) { g.classList.add("sb-flash"); setTimeout(() => g.classList.remove("sb-flash"), 1400); } }, 250);
}

// ---------- the More menu ----------
function toggleMore(force) {
  let m = $("sb-more-menu");
  if (m && force !== true) { m.remove(); $("sb-more").classList.remove("on"); return; }
  if (m) m.remove();
  m = document.createElement("div"); m.id = "sb-more-menu"; m.className = "sb-menu";
  const items = [
    ["memory", "Memory", "Facts it keeps about you", () => jumpSettings("mem-list")],
    ["voice", "Voice", "Talk and listen", () => jumpSettings("voice-parts")],
    ["tools", "Tools (MCP)", "Connected tool servers", () => jumpSettings("mcp-list")],
    ["compare", "Compare models", "One prompt, two models", () => openPanel("compare")],
    ["perf", "Performance", "Live speed and memory", () => perfToggle(true)],
    ["context", "Context", "How full this chat is", () => openPanel("usage")],
    ["settings", "Settings", "Everything else", () => openPanel("settings")],
  ];
  m.innerHTML = items.map(([i, l, h], n) => `<button data-n="${n}">${sbSvg(i, 16)}<span><b>${l}</b><em>${h}</em></span></button>`).join("");
  m.querySelectorAll("button").forEach((b) => (b.onclick = () => { toggleMore(); items[+b.dataset.n][3](); }));
  const mo = $("sb-more"); mo.after(m); m.style.top = mo.offsetTop + mo.offsetHeight + 4 + "px"; mo.classList.add("on");
}

// ---------- chat filter ----------
const SB_FILTERS = [["all", "All chats"], ["pinned", "Pinned"], ["agents", "Agent runs"], ["images", "With pictures"]];
let sbFilter = (() => { try { return localStorage.getItem("sb-filter") || "all"; } catch (e) { return "all"; } })();
function toggleFilter() {
  let m = $("sb-filter-menu"); if (m) { m.remove(); return; }
  m = document.createElement("div"); m.id = "sb-filter-menu"; m.className = "sb-menu right";
  m.innerHTML = SB_FILTERS.map(([k, l]) => `<button data-k="${k}" class="${k === sbFilter ? "on" : ""}">${k === sbFilter ? sbSvg("check", 15) : '<i class="sb-sp"></i>'}<span><b>${l}</b></span></button>`).join("");
  m.querySelectorAll("button").forEach((b) => (b.onclick = () => { sbFilter = b.dataset.k; try { localStorage.setItem("sb-filter", sbFilter); } catch (e) {} m.remove(); renderHistory(); }));
  document.querySelector(".sb-chats").appendChild(m);
}
document.addEventListener("click", (e) => {
  if (!e.target.closest("#sb-more-menu,#sb-more")) { const m = $("sb-more-menu"); if (m) { m.remove(); $("sb-more")?.classList.remove("on"); } }
  if (!e.target.closest("#sb-filter-menu,#sb-filter")) $("sb-filter-menu")?.remove();
});
const sbMatch = (c) => sbFilter === "pinned" ? !!c.pinned : sbFilter === "agents" ? !!c.agent : sbFilter === "images" ? (c.messages || []).some((m) => (m.images && m.images.length) || m.kind === "image") : true;
const baseRenderHistorySb = renderHistory;
renderHistory = function () {
  baseRenderHistorySb();
  const list = $("chat-list"); let i = 0, shown = 0;
  [...list.children].forEach((d) => {
    if (d.classList.contains("chat-grp")) { d.hidden = sbFilter !== "all"; return; }
    const c = state.chats[i++]; if (!c) return;
    const ok = sbMatch(c); d.hidden = !ok; if (ok) shown++;
    if (c.agent) d.classList.add("is-agent");
  });
  const l = $("sb-chats-l"); if (l) l.textContent = sbFilter === "all" ? "Chats" : SB_FILTERS.find((f) => f[0] === sbFilter)[1];
  $("sb-filter")?.classList.toggle("on", sbFilter !== "all");
  let e = $("sb-empty");
  if (!shown && state.chats.length) { if (!e) { e = document.createElement("div"); e.id = "sb-empty"; list.appendChild(e); } e.textContent = { pinned: "No pinned chats yet. Pin one from its menu.", agents: "No agent runs yet", images: "No chats with pictures yet" }[sbFilter] || "Nothing here yet"; }
  else e?.remove();
};
renderHistory();

// the row for the open panel stays lit
function sbMark(name) { document.querySelectorAll("#sidebar nav .sb-row").forEach((b) => b.classList.toggle("on", !!name && b.dataset.open === name)); }
const baseOpenPanelSb = openPanel;
openPanel = function (name) { baseOpenPanelSb(name); sbMark(name); };
const baseClosePanelsSb = closePanels;
closePanels = function () { baseClosePanelsSb(); sbMark(null); };
