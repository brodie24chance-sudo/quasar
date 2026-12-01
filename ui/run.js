"use strict";
// Run buttons on code blocks. Python runs in Orlune's locked-down Python; JavaScript runs in a sandboxed
// Worker inside a sandboxed iframe with no network, so even an endless loop cannot freeze the app.

if (!api().code_run) { // preview mock
  Object.assign(api(), {
    code_run: async (code, full) => { await sleep(500); if (/open\(r?['"]C:/.test(code) && !full) return { ok: false, output: "PermissionError: Orlune sandbox: opening C:\\... is not allowed here.", exit: 0, ms: 120, blocked: true, full: false, folder: "", files: [] };
      return { ok: true, output: "285 3.141592653589793", exit: 0, ms: 113, blocked: false, full: !!full, folder: "C:/x", files: [] }; },
    code_stop: async () => true, code_folder: async () => true,
  });
}

const RUN_LANGS = { python: "py", py: "py", python3: "py", javascript: "js", js: "js", node: "js" };

// code blocks get a Run button for Python and JavaScript
marked.use({
  renderer: {
    code(a, lang) {
      const code = typeof a === "string" ? a : a.text, l = ((typeof a === "string" ? lang : a.lang) || "").trim().toLowerCase();
      const run = RUN_LANGS[l] ? `<button class="run" data-kind="${RUN_LANGS[l]}" title="Run this code">Run</button>` : "";
      return `<div class="codeblock"><div class="codehead"><span>${esc(l || "code")}</span><span class="cb-acts">${run}<button class="copy">Copy code</button></span></div><pre><code>${esc(code)}</code></pre></div>`;
    },
  },
});

// results live on the message so they survive re-renders and restarts
function codeOf(block) { return block.querySelector("pre code").innerText; }
function blockIndex(node, block) { return [...node.querySelectorAll(".answer .codeblock")].indexOf(block); }
function outHTML(r, kind) {
  const state = r.running ? "running" : r.ok ? "ok" : "bad";
  const where = kind === "js" ? "sandboxed JavaScript" : r.full ? "full access" : "locked down";
  const head = r.running ? `<span class="ro-dot"></span>Running<span class="dots"></span>`
    : `${r.ok ? "Ran" : r.timed_out ? "Stopped" : "Failed"} in ${(r.ms / 1000).toFixed(2)}s · ${where}`;
  const acts = r.running ? `<button class="ro-stop">Stop</button>`
    : `${r.blocked && kind === "py" ? '<button class="ro-full" title="Run again without the sandbox limits">Run with full access</button>' : ""}${r.files && r.files.length ? '<button class="ro-open">Open output folder</button>' : ""}<button class="ro-x" title="Hide output">✕</button>`;
  return `<div class="runout ${state}"><div class="ro-h"><span>${head}</span><span class="ro-acts">${acts}</span></div>${r.running ? "" : `<pre>${esc(r.output || "")}</pre>`}${r.blocked && !r.full ? '<div class="ro-note">Orlune blocked something this code tried to do. Windows stops locked-down code changing files outside its own folder and starting programs; Orlune\'s own checks also stop it reading your other files and using the internet.</div>' : ""}${r.files && r.files.length ? `<div class="ro-note">Files made: ${esc(r.files.join(", "))}</div>` : ""}</div>`;
}
function attachRuns(node, m) {
  if (!m || !m.runs) return;
  const blocks = node.querySelectorAll(".answer .codeblock");
  Object.entries(m.runs).forEach(([i, r]) => {
    const b = blocks[+i]; if (!b) return;
    let o = b.nextElementSibling;
    if (!o || !o.classList.contains("runwrap")) { o = document.createElement("div"); o.className = "runwrap"; b.after(o); }
    o.innerHTML = outHTML(r, r.kind);
  });
}
const baseUpdateAiRun = updateAi;
updateAi = function (node, m) { node._m = m; baseUpdateAiRun(node, m); attachRuns(node, m); };

// JavaScript sandbox: Worker inside an opaque-origin iframe, CSP blocks all network
function runJS(code, timeoutMs = 5000) {
  return new Promise((resolve) => {
    const t0 = performance.now(), lines = [];
    const f = document.createElement("iframe");
    f.setAttribute("sandbox", "allow-scripts"); f.style.display = "none";
    const workerSrc = `const out=(...a)=>postMessage({t:"log",s:a.map(x=>{try{return typeof x==="string"?x:JSON.stringify(x)}catch(e){return String(x)}}).join(" ")});console.log=console.info=console.warn=console.error=out;onmessage=async(e)=>{try{await (0,eval)(e.data);await new Promise(r=>setTimeout(r,50));postMessage({t:"done"})}catch(err){postMessage({t:"err",s:String(err&&err.stack||err)})}};`;
    f.srcdoc = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:"><script>
      try { const w = new Worker(URL.createObjectURL(new Blob([${JSON.stringify(workerSrc)}], {type:"text/javascript"})));
        w.onmessage = (e) => parent.postMessage(Object.assign({mokuRun:1}, e.data), "*");
        w.onerror = (e) => parent.postMessage({mokuRun:1, t:"err", s:e.message}, "*");
        onmessage = (e) => w.postMessage(e.data); parent.postMessage({mokuRun:1, t:"ready"}, "*");
      } catch (e) { parent.postMessage({mokuRun:1, t:"err", s:"Could not start the sandbox: " + e}, "*"); }<\/script>`;
    let done = false;
    const finish = (ok, extra) => { if (done) return; done = true; window.removeEventListener("message", onMsg); clearTimeout(timer); f.remove();
      resolve({ ok, output: (lines.join("\n") + (extra ? (lines.length ? "\n" : "") + extra : "")).slice(0, 200000) || "(no output)", ms: Math.round(performance.now() - t0), kind: "js" }); };
    const onMsg = (e) => { if (e.source !== f.contentWindow || !e.data || !e.data.mokuRun) return;
      const d = e.data; if (d.t === "ready") f.contentWindow.postMessage(code, "*"); else if (d.t === "log") { if (lines.length < 5000) lines.push(d.s); } else if (d.t === "done") finish(true); else if (d.t === "err") finish(false, d.s); };
    window.addEventListener("message", onMsg);
    const timer = setTimeout(() => finish(false, `[stopped: took longer than ${timeoutMs / 1000} seconds]`), timeoutMs);
    document.body.appendChild(f);
  });
}

let runSeq = 0;
async function runBlock(node, block, full) {
  const m = node._m || (node.closest(".line") || {})._m; if (!m) return;
  const i = blockIndex(node, block), kind = block.querySelector(".run").dataset.kind, code = codeOf(block);
  if (full && !confirm("Run with full access?\n\nThe code will be able to read and change your files, start programs and use the internet. Only do this if you trust what it does.")) return;
  m.runs = m.runs || {};
  const rid = "r" + (++runSeq) + Date.now().toString(36);
  m.runs[i] = { running: true, kind, rid }; attachRuns(node, m); Mascot.set("work");
  const r = kind === "js" ? await runJS(code) : await api().code_run(code, !!full, rid, 30);
  m.runs[i] = { ...r, kind }; attachRuns(node, m); save();
  Mascot.set("idle"); r.ok ? Mascot.happy() : Mascot.emote(r.blocked ? "confused" : "hurt", 14);
}
$("messages").addEventListener("click", (e) => {
  const node = e.target.closest(".line.ai"); if (!node) return;
  const run = e.target.closest(".run"), wrap = e.target.closest(".runwrap");
  if (run) return runBlock(node, run.closest(".codeblock"), false);
  if (!wrap) return;
  const block = wrap.previousElementSibling, m = node._m, i = blockIndex(node, block), r = m && m.runs && m.runs[i];
  if (e.target.closest(".ro-full")) runBlock(node, block, true);
  else if (e.target.closest(".ro-stop") && r) api().code_stop(r.rid);
  else if (e.target.closest(".ro-open") && r) api().code_folder(r.folder);
  else if (e.target.closest(".ro-x") && r) { delete m.runs[i]; wrap.remove(); save(); }
});
