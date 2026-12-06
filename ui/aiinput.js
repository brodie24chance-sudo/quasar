"use strict";
// The message box, made to move like the sample you sent: it rests as a calm pill on the empty screen and springs open
// when you click or type, chip labels morph instead of snapping, menus have a highlight that glides between rows,
// attachments slide up as a tab and open full size from where they sit, and voice input gets live bars and a stop button.

const AI_SPRING = "cubic-bezier(0.175, 0.885, 0.32, 1.275)";
const aiReduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------- 1. the box rests as a pill on the empty screen and opens on focus ----------
function aiBoxSync() {
  const box = $("box"); if (!box) return;
  const empty = document.body.classList.contains("fc-empty"), focused = box.contains(document.activeElement);
  const has = ($("input").value || "").trim() !== "" || (typeof IMG !== "undefined" && IMG.attach.length > 0);
  const busy = (typeof generating !== "undefined" && generating) || (typeof VOICE !== "undefined" && (VOICE.recording || VOICE.busy));
  const menu = document.querySelector("#model-menu:not([hidden]),#mode-menu:not([hidden]),#chatmode-menu:not([hidden]),#think-pop:not([hidden]),#composer-tools:not([hidden])");
  box.classList.toggle("ai-collapsed", empty && !focused && !has && !busy && !menu);
}
["focusin", "focusout", "input"].forEach((t) => $("box").addEventListener(t, () => setTimeout(aiBoxSync, 0)));
document.addEventListener("pointerdown", () => setTimeout(aiBoxSync, 0), true);
new MutationObserver(aiBoxSync).observe(document.body, { attributes: true, attributeFilter: ["class"] });
const baseRenderAllAI = renderAll; renderAll = function () { baseRenderAllAI(); aiBoxSync(); };
const baseRenderAttachAI = renderAttach;
renderAttach = function () { baseRenderAttachAI(); aiTray(); aiBoxSync(); };
// clicking the resting pill opens it and puts the cursor in the message
$("box").addEventListener("pointerdown", (e) => { if ($("box").classList.contains("ai-collapsed")) { $("box").classList.remove("ai-collapsed"); setTimeout(() => $("input").focus(), 30); } }, true);
setTimeout(aiBoxSync, 400); setInterval(aiBoxSync, 600);

// ---------- 2. chip labels morph: the pill glides to its new width and the new words fade in ----------
function aiMorph(btn) {
  const txt = btn.textContent;
  if (btn._aiT === undefined) { btn._aiT = txt; return; }
  if (txt === btn._aiT) return;
  const w0 = btn._aiW || btn.getBoundingClientRect().width;
  btn._aiT = txt;
  if (aiReduced() || !btn.offsetParent) { btn._aiW = btn.getBoundingClientRect().width; return; }
  btn.style.width = "auto"; const w1 = btn.getBoundingClientRect().width;
  if (Math.abs(w1 - w0) > 1 && btn.id !== "model-btn") {
    btn.style.width = w0 + "px"; if (btn.id !== "mode-btn") btn.style.overflow = "hidden"; void btn.offsetWidth;
    btn.style.transition = `width .32s ${AI_SPRING}`; btn.style.width = w1 + "px";
    clearTimeout(btn._aiTm); btn._aiTm = setTimeout(() => { btn.style.width = ""; btn.style.transition = ""; btn.style.overflow = ""; btn._aiW = btn.getBoundingClientRect().width; }, 360);
  } else { btn.style.width = ""; btn._aiW = w1; }
  btn.classList.remove("ai-in"); void btn.offsetWidth; btn.classList.add("ai-in");
}
["mode-btn", "chatmode-btn", "model-btn"].forEach((id) => {
  const b = $(id); if (!b) return; b._aiT = b.textContent; b._aiW = b.getBoundingClientRect().width;
  new MutationObserver(() => aiMorph(b)).observe(b, { childList: true, characterData: true, subtree: true });
});

// ---------- 3. a highlight that glides between menu rows ----------
const AI_MENUS = [["#model-menu .mm-list", ".mm-row"], ["#mode-menu", ".mi"], ["#chatmode-menu", ".mi"]];
document.addEventListener("pointerover", (e) => {
  for (const [host, rows] of AI_MENUS) {
    const row = e.target.closest && e.target.closest(`${host} ${rows}`); if (!row) continue;
    const h = row.closest(host); let hl = h.querySelector(":scope > .mi-hl");
    if (!hl) { hl = document.createElement("i"); hl.className = "mi-hl"; h.prepend(hl); }
    const first = hl.dataset.on !== "1"; hl.dataset.on = "1";
    if (first) hl.style.transition = "opacity .15s ease";
    else hl.style.transition = `transform .3s ${AI_SPRING}, height .3s ${AI_SPRING}, width .3s ${AI_SPRING}, opacity .15s ease`;
    hl.style.width = row.offsetWidth + "px"; hl.style.height = row.offsetHeight + "px";
    hl.style.transform = `translate(${row.offsetLeft}px,${row.offsetTop}px)`; hl.style.opacity = "1";
    return;
  }
});
document.addEventListener("pointerout", (e) => {
  for (const [host] of AI_MENUS) {
    const h = e.target.closest && e.target.closest(host); if (!h || h.contains(e.relatedTarget)) continue;
    const hl = h.querySelector(":scope > .mi-hl"); if (hl) { hl.style.opacity = "0"; hl.dataset.on = "0"; }
  }
});

// ---------- 4. attachments: a tab that slides up, and a viewer that opens from the thumbnail ----------
function aiTray() {
  const tray = $("attach"); if (!tray) return;
  [...tray.querySelectorAll(".att")].forEach((a, i) => {
    a.style.animationDelay = i * 35 + "ms"; a.classList.add("ai-att");
    const img = a.querySelector("img"); if (!img || a._ai) return; a._ai = true;
    a.addEventListener("click", (e) => { if (e.target.closest(".att-x")) return; e.stopPropagation(); aiGallery(img, a); });
  });
}
function aiGallery(img, thumb) {
  if (!img.src) return;
  const nw = img.naturalWidth || 800, nh = img.naturalHeight || 600, from = thumb.getBoundingClientRect();
  const maxW = Math.min(innerWidth * 0.86, 640), maxH = Math.min(innerHeight * 0.78, 760), s = Math.min(maxW / nw, maxH / nh, 1.6), w = nw * s, h = nh * s;
  const ov = document.createElement("div"); ov.className = "ai-gal"; ov.setAttribute("role", "dialog"); ov.setAttribute("aria-modal", "true");
  ov.innerHTML = `<div class="ai-gal-bg"></div><div class="ai-gal-img"><img alt=""></div><button class="ai-gal-x" type="button" aria-label="Close">${fxSvg("close", 16)}</button>`;
  const box = ov.querySelector(".ai-gal-img"); ov.querySelector("img").src = img.src; document.body.appendChild(ov);
  const set = (r, rad) => { box.style.top = r.top + "px"; box.style.left = r.left + "px"; box.style.width = r.width + "px"; box.style.height = r.height + "px"; box.style.borderRadius = rad + "px"; };
  set(from, 12); void ov.offsetWidth; ov.classList.add("open");
  const to = { top: (innerHeight - h) / 2, left: (innerWidth - w) / 2, width: w, height: h };
  requestAnimationFrame(() => requestAnimationFrame(() => { box.style.transition = aiReduced() ? "none" : `top .45s ${AI_SPRING}, left .45s ${AI_SPRING}, width .45s ${AI_SPRING}, height .45s ${AI_SPRING}, border-radius .45s ${AI_SPRING}, box-shadow .45s ease`; set(to, 20); box.classList.add("up"); }));
  let closing = false;
  const close = () => {
    if (closing) return; closing = true; ov.classList.remove("open"); document.removeEventListener("keydown", onKey, true);
    const back = document.body.contains(thumb) ? thumb.getBoundingClientRect() : from;
    box.style.transition = aiReduced() ? "none" : "top .3s ease-out, left .3s ease-out, width .3s ease-out, height .3s ease-out, border-radius .3s ease-out, box-shadow .3s ease"; box.classList.remove("up"); set(back, 12);
    setTimeout(() => ov.remove(), aiReduced() ? 0 : 320);
  };
  const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
  document.addEventListener("keydown", onKey, true); ov.addEventListener("click", close);
}

// ---------- 5. voice: the mic turns into a stop button and live bars follow your voice ----------
(function voiceBars() {
  if (typeof micBtn === "undefined") return;
  micBtn.insertAdjacentHTML("beforeend", `<span class="mic-stop" aria-hidden="true"><svg viewBox="0 0 14 14" width="14" height="14"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" fill="currentColor"/></svg></span>`);
  const baseShowLive = showLive;
  showLive = function (on, label) {
    baseShowLive(on, label);
    const el = $("voice-live"); if (!el || !on || label || el.querySelector(".vbars")) return;
    const wave = el.querySelector("#voice-wave");
    if (wave) return; // the glyph mound (orl29.js) draws the level instead of five bars
    const bars = document.createElement("span"); bars.className = "vbars"; bars.innerHTML = "<i></i><i></i><i></i><i></i><i></i>";
    if (wave) { wave.style.display = "none"; wave.after(bars); } else el.prepend(bars);
    const draw = () => {
      if (!document.body.contains(bars)) return;
      const hist = (typeof VOICE !== "undefined" && VOICE.hist) || [], n = hist.length;
      [...bars.children].forEach((b, i) => { const v = n ? hist[Math.max(0, n - 5 + i)] || 0 : 0; b.style.height = Math.max(4, Math.min(22, 4 + v * 26)) + "px"; });
      requestAnimationFrame(draw);
    };
    requestAnimationFrame(draw);
  };
})();
