"use strict";
// The model viewer, redone: every file is read for family, size, compression and what it's good at, then shown with
// colour-coded quality, speed and "smarts" meters, and a clear best pick for this PC (in My models and in every repo).

// ---------- preview mock with realistic files ----------
{
  const a = api();
  if (a.list_models && String(a.list_models).includes("mockModels")) {
    const M = (n, s, src = "downloaded", arch = "qwen3") => ({ path: "C:/m/" + n + ".gguf", name: n, size: s, source: src, kind: "chat", arch, fit: s + 1.8e9 <= 12.7e9 ? ["great", "Runs fully on your graphics card"] : s <= 12.7e9 + 17e9 ? ["ok", "Splits between graphics card and memory, slower"] : ["no", "Too big for this PC"] });
    let active = "C:/m/Qwen3.5-4B-Q4_K_M.gguf";
    const list = [M("Qwen3.5-4B-Q4_K_M", 2740937888), M("qwen2.5-coder-7b-instruct-q4_k_m", 4683073536, "downloaded", "qwen2"), M("Qwen3.8-27B-Q4_0", 16056478688),
      M("Phi-3.5-mini-instruct.IQ2_XS", 1153037024, "downloaded", "phi3"), M("mtp-Qwen3.8-Flash-Next-Q4_0", 2199652672), M("Qwen3.8-27B-Uncensored-HauhauCS-Aggressive-FastMTP-32K", 903453952),
      M("Qwen3-1.7B-BF16", 3447349568), M("BODDA-1", 5.6e9, "bundled")];
    a.list_models = async () => ({ models: list, active });
    a.switch_model = async (p) => ((active = p), { ok: true });
    a.search_models = async () => ({ ok: true, results: [
      { id: "HauhauCS/Qwen3.5-4B-Uncensored-HauhauCS-Aggressive", downloads: 412000, likes: 310 }, { id: "lmstudio-community/Qwen3.5-4B-GGUF", downloads: 257000, likes: 88 },
      { id: "ggml-org/Qwen3.5-4B-GGUF", downloads: 193000, likes: 40, vision: true }, { id: "mradermacher/DeepSeek-V4-Pro-Qwen3.5-4B-UNCENSORED-heretic-GGUF", downloads: 189000, likes: 61 },
      { id: "unsloth/Qwen2.5-Coder-14B-Instruct-GGUF", downloads: 98000, likes: 120, gated: false }] });
    const fit = (s) => (s + 1.8e9 <= 12.7e9 ? ["great", "Runs fully on your graphics card"] : ["ok", "Splits between graphics card and memory, slower"]);
    a.repo_files = async (id) => ({ ok: true, files: ["IQ2_XS:1.6", "Q2_K:1.96", "Q3_K_M:2.32", "IQ4_XS:2.59", "Q4_K_M:2.71", "Q5_K_M:3.1", "Q6_K:3.46", "Q8_0:4.48", "BF16:8.4", "mmproj-F16:0.67"]
      .map((x) => { const [q, g] = x.split(":"); const s = +g * 1e9; return { name: (q.startsWith("mmproj") ? "" : id.split("/")[1].replace(/-GGUF$/, "") + "-") + q + ".gguf", size: s, fit: fit(s) }; }) });
  }
}

// ---------- reading a model file name ----------
const QTIERS = [
  { max: 3, key: "rough", label: "Rough", color: "#ff7a6b", q: 1, say: "Squeezed very hard. Expect mistakes, loops and nonsense" },
  { max: 4, key: "okay", label: "Okay", color: "#ffb547", q: 2, say: "Noticeably weaker than the original" },
  { max: 5, key: "balanced", label: "Balanced", color: "#5fd88f", q: 3, say: "Small and smart. The sweet spot for most PCs" },
  { max: 7, key: "high", label: "High", color: "#2fc9d6", q: 4, say: "Very close to the original, a bit bigger" },
  { max: 9, key: "near", label: "Near perfect", color: "#4aa3ff", q: 5, say: "Almost no loss, about twice the size of Q4" },
  { max: 99, key: "full", label: "Uncompressed", color: "#9a86ff", q: 5, say: "Full size. Big and slow for very little gain" },
];
const FAMILIES = [
  [/deepseek/i, "DeepSeek", "#4aa3ff"], [/qwen|qwq/i, "Qwen", "#9a86ff"], [/llama/i, "Llama", "#ff7a6b"], [/gemma/i, "Gemma", "#2fc9d6"],
  [/phi/i, "Phi", "#5fd88f"], [/mistral|ministral|magistral|devstral|mixtral/i, "Mistral", "#ffb547"], [/gpt-oss/i, "GPT-OSS", "#c7e04a"],
  [/granite/i, "Granite", "#4aa3ff"], [/smol/i, "SmolLM", "#ffb547"], [/bodda/i, "BODDA", "#c7e04a"],
];
function quantOf(n) {
  const all = [...n.matchAll(/(?:^|[-_.\s])((?:UD-)?I?Q\d(?:_[A-Z0-9]+)*|BF16|F16|F32|MXFP4)(?=$|[-_.\s])/gi)];
  if (!all.length) return null;
  const q = all.at(-1)[1].toUpperCase().replace(/^UD-/, "");
  const bits = q === "F32" ? 32 : /F16$/.test(q) ? 16 : q === "MXFP4" ? 4.25 : q.startsWith("IQ1") ? 1.7 : (+q.match(/\d/)[0]) + 0.5;
  return { q, bits, tier: QTIERS.find((t) => bits < t.max) };
}
function parseModel(rawName, size, extra = {}) {
  const n = rawName.replace(/\.gguf$/i, ""), low = n.toLowerCase();
  const fam = FAMILIES.find((f) => f[0].test(n)) || [null, "Other", "#a3a3a3"];
  const pm = n.match(/(?:^|[-_.\sx])(\d+(?:\.\d+)?)\s*[Bb](?=$|[-_.\s])/), params = pm ? +pm[1] : /bodda/i.test(n) ? 9 : /phi-?[34](\.5)?-?mini/i.test(n) ? 3.8 : /phi-?[34](\.5)?-?medium/i.test(n) ? 14 : null;
  const act = n.match(/[-_]A(\d+(?:\.\d+)?)B(?=$|[-_.])/i);
  const quant = quantOf(n);
  const bpp = params && size ? (size * 8) / (params * 1e9) : null;
  const projector = /mmproj/i.test(n);
  const helper = projector || /^mtp[-_]|[-_]draft|nextn/i.test(n) || (bpp != null && bpp < 1.4);
  const flags = [];
  if (/coder|code|devstral/i.test(n)) flags.push(["code", "Code"]);
  if (/uncensored|abliterated|heretic|aggressive/i.test(n)) flags.push(["unc", "Uncensored"]);
  if (extra.vision || /[-_]vl[-_]|vision|omni/i.test(low)) flags.push(["vis", "Sees images"]);
  if (/r1|reason|think|qwq/i.test(n)) flags.push(["think", "Reasoning"]);
  if (act) flags.push(["moe", "Mixture of experts · " + act[1] + "B active"]);
  // a readable name: drop the compression, file noise and separators
  let pretty = n.replace(/^mtp[-_]/i, "").replace(quant ? new RegExp("[-_.\\s]*(UD-)?" + quant.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i") : /$^/, "")
    .replace(/[-_.]?(GGUF|instruct|it|chat)(?=$|[-_.])/gi, "").replace(/[-_]+/g, " ").replace(/\.(?=\D)/g, " ").replace(/\s+/g, " ").trim();
  pretty = pretty.replace(/\b(\d+(?:\.\d+)?)b\b/gi, "$1B").replace(/^./, (c) => c.toUpperCase()).replace(/\b(qwen|llama|gemma|phi|mistral|deepseek|coder)/gi, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase());
  const smarts = params == null ? 0 : params < 2 ? 1 : params < 5 ? 2 : params < 10 ? 3 : params < 20 ? 4 : 5;
  return { name: n, pretty: pretty || n, fam: fam[1], color: fam[2], params, quant, helper, projector, flags, smarts, size };
}
const FIT = { great: { label: "Runs fast on your graphics card", short: "Fast", color: "#5fd88f", s: 5 }, ok: { label: "Splits between graphics card and memory", short: "Slower", color: "#ffb547", s: 2 },
  slow: { label: "Processor only, slow", short: "Slow", color: "#ff9f5a", s: 1 }, no: { label: "Too big for this PC", short: "Won't run", color: "#ff7a6b", s: 0 }, unknown: { label: "Size unknown", short: "?", color: "#6e6e6e", s: 0 } };
const fitOf = (f) => FIT[(f && f[0]) || "unknown"] || FIT.unknown;
function speedScore(p, f) { const s = fitOf(f).s; if (s < 5) return s; return p.size < 3.2e9 ? 5 : p.size < 6.5e9 ? 4 : 3; }
function meter(label, val, color, title) {
  return `<span class="mv-meter" title="${esc(title || "")}"><span class="mv-ml">${label}</span><span class="mv-dots">${[1, 2, 3, 4, 5].map((i) => `<i style="${i <= val ? "background:" + color : ""}"></i>`).join("")}</span></span>`;
}
const quantChip = (q) => (q ? `<span class="mv-q" style="--c:${q.tier.color}" title="${esc(q.tier.say)}">${esc(q.q)}<b>${q.tier.label}</b></span>` : "");
const famAvatar = (p) => `<span class="mv-av" style="--c:${p.color}">${esc(p.fam === "Other" ? (p.pretty[0] || "?") : p.fam.slice(0, 2))}</span>`;
const flagChips = (p) => p.flags.map(([k, l]) => `<span class="mv-flag f-${k}">${esc(l)}</span>`).join("");
// how good a usable model is on this PC: bigger and less squeezed is smarter, but it has to run well
function pcScore(p, fit) {
  if (p.helper || !p.quant && !p.params) return -1;
  const f = fitOf(fit).s; if (f === 0) return -1;
  return p.smarts * 3 + (p.quant ? p.quant.tier.q : 3) * 2 - (f < 5 ? 6 : 0) + (p.quant && p.quant.tier.q === 1 ? -6 : 0);
}

// ---------- My models ----------
refreshModels = async function () {
  const { models, active } = await api().list_models(), el = $("model-list");
  const rows = models.map((m) => {
    const p = parseModel(m.name, m.size), notChat = m.kind && m.kind !== "chat";
    const broken = notChat || p.helper;
    return { m, p, notChat, broken, score: broken ? -1 : pcScore(p, m.fit), on: m.path === active };
  });
  const usable = rows.filter((r) => r.score >= 0).sort((a, b) => b.score - a.score);
  const best = usable[0], bestCode = usable.find((r) => r.p.flags.some((f) => f[0] === "code"));
  rows.sort((a, b) => (b.on - a.on) || ((b.score >= 0) - (a.score >= 0)) || (b.score - a.score));
  let html = "";
  if (!models.length) html = `<div class="mv-empty"><b>No models yet</b><span>Open Browse online and download one. Qwen3.5 4B is a good first pick.</span></div>`;
  else if (best) html += `<div class="mv-best" style="--c:${best.p.color}"><span class="mv-crown">★</span><span class="mv-best-t"><span class="dim small">Best on this PC</span><b>${esc(best.p.pretty)}</b><span class="dim small">${esc(bestWhy(best))}</span></span>${best.on ? '<span class="mv-inuse">In use</span>' : '<button class="btn go mv-load-best">Use it</button>'}</div>`;
  html += legendHtml();
  el.innerHTML = html;
  rows.forEach((r, i) => {
    const { m, p } = r, f = fitOf(m.fit), d = document.createElement("div");
    d.className = "mv-card" + (r.on ? " on" : "") + (r.broken ? " broken" : ""); d.style.setProperty("--c", p.color); d.style.animationDelay = i * 35 + "ms";
    const tags = [];
    if (r === best) tags.push('<span class="mv-tag best">★ Best on this PC</span>');
    if (r === bestCode && r !== best) tags.push('<span class="mv-tag code">Best for code</span>');
    const why = r.notChat ? (m.kind === "partial" ? "Part of this model is missing. Download it again from Browse online to finish it." : m.kind === "image" ? "Makes pictures, not a chat model. Use it from Image models." : "Damaged or not a model file.")
      : p.projector ? "Vision add-on file. It goes with a model and can't chat on its own."
      : p.helper ? "Helper file, not a chat model. It speeds up a bigger model and can't run on its own."
      : p.quant && p.quant.tier.q === 1 ? "Squeezed too hard to think straight. Expect garbage and loops; pick another file of this model." : "";
    d.innerHTML = `<div class="mv-top">${famAvatar(p)}<div class="mv-title"><div class="mv-name">${esc(p.pretty)}${tags.join("")}</div>
        <div class="mv-sub">${esc(p.fam)}${p.params ? " · " + p.params + "B" : ""}${m.arch ? " · " + esc(m.arch) : ""} · ${gb(m.size)}${m.source === "bundled" ? " · came with Orlune" : ""}</div></div>
        <div class="mv-act">${r.on ? '<span class="mv-inuse">In use</span>' : r.broken ? "" : '<button class="btn go mv-load">Load</button>'}</div></div>
      ${r.broken ? `<div class="mv-warn">${esc(why)}</div>` : `
      <div class="mv-meters">${meter("Smarts", p.smarts, "#9a86ff", p.params ? p.params + " billion parameters" : "")}${p.quant ? meter("Quality", p.quant.tier.q, p.quant.tier.color, p.quant.tier.say) : ""}${meter("Speed", speedScore(p, m.fit), f.color, f.label)}</div>
      <div class="mv-row">${quantChip(p.quant)}<span class="mv-fit" style="--c:${f.color}">${esc(f.label)}</span>${flagChips(p)}</div>
      ${why ? `<div class="mv-warn soft">${esc(why)}</div>` : ""}`}
      <div class="mv-foot"><span class="mv-file" title="${esc(m.path)}">${esc(m.name)}.gguf</span>${m.source === "downloaded" ? '<button class="mv-hd"></button>' : ""}</div>`;
    d.querySelector(".mv-load")?.addEventListener("click", () => switchModel(m));
    const hb = d.querySelector(".mv-hd");
    if (hb) holdDelete(hb, { disabled: r.on, why: "In use. Switch to another model first.", onConfirm: async () => { const ok = await uninstallModel(m, d); if (ok) refreshModels(); return ok; } });
    el.appendChild(d);
  });
  el.querySelector(".mv-load-best")?.addEventListener("click", () => switchModel(best.m));
  wireLegend(el);
};
function bestWhy(r) {
  const p = r.p, bits = [];
  if (p.params) bits.push(p.params + "B, the smartest that runs fast here");
  if (p.quant) bits.push(p.quant.tier.label.toLowerCase() + " quality");
  return bits.join(" · ") || "Runs well on your PC";
}
function legendHtml() {
  return `<details class="mv-legend"><summary>How to read these</summary><div class="mv-lg">
    <p><b>Smarts</b> is the model's size in billions of parameters (the "4B" or "27B" in the name). Bigger knows more and reasons better, but needs more memory.</p>
    <p><b>Quality</b> is how hard the file was compressed (the "Q4_K_M" part). Lower numbers are smaller but dumber:</p>
    <div class="mv-scale">${QTIERS.map((t) => `<span style="--c:${t.color}"><i></i><b>${t.label}</b><em>${{ rough: "Q2, IQ2", okay: "Q3, IQ3", balanced: "Q4_K_M ★", high: "Q5, Q6", near: "Q8", full: "F16, BF16" }[t.key]}</em></span>`).join("")}</div>
    <p><b>Speed</b> depends on whether the whole file fits on your graphics card. Green runs fast; amber spills into normal memory and gets several times slower.</p>
    <p>Rule of thumb: pick the <b>biggest model</b> whose <b>Q4_K_M</b> file still runs fast on your graphics card.</p></div></details>`;
}
function wireLegend(root) {
  const d = root.querySelector(".mv-legend"); if (!d) return;
  try { d.open = localStorage.getItem("mv-legend") === "1"; } catch (e) {}
  d.ontoggle = () => { try { localStorage.setItem("mv-legend", d.open ? "1" : "0"); } catch (e) {} };
}

// ---------- Browse online ----------
function pickBestFile(files) {
  const ok = files.map((x) => ({ x, p: parseModel(x.name, x.size), f: fitOf(x.fit).s })).filter((r) => !r.p.helper && r.p.quant);
  const fast = ok.filter((r) => r.f === 5 && r.p.quant.bits <= 7);
  const pool = fast.length ? fast : ok.filter((r) => r.f >= 2 && r.p.quant.bits >= 4 && r.p.quant.bits < 6);
  pool.sort((a, b) => b.p.quant.bits - a.p.quant.bits || (/K_M/.test(b.p.quant.q) - /K_M/.test(a.p.quant.q)));
  // between equally good files, Q4_K_M/Q5_K_M beat plain or IQ variants
  return pool[0] ? pool[0].x : null;
}
searchWeb = async function (q) {
  const el = $("web-list"); el.innerHTML = `<div class="mv-empty"><span>Searching Hugging Face<span class="dots"></span></span></div>`;
  const r = await api().search_models(q);
  if (!r.ok) { el.innerHTML = `<div class="mv-empty err"><span>${esc(r.error)}</span></div>`; return; }
  el.innerHTML = r.results.length ? legendHtml() : `<div class="mv-empty"><b>Nothing found</b><span>Try a family name like qwen, llama or gemma.</span></div>`;
  wireLegend(el);
  r.results.forEach((m, i) => {
    const [owner, repo] = m.id.split("/"), p = parseModel(repo || m.id, 0, { vision: m.vision });
    const d = document.createElement("div"); d.className = "mv-card repo"; d.style.setProperty("--c", p.color); d.style.animationDelay = i * 35 + "ms";
    d.innerHTML = `<button class="mv-top mv-head">${famAvatar(p)}<div class="mv-title"><div class="mv-name">${esc(p.pretty)}</div>
        <div class="mv-sub"><span class="mv-owner">${esc(owner)}</span>${p.params ? " · " + p.params + "B" : ""} · ↓ ${fmtN(m.downloads)}${m.likes ? " · ♥ " + fmtN(m.likes) : ""}${m.gated ? " · login needed" : ""}</div>
        <div class="mv-row">${flagChips(p)}${p.params ? meter("Smarts", p.smarts, "#9a86ff", p.params + " billion parameters") : ""}</div></div>
        <span class="mv-chev">${svgI('<path d="m9 6 6 6-6 6"/>', 16)}</span></button><div class="mv-files"></div>`;
    d.querySelector(".mv-head").onclick = () => openRepo(d, m);
    el.appendChild(d);
  });
};
async function openRepo(d, m) {
  d.classList.toggle("open"); const fl = d.querySelector(".mv-files"); if (fl.dataset.loaded) return;
  fl.innerHTML = `<div class="dim small mv-pad">Reading the files<span class="dots"></span></div>`;
  const f = await api().repo_files(m.id);
  if (!f.ok) { fl.innerHTML = `<div class="msg-err small mv-pad">${esc(f.error)}</div>`; return; }
  fl.dataset.loaded = 1;
  if (!f.files.length) { fl.innerHTML = `<div class="dim small mv-pad">No single-file GGUFs here. Try another uploader of this model.</div>`; return; }
  const best = pickBestFile(f.files);
  const files = f.files.map((x) => ({ x, p: parseModel(x.name, x.size) })).sort((a, b) => (a.p.helper - b.p.helper) || ((a.p.quant?.bits || 99) - (b.p.quant?.bits || 99)) || a.x.size - b.x.size);
  fl.innerHTML = best ? `<div class="mv-pick"><span class="mv-crown">★</span><span>Best for your PC: <b>${esc(quantOf(best.name.replace(/\.gguf$/i, ""))?.q || best.name)}</b>, ${gb(best.size)}. The highest quality that still runs fast on your graphics card.</span></div>`
    : `<div class="mv-pick warn"><span>None of these run fast on this PC. A smaller model will feel much better.</span></div>`;
  files.forEach(({ x, p }) => {
    const fi = fitOf(x.fit), isBest = x === best, row = document.createElement("div");
    row.className = "mv-file-row" + (isBest ? " best" : "") + (p.helper ? " helper" : "");
    row.innerHTML = `<span class="mv-fq">${p.quant ? quantChip(p.quant) : `<span class="mv-q" style="--c:#6e6e6e">${p.projector ? "Vision add-on" : "File"}</span>`}</span>
      <span class="mv-fm">${p.helper ? `<span class="dim small">${p.projector ? "Lets the model see images. Download with a model, not alone." : "Helper file, not a chat model"}</span>` : (p.quant ? meter("Quality", p.quant.tier.q, p.quant.tier.color, p.quant.tier.say) : "") + `<span class="mv-fit sm" style="--c:${fi.color}" title="${esc(fi.label)}">${esc(fi.short)}</span>`}</span>
      <span class="mv-fname" title="${esc(x.name)}">${esc(x.name)}</span>
      <span class="mv-fs">${gb(x.size)}</span>
      <button class="btn ${isBest ? "go" : ""} mv-get">${isBest ? "★ Download" : "Download"}</button>`;
    row.querySelector(".mv-get").onclick = async () => { const r = await api().start_download(m.id, x.name); r.ok ? (toast("Downloading " + x.name), pollDownload()) : toast(r.error); };
    fl.appendChild(row);
  });
}

// ---------- picked for you (top of Browse) ----------
refreshRec = async function () {
  const { models } = await api().recommendations(), el = $("rec"); let busy = false;
  el.innerHTML = `<div class="mv-sec">Picked for you and this PC</div>`;
  models.forEach((m) => {
    const p = parseModel(m.file || m.name, m.size), dl = m.download, pct = dl && dl.total ? Math.floor((dl.done / dl.total) * 100) : 0, f = fitOf(m.fit);
    if (dl && dl.active) busy = true;
    const d = document.createElement("div"); d.className = "mv-card rec" + (m.for_you ? " foryou" : ""); d.style.setProperty("--c", p.color);
    d.innerHTML = `<div class="mv-top">${famAvatar(p)}<div class="mv-title"><div class="mv-name">${esc(m.name)}${m.for_you ? '<span class="mv-tag best">For you</span>' : ""}</div>
        <div class="mv-sub">${esc(m.about)}</div></div>
        <div class="mv-act">${dl && dl.active ? "" : m.installed ? '<span class="mv-inuse">Installed</span>' : `<button class="btn go get">Download</button>`}</div></div>
      <div class="mv-meters">${meter("Smarts", p.smarts, "#9a86ff")}${p.quant ? meter("Quality", p.quant.tier.q, p.quant.tier.color, p.quant.tier.say) : ""}${meter("Speed", speedScore(p, m.fit), f.color, f.label)}</div>
      <div class="mv-row">${quantChip(p.quant)}<span class="mv-fit" style="--c:${f.color}">${esc(f.label)}</span>${flagChips(p)}<span class="dim small">${gb(m.size)}</span></div>
      ${m.why && m.why.length ? `<div class="mv-why">${esc(m.why.join(" · "))}</div>` : ""}` +
      (dl && dl.active ? `<div class="mv-prog"><div class="dl-bar"><i style="width:${pct}%"></i></div><span class="dim small">${gb(dl.done)} of ${gb(dl.total)}${dl.note ? " · " + esc(dl.note) : ""}</span><button class="btn stop cx">Cancel</button></div>` : "") +
      (dl && dl.error ? `<div class="mv-warn">${esc(dl.error)}</div>` : "");
    d.querySelector(".get")?.addEventListener("click", async () => { await api().rec_get(m.id); refreshRec(); });
    d.querySelector(".cx")?.addEventListener("click", () => api().rec_cancel(m.id));
    el.appendChild(d);
  });
  clearTimeout(recPoll);
  if (busy) recPoll = setTimeout(() => { if ($("p-models").classList.contains("on")) refreshRec(); }, 1000);
};
