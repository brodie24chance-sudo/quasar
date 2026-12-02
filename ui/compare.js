"use strict";
// Compare two models on the same prompt, side by side: each one answers in turn (only one model fits in memory at a time),
// with first-token wait, tokens, speed and total time measured for each. Your own model is loaded again at the end.

const CMP = { models: [], a: "", b: "", busy: false, ctl: null };
(function buildCompare() {
  const p = fxPanel("compare", "Compare models", `
    <p class="sub fx-lead">Ask both the same thing and see which answers faster and better. They run one after the other, and your current model comes back afterwards.</p>
    <div class="cm2-pick">
      <label><span>Model A</span><select id="cm2-a"></select></label><i class="cm2-vs">vs</i><label><span>Model B</span><select id="cm2-b"></select></label>
    </div>
    <div class="cm2-ask"><textarea id="cm2-q" rows="3" spellcheck="false" placeholder="Write one prompt for both models"></textarea>
      <div class="cm2-bar"><span id="cm2-think" class="sub small"></span><span class="spacer"></span><button class="btn go" id="cm2-run" type="button">Run comparison</button></div></div>
    <div class="cm2-cols" id="cm2-cols" hidden>
      <section class="cm2-col" id="cm2-ca"><header><b></b><em></em></header><div class="cm2-out"></div><footer></footer></section>
      <section class="cm2-col" id="cm2-cb"><header><b></b><em></em></header><div class="cm2-out"></div><footer></footer></section>
    </div>
    <div class="cm2-verdict" id="cm2-verdict" hidden></div>`);
  $("cm2-run").onclick = () => (CMP.busy ? cmpStop() : cmpRun());
  $("cm2-q").addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (!CMP.busy) cmpRun(); } });
})();
const baseOpenPanelCP2 = openPanel;
openPanel = function (name) { baseOpenPanelCP2(name); if (name === "compare") cmpOpen(); };

async function cmpOpen() {
  const r = await api().list_models(); CMP.models = (r.models || []).filter((m) => m.kind !== "image" && !parseModel(m.name, m.size).helper);
  const active = r.active, opts = CMP.models.map((m) => `<option value="${esc(m.path)}">${esc(parseModel(m.name, m.size).pretty)} · ${gb(m.size)}</option>`).join("");
  $("cm2-a").innerHTML = opts; $("cm2-b").innerHTML = opts;
  const other = CMP.models.find((m) => m.path !== active) || CMP.models[0];
  if (!CMP.busy) { $("cm2-a").value = active || (CMP.models[0] || {}).path; $("cm2-b").value = (other || {}).path; }
  $("cm2-think").textContent = "Thinking: " + (typeof MODES !== "undefined" ? MODES[modeKey()].label : "High");
  $("cm2-q").focus();
}
function cmpName(path) { const m = CMP.models.find((x) => x.path === path); return m ? parseModel(m.name, m.size).pretty : path; }
async function cmpWaitFor(path) {
  for (let i = 0; i < 600; i++) {
    if (CMP.ctl.signal.aborted) throw new Error("stopped");
    let s = {}, active = ""; try { s = await api().get_status(); active = (await api().list_models()).active; } catch (e) {}
    if (s.state === "error") throw new Error(s.message || "The model could not load");
    if (s.state === "ready" && active === path) { port = s.port; setChip(s); return; }
    await sleep(500);
  }
  throw new Error("The model took too long to load");
}
function cmpCol(id, name, size) {
  const c = $(id); c.querySelector("b").textContent = name; c.querySelector("em").textContent = size; c.className = "cm2-col";
  c.querySelector(".cm2-out").textContent = ""; c.querySelector("footer").innerHTML = ""; return c;
}
async function cmpAsk(col, prompt) {
  const out = col.querySelector(".cm2-out"), foot = col.querySelector("footer");
  const t0 = performance.now(); let first = 0, text = "", reason = "", chunks = 0, timings = null;
  col.classList.add("live"); out.innerHTML = '<span class="cm2-wait">Waiting for the first word…</span>';
  const mode = typeof curMode === "function" ? curMode() : { think: true, max: 4096 };
  const r = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: "POST", headers: { "Content-Type": "application/json" }, signal: CMP.ctl.signal,
    body: JSON.stringify({ stream: true, temperature: +state.settings.temperature || 0.7, max_tokens: Math.min(900, mode.max || 900), chat_template_kwargs: { enable_thinking: !!mode.think },
      messages: [{ role: "system", content: state.settings.system || "You are a helpful assistant." }, { role: "user", content: prompt }] }) });
  if (!r.ok) throw new Error("The model answered " + r.status);
  const reader = r.body.getReader(), dec = new TextDecoder(); let buf = "";
  const stats = () => {
    const secs = (performance.now() - t0) / 1000, tps = chunks && first ? chunks / Math.max(0.05, (performance.now() - first) / 1000) : 0;
    foot.innerHTML = `<span><b>${first ? Math.round(first - t0) : "-"}</b> ms first word</span><span><b>${timings ? timings.predicted_n : chunks}</b> tokens</span><span><b>${(timings && timings.predicted_per_second ? timings.predicted_per_second : tps).toFixed(1)}</b> a second</span><span><b>${secs.toFixed(1)}</b> s</span>`;
  };
  for (;;) {
    const { done, value } = await reader.read(); if (done) break; buf += dec.decode(value, { stream: true }); let i;
    while ((i = buf.indexOf("\n")) !== -1) {
      const ln = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!ln.startsWith("data:") || ln.slice(5).trim() === "[DONE]") continue;
      try { const j = JSON.parse(ln.slice(5)); if (j.timings) timings = j.timings; const d = j.choices?.[0]?.delta || {};
        if (d.content || d.reasoning_content) { if (!first) first = performance.now(); chunks++; }
        if (d.content) text += d.content; if (d.reasoning_content) reason += d.reasoning_content; } catch (e) {}
    }
    out.textContent = text || (reason ? "Thinking…" : ""); if (!text && !reason) out.innerHTML = '<span class="cm2-wait">Waiting for the first word…</span>';
    stats(); out.scrollTop = out.scrollHeight;
  }
  col.classList.remove("live"); stats();
  const secs = (performance.now() - t0) / 1000, tps = timings && timings.predicted_per_second ? timings.predicted_per_second : chunks / Math.max(0.05, (performance.now() - first) / 1000);
  return { tps, first: first ? first - t0 : 0, secs, tokens: timings ? timings.predicted_n : chunks };
}
async function cmpRun() {
  const q = $("cm2-q").value.trim(); if (!q) return toast("Write a prompt first");
  if (generating) return toast("Wait for the reply to finish first");
  const a = $("cm2-a").value, b = $("cm2-b").value; if (!a || !b) return toast("Pick two models");
  if (a === b) return toast("Pick two different models");
  const start = (await api().list_models()).active;
  CMP.busy = true; CMP.ctl = new AbortController(); abortCtl = CMP.ctl; setGenerating(true);
  $("cm2-run").textContent = "Stop"; $("cm2-run").classList.add("stop"); $("cm2-verdict").hidden = true; $("cm2-cols").hidden = false;
  const ma = CMP.models.find((x) => x.path === a), mb = CMP.models.find((x) => x.path === b);
  const ca = cmpCol("cm2-ca", cmpName(a), gb(ma.size)), cb = cmpCol("cm2-cb", cmpName(b), gb(mb.size));
  const res = {};
  try {
    for (const [side, path, col] of [["a", a, ca], ["b", b, cb]]) {
      const s = await fxActiveModel(), cur0 = (await api().list_models()).active;
      if (!(cur0 === path && s.state === "ready")) {
        col.classList.add("loading"); col.querySelector(".cm2-out").innerHTML = '<span class="cm2-wait">Loading this model…</span>';
        await api().switch_model(path); await cmpWaitFor(path); col.classList.remove("loading");
      }
      res[side] = await cmpAsk(col, q);
    }
    cmpVerdict(res, a, b);
  } catch (e) {
    if (!CMP.ctl.signal.aborted) toast(String(e.message || e)); [ca, cb].forEach((c) => c.classList.remove("live", "loading"));
  } finally {
    CMP.busy = false; setGenerating(false); $("cm2-run").textContent = "Run comparison"; $("cm2-run").classList.remove("stop");
    if (start && start !== (await api().list_models()).active) {
      toast("Loading " + cmpName(start) + " again…"); try { await api().switch_model(start); CMP.ctl = new AbortController(); await cmpWaitFor(start); } catch (e) {}
    }
  }
}
function cmpStop() { if (CMP.ctl) CMP.ctl.abort(); }
function cmpVerdict(r, a, b) {
  if (!r.a || !r.b) return;
  const fast = r.a.tps >= r.b.tps ? "a" : "b", win = r[fast], lose = r[fast === "a" ? "b" : "a"], f = lose.tps ? win.tps / lose.tps : 1;
  $("cm2-c" + fast).classList.add("win");
  const v = $("cm2-verdict"); v.hidden = false;
  v.innerHTML = `<b>${esc(cmpName(fast === "a" ? a : b))}</b> was ${f >= 1.05 ? `<b>${f.toFixed(1)}× faster</b>` : "about the same speed"} (${win.tps.toFixed(1)} against ${lose.tps.toFixed(1)} tokens a second). Read both answers to judge which one you prefer.`;
}
const basePaletteActionsCP2 = paletteActions;
paletteActions = function () { const A = basePaletteActionsCP2(); A.push({ label: "Compare two models", hint: "", kind: "action", run: () => openPanel("compare") }); return A; };
