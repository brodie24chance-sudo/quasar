"use strict";
// The upload pill. Adding a picture (file picker, paste or drop) shows a pill above the message box: it reaches up, the file
// drops in, the blue fill follows the real read progress, and it shrinks to "Uploaded" with a few bubbles. Reading a local
// file is nearly instant, so the shown percentage climbs at a calm pace (about a second) instead of jumping.

const UP_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V4"/><path d="m7 9 5-5 5 5"/><path d="M20 15v3a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-3"/></svg>';
const UP_CHECK = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';
const upReduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function upStack() {
  let s = document.getElementById("up-stack");
  let fresh = false; if (!s) { s = document.createElement("div"); s.id = "up-stack"; s.style.transition = "none"; document.body.appendChild(s); fresh = true; }
  const box = $("box"), tray = $("attach"); if (box) { const r = box.getBoundingClientRect(), t = tray && !tray.hidden ? tray.getBoundingClientRect() : null; s.style.left = r.left + r.width / 2 + "px"; s.style.bottom = Math.max(16, innerHeight - Math.min(r.top, t ? t.top : r.top) + 12) + "px"; }
  if (fresh) { void s.offsetWidth; s.style.transition = ""; }
  return s;
}
function upStart(file) {
  const el = document.createElement("div"); el.className = "up";
  const ext = ((file.name.match(/\.([A-Za-z0-9]+)$/) || [])[1] || file.type.split("/")[1] || "file").slice(0, 4).toUpperCase();
  el.innerHTML = `<div class="up-pct">0%</div><div class="up-pill"><i class="up-fill"></i><span class="up-ico">${UP_ICON}</span><span class="up-name"></span><span class="up-type">${esc(ext)}</span><span class="up-ok">${UP_CHECK}Uploaded</span>
    ${[10, 24, 38, 52, 66, 80].map((x, i) => `<i class="up-b" style="left:${x}%;width:${5 + (i % 3) * 3}px;height:${5 + (i % 3) * 3}px;animation-delay:${i * 70}ms"></i>`).join("")}</div>`;
  el.querySelector(".up-name").textContent = file.name || "Picture";
  upStack().appendChild(el); void el.offsetWidth; el.classList.add("in", "busy");
  const fill = el.querySelector(".up-fill"), pct = el.querySelector(".up-pct");
  const P = { target: 0, shown: 0, finishing: false, ended: false, last: performance.now() };
  const minMs = upReduced() ? 1 : 900;
  (function tick(now) {
    if (P.ended) return;
    const dt = now - P.last; P.last = now;
    const cap = P.finishing ? 1 : Math.min(P.target, 0.94);
    P.shown = Math.min(cap, P.shown + dt / minMs);
    fill.style.width = P.shown * 100 + "%"; pct.textContent = Math.round(P.shown * 100) + "%";
    if (P.finishing && P.shown >= 1) return upDone(el, P);
    requestAnimationFrame(tick);
  })(performance.now());
  return {
    set: (f) => { P.target = Math.max(P.target, f); },
    done: () => { P.finishing = true; },
    fail: () => { P.ended = true; el.classList.remove("busy"); el.classList.add("fail"); pct.textContent = "Could not add it"; setTimeout(() => upLeave(el), 1800); },
  };
}
function upDone(el, P) {
  upStack(); P.ended = true; el.classList.remove("busy"); el.classList.add("done");
  setTimeout(() => upLeave(el), upReduced() ? 600 : 1500);
}
function upLeave(el) { el.classList.add("out"); setTimeout(() => el.remove(), 400); }

// every picture added through the picker, paste or drop goes through the pill
addImageFile = async function (file) {
  if (!file || !file.type.startsWith("image/")) return;
  if (file.size > 25e6) return toast("That image is too large (25 MB max)");
  const pill = upStart(file);
  let data;
  try {
    data = await new Promise((res, rej) => {
      const r = new FileReader();
      r.onprogress = (e) => { if (e.lengthComputable) pill.set((e.loaded / e.total) * 0.8); };
      r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(file);
    });
    pill.set(0.9);
    const r = await api().image_from_upload(data);
    if (!r.ok) { pill.fail(); return toast(r.error || "Could not read that image"); }
    IMG.cache.set(r.id, data); IMG.attach.push(r.id); renderAttach(); upStack(); pill.done(); $("input").focus();
  } catch (e) { pill.fail(); toast("Could not read that image"); }
};
