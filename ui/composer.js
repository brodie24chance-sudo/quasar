"use strict";
// Composer controls, extra message tools, and the model picker.

// ---------- short chip labels ----------
const CMP_THINK = { low: "Low", medium: "Medium", high: "High", ultramode: "Overdrive" };
function cmpChatLabel() {
  const id = chatModeId(), c = cur(), a = id === "agent" && c && c.agent && agentById(c.agent.id);
  return a ? a.name : id[0].toUpperCase() + id.slice(1);
}
const baseChatModeCMP = paintChatMode;
paintChatMode = function () { baseChatModeCMP(); const b = $("chatmode-btn"); if (b) b.textContent = cmpChatLabel() + " ▾"; };
const basePaintModeCMP = paintMode;
paintMode = function () { basePaintModeCMP(); const b = $("mode-btn"), k = modeKey(); if (b) { b.textContent = "Think · " + (CMP_THINK[k] || k) + " ▾"; b.title = "How hard Orlune thinks (Ctrl+T cycles)"; } cmpPaintReasoning(); };
const baseSetChipCMP = setChip;
setChip = function (s) {
  baseSetChipCMP(s);
  const b = $("model-btn"); if (!b) return;
  const n = s.model || "";
  const label = (n ? parseModel(n, 0).pretty : "No model") + " ▾";
  if (b.textContent !== label) { b.textContent = label; b.classList.remove("swap"); void b.offsetWidth; b.classList.add("swap"); }
  b.title = n ? "Switch model: " + n : "Pick a model";
};
paintChatMode(); paintMode();

// ---------- the model menu ----------
const CMP_SORTS = [["use", "Use"], ["size", "Size"], ["speed", "Speed"]];
let cmpSort = "use"; try { cmpSort = localStorage.getItem("orlune-msort") || "use"; } catch (e) {}
const cmpGb = (b) => (b >= 1e9 ? (b / 1e9).toFixed(b >= 1e10 ? 0 : 1) + " GB" : Math.max(1, Math.round(b / 1e6)) + " MB");

function cmpInfo(m) {
  const p = parseModel(m.name, m.size), f = fitOf(m.fit), sp = speedScore(p, m.fit);
  let use = "Everyday chat";
  if (p.flags.some((x) => x[0] === "code")) use = "Coding";
  else if (p.flags.some((x) => x[0] === "think")) use = "Reasoning";
  else if (p.flags.some((x) => x[0] === "vis")) use = "Sees images";
  else if (m.size < 3.2e9) use = "Small and quick";
  return { m, p, f, sp, use };
}
const CMP_USE_ORDER = ["Everyday chat", "Coding", "Reasoning", "Sees images", "Small and quick"];
function cmpGroups(rows, sort) {
  if (sort === "size") {
    const g = [["Large · over 8 GB", (r) => r.m.size > 8e9], ["Medium · 3 to 8 GB", (r) => r.m.size > 3e9 && r.m.size <= 8e9], ["Small · under 3 GB", (r) => r.m.size <= 3e9]];
    return g.map(([t, fn]) => [t, rows.filter(fn).sort((a, b) => b.m.size - a.m.size)]).filter((x) => x[1].length);
  }
  if (sort === "speed") {
    const g = [["Fast · fits your graphics card", (r) => r.f.s === 5], ["Slower · splits with memory", (r) => r.f.s > 0 && r.f.s < 5], ["Won't run well on this PC", (r) => r.f.s === 0]];
    return g.map(([t, fn]) => [t, rows.filter(fn).sort((a, b) => b.sp - a.sp || a.m.size - b.m.size)]).filter((x) => x[1].length);
  }
  return CMP_USE_ORDER.map((u) => [u, rows.filter((r) => r.use === u).sort((a, b) => b.p.smarts - a.p.smarts || a.m.size - b.m.size)]).filter((x) => x[1].length);
}
let cmpIdx = 0;
function cmpRow(r, active) {
  const q = r.p.quant ? r.p.quant.q : "";
  const rest = sortRowMeta(r);
  return `<button class="mi mm-row${r.m.path === active ? " on" : ""}" style="--i:${cmpIdx++}" data-path="${esc(r.m.path)}" title="${esc(r.m.name)}">` +
    `<i class="mm-dot" style="background:${r.f.color}" title="${esc(r.f.label)}"></i><span class="mm-name">${esc(r.p.pretty)}</span>` +
    `<span class="mm-meta">${rest}${q ? `<em>${esc(q)}</em>` : ""}</span></button>`;
}
const sortRowMeta = (r) => `${cmpGb(r.m.size)}`;
let cmpModels = [], cmpActive = "";
function cmpListHtml() {
  cmpIdx = 0;
  const rows = cmpModels.filter((m) => m.kind !== "image").map(cmpInfo).filter((r) => !r.p.helper);
  return cmpGroups(rows, cmpSort).map(([t, list]) => `<div class="mm-h">${esc(t)}</div>${list.map((r) => cmpRow(r, cmpActive)).join("")}`).join("") || `<div class="mm-h">No models yet</div>`;
}
// a soft highlight that slides between the buttons of a segmented control (sort, reasoning)
function cmpInk(tabs) {
  if (!tabs) return;
  let ink = tabs.querySelector(".mm-ink"); if (!ink) { ink = document.createElement("i"); ink.className = "mm-ink"; tabs.prepend(ink); }
  const b = tabs.querySelector('[aria-pressed="true"], .on'); if (!b || !b.offsetWidth) return;
  if (!ink.dataset.init) { ink.style.transition = "none"; }
  ink.style.left = b.offsetLeft + "px"; ink.style.top = b.offsetTop + "px"; ink.style.width = b.offsetWidth + "px"; ink.style.height = b.offsetHeight + "px";
  if (!ink.dataset.init) { ink.dataset.init = "1"; void ink.offsetWidth; ink.style.transition = ""; }
  tabs.dataset.ink = "1";
}
function cmpBindRows(menu) {
  menu.querySelectorAll(".mm-row").forEach((b) => (b.onclick = () => {
    const m = cmpModels.find((x) => x.path === b.dataset.path);
    b.classList.add("picked");
    setTimeout(() => { menu.hidden = true; b.classList.remove("picked"); if (m && m.path !== cmpActive && !generating) switchModel(m); }, 170);
  }));
}
function cmpPaintModelMenu() {
  const menu = $("model-menu");
  const tabs = CMP_SORTS.map(([k, l]) => `<button class="mm-tab${k === cmpSort ? " on" : ""}" data-s="${k}">${l}</button>`).join("");
  const body = cmpListHtml();
  const levels = Object.entries(CMP_THINK).map(([key, label]) =>
    `<button type="button" class="mm-tab" data-level="${key}" aria-pressed="false">${label}</button>`).join("");
  menu.innerHTML = `<div class="mm-reasoning" role="group" aria-label="Reasoning level"><span>Reasoning</span><div class="mm-tabs">${levels}</div></div>` +
    `<div class="mm-top"><span>Sort by</span><div class="mm-tabs">${tabs}</div></div><div class="mm-list">${body}</div>` +
    `<button class="mi more mm-more"><span>Download more…</span></button>`;
  cmpPaintReasoning();
  menu.querySelectorAll("button[data-level]").forEach((button) => {
    button.onclick = () => {
      if (generating) return toast("Wait for the reply to finish first");
      if (button.dataset.level !== modeKey()) setMode(button.dataset.level);
    };
  });
  menu.querySelectorAll("button[data-s]").forEach((b) => (b.onclick = (e) => {
    e.stopPropagation(); if (b.dataset.s === cmpSort) return; cmpSort = b.dataset.s; try { localStorage.setItem("orlune-msort", cmpSort); } catch (x) {}
    menu.querySelectorAll("button[data-s]").forEach((x) => x.classList.toggle("on", x === b)); cmpInk(b.parentElement);
    const list = menu.querySelector(".mm-list"); list.classList.add("swap-out");
    setTimeout(() => { list.innerHTML = cmpListHtml(); list.classList.remove("swap-out"); list.scrollTop = 0; cmpBindRows(menu); }, 110);
  }));
  cmpBindRows(menu);
  menu.querySelectorAll(".mm-tabs").forEach((t) => { t.dataset.ink = ""; });
  menu.querySelector(".mm-more").onclick = () => { menu.hidden = true; openPanel("models"); setTab("web"); };
}
openModelMenu = async function () {
  const menu = $("model-menu"); if (!menu.hidden) { menu.hidden = true; return; }
  const r = await api().list_models(); cmpModels = r.models || []; cmpActive = r.active;
  cmpPaintModelMenu(); menu.hidden = false;
  menu.querySelectorAll(".mm-tabs").forEach(cmpInk);
  menu.querySelector(".mm-row.on")?.scrollIntoView({ block: "nearest" });
};

// ---------- the other two menus: shorter text, same look ----------
const CMP_THINK_DESC = { low: "No thinking, fastest", medium: "Thinks briefly", high: "Thinks properly", ultramode: "Deep thinking + speed boost" };
const basePaintModeMenuCMP = paintModeMenu;
paintModeMenu = function () {
  basePaintModeMenuCMP();
  $("mode-menu").querySelectorAll("button[data-id]").forEach((b) => { const d = CMP_THINK_DESC[b.dataset.id]; if (d) b.querySelector(".meta").textContent = d; });
};
const CMP_CHAT_DESC = { chat: "Talk, write, code", math: "Solves with Python, then checks", image: "Describe a picture, get one" };
const basePaintChatMenuCMP = paintChatMenu;
paintChatMenu = function () {
  basePaintChatMenuCMP();
  $("chatmode-menu").querySelectorAll("button[data-m]").forEach((b) => { b.querySelector("span:first-child").textContent = b.dataset.m[0].toUpperCase() + b.dataset.m.slice(1); b.querySelector(".meta").textContent = CMP_CHAT_DESC[b.dataset.m] || ""; });
};

function cmpPaintReasoning() {
  const group = $("model-menu").querySelector(".mm-reasoning");
  if (!group) return;
  for (const button of group.querySelectorAll("button")) {
    button.setAttribute("aria-pressed", String(button.dataset.level === modeKey()));
  }
  group.dataset.lv = modeKey(); cmpInk(group.querySelector(".mm-tabs"));
}
// the chat bar shows the current effort as a small coloured dot on the model chip
const cmpLvBase = paintMode;
paintMode = function () { cmpLvBase(); document.body.dataset.lv = modeKey(); const b = $("model-btn"); if (b) { b.classList.remove("lv-pop"); void b.offsetWidth; b.classList.add("lv-pop"); } };
paintMode();

(function setupComposerTools() {
  const attach = $("attach-btn");
  const box = $("box");
  const menu = document.createElement("div");
  menu.id = "composer-tools";
  menu.className = "menu";
  menu.hidden = true;
  menu.setAttribute("role", "group");
  menu.setAttribute("aria-label", "Message tools");
  box.appendChild(menu);

  const active = document.createElement("div");
  active.id = "composer-active-tools";
  active.hidden = true;
  $("mic-btn").after(active);

  attach.setAttribute("aria-label", "Add to message");
  attach.setAttribute("aria-controls", menu.id);
  attach.setAttribute("aria-expanded", "false");
  attach.title = "Add to message";
  attach.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true">' + lu("plus") + '</svg>';

  const close = (returnFocus = false) => {
    if (menu.hidden) return;
    menu.hidden = true;
    attach.setAttribute("aria-expanded", "false");
    if (returnFocus) attach.focus();
  };

  function addAction(label, handler) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "mi";
    button.textContent = label;
    button.addEventListener("click", handler);
    menu.appendChild(button);
    return button;
  }

  addAction("Attach images", () => { close(true); $("file-in").click(); });
  addAction("Work with a file…", () => { close(true); pointAt("file"); });
  addAction("Work with a folder…", () => { close(true); pointAt("folder"); });
  addAction("Ask about your screen", () => { close(true); $("screen-btn").click(); });

  const options = [
    ["check-toggle", "Double-check", "Check", "check"],
    ["web-toggle", "Web search", "Web", "search"]
  ];
  for (const [id, label, shortLabel, icon] of options) {
    const toggle = $(id);
    const button = addAction(label, () => toggle.click());
    button.classList.add("composer-tool-toggle");
    const status = document.createElement("span");
    status.setAttribute("aria-hidden", "true");
    button.appendChild(status);

    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "pill";
    chip.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + lu(icon) + '</svg>';
    const chipLabel = document.createElement("span");
    chipLabel.textContent = shortLabel;
    chip.appendChild(chipLabel);
    chip.title = "Turn off " + label.toLowerCase();
    chip.setAttribute("aria-label", chip.title);
    chip.addEventListener("click", () => {
      toggle.click();
      attach.focus();
    });
    active.appendChild(chip);

    const sync = () => {
      const enabled = toggle.classList.contains("on");
      button.hidden = toggle.hidden;
      button.setAttribute("aria-pressed", String(enabled));
      status.textContent = enabled ? "On" : "Off";
      chip.hidden = toggle.hidden || !enabled;
      active.hidden = !active.querySelector("button:not([hidden])");
    };
    new MutationObserver(sync).observe(toggle, { attributes: true, attributeFilter: ["class", "hidden"] });
    sync();
  }

  attach.onclick = () => {
    if (!menu.hidden) { close(); return; }
    $("model-menu").hidden = true;
    $("chatmode-menu").hidden = true;
    menu.hidden = false;
    attach.setAttribute("aria-expanded", "true");
    menu.querySelector("button").focus();
  };

  const belongs = (node) => node && (attach.contains(node) || menu.contains(node));
  document.addEventListener("pointerdown", (e) => { if (!belongs(e.target)) close(); }, true);
  box.addEventListener("focusout", (e) => { if (belongs(e.target) && e.relatedTarget && !belongs(e.relatedTarget)) close(); });
  box.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || menu.hidden) return;
    e.preventDefault();
    e.stopPropagation();
    close(true);
  });
})();
