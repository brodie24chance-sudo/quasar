"use strict";
// Sidebar, laid out like a modern assistant: brand + search + collapse, one column of icon rows, a Folders section,
// then the chat list under a "Chats" header with a filter. Lucide icons (18px, 1.75 stroke), blue gradient on the brand.

const SBI = {
  newchat: lu("square-pen"),
  models: lu("cpu"),
  agents: lu("sparkles"),
  images: lu("image"),
  sched: lu("clock"),
  train: lu("graduation-cap"),
  more: lu("ellipsis"),
  plus: lu("plus"),
  folder: lu("folder"),
  filter: lu("funnel"),
  memory: lu("bookmark"),
  voice: lu("mic"),
  tools: lu("plug"),
  context: lu("gauge"),
  settings: lu("sliders-horizontal"),
  logout: lu("log-out"),
  check: lu("check"),
};
const sbSvg = (k, s = 18) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${SBI[k]}</svg>`;

(function buildSidebar() {
  const sb = $("sidebar"); if (!sb) return;
  // blue gradient for icons that want it
  const defs = document.createElementNS("http://www.w3.org/2000/svg", "svg"); defs.setAttribute("width", 0); defs.setAttribute("height", 0); defs.style.position = "absolute";
  defs.innerHTML = '<defs><linearGradient id="q-rain" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#bfdbfe"/><stop offset=".3" stop-color="#93c5fd"/><stop offset=".55" stop-color="#60a5fa"/><stop offset=".8" stop-color="#3b82f6"/><stop offset="1" stop-color="#2563eb"/></linearGradient></defs>';
  document.body.appendChild(defs);

  // brand name in the blue gradient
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
    ["home", "Home", "Your overview", () => openPanel("home")],
    ["saved", "Saved", "Answers you kept", () => openPanel("saved")],
    ["sched", "Scheduled", "Tasks that run on a schedule", () => jumpSettings("sched-list")],
    ["train", "Train", "Teach it your files and rules", () => openPanel("train")],
    ["plus", "Open a folder", "Work on files in a folder", () => pointAt("folder")],
    ["compare", "Side by side", "Show a second chat next to this one", () => tbSplit(true)],
    ["context", "Check for updates", "Get the newest Orlune", () => $("upd-btn").click()],
    ["memory", "Memory", "Facts it keeps about you", () => jumpSettings("mem-list")],
    ["voice", "Voice", "Talk and listen", () => jumpSettings("voice-parts")],
    ["tools", "Plugins / MCPs", "Connected plugins and tool servers", () => jumpSettings("mcp-list")],
    ["compare", "Compare models", "One prompt, two models", () => openPanel("compare")],
    ["perf", "Performance", "Live speed and memory", () => perfToggle(true)],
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
