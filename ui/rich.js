"use strict";
// Rich replies: maths (KaTeX), interactive diagrams (Mermaid), interactive graphs (own plotter), purple thinking
// phrases, the Math switch, and the web/thinking settings. Loaded last, so it wraps everything before it.

// ---------- preview mock ----------
if (!api().save_blob) {
  Object.assign(api(), {
    save_blob: async (name, b64) => { const a = document.createElement("a"); a.href = "data:application/octet-stream;base64," + b64; a.download = name; a.click(); return { ok: true, path: name }; },
    set_web: async () => true, web_search: async (q) => ({ ok: true, text: "1. Example result for " + q + "\n   https://example.com\n   A short description." }), web_fetch: async () => ({ ok: true, text: "Example page text." }),
  });
}

const FORMAT_HINT = "Formatting: write maths in LaTeX, $...$ inline and $$...$$ for display. Draw a diagram only when asked or when it clearly helps, in a ```mermaid block (flowchart, sequence, class, state, ER, gantt, pie, mindmap). Graph functions in a ```plot block, one per line, e.g. y = sin(x), with optional lines x: -6..6 and y: -2..2. When the user asks you to graph or plot something you MUST include the graph in your answer as a plot block (or a mermaid diagram if it is not a function): never describe a graph in words only. Keep answers easy to scan: short paragraphs, a list or numbered steps for procedures, and the final result in bold on its own line.";
window.FORMAT_HINT = FORMAT_HINT;

// ============================================================ MATH (KaTeX)
const mathCache = new Map();
function renderMath(tex, display) {
  const k = (display ? "D" : "I") + tex;
  if (mathCache.has(k)) return mathCache.get(k);
  let html;
  try { html = window.katex.renderToString(tex, { displayMode: display, throwOnError: false, output: "html", strict: "ignore", trust: false, maxExpand: 1000, maxSize: 30 }); }
  catch (e) { html = `<code>${esc(tex)}</code>`; }
  if (mathCache.size > 1000) mathCache.clear();
  mathCache.set(k, html); return html;
}
marked.use({ extensions: [
  { name: "blockMath", level: "block",
    start(src) { const m = /(^|\n)(\$\$|\\\[)/.exec(src); return m ? m.index + (m[1] ? 1 : 0) : undefined; },
    tokenizer(src) { const m = /^(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\])[ \t]*(?:\n|$)/.exec(src); if (m) return { type: "blockMath", raw: m[0], text: (m[1] ?? m[2]).trim() }; },
    renderer(t) { return `<div class="mathblock">${renderMath(t.text, true)}</div>`; } },
  { name: "inlineMath", level: "inline",
    start(src) { const i = src.search(/\$|\\\(/); return i < 0 ? undefined : i; },
    tokenizer(src) {
      let m = /^\$\$([^\n]+?)\$\$/.exec(src); if (m) return { type: "inlineMath", raw: m[0], text: m[1].trim(), display: true };
      m = /^\\\(([\s\S]+?)\\\)/.exec(src); if (m) return { type: "inlineMath", raw: m[0], text: m[1].trim(), display: false };
      m = /^\$(?!\s)((?:\\.|[^$\\\n`])+?)(?<!\s)\$(?!\d)/.exec(src); if (m) return { type: "inlineMath", raw: m[0], text: m[1], display: false };
    },
    renderer(t) { return renderMath(t.text, !!t.display); } },
] });

// ============================================================ code blocks that become diagrams and graphs
marked.use({ renderer: { code(a, lang) {
  const code = typeof a === "string" ? a : a.text, l = ((typeof a === "string" ? lang : a.lang) || "").trim().toLowerCase();
  if (l === "mermaid" || l === "plot") return `<div class="rich" data-kind="${l}"><div class="rich-pending"><span>${l === "mermaid" ? "Diagram" : "Graph"}</span></div><pre class="rich-src">${esc(code)}</pre></div>`;
  return false;
} } });

const richCache = new Map(); // "kind\0source" -> { svg } | { err }
let richSeq = 0;
function hydrate(answer, m, live) {
  answer.querySelectorAll(".rich").forEach((el) => {
    const src = el.querySelector(".rich-src").textContent, kind = el.dataset.kind;
    // while the AI is still working, show nothing of the graph or diagram: not the picture, not its source.
    // It is drawn once, when the whole answer is finished.
    if (live) { el.classList.add("waiting"); el.querySelector(".rich-pending span").textContent = (kind === "plot" ? "Graph" : "Diagram") + " · will appear when the answer is finished"; return; }
    if (kind === "plot") return buildPlot(el, src);
    const hit = richCache.get("m\0" + src);
    if (hit) return buildDiagram(el, src, hit);
    el.classList.add("loading");
    renderMermaid(src).then((r) => { richCache.set("m\0" + src, r); if (el.isConnected && el.dataset.built !== "1") buildDiagram(el, src, r); });
  });
}

// ============================================================ DIAGRAMS
let mermaidReady = null, mermaidQueue = Promise.resolve();
function loadMermaid() {
  if (mermaidReady) return mermaidReady;
  mermaidReady = new Promise((res, rej) => {
    const s = document.createElement("script"); s.src = "vendor/mermaid/mermaid.min.js";
    s.onload = () => { try {
      window.mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: "base", suppressErrorRendering: true, logLevel: "fatal", htmlLabels: false,
        flowchart: { htmlLabels: false, curve: "basis", useMaxWidth: false, padding: 14 }, sequence: { useMaxWidth: false }, gantt: { useMaxWidth: false }, class: { useMaxWidth: false, htmlLabels: false }, state: { useMaxWidth: false }, er: { useMaxWidth: false },
        fontFamily: '"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif',
        themeVariables: { darkMode: true, background: "#0f0f12", fontFamily: '"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif', fontSize: "15px",
          primaryColor: "#1b1b1f", primaryTextColor: "#ececf1", primaryBorderColor: "#8e8e9a", lineColor: "#9a9aa8", secondaryColor: "#142235", secondaryTextColor: "#ececf1", secondaryBorderColor: "#38bdf8",
          tertiaryColor: "#10241b", tertiaryTextColor: "#ececf1", tertiaryBorderColor: "#4ade80", noteBkgColor: "#2a2412", noteTextColor: "#fde68a", noteBorderColor: "#facc15",
          edgeLabelBackground: "#0f0f12", clusterBkg: "#131318", clusterBorder: "#3a3a46", titleColor: "#ececf1", textColor: "#ececf1", nodeTextColor: "#ececf1",
          actorBkg: "#1b1b1f", actorBorder: "#8e8e9a", actorTextColor: "#ececf1", actorLineColor: "#4b4b56", signalColor: "#cfcfd8", signalTextColor: "#cfcfd8",
          labelBoxBkgColor: "#1b1b1f", labelBoxBorderColor: "#8e8e9a", labelTextColor: "#ececf1", loopTextColor: "#cfcfd8", activationBkgColor: "#26262c", activationBorderColor: "#8e8e9a",
          sectionBkgColor: "#16161d", altSectionBkgColor: "#101016", gridColor: "#2b2b33", taskBkgColor: "#3a3a44", taskBorderColor: "#8e8e9a", taskTextColor: "#fff", activeTaskBkgColor: "#38bdf8", activeTaskBorderColor: "#7dd3fc", doneTaskBkgColor: "#2f7d4f", doneTaskBorderColor: "#4ade80", critBkgColor: "#b3414a", critBorderColor: "#f87171", todayLineColor: "#f472b6",
          pie1: "#60a5fa", pie2: "#4ade80", pie3: "#facc15", pie4: "#f472b6", pie5: "#facc15", pie6: "#fb923c", pie7: "#f87171", pie8: "#a3e635", pie9: "#2dd4bf", pie10: "#c084fc", pie11: "#60a5fa", pie12: "#fda4af", pieTitleTextColor: "#ececf1", pieSectionTextColor: "#0b0b0d", pieLegendTextColor: "#ececf1", pieStrokeColor: "#0f0f12" } });
      res(); } catch (e) { rej(e); } };
    s.onerror = () => rej(new Error("The diagram engine could not be loaded"));
    document.head.appendChild(s);
  });
  return mermaidReady;
}
function mermaidError(e) { const t = String((e && (e.message || e.str)) || e || "Invalid diagram").split("\n").filter(Boolean); return t.slice(0, 3).join(" ").slice(0, 240); }
function renderMermaid(src) {
  return (mermaidQueue = mermaidQueue.then(async () => {
    const id = "mmd" + ++richSeq;
    try { await loadMermaid(); await window.mermaid.parse(src); const { svg } = await window.mermaid.render(id, src); return { svg: scrubSvg(svg) }; }
    catch (e) { document.getElementById("d" + id)?.remove(); document.getElementById(id)?.remove(); return { err: mermaidError(e) }; }
  }));
}
function scrubSvg(svg) { // defence in depth: Mermaid already sanitises in strict mode
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml"), root = doc.documentElement;
  if (root.nodeName === "parsererror" || !root.querySelector) return "";
  root.querySelectorAll("script,foreignObject,iframe,object,embed").forEach((n) => n.remove());
  root.querySelectorAll("*").forEach((n) => [...n.attributes].forEach((a) => { if (/^on/i.test(a.name) || /^\s*javascript:/i.test(a.value)) n.removeAttribute(a.name); }));
  return new XMLSerializer().serializeToString(root);
}
const DGM_NAMES = { flowchart: "Flowchart", graph: "Flowchart", sequencediagram: "Sequence diagram", classdiagram: "Class diagram", statediagram: "State diagram", "statediagram-v2": "State diagram", erdiagram: "ER diagram", gantt: "Gantt chart", pie: "Pie chart", mindmap: "Mind map", journey: "User journey", timeline: "Timeline", gitgraph: "Git graph", quadrantchart: "Quadrant chart", "xychart-beta": "Chart", xychart: "Chart", requirementdiagram: "Requirements", sankey: "Sankey", "block-beta": "Block diagram" };
const dgmName = (src) => DGM_NAMES[(src.trim().replace(/^---[\s\S]*?---\s*/, "").split(/[\s\n]/)[0] || "").toLowerCase()] || "Diagram";
const stripRichFrame = (el) => { el.classList.remove("loading", "pending"); el.dataset.built = "1"; };

function buildDiagram(el, src0, r) {
  stripRichFrame(el); let src = src0;
  el.innerHTML = `<div class="rich-h"><span class="rich-t">${esc(dgmName(src))}</span><span class="rich-acts">
    <button data-a="fit" title="Fit to window (double-click the diagram)">Fit</button><button data-a="out" title="Zoom out">−</button><button data-a="in" title="Zoom in">+</button>
    <button data-a="edit" title="Change the diagram's code and see it update">Edit</button><button data-a="copy" title="Copy the diagram's code">Copy</button>
    <button data-a="svg" title="Save as SVG">SVG</button><button data-a="png" title="Save as PNG">PNG</button><button data-a="full" title="Full screen (Esc to close)">Full</button></span></div>
    <div class="dgm-view" tabindex="0"><div class="dgm-stage"></div><div class="dgm-hint">Drag to move · Ctrl + scroll to zoom · click a box</div><div class="dgm-info" hidden></div></div>
    <div class="dgm-edit" hidden><textarea spellcheck="false"></textarea><div class="dgm-err"></div></div>`;
  const view = el.querySelector(".dgm-view"), stage = el.querySelector(".dgm-stage"), info = el.querySelector(".dgm-info"), ta = el.querySelector("textarea"), err = el.querySelector(".dgm-err");
  const st = { x: 0, y: 0, k: 1, w: 0, h: 0, svg: null, sel: null };
  ta.value = src;
  const apply = () => { stage.style.transform = `translate(${st.x}px,${st.y}px) scale(${st.k})`; };
  function fit() {
    if (!st.svg) return; const vw = view.clientWidth, vh = view.clientHeight;
    st.k = Math.min(vw / st.w, vh / st.h, 1.5) * 0.94; st.x = (vw - st.w * st.k) / 2; st.y = (vh - st.h * st.k) / 2; apply();
  }
  function zoom(f, cx, cy) {
    const vw = view.clientWidth, vh = view.clientHeight; cx = cx ?? vw / 2; cy = cy ?? vh / 2;
    const nk = Math.max(0.1, Math.min(6, st.k * f)), r = nk / st.k; st.x = cx - (cx - st.x) * r; st.y = cy - (cy - st.y) * r; st.k = nk; apply();
  }
  function show(res) {
    stage.innerHTML = ""; st.svg = null; st.sel = null; info.hidden = true;
    if (res.err || !res.svg) { stage.innerHTML = ""; err.textContent = res.err || "Could not draw this diagram"; view.classList.add("bad"); el.querySelector(".dgm-edit").hidden = false; stage.innerHTML = `<pre class="dgm-bad">${esc(src)}</pre>`; stage.style.transform = ""; return; }
    view.classList.remove("bad"); err.textContent = "";
    stage.innerHTML = res.svg; const svg = stage.querySelector("svg"); st.svg = svg;
    const vb = svg.viewBox && svg.viewBox.baseVal; let w = vb && vb.width, h = vb && vb.height;
    if (!w || !h) { const bb = svg.getBBox(); w = bb.width + 20; h = bb.height + 20; }
    st.w = w; st.h = h; svg.setAttribute("width", w); svg.setAttribute("height", h); svg.style.maxWidth = "none"; svg.style.display = "block";
    requestAnimationFrame(fit); wire(svg);
  }
  // ---- selecting a box highlights what it connects to
  function nodeId(g) { const m = /(?:^|-)(?:flowchart|graph|state)-(.+?)-\d+$/.exec(g.id || ""); return m ? m[1] : g.id; }
  function labelOf(g) { return (g.textContent || "").replace(/\s+/g, " ").trim(); }
  function wire(svg) {
    const nodes = [...svg.querySelectorAll("g.node, g.actor, g.classGroup, g.statediagram-state, g.entityBox, g.mindmap-node, g.cluster, rect.actor")];
    nodes.forEach((n) => (n.style.cursor = "pointer"));
    svg.classList.add("dgm-svg");
  }
  function select(g) {
    const svg = st.svg; svg.querySelectorAll(".dgm-on,.dgm-near").forEach((n) => n.classList.remove("dgm-on", "dgm-near"));
    if (!g) { svg.classList.remove("dgm-dim"); info.hidden = true; st.sel = null; return; }
    st.sel = g; svg.classList.add("dgm-dim"); g.classList.add("dgm-on");
    const id = nodeId(g), to = [], from = [];
    const ids = new Set([...svg.querySelectorAll("g.node")].map(nodeId));
    svg.querySelectorAll("path.flowchart-link, .edgePaths path, path.transition").forEach((p) => {
      let a, b;
      const cl = [...p.classList], s = cl.find((c) => c.startsWith("LS-")), e = cl.find((c) => c.startsWith("LE-"));
      if (s && e) { a = s.slice(3); b = e.slice(3); }  // older Mermaid versions
      else { // newer ones put it in the id: <render id>-L_<from>_<to>_<n>
        const m = /(?:^|-)L_(.+)_\d+$/.exec(p.id || ""); if (!m) return;
        const parts = m[1].split("_");
        for (let i = 1; i < parts.length; i++) { const l = parts.slice(0, i).join("_"), r = parts.slice(i).join("_"); if (ids.has(l) && ids.has(r)) { a = l; b = r; break; } }
      }
      if (a === undefined) return;
      if (a === id || b === id) { p.classList.add("dgm-on"); const other = a === id ? b : a; (a === id ? to : from).push(other);
        svg.querySelectorAll("g.node").forEach((n) => { if (nodeId(n) === other) n.classList.add("dgm-near"); }); }
    });
    const nm = (ids) => ids.map((i) => { const n = [...svg.querySelectorAll("g.node")].find((x) => nodeId(x) === i); return n ? labelOf(n) : i; });
    const label = labelOf(g);
    info.innerHTML = `<b>${esc(label || id)}</b>${from.length ? `<div>from: ${esc(nm(from).join(", "))}</div>` : ""}${to.length ? `<div>to: ${esc(nm(to).join(", "))}</div>` : ""}<button>Ask about this</button>`;
    info.hidden = false;
    info.querySelector("button").onclick = () => { $("input").value = `Explain "${label || id}" in the diagram above.`; autosize(); $("input").focus(); };
  }
  // ---- drag to move, ctrl + scroll to zoom, double-click to fit
  let drag = null;
  view.addEventListener("pointerdown", (e) => { if (e.button !== 0 || e.target.closest(".dgm-info")) return; drag = { x: e.clientX, y: e.clientY, ox: st.x, oy: st.y, moved: false }; view.setPointerCapture(e.pointerId); view.classList.add("grab"); });
  view.addEventListener("pointermove", (e) => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true; if (drag.moved) { st.x = drag.ox + dx; st.y = drag.oy + dy; apply(); } });
  view.addEventListener("pointerup", (e) => { if (!drag) return; const was = drag; drag = null; view.classList.remove("grab"); if (was.moved || !st.svg) return;
    const hit = document.elementFromPoint(e.clientX, e.clientY);  // the view captures the pointer, so look underneath it
    const g = hit && hit.closest && hit.closest("g.node, g.actor, g.classGroup, g.statediagram-state, g.entityBox, g.mindmap-node, g.cluster");
    select(g && g !== st.sel ? g : null); });
  view.addEventListener("wheel", (e) => { if (!e.ctrlKey) return; e.preventDefault(); const r = view.getBoundingClientRect(); zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  view.addEventListener("dblclick", fit);
  new ResizeObserver(() => { if (st.svg && !drag) fit(); }).observe(view);
  // ---- toolbar
  async function pngB64() {
    const svg = st.svg.cloneNode(true); svg.setAttribute("xmlns", "http://www.w3.org/2000/svg"); svg.setAttribute("width", st.w); svg.setAttribute("height", st.h);
    const bg = document.createElementNS("http://www.w3.org/2000/svg", "rect"); bg.setAttribute("width", "100%"); bg.setAttribute("height", "100%"); bg.setAttribute("fill", "#0f0f12"); svg.insertBefore(bg, svg.firstChild);
    const img = new Image(); img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(svg)); await img.decode();
    const c = document.createElement("canvas"), s = 2; c.width = st.w * s; c.height = st.h * s; const g = c.getContext("2d"); g.scale(s, s); g.drawImage(img, 0, 0, st.w, st.h);
    return c.toDataURL("image/png").split(",")[1];
  }
  el.querySelector(".rich-acts").onclick = async (e) => {
    const a = e.target.dataset.a; if (!a) return;
    if (a === "fit") fit(); else if (a === "in") zoom(1.25); else if (a === "out") zoom(1 / 1.25);
    else if (a === "copy") { navigator.clipboard?.writeText(src).then(() => toast("Diagram code copied")).catch(() => {}); }
    else if (a === "edit") { const d = el.querySelector(".dgm-edit"); d.hidden = !d.hidden; if (!d.hidden) ta.focus(); requestAnimationFrame(fit); }
    else if (a === "full") { el.classList.toggle("full"); setTimeout(fit, 60); }
    else if (a === "svg" && st.svg) { const s = st.svg.cloneNode(true); s.setAttribute("xmlns", "http://www.w3.org/2000/svg"); s.setAttribute("width", st.w); s.setAttribute("height", st.h);
      const bg = document.createElementNS("http://www.w3.org/2000/svg", "rect"); bg.setAttribute("width", "100%"); bg.setAttribute("height", "100%"); bg.setAttribute("fill", "#0f0f12"); s.insertBefore(bg, s.firstChild);
      const r = await api().save_blob("diagram.svg", btoa(unescape(encodeURIComponent(new XMLSerializer().serializeToString(s))))); if (r.ok) toast("Saved"); }
    else if (a === "png" && st.svg) { try { const r = await api().save_blob("diagram.png", await pngB64()); if (r.ok) toast("Saved"); } catch (er) { toast("Could not make the PNG"); } }
  };
  let t = null;
  ta.addEventListener("input", () => { clearTimeout(t); t = setTimeout(async () => { src = ta.value; const r = await renderMermaid(src); if (r.err) { err.textContent = r.err; } else { err.textContent = ""; show(r); } }, 450); });
  el.querySelector(".dgm-err").textContent = "";
  show(r);
  if (r.err) { err.textContent = r.err; }
}
document.addEventListener("keydown", (e) => { if (e.key === "Escape") document.querySelectorAll(".rich.full").forEach((n) => n.classList.remove("full")); });

// ============================================================ GRAPHS (own plotter; expressions are parsed, never eval'd)
const FN1 = { sin: Math.sin, cos: Math.cos, tan: Math.tan, sec: (v) => 1 / Math.cos(v), csc: (v) => 1 / Math.sin(v), cot: (v) => 1 / Math.tan(v), asin: Math.asin, acos: Math.acos, atan: Math.atan, arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, asinh: Math.asinh, acosh: Math.acosh, atanh: Math.atanh, exp: Math.exp, ln: Math.log, log10: Math.log10, log2: Math.log2, sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, floor: Math.floor, ceil: Math.ceil, round: Math.round, sign: Math.sign, trunc: Math.trunc, gamma: gammaFn, fact: (v) => gammaFn(v + 1) };
const FN2 = { min: Math.min, max: Math.max, pow: Math.pow, atan2: Math.atan2, mod: (a, b) => ((a % b) + b) % b, hypot: Math.hypot, log: (a, b) => (b === undefined ? Math.log(a) : Math.log(a) / Math.log(b)) };
function gammaFn(z) { if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * gammaFn(1 - z)); z -= 1; const g = 7, c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7]; let x = c[0]; for (let i = 1; i < g + 2; i++) x += c[i] / (z + i); const t = z + g + 0.5; return Math.sqrt(2 * Math.PI) * Math.pow(t, z + 0.5) * Math.exp(-t) * x; }
// x^(4/3), x^(1/3), x^(2/5) of a negative x have a real value (odd root): Math.pow gives NaN there and the left half of the graph vanishes
function realPow(b, e) {
  if (b >= 0 || Number.isInteger(e) || !isFinite(e)) return Math.pow(b, e);
  for (let q = 1; q <= 25; q += 2) { const p = Math.round(e * q); if (p !== 0 && Math.abs(e * q - p) < 1e-9) return (Math.abs(p) % 2 ? -1 : 1) * Math.pow(-b, e); }
  return NaN;
}
function compileExpr(src, vars) {
  const s = src.replace(/π/g, "pi").replace(/−/g, "-").replace(/[×·]/g, "*").replace(/÷/g, "/").replace(/²/g, "^2").replace(/³/g, "^3").replace(/√/g, "sqrt").replace(/\*\*/g, "^");
  const toks = []; const re = /\s*(?:(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+)|([A-Za-z_][A-Za-z_0-9]*)|([-+*/^(),]))/y; let m; re.lastIndex = 0;
  while (re.lastIndex < s.length && (m = re.exec(s))) toks.push(m[1] !== undefined ? { t: "n", v: parseFloat(m[1]) } : m[2] !== undefined ? { t: "i", v: m[2].toLowerCase() } : { t: "o", v: m[3] });
  if (re.lastIndex < s.replace(/\s+$/, "").length) throw new Error(`can't read "${s.slice(re.lastIndex).trim().slice(0, 12)}"`);
  let p = 0; const peek = () => toks[p], next = () => toks[p++];
  const CONST = { pi: Math.PI, e: Math.E, tau: 2 * Math.PI, inf: Infinity };
  function expr() { let l = term(); while (peek() && (peek().v === "+" || peek().v === "-") && peek().t === "o") { const o = next().v, r = term(), a = l; l = o === "+" ? (v) => a(v) + r(v) : (v) => a(v) - r(v); } return l; }
  function startsOperand(t) { return t && (t.t === "n" || t.t === "i" || (t.t === "o" && t.v === "(")); }
  function term() {
    let l = unary();
    for (;;) { const t = peek(); if (!t) break; let o;
      if (t.t === "o" && (t.v === "*" || t.v === "/")) { o = next().v; } else if (startsOperand(t)) { o = "*"; } else break;
      const r = unary(), a = l; l = o === "*" ? (v) => a(v) * r(v) : (v) => a(v) / r(v); }
    return l;
  }
  function unary() { const t = peek(); if (t && t.t === "o" && (t.v === "-" || t.v === "+")) { next(); const u = unary(); return t.v === "-" ? (v) => -u(v) : u; } return power(); }
  function power() { const b = atom(); const t = peek(); if (t && t.t === "o" && t.v === "^") { next(); const e = unary(); return (v) => realPow(b(v), e(v)); } return b; }
  function atom() {
    const t = next(); if (!t) throw new Error("the expression ends too early");
    if (t.t === "n") return () => t.v;
    if (t.t === "o" && t.v === "(") { const e = expr(); const c = next(); if (!c || c.v !== ")") throw new Error("missing )"); return e; }
    if (t.t === "i") {
      const n = peek();
      if (FN1[t.v] || FN2[t.v]) {
        if (!(n && n.t === "o" && n.v === "(")) { const a = power(); const f = FN1[t.v] || FN2[t.v]; return (v) => f(a(v)); }  // "sin x"
        next(); const args = []; if (peek() && peek().v === ")") next(); else { for (;;) { args.push(expr()); const c = next(); if (!c) throw new Error("missing )"); if (c.v === ")") break; if (c.v !== ",") throw new Error("expected , or )"); } }
        if (args.length === 2 && FN2[t.v]) { const f = FN2[t.v], [a, b] = args; return (v) => f(a(v), b(v)); }
        if (FN1[t.v] && args.length === 1) { const f = FN1[t.v], a = args[0]; return (v) => f(a(v)); }
        if (t.v === "log" && args.length === 1) { const a = args[0]; return (v) => Math.log(a(v)); }
        throw new Error(`${t.v}() has the wrong number of arguments`);
      }
      if (vars.includes(t.v)) return (v) => v[t.v];
      if (t.v in CONST) return () => CONST[t.v];
      throw new Error(`unknown name "${t.v}"`);
    }
    throw new Error(`unexpected "${t.v}"`);
  }
  const f = expr(); if (p < toks.length) throw new Error(`unexpected "${toks[p].v}"`); return f;
}
const PLOT_COLORS = ["#e5e7eb", "#60a5fa", "#4ade80", "#f472b6", "#facc15", "#fb923c", "#f87171", "#a78bfa"];
function splitTop(s) { const out = []; let d = 0, cur = ""; for (const c of s) { if (c === "(") d++; if (c === ")") d--; if (c === "," && d === 0) { out.push(cur); cur = ""; } else cur += c; } out.push(cur); return out; }
function parsePlot(src) {
  const sp = { title: "", xlabel: "", ylabel: "", x: null, y: null, t: [0, 2 * Math.PI], curves: [], points: [], hlines: [], vlines: [], errors: [] };
  const num = (s) => { const f = compileExpr(s.trim(), []); const v = f({}); if (!isFinite(v)) throw new Error("not a number"); return v; };
  const range = (s) => { const [a, b] = s.split(/\.\.|\s+to\s+|,/).map((q) => q.trim()); const lo = num(a), hi = num(b); if (!(hi > lo)) throw new Error("the range must go up"); return [lo, hi]; };
  src.split("\n").forEach((raw) => {
    let line = raw.replace(/#.*$/, "").trim(); if (!line) return;
    try {
      let m;
      if ((m = /^title\s*[:=]\s*(.+)$/i.exec(line))) sp.title = m[1].trim();
      else if ((m = /^xlabel\s*[:=]\s*(.+)$/i.exec(line))) sp.xlabel = m[1].trim();
      else if ((m = /^ylabel\s*[:=]\s*(.+)$/i.exec(line))) sp.ylabel = m[1].trim();
      else if ((m = /^(?:xrange|xlim|x)\s*[:=]\s*(.+)$/i.exec(line)) && !/^x\s*=/i.test(line) || (m = /^(?:xrange|xlim)\s*[:=]\s*(.+)$/i.exec(line))) sp.x = range(m[1]);
      else if ((m = /^(?:yrange|ylim|y)\s*:\s*(.+)$/i.exec(line))) sp.y = range(m[1]);
      else if ((m = /^t\s*[:=]\s*(.+)$/i.exec(line))) sp.t = range(m[1]);
      else if ((m = /^hline\s*[:=]\s*(.+)$/i.exec(line))) sp.hlines.push(num(m[1]));
      else if ((m = /^vline\s*[:=]\s*(.+)$/i.exec(line))) sp.vlines.push(num(m[1]));
      else if ((m = /^points?\s*[:=]\s*(.+)$/i.exec(line))) { for (const g of m[1].matchAll(/\(\s*([^,()]+)\s*,\s*([^()]+?)\s*\)/g)) sp.points.push([num(g[1]), num(g[2])]); }
      else if ((m = /^parametric\s*[:=]\s*(.+)$/i.exec(line))) { const parts = splitTop(m[1].replace(/\bfor\s+t\s+in\b.*$/i, "")); if (parts.length !== 2) throw new Error("parametric needs two expressions"); sp.curves.push({ kind: "param", label: line.replace(/^parametric\s*[:=]\s*/i, "(" ) + ")", fx: compileExpr(parts[0], ["t"]), fy: compileExpr(parts[1], ["t"]) }); }
      else if ((m = /^(?:[a-z]\s*\(\s*x\s*\)|y)\s*=\s*(.+)$/i.exec(line))) sp.curves.push({ kind: "fn", label: line.replace(/\s+/g, " "), f: compileExpr(m[1], ["x"]) });
      else if (/[a-z]/i.test(line) && /\bx\b/i.test(line)) sp.curves.push({ kind: "fn", label: "y = " + line, f: compileExpr(line, ["x"]) });
    } catch (e) { sp.errors.push(`"${raw.trim().slice(0, 40)}": ${e.message}`); }
  });
  return sp;
}
function niceStep(range, target) { const raw = range / target, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p; return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p; }
function fmtNum(v) { if (Math.abs(v) < 1e-12) return "0"; const a = Math.abs(v); if (a >= 1e6 || a < 1e-3) return v.toExponential(1).replace("e+", "e"); return String(+v.toPrecision(4)); }

function buildPlot(el, src) {
  stripRichFrame(el);
  const sp = parsePlot(src);
  if (!sp.curves.length && !sp.points.length) {
    el.innerHTML = `<div class="rich-h"><span class="rich-t">Graph</span></div><div class="dgm-edit"><div class="dgm-err">${esc(sp.errors[0] || "Nothing to draw. Write lines like  y = sin(x)")}</div></div><pre class="dgm-bad">${esc(src)}</pre>`; return;
  }
  el.innerHTML = `<div class="rich-h"><span class="rich-t">${esc(sp.title || "Graph")}</span><span class="rich-acts"><button data-a="fit" title="Reset the view">Reset</button><button data-a="out" title="Zoom out">−</button><button data-a="in" title="Zoom in">+</button><button data-a="copy" title="Copy the graph's code">Copy</button><button data-a="png" title="Save as PNG">PNG</button><button data-a="full" title="Full screen (Esc to close)">Full</button></span></div>
    <div class="plot-view"><canvas></canvas><div class="dgm-hint">Drag to move · Ctrl + scroll to zoom · hover to read values</div></div><div class="plot-legend"></div>${sp.errors.length ? `<div class="plot-err">${esc(sp.errors.join(" · "))}</div>` : ""}`;
  const wrap = el.querySelector(".plot-view"), cv = el.querySelector("canvas"), ctx = cv.getContext("2d"), legend = el.querySelector(".plot-legend");
  const hasParam = sp.curves.some((c) => c.kind === "param");
  sp.curves.forEach((c, i) => { c.color = PLOT_COLORS[i % PLOT_COLORS.length]; c.on = true; });
  const PAD = { l: 52, r: 14, t: 14, b: 30 }; let V = { xmin: -10, xmax: 10, ymin: -5, ymax: 5 }, hover = null, W = 0, H = 0, drag = null;
  const evalFn = (c, x) => { try { const y = c.f({ x }); return typeof y === "number" ? y : NaN; } catch (e) { return NaN; } };
  const paramPts = (c) => { const out = [], n = 900; for (let i = 0; i <= n; i++) { const t = sp.t[0] + (sp.t[1] - sp.t[0]) * i / n; let x, y; try { x = c.fx({ t }); y = c.fy({ t }); } catch (e) { x = y = NaN; } out.push([x, y, t]); } return out; };
  sp.curves.forEach((c) => { if (c.kind === "param") c.pts = paramPts(c); });
  function autoView() {
    let xmin = sp.x ? sp.x[0] : -10, xmax = sp.x ? sp.x[1] : 10, ys = [], xs = [];
    if (!sp.x && sp.points.length && !sp.curves.some((c) => c.kind === "fn")) { const px = sp.points.map((p) => p[0]); xmin = Math.min(...px); xmax = Math.max(...px); if (xmax === xmin) { xmin -= 1; xmax += 1; } const pd = (xmax - xmin) * 0.12; xmin -= pd; xmax += pd; }
    sp.curves.forEach((c) => { if (c.kind === "fn") { for (let i = 0; i <= 400; i++) { const y = evalFn(c, xmin + (xmax - xmin) * i / 400); if (isFinite(y) && Math.abs(y) < 1e6) ys.push(y); } } else c.pts.forEach(([x, y]) => { if (isFinite(x) && isFinite(y)) { xs.push(x); ys.push(y); } }); });
    sp.points.forEach(([x, y]) => { xs.push(x); ys.push(y); });
    if (!sp.x && xs.length && !sp.curves.some((c) => c.kind === "fn")) { xmin = Math.min(...xs); xmax = Math.max(...xs); }
    let ymin, ymax;
    if (sp.y) [ymin, ymax] = sp.y; else if (ys.length) { ys.sort((a, b) => a - b); const q = (p) => ys[Math.min(ys.length - 1, Math.floor(p * (ys.length - 1)))]; ymin = q(hasParam ? 0 : 0.03); ymax = q(hasParam ? 1 : 0.97); } else { ymin = -5; ymax = 5; }
    if (!sp.x && hasParam && xs.length) { xmin = Math.min(...xs); xmax = Math.max(...xs); }
    if (!(ymax - ymin > 1e-9)) { ymin -= 1; ymax += 1; } if (!(xmax - xmin > 1e-9)) { xmin -= 1; xmax += 1; }
    const py = (ymax - ymin) * 0.12, px = hasParam && !sp.x ? (xmax - xmin) * 0.1 : 0; V = { xmin: xmin - px, xmax: xmax + px, ymin: sp.y ? ymin : ymin - py, ymax: sp.y ? ymax : ymax + py };
    if (hasParam && !sp.x && !sp.y) equalAspect();
  }
  function equalAspect() { const pw = Math.max(50, W - PAD.l - PAD.r), ph = Math.max(50, H - PAD.t - PAD.b), xs = V.xmax - V.xmin, ys = V.ymax - V.ymin, want = (pw / ph) * ys; if (want > xs) { const c = (V.xmin + V.xmax) / 2; V.xmin = c - want / 2; V.xmax = c + want / 2; } else { const need = xs / (pw / ph), c = (V.ymin + V.ymax) / 2; V.ymin = c - need / 2; V.ymax = c + need / 2; } }
  function draw() {
    const dpr = devicePixelRatio || 1; W = wrap.clientWidth; H = wrap.clientHeight; if (!W || !H) return;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.width = W + "px"; cv.style.height = H + "px"; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    const pl = PAD.l, pt = PAD.t, pw = W - PAD.l - PAD.r, ph = H - PAD.t - PAD.b, sx = (x) => pl + (x - V.xmin) / (V.xmax - V.xmin) * pw, sy = (y) => pt + (V.ymax - y) / (V.ymax - V.ymin) * ph;
    ctx.fillStyle = "#0f0f12"; ctx.fillRect(0, 0, W, H); ctx.font = '11px "Cascadia Mono",Consolas,monospace';
    const xs = niceStep(V.xmax - V.xmin, Math.max(3, pw / 80)), ys = niceStep(V.ymax - V.ymin, Math.max(3, ph / 50));
    ctx.save(); ctx.beginPath(); ctx.rect(pl, pt, pw, ph); ctx.clip();
    ctx.lineWidth = 1; ctx.strokeStyle = "#1f1f27";
    for (let x = Math.ceil(V.xmin / xs) * xs; x <= V.xmax; x += xs) { ctx.beginPath(); ctx.moveTo(Math.round(sx(x)) + .5, pt); ctx.lineTo(Math.round(sx(x)) + .5, pt + ph); ctx.stroke(); }
    for (let y = Math.ceil(V.ymin / ys) * ys; y <= V.ymax; y += ys) { ctx.beginPath(); ctx.moveTo(pl, Math.round(sy(y)) + .5); ctx.lineTo(pl + pw, Math.round(sy(y)) + .5); ctx.stroke(); }
    ctx.strokeStyle = "#5b5b68"; ctx.lineWidth = 1.4;
    if (V.ymin <= 0 && V.ymax >= 0) { ctx.beginPath(); ctx.moveTo(pl, sy(0)); ctx.lineTo(pl + pw, sy(0)); ctx.stroke(); }
    if (V.xmin <= 0 && V.xmax >= 0) { ctx.beginPath(); ctx.moveTo(sx(0), pt); ctx.lineTo(sx(0), pt + ph); ctx.stroke(); }
    ctx.setLineDash([5, 4]); ctx.strokeStyle = "#6b6b78"; ctx.lineWidth = 1;
    sp.hlines.forEach((y) => { ctx.beginPath(); ctx.moveTo(pl, sy(y)); ctx.lineTo(pl + pw, sy(y)); ctx.stroke(); });
    sp.vlines.forEach((x) => { ctx.beginPath(); ctx.moveTo(sx(x), pt); ctx.lineTo(sx(x), pt + ph); ctx.stroke(); }); ctx.setLineDash([]);
    ctx.lineWidth = 2.2; ctx.lineJoin = "round";
    sp.curves.forEach((c) => {
      if (!c.on) return; ctx.strokeStyle = c.color; ctx.beginPath(); let pen = false, py = 0;
      if (c.kind === "fn") { const n = Math.ceil(pw / 1.5); for (let i = 0; i <= n; i++) { const x = V.xmin + (V.xmax - V.xmin) * i / n, y = evalFn(c, x), Y = sy(y);
        if (!isFinite(y) || Math.abs(Y) > 1e5 || (pen && Math.abs(Y - py) > ph * 1.2)) { pen = false; continue; }
        if (!pen) { ctx.moveTo(sx(x), Y); pen = true; } else ctx.lineTo(sx(x), Y); py = Y; } }
      else c.pts.forEach(([x, y]) => { if (!isFinite(x) || !isFinite(y)) { pen = false; return; } if (!pen) { ctx.moveTo(sx(x), sy(y)); pen = true; } else ctx.lineTo(sx(x), sy(y)); });
      ctx.stroke();
    });
    sp.points.forEach(([x, y]) => { ctx.fillStyle = "#facc15"; ctx.beginPath(); ctx.arc(sx(x), sy(y), 4.5, 0, 7); ctx.fill(); ctx.strokeStyle = "#0f0f12"; ctx.lineWidth = 1.5; ctx.stroke(); });
    ctx.restore();
    ctx.fillStyle = "#8b8b97"; ctx.strokeStyle = "#8b8b97"; ctx.lineWidth = 1; ctx.textAlign = "center"; ctx.textBaseline = "top";
    const ax = V.ymin <= 0 && V.ymax >= 0 ? Math.min(Math.max(sy(0), pt), pt + ph) : pt + ph;
    for (let x = Math.ceil(V.xmin / xs) * xs; x <= V.xmax; x += xs) { if (Math.abs(x) < xs / 1e3) continue; ctx.fillText(fmtNum(x), sx(x), pt + ph + 6); }
    ctx.textAlign = "right"; ctx.textBaseline = "middle";
    for (let y = Math.ceil(V.ymin / ys) * ys; y <= V.ymax; y += ys) { if (Math.abs(y) < ys / 1e3) continue; ctx.fillText(fmtNum(y), pl - 6, sy(y)); }
    ctx.strokeStyle = "#2b2b33"; ctx.strokeRect(pl + .5, pt + .5, pw, ph);
    if (sp.xlabel) { ctx.textAlign = "right"; ctx.textBaseline = "bottom"; ctx.fillText(sp.xlabel, pl + pw - 4, pt + ph - 4); }
    if (sp.ylabel) { ctx.textAlign = "left"; ctx.textBaseline = "top"; ctx.fillText(sp.ylabel, pl + 6, pt + 4); }
    if (hover) { // crosshair + values
      const hx = hover.x, wx = V.xmin + (hx - pl) / pw * (V.xmax - V.xmin);
      if (hx >= pl && hx <= pl + pw) {
        const rows = [];
        sp.curves.forEach((c) => { if (!c.on) return;
          if (c.kind === "fn") { const y = evalFn(c, wx); if (isFinite(y) && sy(y) >= pt && sy(y) <= pt + ph) rows.push({ c, x: wx, y }); }
          else { let best = null, bd = 28; c.pts.forEach((p) => { if (!isFinite(p[0]) || !isFinite(p[1])) return; const d = Math.hypot(sx(p[0]) - hover.x, sy(p[1]) - hover.y); if (d < bd) { bd = d; best = p; } }); if (best) rows.push({ c, x: best[0], y: best[1], t: best[2] }); } });
        if (rows.length) {
          ctx.strokeStyle = "#4b4b56"; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(hx, pt); ctx.lineTo(hx, pt + ph); ctx.stroke(); ctx.setLineDash([]);
          rows.forEach((r) => { ctx.fillStyle = r.c.color; ctx.beginPath(); ctx.arc(sx(r.x), sy(r.y), 5, 0, 7); ctx.fill(); ctx.strokeStyle = "#0f0f12"; ctx.lineWidth = 1.5; ctx.stroke(); });
          const lines = rows.map((r) => `(${fmtNum(r.x)}, ${fmtNum(r.y)})`), bw = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 28, bh = lines.length * 17 + 8;
          let bx = hx + 14; if (bx + bw > pl + pw) bx = hx - 14 - bw; let by = Math.max(pt + 4, Math.min(hover.y - bh / 2, pt + ph - bh - 4));
          ctx.fillStyle = "rgba(20,20,26,.96)"; ctx.strokeStyle = "#3a3a46"; ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 6); ctx.fill(); ctx.stroke();
          ctx.textAlign = "left"; ctx.textBaseline = "middle"; rows.forEach((r, i) => { ctx.fillStyle = r.c.color; ctx.fillRect(bx + 8, by + 4 + i * 17 + 5, 8, 8); ctx.fillStyle = "#ececf1"; ctx.fillText(lines[i], bx + 22, by + 4 + i * 17 + 9); });
        }
      }
    }
  }
  let raf = 0; const redraw = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(draw); };
  function fit() { W = wrap.clientWidth; H = wrap.clientHeight; autoView(); redraw(); }
  function zoomAt(f, mx, my) { const pl = PAD.l, pw = W - PAD.l - PAD.r, ph = H - PAD.t - PAD.b; mx = mx ?? pl + pw / 2; my = my ?? PAD.t + ph / 2;
    const wx = V.xmin + (mx - pl) / pw * (V.xmax - V.xmin), wy = V.ymax - (my - PAD.t) / ph * (V.ymax - V.ymin);
    V = { xmin: wx - (wx - V.xmin) / f, xmax: wx + (V.xmax - wx) / f, ymin: wy - (wy - V.ymin) / f, ymax: wy + (V.ymax - wy) / f }; redraw(); }
  wrap.addEventListener("pointerdown", (e) => { if (e.button !== 0) return; drag = { x: e.clientX, y: e.clientY, V: { ...V } }; wrap.setPointerCapture(e.pointerId); wrap.classList.add("grab"); });
  wrap.addEventListener("pointermove", (e) => { const r = wrap.getBoundingClientRect(); hover = { x: e.clientX - r.left, y: e.clientY - r.top };
    if (drag) { const pw = W - PAD.l - PAD.r, ph = H - PAD.t - PAD.b, dx = (e.clientX - drag.x) / pw * (drag.V.xmax - drag.V.xmin), dy = (e.clientY - drag.y) / ph * (drag.V.ymax - drag.V.ymin); V = { xmin: drag.V.xmin - dx, xmax: drag.V.xmax - dx, ymin: drag.V.ymin + dy, ymax: drag.V.ymax + dy }; } redraw(); });
  wrap.addEventListener("pointerup", () => { drag = null; wrap.classList.remove("grab"); });
  wrap.addEventListener("pointerleave", () => { hover = null; redraw(); });
  wrap.addEventListener("wheel", (e) => { if (!e.ctrlKey) return; e.preventDefault(); const r = wrap.getBoundingClientRect(); zoomAt(e.deltaY < 0 ? 1.18 : 1 / 1.18, e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  wrap.addEventListener("dblclick", fit);
  new ResizeObserver(() => { if (wrap.clientWidth && !drag) { if (!W) fit(); else redraw(); } }).observe(wrap);
  sp.curves.forEach((c) => { const b = document.createElement("button"); b.className = "pl-item"; b.innerHTML = `<i style="background:${c.color}"></i>${esc(c.label)}`; b.onclick = () => { c.on = !c.on; b.classList.toggle("off", !c.on); redraw(); }; legend.appendChild(b); });
  if (sp.points.length) { const b = document.createElement("span"); b.className = "pl-item static"; b.innerHTML = `<i style="background:#facc15"></i>${sp.points.length} point${sp.points.length > 1 ? "s" : ""}`; legend.appendChild(b); }
  el.querySelector(".rich-acts").onclick = (e) => { const a = e.target.dataset.a; if (!a) return;
    if (a === "fit") fit(); else if (a === "in") zoomAt(1.3); else if (a === "out") zoomAt(1 / 1.3);
    else if (a === "copy") navigator.clipboard?.writeText(src).then(() => toast("Graph code copied")).catch(() => {});
    else if (a === "full") { el.classList.toggle("full"); setTimeout(fit, 60); }
    else if (a === "png") { draw(); api().save_blob("graph.png", cv.toDataURL("image/png").split(",")[1]).then((r) => r.ok && toast("Saved")); } };
  requestAnimationFrame(fit);
}

// ============================================================ thinking phrases in purple
const TH_SKIP = "pre,code,.katex,.mathblock,.rich,.runwrap,.hl-think,a";
const THINK_RE = /(?<![\w'’])(?:(?:ok(?:ay)?|so|now|first|next|then|alright|actually|well)\s*,?\s+)?(?:let me(?! know\b)|let['’]s|let us|i['’]ll try|i will try|i need to|i should|i can try|i wonder|i want to|time to|hmm+|wait(?=\s*[,.…!—-]))(?![a-z'’])[^.!?\n…]*(?:\.\.\.|…|[.!?])?/gi;
function thinkify(root) {
  if (state.settings.thinkhl === false) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement.closest(TH_SKIP) || !/\w/.test(n.nodeValue) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) }), todo = [];
  for (let n; (n = w.nextNode()); ) todo.push(n);
  todo.forEach((n) => {
    const t = n.nodeValue; THINK_RE.lastIndex = 0; if (!THINK_RE.test(t)) return; THINK_RE.lastIndex = 0;
    const frag = document.createDocumentFragment(); let last = 0, m;
    while ((m = THINK_RE.exec(t))) { if (m.index > last) frag.appendChild(document.createTextNode(t.slice(last, m.index))); const s = document.createElement("span"); s.className = "hl-think"; s.title = "The AI thinking out loud"; s.textContent = m[0]; frag.appendChild(s); last = m.index + m[0].length; if (m[0].length === 0) THINK_RE.lastIndex++; }
    if (last < t.length) frag.appendChild(document.createTextNode(t.slice(last))); n.replaceWith(frag);
  });
}

// ---------- wrap the renderer: hydrate rich blocks, colour thinking phrases ----------
const baseUpdateAiRich = updateAi;
updateAi = function (node, m) {
  baseUpdateAiRich(node, m);
  const ans = node.querySelector(".answer"); if (!ans) return;
  hydrate(ans, m, node.classList.contains("streaming"));
  thinkify(ans);
};

// ============================================================ Math switch (uses the Math Solver agent)
(function () {
  const b = document.createElement("button"); b.id = "math-toggle"; b.className = "sw"; b.title = "Solve maths by computing it with Python and SymPy, then checking the answer"; b.innerHTML = "<i></i><span>Math</span>";
  $("img-toggle").after(b);
  b.onclick = () => { if (generating) return; const c = cur(); if (!c) return; if (c.agent && c.agent.id === "math") delete c.agent; else { c.agent = { id: "math", ws: "" }; if (IMG.mode) setImageMode(false); } save(); paintAgentBar(); paintMath(); $("input").focus(); };
})();
function paintMath() { const c = cur(), on = !!(c && c.agent && c.agent.id === "math"); $("math-toggle").classList.toggle("on", on); }
const baseRenderAllRich = renderAll;
renderAll = function () { baseRenderAllRich(); paintMath(); };
const baseSetImageModeRich = setImageMode;
setImageMode = function (on) { if (on) { const c = cur(); if (c && c.agent && c.agent.id === "math") { delete c.agent; paintAgentBar(); paintMath(); } } baseSetImageModeRich(on); };

// ============================================================ settings: web access and thinking colours
(function () {
  const p = $("p-settings"), anchor = $("delete-all");
  const mk = (id, text, sub) => { const l = document.createElement("label"); l.className = "row wide"; l.innerHTML = `<input id="${id}" type="checkbox"><span>${text}<small>${sub}</small></span>`; p.insertBefore(l, anchor); return l.querySelector("input"); };
  const web = mk("set-web", "Let agents use the web", "Agents with the web tools can search and open pages. This is the only time Quasar uses the internet apart from downloads you start; the words searched leave this PC.");
  const th = mk("set-thinkhl", "Colour thinking phrases", "Marks the AI's “let me try…” narration in purple so you can tell its thinking from its answer.");
  web.onchange = () => { state.settings.web = web.checked; api().set_web(web.checked); save(); };
  th.onchange = () => { state.settings.thinkhl = th.checked; save(); renderMessages(); };
})();
const baseApplySettingsRich = applySettings;
applySettings = function () { baseApplySettingsRich(); $("set-web").checked = state.settings.web !== false; $("set-thinkhl").checked = state.settings.thinkhl !== false; api().set_web(state.settings.web !== false); };

// "~5.65" is an approximation, not strikethrough: only ~~double tildes~~ strike text through
marked.use({ tokenizer: { del(src) { const m = /^~~(?=\S)([\s\S]*?\S)~~/.exec(src); if (m) return { type: "del", raw: m[0], text: m[1], tokens: this.lexer.inlineTokens(m[1]) }; } } });
