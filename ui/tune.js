"use strict";
// Tune for this PC: a one-time speed test of the loaded model at a few context sizes (it picks the biggest one that stays
// fast), and a button in the Models panel that finds the best recommended model that fits this PC and offers to get it.

if (fxPreview() && !api().tune_status) {
  let t = { active: false, step: "", results: [], error: "", done: false, pick: 0 }, run = 0;
  api().tune_start = async () => { t = { active: true, step: "Testing a 8k context", results: [], error: "", done: false, pick: 0 }; const rs = [{ ctx: 8192, ok: true, read: 410, gen: 44 }, { ctx: 16384, ok: true, read: 395, gen: 42.5 }, { ctx: 32768, ok: true, read: 280, gen: 24 }]; rs.forEach((r, i) => setTimeout(() => { t.results.push(r); t.step = i < 2 ? `Testing a ${[16, 32][i]}k context` : ""; if (i === 2) { t.active = false; t.done = true; t.pick = 16384; } }, 1200 * (i + 1))); return { ok: true }; };
  api().tune_status = async () => ({ ...t, tuned: t.pick || null });
}

(function build() {
  if (typeof settingsGroup !== "function") return;
  const card = settingsGroup("Tune for this PC", "Tests the loaded model at a few context sizes and keeps the biggest one that stays fast. It unloads the model for a minute or two while it runs.");
  card.id = "tune-card";
  card.innerHTML = `<div class="mem-i"><span><b>Speed test</b><span class="dim small" style="display:block" id="tune-msg">Best for a model you use every day. Run it once per model.</span></span><span class="sch-acts"><button class="btn" id="tune-go" type="button">Run the speed test</button></span></div><div id="tune-res" class="tune-res"></div>`;
  $("tune-go").onclick = tuneRun; tunePaint();
})();
let tuneTimer = 0;
async function tuneRun() {
  if (generating) return toast("Wait for the reply to finish first");
  if (!confirm("Run the speed test?\n\nOrlune unloads your model for a minute or two, tests it at 8k, 16k and 32k context, then loads it again with the best size. You can't chat while it runs.")) return;
  const r = await api().tune_start(); if (!r.ok) return toast(r.error || "Could not start the test");
  $("tune-go").disabled = true; clearInterval(tuneTimer); tuneTimer = setInterval(tunePaint, 900); tunePaint();
}
async function tunePaint() {
  let s; try { s = await api().tune_status(); } catch (e) { return; }
  const msg = $("tune-msg"), res = $("tune-res"); if (!msg) return;
  $("tune-go").disabled = !!s.active;
  if (s.active) msg.textContent = (s.step || "Working") + "… " + (s.model ? "(" + s.model.replace(/\.gguf$/i, "") + ")" : "");
  else if (s.error && s.done) msg.textContent = "The test could not finish: " + s.error;
  else if (s.done && s.pick) { msg.textContent = `Done. Orlune will use a ${s.pick / 1024}k context for this model.`; }
  else if (s.tuned) msg.textContent = `This model is tuned: ${s.tuned / 1024}k context.`;
  const rows = s.results || [];
  res.innerHTML = rows.length ? `<table><tr><th>Context</th><th>Reads a prompt</th><th>Writes</th><th></th></tr>${rows.map((r) => `<tr class="${s.pick === r.ctx ? "pick" : ""}"><td>${r.ctx / 1024}k</td><td>${r.ok ? r.read + " tokens/s" : "failed"}</td><td>${r.ok ? r.gen + " tokens/s" : ""}</td><td>${s.pick === r.ctx ? "chosen" : ""}</td></tr>`).join("")}</table>` : "";
  if (!s.active && tuneTimer) { clearInterval(tuneTimer); tuneTimer = 0; if (s.done) { api().get_status().then((st) => setChip(st)); toast(s.error ? "Speed test stopped" : "Speed test finished"); } }
}
// ---------- the best model for this PC ----------
(function () {
  const head = document.querySelector("#p-models .p-head"); if (!head) return;
  const b = document.createElement("button"); b.id = "best-get"; b.type = "button"; b.className = "btn"; b.textContent = "Get the best model for this PC"; b.style.marginLeft = "auto"; b.style.marginRight = "10px";
  head.querySelector("h3").after(b); b.onclick = bestGet;
})();
async function bestGet() {
  const b = $("best-get"); b.disabled = true; b.textContent = "Looking…";
  try {
    const r = await api().recommendations(), list = (r.models || []).filter((m) => !m.installed && !(m.download && m.download.active));
    const fit = (m) => (m.fit && m.fit[0]) || "unknown", great = list.filter((m) => fit(m) === "great").sort((a, c) => (c.for_you - a.for_you) || (c.size - a.size));
    const pick = great[0] || list.filter((m) => fit(m) === "ok").sort((a, c) => c.size - a.size)[0];
    if (!pick) return toast("You already have the best model that fits this PC");
    if (!confirm(`The best match for this PC is ${pick.name} (${gb(pick.size)}).\n\n${pick.about || ""}\n\nDownload it? It comes from Hugging Face and is checked against a fixed checksum before Orlune uses it.`)) return;
    const d = await api().rec_get(pick.id); if (d.ok) toast("Downloading " + pick.name + ". Watch it in the Downloads list.");
    else toast(d.error || "Could not start the download");
  } catch (e) { toast("Could not look up models"); } finally { b.disabled = false; b.textContent = "Get the best model for this PC"; }
}
const basePaletteActionsTU = paletteActions;
paletteActions = function () { const A = basePaletteActionsTU(); A.push({ label: "Get the best model for this PC", hint: "", kind: "action", run: () => { openPanel("models"); setTimeout(bestGet, 300); } }, { label: "Run the speed test for this model", hint: "", kind: "action", run: () => { openPanel("settings"); setTimeout(() => $("tune-card")?.scrollIntoView({ block: "center" }), 250); } }); return A; };
