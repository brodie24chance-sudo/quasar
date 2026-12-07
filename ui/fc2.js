"use strict";
// Calmer panels: Agents as a card grid, Settings in groups, a tidier Train page, a rainbow 3x3 thinking spinner,
// a moving logo-colour gradient on live status text, and a spinner on the chat that is working.

const svgI = (d, s = 16) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICON = {
  more: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
  trash: '<path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12"/><path d="M9 7V4h6v3"/>',
  cloud: '<path d="M7 18h10a4 4 0 0 0 .6-7.96A6 6 0 0 0 6.1 9.4 4.5 4.5 0 0 0 7 18z"/>',
  shield: '<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/>',
};

// ---------- Agents: a grid of small cards ----------
(function () {
  const p = $("p-agents"); if (!p) return;
  const intro = p.querySelector("p.sub");
  if (intro) {
    const long = intro.innerHTML;
    intro.outerHTML = `<p class="sub ag-intro">Agents work in steps and use tools. They ask before they change any file.</p>
      <details class="ag-safe"><summary>${svgI(ICON.shield, 14)}How agents stay safe</summary><p class="sub small">${long}</p></details>`;
  }
})();
paintAgents = function () {
  const el = $("ag-list"); el.innerHTML = ""; el.className = "ag-grid";
  allAgents().forEach((a, i) => {
    const d = document.createElement("div"); d.className = "ag-card"; d.style.animationDelay = i * 30 + "ms";
    const tools = a.tools.map((t) => TOOL_INFO[t] ? TOOL_INFO[t].label : t);
    d.innerHTML = `<div class="ag-top">${typeof agentMascot === "function" ? `<img class="ag-ico ag-mi" src="${mascotStill(agentMascot(a))}" alt="">` : `<span class="ag-ico" style="--c:${a.color}">${esc((a.name || "?").trim()[0] || "?")}</span>`}
        <div class="ag-nm"><b>${esc(a.name)}</b><span>${tools.length} tool${tools.length === 1 ? "" : "s"} · ${esc((MODES[a.mode] || MODES.high).label)} thinking${a.builtin ? "" : " · yours"}</span></div>
        <button class="ag-ed fc-ico" title="${a.builtin ? "Customise" : "Edit"}">${svgI(ICON.more)}</button>
        ${a.builtin ? "" : `<button class="ag-rm fc-ico" title="Delete">${svgI(ICON.trash, 15)}</button>`}</div>
      <p class="ag-about">${esc(a.about || "")}</p>
      <div class="ag-foot"><span class="ag-tools" title="${esc(tools.join(", "))}">${esc(tools.slice(0, 3).join(" · "))}${tools.length > 3 ? " +" + (tools.length - 3) : ""}</span><button class="btn go ag-st">Start</button></div>`;
    d.querySelector(".ag-st").onclick = async () => {
      let ws = "";
      if (a.tools.some((t) => FILE_TOOLS.includes(t)) && confirm(`${a.name} can work with files in one folder you choose. Pick a folder now?\n\n(Cancel to start without one; you can pick it later from the chat.)`)) ws = await wsPick();
      startAgentChat(a, ws);
    };
    d.querySelector(".ag-ed").onclick = () => editAgent(a);
    d.querySelector(".ag-rm")?.addEventListener("click", () => { if (!confirm(`Delete ${a.name}?`)) return; state.settings.agents = AG().filter((x) => x.id !== a.id); save(); paintAgents(); });
    el.appendChild(d);
  });
};

// ---------- Settings: grouped cards, label left and control right ----------
(function () {
  const s = $("p-settings"); if (!s) return;
  const lab = (id) => { const e = $(id); return e ? (e.closest("label") || e) : null; };
  const group = (title, nodes, note) => {
    const g = document.createElement("section"); g.className = "grp";
    g.innerHTML = `<h4>${title}</h4><div class="grp-card"></div>${note ? `<p class="grp-note">${note}</p>` : ""}`;
    const card = g.querySelector(".grp-card");
    nodes.filter(Boolean).forEach((n) => card.appendChild(n));
    return g;
  };
  const head = s.querySelector(".p-head");
  const groups = [
    group("Answers", [lab("set-system"), lab("set-temp"), lab("set-max")], "The system prompt is the standing instruction Orlune follows in every chat. Higher temperature means more varied answers."),
    group("Models and agents", [lab("set-lock"), lab("set-web")]),
    group("Appearance", [lab("set-fs"), lab("set-anim"), lab("set-hl"), lab("set-thinkhl")]),
  ];
  let after = head;
  groups.forEach((g) => { after.after(g); after = g; });
  // My prompts and Updates already exist as sections: turn them into groups too
  [["prm-sec", "My prompts"], ["upd-sec", "Updates"]].forEach(([id, title]) => {
    const sec = $(id); if (!sec) return;
    const h = sec.querySelector(".sec-h"); if (h) h.remove();
    const g = group(title, [...sec.childNodes]); sec.replaceWith(g); after.after(g); after = g;
  });
  const del = $("delete-all");
  if (del) { const g = group("Danger zone", [], "Deletes every chat on this account. This cannot be undone."); g.querySelector(".grp-card").appendChild(del); g.classList.add("danger"); s.appendChild(g); }
  s.classList.add("grouped");
})();

// ---------- Train: shorter intro ----------
(function () {
  const p = $("p-train"); if (!p) return;
  const intro = p.querySelector(":scope > p.sub");
  if (intro) intro.textContent = "Give Orlune your files, examples and rules. It reads them when it answers, so changes apply right away and you can undo them anytime.";
})();

// ---------- thinking spinner (3x3 dots in the logo's colours) + a spinner on the working chat ----------
setInterval(() => {
  document.querySelectorAll(".act .dots4").forEach((d) => { while (d.children.length < 9) d.appendChild(document.createElement("i")); d.classList.add("d9"); });
  const active = document.querySelector("#chat-list .item.active");
  document.querySelectorAll("#chat-list .item.busy").forEach((x) => { if (x !== active || !generating) x.classList.remove("busy"); });
  if (active && generating) active.classList.add("busy");
}, 150);

// live status text that should shimmer in the logo gradient
setInterval(() => {
  document.querySelectorAll("#boot-title, .rich.waiting .rich-pending span, .step.running .sl-t").forEach((e) => e.classList.add("shimmer"));
}, 500);

// ---------- thinking orbs (thinking-orbs engine, painted in the logo's rainbow) ----------
const Orbs = (() => {
  const E = window.ThinkingOrbs; if (!E) return null;
  const RAINBOW = [[226, 238, 255], [147, 197, 253], [74, 163, 255], [47, 107, 255], [96, 165, 250], [191, 219, 254], [226, 238, 255]]; // blue only
  const BLUES = [[226, 238, 255], [147, 197, 253], [59, 130, 246], [37, 99, 235], [96, 165, 250], [191, 219, 254], [226, 238, 255]];
  const rain = (f, pal) => { const RAIN = pal || (document.body.classList.contains("code-mode") ? BLUES : RAINBOW); f = ((f % 1) + 1) % 1; const p = f * (RAIN.length - 1), i = Math.floor(p), k = p - i, a = RAIN[i], b = RAIN[i + 1]; return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]; };
  const reduced = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const live = new Set();
  function paint(o, tSec) {
    const { cv, ctx, size, dpr } = o;
    const { mode, speed, opts } = E.resolvePreset(o.state, size);
    const fr = E.MODE_FRAMES[mode](size, tSec * speed, opts);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, size, size);
    const c = size / 2, spin = o.still ? 0 : tSec * 0.12;
    if (o.gain != null) ctx.setTransform(dpr * o.gain, 0, 0, dpr * o.gain, c * dpr * (1 - o.gain), c * dpr * (1 - o.gain)); // voice level pulses the orb
    const col = (x, y, w, a) => {
      const depth = 1 - Math.min(1, Math.max(0, w));           // near dots brighter, like the original on dark
      const [r, g, b] = o.still ? [150, 150, 150] : rain(Math.atan2(y - c, x - c) / (Math.PI * 2) + 0.5 + spin, o.pal);
      const k = 0.45 + 0.55 * depth;
      return `rgba(${r * k | 0},${g * k | 0},${b * k | 0},${(a ?? 1) * (o.still ? 0.55 : 1)})`;
    };
    for (const l of fr.lines) { ctx.strokeStyle = col((l.x1 + l.x2) / 2, (l.y1 + l.y2) / 2, l.white, l.a); ctx.lineWidth = l.w; ctx.beginPath(); ctx.moveTo(l.x1, l.y1); ctx.lineTo(l.x2, l.y2); ctx.stroke(); }
    for (const d of fr.dots) { ctx.fillStyle = col(d.x, d.y, d.white, d.a); ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2); ctx.fill(); }
  }
  function make(state, size) {
    const cv = document.createElement("canvas"), dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(size * dpr); cv.height = Math.round(size * dpr); cv.className = "orb"; cv.style.width = cv.style.height = size + "px";
    const o = { cv, ctx: cv.getContext("2d"), size, dpr, state, still: false };
    cv._orb = o; live.add(o); paint(o, performance.now() / 1000); return cv;
  }
  function loop() {
    const t = performance.now() / 1000;
    for (const o of live) {
      if (!o.cv.isConnected) { live.delete(o); continue; }
      if (o.still) { if (!o.drawnStill) { paint(o, 0.6); o.drawnStill = true; } continue; }
      o.drawnStill = false; if (!reduced) paint(o, t);
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
  return { make };
})();

if (Orbs) {
  // what the agent is doing -> which orb
  const STEP_ORB = { web_research: "searching", web_search: "searching", web_fetch: "searching", search_knowledge: "searching", run_python: "solving",
    list_files: "connecting", read_file: "weaving", file_info: "connecting", find_in_files: "searching", folder_overview: "connecting", write_file: "shaping" };
  setInterval(() => {
    document.querySelectorAll(".act").forEach((act) => {
      const h = act.querySelector(".act-h"); if (!h) return;
      let cv = h.querySelector("canvas.orb");
      if (!cv) { cv = Orbs.make("working", 20); h.querySelector(".dots4")?.replaceWith(cv) || h.prepend(cv); }
      const m = act.closest(".line.ai")?._m, isLive = act.classList.contains("live");
      const step = m && m.steps && m.steps.find((s) => s.status === "running");
      const want = !isLive ? "working" : step ? (STEP_ORB[step.name] || "working") : m && m.content && m.content.trim() ? "composing" : "working";
      cv._orb.state = want; cv._orb.still = !isLive;
    });
    const ring = document.querySelector("#boot .fc-ring");
    if (ring) ring.replaceWith(Orbs.make("breathing", 20));
  }, 150);
}

// ---------- reasoning: one status line; opened, a quiet timeline with the reasoning as plain text ----------
actRows = function (node, m, live) {
  const st = actState(m, live), items = [];
  const it = (label, detail, cls) => items.push(`<div class="tl ${cls || ""}"><i></i><span class="tl-l">${label}</span>${detail ? `<span class="tl-d">${detail}</span>` : ""}</div>`);
  if (m.rules || m.examples) it("Used", [m.rules ? m.rules + " rule" + (m.rules > 1 ? "s" : "") : "", m.examples ? m.examples + " example" + (m.examples > 1 ? "s" : "") : ""].filter(Boolean).join(", "));
  if (m.sources && m.sources.length) it("Read", m.sources.map((s) => esc(s)).join(", "));
  if (st.think) { it(st.thinking ? "Thinking" : "Thought", m.tThink && m.t0 ? "for " + secs(m.tThink - m.t0) : "", st.thinking ? "on" : ""); items.push('<div class="tl-think"></div>'); }
  if (st.writing) it("Writing the answer", "", "on");
  else if (!live && m.t0) {
    if (m.outcome === "stopped") it("Stopped", "by you", "bad");
    else if (m.outcome === "error") it("Failed", "see below", "bad");
    else it("Answered", m.stats ? m.stats.n + " tokens · " + m.stats.tps + " tokens/s" : "");
  }
  const body = node.querySelector(".act-b"), sig = items.join("");
  if (body.dataset.sig !== sig) { body.dataset.sig = sig; body.innerHTML = sig; }
  const tb = body.querySelector(".tl-think");
  if (tb && tb.textContent !== st.think) {
    const atEnd = tb.scrollHeight - tb.scrollTop - tb.clientHeight < 24;
    tb.textContent = st.think.trim();
    if (live || atEnd) tb.scrollTop = tb.scrollHeight;
  }
  return st;
};

// ---------- sidebar: fewer things, grouped chats, settings by your name ----------
(function () {
  const acc = $("account"), logout = $("logout");
  ["usage", "settings"].forEach((k) => {
    const b = document.querySelector(`#sidebar .nav[data-open="${k}"]`); if (!b) return;
    b.classList.add("nav-ico"); b.title = k === "usage" ? "Context (Ctrl+U)" : "Settings (Ctrl+,)";
    acc.insertBefore(b, logout);
  });
  const search = document.createElement("button"); search.className = "nav"; search.title = "Search chats and commands (Ctrl+P)";
  search.innerHTML = svgI('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>') + "<span>Search</span>";
  search.onclick = () => paletteOpen();
  $("new-chat").after(search);
  const lbl = document.querySelector("#sidebar .side-label"); if (lbl) lbl.hidden = true;
})();
const baseRenderHistoryFc = renderHistory;
renderHistory = function () {
  baseRenderHistoryFc();
  const list = $("chat-list"), now = new Date(), day = 864e5;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const groupOf = (c) => {
    if (c.pinned) return "Pinned";
    const t = parseInt(c.id, 36); if (!t || t < 1e12) return "Older";
    return t >= today ? "Today" : t >= today - day ? "Yesterday" : t >= today - 7 * day ? "Previous 7 days" : "Older";
  };
  let last = null;
  [...list.children].forEach((d, i) => {
    const c = state.chats[i]; if (!c) return;
    const g = groupOf(c);
    if (g !== last) { const h = document.createElement("div"); h.className = "chat-grp"; h.textContent = g; list.insertBefore(h, d); last = g; }
  });
};
renderHistory();

// ---------- warn about models squeezed to 1-2 bits: they ramble and ignore instructions ----------
(function () {
  let warned = "";
  const base = setChip;
  setChip = function (s) {
    base(s);
    const name = (s && s.model) || "";
    if (name && name !== warned && /(^|[-_.])(IQ1_|IQ2_|Q2_K)/i.test(name)) {
      warned = name;
      toast("This model is squeezed to 2-bit, so answers will be poor. Pick a Q4 model in Models for proper replies.");
    }
  };
})();

// small (about 3B or less) or 2-bit models: the chat gives them short instructions instead of the full formatting rules
function isWeakModel() {
  const n = (lastStatus && lastStatus.model) || "";
  if (/(^|[-_.])(IQ1_|IQ2_|Q2_K)/i.test(n)) return true;
  if (/(^|[-_.\s])(mini|tiny|small)([-_.\s]|$)/i.test(n)) return true;
  const m = n.match(/(\d+(?:\.\d+)?)\s*B(?![a-z])/i);
  return !!(m && parseFloat(m[1]) < 3.5);
}
