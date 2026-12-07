"use strict";
// Shared pieces for the new screens (Home, Compare, Performance, Branches): icons, panels, small helpers, and a pretend
// model server for the browser preview so the streaming screens can be tried without the engine.

const FXI = {
  home: lu("house"),
  compare: lu("columns-2"),
  perf: lu("activity"),
  branch: lu("git-branch"),
  code: lu("code-xml"),
  image: lu("image"),
  chat: lu("message-circle"),
  folder: lu("folder"),
  bolt: lu("zap"),
  flame: lu("flame"),
  close: lu("x"),
};
const fxSvg = (k, s = 18) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${FXI[k]}</svg>`;
Object.assign(SBI, { home: FXI.home, compare: FXI.compare, perf: FXI.perf });
const fxPreview = () => !!window.__mockApi && window.pywebview.api === window.__mockApi; // true only in the browser preview, never in the real app
const fxReduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function fxPanel(id, title, html) {
  const p = document.createElement("aside"); p.className = "panel right fx"; p.id = "p-" + id;
  p.innerHTML = `<div class="p-head"><h3>${esc(title)}</h3><button class="x" data-close>✕</button></div>${html}`;
  $("app").appendChild(p); p.querySelector("[data-close]").onclick = closePanels; return p;
}
// chats carry the time they were made in their id (base 36); a branch id adds "-b" after it
const chatTime = (c) => parseInt(String(c.id).split("-")[0], 36) || 0;
function ago(t) {
  const s = Math.max(1, (Date.now() - t) / 1000);
  if (s < 90) return "just now"; if (s < 3600) return Math.round(s / 60) + " min ago"; if (s < 86400) return Math.round(s / 3600) + " h ago";
  if (s < 86400 * 7) return Math.round(s / 86400) + " d ago"; return new Date(t).toLocaleDateString("en", { month: "short", day: "numeric" });
}
function fxCount(el, to, fmt, ms = 800) {
  if (!el) return; if (fxReduced() || !to) { el.textContent = fmt(to); return; }
  const t0 = performance.now(), f = (now) => { const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 4); el.textContent = fmt(to * e); if (k < 1) requestAnimationFrame(f); else el.textContent = fmt(to); };
  requestAnimationFrame(f);
}
async function fxActiveModel() { try { return await api().get_status(); } catch (e) { return {}; } }

// ---------- a pretend model server, only in the browser preview ----------
if (fxPreview()) {
  const real = window.fetch.bind(window);
  const speedFor = (name) => (/1\.7B|4B|mini|tiny|Flash/i.test(name) ? 9 : /27B/i.test(name) ? 38 : 22); // ms per token
  window.fetch = function (url, opts) {
    if (!fxPreview() || !/127\.0\.0\.1:\d+\/v1\/chat\/completions/.test(String(url)) || !opts || !opts.body) return real(url, opts);
    const sig = opts.signal; let name = "";
    try { const b = JSON.parse(opts.body); if (b && b.stream === false) return Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content: "- The user is fixing tests in the shop project.\n- The add function was subtracting; it was changed to add.\n- Open: run the full suite again." } }], timings: { predicted_n: 40, predicted_per_second: 30 } }), { status: 200, headers: { "Content-Type": "application/json" } })); } catch (e) {}
    return api().get_status().then((s) => {
      name = s.model || ""; const per = speedFor(name), enc = new TextEncoder();
      const words = `This is a preview answer from ${name || "the model"}. A real model would write something useful here. It streams a word at a time so you can see the speed, the first-token wait and the totals update live.`.split(" ");
      let i = 0, t0 = performance.now();
      const stream = new ReadableStream({
        async start(ctl) {
          await new Promise((r) => setTimeout(r, 160 + per * 6));
          for (; i < words.length * 2; i++) {
            if (sig && sig.aborted) break;
            ctl.enqueue(enc.encode("data: " + JSON.stringify({ choices: [{ delta: { content: words[i % words.length] + " " } }] }) + "\n\n"));
            await new Promise((r) => setTimeout(r, per * 3));
          }
          const n = i * 1.3, ms = performance.now() - t0;
          ctl.enqueue(enc.encode("data: " + JSON.stringify({ choices: [{ delta: {} }], timings: { predicted_n: Math.round(n), predicted_ms: ms, predicted_per_second: n / (ms / 1000), prompt_n: 24, prompt_ms: 120 } }) + "\n\n"));
          ctl.enqueue(enc.encode("data: [DONE]\n\n")); ctl.close();
        },
      });
      return new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } });
    });
  };
  if (!api().perf_status) api().perf_status = async () => ({ ok: true, ram_total: 34.2e9, ram_used: 18e9 + Math.random() * 3e8, engine_ram: 6.7e9, cpu: Math.round(18 + Math.random() * 20), disk_total: 1e12, disk_used: 6.2e11 });
}
