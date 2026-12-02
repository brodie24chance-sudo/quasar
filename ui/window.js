"use strict";
// The window has no Windows title bar: the header is the title bar. This adds the minimise / maximise / close buttons,
// drag areas, edge and corner resizing, and a Settings switch for the regular Windows title bar (needs a restart).

if (!api().window_style) { // preview mock, so the look can be checked in a browser
  let rect = { x: 100, y: 100, w: 1180, h: 780, max: false };
  Object.assign(api(), {
    window_style: async () => ({ classic: false }), window_set_classic: async () => true,
    win_minimize: async () => true, win_close: async () => true, win_rect: async () => ({ ...rect }),
    win_set_rect: async (x, y, w, h) => { rect = { ...rect, x, y, w, h }; return true; },
    win_toggle_max: async () => ((rect.max = !rect.max), rect.max),
  });
}

(async function () {
  let st = { classic: false }; try { st = await api().window_style(); } catch (e) {}
  const on = !st.classic;
  document.body.classList.toggle("wc-on", on);
  paintClassicSwitch(st.classic);
  if (!on) return;

  // ---- the three buttons ----
  const ico = {
    min: '<path d="M2 6h8"/>',
    max: '<rect x="2" y="2" width="8" height="8" rx="1"/>',
    rest: '<rect x="2.5" y="4" width="5.5" height="5.5" rx="1"/><path d="M4.5 4V3a1 1 0 0 1 1-1H9a1 1 0 0 1 1 1v3.5a1 1 0 0 1-1 1H8"/>',
    close: '<path d="m2.5 2.5 7 7M9.5 2.5l-7 7"/>',
  };
  const svg = (d) => `<svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const wc = document.createElement("div"); wc.id = "wc";
  wc.innerHTML = `<button id="wc-min" title="Minimise" aria-label="Minimise">${svg(ico.min)}</button><button id="wc-max" title="Maximise" aria-label="Maximise">${svg(ico.max)}</button><button id="wc-close" title="Close" aria-label="Close">${svg(ico.close)}</button>`;
  document.body.appendChild(wc);
  const paintMax = (m) => { document.body.classList.toggle("wc-max", !!m); $("wc-max").innerHTML = svg(m ? ico.rest : ico.max); $("wc-max").title = m ? "Restore" : "Maximise"; };
  const toggleMax = async () => paintMax(await api().win_toggle_max());
  $("wc-min").onclick = () => api().win_minimize();
  $("wc-max").onclick = toggleMax;
  $("wc-close").onclick = () => api().win_close();

  // ---- drag areas: the header strips, and the whole login and loading screens ----
  const regions = ["side-head", "top", "auth", "boot"].map((id) => $(id)).filter(Boolean);
  const setDrag = (yes) => regions.forEach((r) => r.classList.toggle("pywebview-drag-region", yes));
  setDrag(true);
  // buttons, fields and links inside a drag area keep working: a press on them must not start a window drag
  const INTERACTIVE = "button,a,input,textarea,select,label,summary,[contenteditable=true],#wc,.sb-menu";
  regions.forEach((r) => r.addEventListener("mousedown", (e) => { if (e.target.closest(INTERACTIVE)) e.stopPropagation(); }));
  // double-click the header to maximise, like a normal title bar
  [$("top"), $("side-head")].forEach((r) => r && r.addEventListener("dblclick", (e) => { if (!e.target.closest(INTERACTIVE)) toggleMax(); }));
  // a maximized window stays put: dragging only works when it isn't maximized
  new MutationObserver(() => setDrag(!document.body.classList.contains("wc-max"))).observe(document.body, { attributes: true, attributeFilter: ["class"] });

  // ---- resizing from the edges and corners ----
  const DIRS = { n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize", ne: "nesw-resize", sw: "nesw-resize", nw: "nwse-resize", se: "nwse-resize" };
  for (const [d, cur] of Object.entries(DIRS)) {
    const h = document.createElement("div"); h.className = "wc-edge wc-" + d; h.style.cursor = cur; document.body.appendChild(h);
    h.addEventListener("pointerdown", async (e) => {
      if (e.button !== 0) return; e.preventDefault(); h.setPointerCapture(e.pointerId);
      const r = await api().win_rect(); if (!r) return;
      const dpr = window.devicePixelRatio || 1, minW = Math.round(820 * dpr), minH = Math.round(560 * dpr);
      const a = { sx: e.screenX, sy: e.screenY, r, busy: false, next: null };
      const apply = async (ev) => {
        const dx = Math.round((ev.screenX - a.sx) * dpr), dy = Math.round((ev.screenY - a.sy) * dpr);
        let { x, y, w, h: hh } = a.r;
        if (d.includes("e")) w = Math.max(minW, a.r.w + dx);
        if (d.includes("s")) hh = Math.max(minH, a.r.h + dy);
        if (d.includes("w")) { w = Math.max(minW, a.r.w - dx); x = a.r.x + (a.r.w - w); }
        if (d.includes("n")) { hh = Math.max(minH, a.r.h - dy); y = a.r.y + (a.r.h - hh); }
        a.next = [x, y, w, hh];
        if (a.busy) return;
        a.busy = true;
        while (a.next) { const n = a.next; a.next = null; await api().win_set_rect(...n); }   // always sends the newest size, never a backlog
        a.busy = false;
      };
      const move = (ev) => apply(ev);
      const up = () => { h.removeEventListener("pointermove", move); h.removeEventListener("pointerup", up); h.removeEventListener("pointercancel", up); };
      h.addEventListener("pointermove", move); h.addEventListener("pointerup", up); h.addEventListener("pointercancel", up);
    });
  }
  try { const r = await api().win_rect(); paintMax(r && r.max); } catch (e) {}
})();

// ---------- Settings: the regular Windows title bar instead ----------
function paintClassicSwitch(classic) {
  const card = document.querySelector('#sx-page .grp[data-sx="Appearance"] .grp-card'); if (!card) return setTimeout(() => paintClassicSwitch(classic), 600);
  if (card.querySelector("#set-classic")) return;
  const row = document.createElement("label"); row.className = "row";
  row.innerHTML = `<input id="set-classic" type="checkbox"><span>Use the Windows title bar<small>Orlune hides the Windows title bar by default and builds its own into the header. Switch this on to go back to the regular one. Takes effect the next time Orlune opens.</small></span>`;
  card.appendChild(row);
  $("set-classic").checked = !!classic;
  $("set-classic").onchange = async (e) => { await api().window_set_classic(e.target.checked); toast("Restart Orlune to " + (e.target.checked ? "use the Windows title bar" : "use the integrated title bar")); };
}
