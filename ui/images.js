"use strict";
// Image generation, image previews with options, and showing pictures to the model (vision).

// ---------- preview mock ----------
if (!api().image_generate) {
  const mk = (seed, w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d"), r = (n) => (Math.sin(seed * n) * 0.5 + 0.5);
    const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, `hsl(${r(1) * 360},60%,35%)`); gr.addColorStop(1, `hsl(${r(2) * 360},70%,15%)`); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9; i++) { g.fillStyle = `hsla(${r(i + 3) * 360},80%,70%,.5)`; g.beginPath(); g.arc(r(i + 7) * w, r(i + 11) * h, 20 + r(i) * 90, 0, 7); g.fill(); } return c.toDataURL("image/png"); };
  const store = {}; let step = 0, models = [{ id: "sdxl-turbo", name: "SDXL Turbo", size: 6.94e9, about: "Fast and good looking. Best with a graphics card that has 8 GB or more.", installed: true, defaults: { steps: 4, cfg: 1, width: 512, height: 512, sampler: "euler_a" } }, { id: "sd15", name: "Stable Diffusion 1.5", size: 1.76e9, about: "Small and runs on almost any PC.", installed: false, defaults: { steps: 24, cfg: 7, width: 512, height: 512, sampler: "euler_a" } }];
  Object.assign(api(), {
    image_models: async () => ({ models, downloads: {} }), image_model_get: async (id) => ((models.find((m) => m.id === id).installed = true), { ok: true }), image_model_cancel: async () => true, image_model_delete: async (id) => ((models.find((m) => m.id === id).installed = false), { ok: true }),
    image_progress: async () => ({ state: "generating", progress: step / 4, step, steps: 4 }),
    image_generate: async (o) => { if (/nude.*\b(kid|child|teen)/i.test(o.prompt)) return { ok: false, refused: true, error: "Refused: sexual or nude images involving children or anyone under 18 are never generated." };
      for (step = 0; step < 4; step++) await sleep(450); const seed = o.seed || Math.floor(Math.random() * 1e9), id = "mock" + Date.now(); store[id] = mk(seed, o.width || 512, o.height || 512); return { ok: true, id, seed, ms: 1800 }; },
    image_data: async (id) => store[id] || mk(7, 512, 512), image_save_as: async () => ({ ok: true, path: "C:/Users/you/Pictures/moku.png" }), image_copy: async () => ({ ok: true }), image_delete: async () => true,
    image_from_upload: async (d) => { const id = "up" + Date.now(); store[id] = d; return { ok: true, id }; },
    wake_text: async () => ({ state: "ready" }), vision_get: async () => ({ ok: true, ready: true }), vision_progress: async () => ({ active: false }),
  });
  const gs = api().get_status; api().get_status = async () => ({ ...(await gs()), vision: true, vision_file: true });
}

// ---------- state ----------
const IMG = { mode: false, attach: [], cache: new Map(), models: [], lb: null };
function IS() { const s = state.settings; if (!s.img) s.img = { model: "", w: 512, h: 512, steps: null, cfg: null, seed: "", neg: "", strength: 0.55 }; return s.img; }
async function imgSrc(id) { if (!IMG.cache.has(id)) IMG.cache.set(id, await api().image_data(id)); return IMG.cache.get(id); }
const curImgModel = () => IMG.models.find((m) => m.id === IS().model && m.installed) || IMG.models.find((m) => m.installed);
async function loadImgModels() { try { IMG.models = (await api().image_models()).models; } catch (e) { IMG.models = []; } return IMG.models; }
const stepsFor = (m) => IS().steps || m.defaults.steps, cfgFor = (m) => (IS().cfg ?? m.defaults.cfg);

// ---------- mode switch + options ----------
function setImageMode(on) {
  IMG.mode = !!on; const s = $("img-toggle");
  s.classList.toggle("on", IMG.mode); $("io-btn").hidden = !IMG.mode;
  $("think-toggle").hidden = IMG.mode; $("model-btn").parentElement.hidden = IMG.mode; $("ctx").hidden = IMG.mode;
  $("ps").textContent = IMG.mode ? "IMG>" : "PS>"; $("box").classList.toggle("imgmode", IMG.mode);
  $("input").placeholder = IMG.mode ? "Describe a picture" : "Message Orlune";
  if (!IMG.mode) $("img-opts").hidden = true;
  renderAttach();
  if (IMG.mode) loadImgModels().then(() => { if (!curImgModel()) { toast("Download an image model first"); openPanel("models"); setTab("imgm"); } else syncImgOpts(); });
}
$("img-toggle").onclick = () => setImageMode(!IMG.mode);
$("io-btn").onclick = (e) => { e.stopPropagation(); $("img-opts").hidden = !$("img-opts").hidden; if (!$("img-opts").hidden) syncImgOpts(); };
document.addEventListener("click", (e) => { if (!e.target.closest("#img-opts") && !e.target.closest("#io-btn")) $("img-opts").hidden = true; });
function syncImgOpts() {
  const o = IS(), m = curImgModel(); if (!m) return;
  $("io-models").innerHTML = IMG.models.filter((x) => x.installed).map((x) => `<button data-id="${x.id}" class="${x.id === m.id ? "on" : ""}">${esc(x.name)}</button>`).join("");
  $("io-models").querySelectorAll("button").forEach((b) => (b.onclick = () => { o.model = b.dataset.id; o.steps = null; o.cfg = null; save(); syncImgOpts(); }));
  $("io-size").querySelectorAll("button").forEach((b) => b.classList.toggle("on", +b.dataset.w === o.w && +b.dataset.h === o.h));
  const turbo = m.defaults.steps <= 8; $("io-steps").max = turbo ? 8 : 40; $("io-cfg").max = turbo ? 3 : 12;
  $("io-steps").value = stepsFor(m); $("io-steps-v").textContent = stepsFor(m);
  $("io-cfg").value = cfgFor(m); $("io-cfg-v").textContent = (+cfgFor(m)).toFixed(1);
  $("io-str").value = o.strength; $("io-str-v").textContent = Math.round(o.strength * 100) + "%";
  $("io-seed").value = o.seed; $("io-neg").value = o.neg;
  $("io-btn").textContent = `${m.name} · ${o.w}×${o.h} ▾`;
}
$("io-size").querySelectorAll("button").forEach((b) => (b.onclick = () => { IS().w = +b.dataset.w; IS().h = +b.dataset.h; save(); syncImgOpts(); }));
$("io-steps").oninput = (e) => { IS().steps = +e.target.value; save(); syncImgOpts(); };
$("io-cfg").oninput = (e) => { IS().cfg = +e.target.value; save(); syncImgOpts(); };
$("io-str").oninput = (e) => { IS().strength = +e.target.value; save(); syncImgOpts(); };
$("io-seed").oninput = (e) => { IS().seed = e.target.value.replace(/\D/g, ""); e.target.value = IS().seed; save(); };
$("io-dice").onclick = () => { IS().seed = ""; save(); syncImgOpts(); toast("seed: random"); };
$("io-neg").oninput = (e) => { IS().neg = e.target.value; save(); };
$("io-reset").onclick = () => { Object.assign(IS(), { steps: null, cfg: null, seed: "", neg: "", strength: 0.55, w: 512, h: 512 }); save(); syncImgOpts(); };

// ---------- attachments (paste, file picker, drag and drop) ----------
function renderAttach() {
  const el = $("attach"); el.hidden = !IMG.attach.length; el.innerHTML = "";
  IMG.attach.forEach((id, i) => {
    const d = document.createElement("div"); d.className = "att";
    d.innerHTML = `<img alt=""><button class="att-x" title="Remove">✕</button>${IMG.mode && i === 0 ? '<span class="att-tag">start image</span>' : ""}`;
    imgSrc(id).then((src) => (d.querySelector("img").src = src));
    d.querySelector(".att-x").onclick = () => { IMG.attach.splice(i, 1); renderAttach(); };
    el.appendChild(d);
  });
}
async function addImageFile(file) {
  if (!file || !file.type.startsWith("image/")) return;
  if (file.size > 25e6) return toast("That image is too large (25 MB max)");
  const data = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(file); });
  const r = await api().image_from_upload(data);
  if (!r.ok) return toast(r.error || "Could not read that image");
  IMG.cache.set(r.id, data); IMG.attach.push(r.id); renderAttach(); $("input").focus();
}
$("attach-btn").onclick = () => $("file-in").click();
$("file-in").onchange = (e) => { [...e.target.files].forEach(addImageFile); e.target.value = ""; };
$("input").addEventListener("paste", (e) => { const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith("image/")); if (files.length) { e.preventDefault(); files.forEach(addImageFile); } });
let dragDepth = 0;
window.addEventListener("dragenter", (e) => { if ([...(e.dataTransfer?.items || [])].some((i) => i.type.startsWith("image/"))) { dragDepth++; $("drop").hidden = false; } });
window.addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; $("drop").hidden = true; } });
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => { dragDepth = 0; $("drop").hidden = true; const f = [...(e.dataTransfer?.files || [])].filter((x) => x.type.startsWith("image/")); if (f.length) { e.preventDefault(); f.forEach(addImageFile); } });

// ---------- messages ----------
const baseUserNode = userNode, baseAiNode = aiNode;
userNode = function (m) {
  const d = baseUserNode(m);
  if (m.kind === "imagine") d.querySelector(".prompt").textContent = "IMG>";
  if (m.images && m.images.length) {
    const row = document.createElement("div"); row.className = "uimgs";
    m.images.forEach((id) => { const im = document.createElement("img"); im.alt = ""; imgSrc(id).then((s) => (im.src = s)); im.onclick = () => openLightbox([{ id }], 0, null); row.appendChild(im); });
    d.querySelector(".t").appendChild(row);
  }
  return d;
};
aiNode = function (m) { return m.kind === "image" ? imageNode(m) : baseAiNode(m); };

function metaText(it) { return [it.modelName, it.w + "×" + it.h, it.steps + " steps", "seed " + it.seed, (it.ms / 1000).toFixed(1) + "s", it.from ? "variation" : ""].filter(Boolean).join(" · "); }
function imageNode(m) {
  const d = document.createElement("div"); d.className = "line ai imgline"; d._m = m;
  d.innerHTML = `<div class="body"><div class="imgcard"></div></div>`; paintImage(d); return d;
}
function paintImage(node) {
  const m = node._m, card = node.querySelector(".imgcard"), it = m.items[m.sel ?? m.items.length - 1];
  const working = m.busy, ar = (m.opts.h / m.opts.w) * 100;
  let html = "";
  if (m.error && !it && !working) html += `<div class="imgerr ${m.refused ? "refused" : ""}">${esc(m.error)}</div>`;
  html += `<div class="imgwrap" style="${it || working ? "" : "display:none;"}--ar:${ar}%">` +
    (working ? `<div class="imgph"><i class="shimmer"></i><div class="ph-t"><span class="ph-w">${working === "load" ? "Loading the image model" : "Painting"}</span><span class="ph-s"></span></div><div class="ph-bar"><i></i></div></div>` : "") +
    (it ? `<img class="imgmain" alt="" ${working ? 'style="opacity:.25"' : ""}>` : "") + `</div>`;
  if (m.error && (it || working)) html += `<div class="imgerr ${m.refused ? "refused" : ""}">${esc(m.error)}</div>`;
  if (it && !working) {
    html += `<div class="imgbar">
      <button data-a="save" title="Save as PNG">Save</button><button data-a="copy" title="Copy to clipboard">Copy</button>
      <button data-a="regen" title="Same prompt, new seed">Regenerate</button><button data-a="vary" title="A close variation of this picture">Variation</button>
      <button data-a="start" title="Use as the starting image for the next picture">Use as start</button><button data-a="edit" title="Put the prompt and settings back in the box">Edit</button>
      <span class="spacer"></span><button data-a="del" class="bad" title="Delete this picture">Delete</button></div>
      <div class="imgmeta">${esc(metaText(it))}</div>`;
  }
  if (m.items.length > 1) html += `<div class="thumbs">${m.items.map((x, i) => `<button data-i="${i}" class="${i === (m.sel ?? m.items.length - 1) ? "on" : ""}"><img alt=""></button>`).join("")}</div>`;
  card.innerHTML = html;
  if (it) imgSrc(it.id).then((s) => { const im = card.querySelector(".imgmain"); if (im) { im.src = s; im.onclick = () => openLightbox(m.items, m.sel ?? m.items.length - 1, node); } });
  card.querySelectorAll(".thumbs button").forEach((b) => { imgSrc(m.items[+b.dataset.i].id).then((s) => (b.querySelector("img").src = s)); b.onclick = () => { m.sel = +b.dataset.i; save(); paintImage(node); }; });
  card.querySelectorAll(".imgbar button").forEach((b) => (b.onclick = () => imgAction(b.dataset.a, node)));
}
async function imgAction(a, node, fromLb) {
  const m = node._m, i = m.sel ?? m.items.length - 1, it = m.items[i];
  if (!it) return;
  if (a === "save") { const r = await api().image_save_as(it.id); if (r.ok) toast("Saved"); }
  else if (a === "copy") { const r = await api().image_copy(it.id); toast(r.ok ? "Copied to clipboard" : "Could not copy"); }
  else if (a === "regen") { if (fromLb) closeLightbox(); runImage(node, { seed: "" }); }
  else if (a === "vary") { if (fromLb) closeLightbox(); runImage(node, { seed: "", init: it.id, strength: Math.min(IS().strength, 0.5) }); }
  else if (a === "start") { if (fromLb) closeLightbox(); IMG.attach = [it.id]; if (!IMG.mode) setImageMode(true); else renderAttach(); $("input").value = m.opts.prompt; autosize(); $("input").focus(); toast("Starting image set. Change the prompt and send."); }
  else if (a === "edit") { if (fromLb) closeLightbox(); Object.assign(IS(), { model: m.opts.model, w: m.opts.w, h: m.opts.h, steps: m.opts.steps, cfg: m.opts.cfg, seed: String(it.seed), neg: m.opts.neg }); save(); if (!IMG.mode) setImageMode(true); $("input").value = m.opts.prompt; autosize(); syncImgOpts(); $("img-opts").hidden = false; $("input").focus(); }
  else if (a === "del") { if (!confirm("Delete this picture?")) return; if (fromLb) closeLightbox(); await api().image_delete(it.id); m.items.splice(i, 1); m.sel = Math.max(0, Math.min(i, m.items.length - 1)); if (!m.items.length) { const c = cur(); const k = c.messages.indexOf(m); if (k > 0) c.messages.splice(k - 1, 2); save(); renderMessages(); } else { save(); paintImage(node); } }
}

// ---------- generating ----------
async function runImage(node, over) {
  if (generating) return;
  const m = node._m, model = IMG.models.find((x) => x.id === m.opts.model && x.installed) || curImgModel();
  if (!model) { toast("Download an image model first"); openPanel("models"); setTab("imgm"); return; }
  m.busy = "load"; m.error = ""; m.refused = false; paintImage(node); setGenerating(true); Mascot.set("work"); scrollDown(true);
  let poll = setInterval(async () => {
    const p = await api().image_progress(); if (!node.isConnected) return;
    if (p.state === "generating" && m.busy !== "paint") { m.busy = "paint"; paintImage(node); }
    const s = node.querySelector(".ph-s"), bar = node.querySelector(".ph-bar i");
    if (s && p.steps) s.textContent = `step ${Math.min(p.step + 1, p.steps)} of ${p.steps}`;
    if (bar) bar.style.width = Math.round((p.progress || 0) * 100) + "%";
  }, 400);
  const o = { ...m.opts, ...over };
  const r = await api().image_generate({ model: model.id, prompt: o.prompt, negative: o.neg, width: o.w, height: o.h, steps: o.steps, cfg: o.cfg, seed: o.seed, init: o.init, strength: o.strength });
  clearInterval(poll); m.busy = false; setGenerating(false);
  if (r.ok) {
    m.items.push({ id: r.id, seed: r.seed, ms: r.ms, w: o.w, h: o.h, steps: o.steps, modelName: model.name, from: o.init || null });
    m.sel = m.items.length - 1; Mascot.set("idle"); Mascot.happy(); lastOutcome = "happy";
  } else { m.error = r.error; m.refused = !!r.refused; Mascot.set("idle"); Mascot.emote(r.refused ? "angry" : "hurt", 18); }
  save(); paintImage(node); scrollDown();
}
async function imagine(text) {
  const c = cur(); await loadImgModels();
  const model = curImgModel();
  if (!model) { toast("Download an image model first"); openPanel("models"); setTab("imgm"); return; }
  const o = IS(), init = IMG.attach[0] || null;
  $("input").value = ""; autosize();
  const ask = { role: "user", content: text, kind: "imagine", images: init ? [init] : [] };
  const m = { role: "assistant", kind: "image", items: [], opts: { prompt: text, model: model.id, w: o.w, h: o.h, steps: stepsFor(model), cfg: cfgFor(model), seed: o.seed, neg: o.neg, init, strength: o.strength } };
  c.messages.push(ask, m); if (c.messages.length === 2) { c.title = text.slice(0, 40); $("messages").innerHTML = ""; }
  IMG.attach = []; renderAttach();
  $("messages").appendChild(userNode(ask)); const node = imageNode(m); $("messages").appendChild(node); renderHistory(); save();
  await runImage(node, {});
}

// ---------- sending: wake the chat model, vision, image mode ----------
const baseSend = send;
async function ensureText() {
  const w = await api().wake_text();
  if (w.state !== "ready") { const ok = await waitReady("Waking up " + (lastStatus.model || "the chat model")); if (!ok) return false; }
  return true;
}
async function ensureVision() {
  let st = await api().get_status(); if (st.vision) return true;
  if (!st.vision_file) {
    const r = await api().vision_get(); if (!r.ok) { toast(r.error); return false; }
    if (!r.ready) {
      if (!confirm("Reading images needs a one-time 0.9 GB download for BODDA-1. Download it now?")) return false;
      Mascot.set("work"); $("dl-chip").hidden = false;
      for (;;) { const p = await api().vision_progress(); if (p.error) { $("dl-chip").hidden = true; Mascot.emote("hurt", 16); toast(p.error); return false; }
        if (p.finished || !p.active) break; $("dl-chip").textContent = "↓ image reading " + Math.floor((p.done / p.total) * 100) + "%"; await sleep(700); }
      $("dl-chip").hidden = true; Mascot.set("idle");
    }
  }
  return waitReady("Turning on image reading");
}
send = async function () {
  const text = $("input").value.trim();
  if (generating || !cur()) return;
  if (IMG.mode) { if (text) await imagine(text); return; }
  if (!text && !IMG.attach.length) return;
  if (!(await ensureText())) return;
  const pics = IMG.attach.slice();
  if (pics.length && !(await ensureVision())) return;
  if (!text) $("input").value = "What is in this image?";
  IMG.attach = []; renderAttach();
  const c = cur();
  if (pics.length) {  // put the pictures on the user message the moment it is added, so it renders with them
    const orig = c.messages.push;
    c.messages.push = function (...a) { if (a[0] && a[0].role === "user") { a[0].images = pics; delete c.messages.push; } return orig.apply(this, a); };
  }
  await baseSend();
  delete c.messages.push;
};
$("send").onclick = () => send();

// Chat history for the model: skip picture-making turns, attach images as the vision format expects.
const baseBuild = buildMessages;
buildMessages = async function (chat, text, reply) {
  const keep = chat.messages.filter((m) => !m.kind);
  const msgs = await baseBuild({ messages: keep }, text, reply);
  const hist = keep.slice(0, -1), off = msgs.length - hist.length, vision = (await api().get_status()).vision;
  for (let i = 0; i < hist.length; i++) {
    const ims = hist[i].images || [];
    if (!ims.length) continue;
    if (!vision) { msgs[off + i].content = (hist[i].content || "") + "\n[an image was attached, but the current model cannot see images]"; continue; }
    msgs[off + i].content = [{ type: "text", text: hist[i].content || "What is in this image?" }, ...(await Promise.all(ims.map(async (id) => ({ type: "image_url", image_url: { url: await imgSrc(id) } }))))];
  }
  return msgs;
};

// ---------- lightbox ----------
function openLightbox(items, i, node) { IMG.lb = { items, i, node }; $("lightbox").hidden = false; paintLightbox(); }
function closeLightbox() { $("lightbox").hidden = true; IMG.lb = null; }
async function paintLightbox() {
  const { items, i, node } = IMG.lb, it = items[i];
  $("lb-img").src = await imgSrc(it.id);
  $("lb-cap").textContent = it.seed ? metaText(it) + (node ? "  ·  " + node._m.opts.prompt : "") : "";
  $("lb-prev").hidden = $("lb-next").hidden = items.length < 2;
  $("lb-bar").innerHTML = node ? ["save:Save", "copy:Copy", "regen:Regenerate", "vary:Variation", "start:Use as start", "edit:Edit"].map((x) => `<button data-a="${x.split(":")[0]}">${x.split(":")[1]}</button>`).join("") : "";
  $("lb-bar").querySelectorAll("button").forEach((b) => (b.onclick = () => { node._m.sel = IMG.lb.i; imgAction(b.dataset.a, node, true); }));
}
function lbStep(d) { const lb = IMG.lb; if (!lb) return; lb.i = (lb.i + d + lb.items.length) % lb.items.length; if (lb.node) { lb.node._m.sel = lb.i; paintImage(lb.node); save(); } paintLightbox(); }
$("lb-close").onclick = closeLightbox; $("lb-prev").onclick = () => lbStep(-1); $("lb-next").onclick = () => lbStep(1);
$("lightbox").onclick = (e) => { if (e.target.id === "lightbox") closeLightbox(); };
document.addEventListener("keydown", (e) => {
  if (!$("lightbox").hidden) { if (e.key === "Escape") closeLightbox(); if (e.key === "ArrowLeft") lbStep(-1); if (e.key === "ArrowRight") lbStep(1); }
  if (e.ctrlKey && !e.altKey && e.key.toLowerCase() === "i") { e.preventDefault(); setImageMode(!IMG.mode); }
});

// ---------- Image models tab ----------
let imgmPoll = null;
async function refreshImgModels() {
  const { models, downloads } = await api().image_models(); IMG.models = models;
  const el = $("imgm-list"); el.innerHTML = "";
  let active = false;
  models.forEach((m) => {
    const dl = downloads[m.id], d = document.createElement("div"); d.className = "card src";
    if (dl && dl.active) active = true;
    const pct = dl && dl.total ? Math.floor((dl.done / dl.total) * 100) : 0;
    d.innerHTML = `<div class="row1"><span class="nm">${esc(m.name)}</span><span class="badge">${gb(m.size)}</span></div><div class="sub small">${esc(m.about)}</div>` +
      (dl && dl.active ? `<div class="dl-bar"><i style="width:${pct}%"></i></div><div class="row1"><span class="sub small">${gb(dl.done)} / ${gb(dl.total)}${dl.speed ? " · " + (dl.speed / 1e6).toFixed(1) + " MB/s" : ""}${dl.note ? " · " + esc(dl.note) : ""}</span><button class="btn stop cx">Cancel</button></div>` :
       `<div class="acts">${m.installed ? `<span class="sub small">installed · ${m.defaults.steps} steps · ${m.defaults.width}px</span><span class="spacer"></span><button class="btn use">Use</button><button class="btn stop rm">Delete</button>` : `<button class="btn go get">Download</button>`}${dl && dl.error ? `<span class="msg-err small">${esc(dl.error)}</span>` : ""}</div>`);
    d.querySelector(".get")?.addEventListener("click", async () => { const r = await api().image_model_get(m.id); if (!r.ok) toast(r.error); Mascot.set("work"); refreshImgModels(); });
    d.querySelector(".cx")?.addEventListener("click", () => api().image_model_cancel(m.id));
    d.querySelector(".use")?.addEventListener("click", () => { IS().model = m.id; IS().steps = null; IS().cfg = null; save(); closePanels(); setImageMode(true); });
    d.querySelector(".rm")?.addEventListener("click", async () => { if (!confirm(`Delete ${m.name}? You can download it again later.`)) return; await api().image_model_delete(m.id); refreshImgModels(); });
    el.appendChild(d);
  });
  clearInterval(imgmPoll);
  if (active) imgmPoll = setTimeout(() => { if ($("p-models").classList.contains("on")) refreshImgModels(); }, 1000);
  else if (Mascot) Mascot.set(generating ? "work" : "idle");
}
const baseSetTab = setTab;
setTab = function (name) { baseSetTab(name); if (name === "imgm") refreshImgModels(); };
document.querySelectorAll('.tab[data-tab="imgm"]').forEach((t) => (t.onclick = () => setTab("imgm")));
loadImgModels();
