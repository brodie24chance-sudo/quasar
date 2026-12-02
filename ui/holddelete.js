"use strict";
// Hold to uninstall: press and hold the button while a red fill sweeps across it. Let go, slide off, or press Escape
// and it rolls back; keep holding and the model is removed. No dialog box, and no way to do it by accident.

const HD_MS = 1100;

function holdDelete(btn, { label = "Uninstall", doneLabel = "Removed", ms = HD_MS, disabled = false, why = "", onConfirm }) {
  btn.type = "button"; btn.classList.add("hd");
  btn.innerHTML = `<span class="hd-l">${esc(label)}</span><span class="hd-f" aria-hidden="true"><span>Keep holding</span></span><span class="hd-ok" aria-hidden="true"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>${esc(doneLabel)}</span>`;
  btn.title = disabled ? why : "Press and hold to uninstall";
  btn.setAttribute("aria-label", `${label}, press and hold`);
  btn.disabled = !!disabled; if (disabled) return btn;
  let timer = 0, pid = null, state = "idle";
  const set = (s) => { state = s; btn.dataset.s = s; };
  const cancel = () => { if (state !== "hold") return; clearTimeout(timer); pid = null; set("idle"); };
  const start = (how) => {
    if (state !== "idle") return;
    btn.dataset.how = how; btn.style.setProperty("--hd-ms", ms + "ms"); set("hold");
    timer = setTimeout(async () => {
      if (state !== "hold") return;
      pid = null; set("done");
      try { const ok = await onConfirm(); if (ok === false) set("idle"); } catch (e) { set("idle"); }
    }, ms);
  };
  btn.addEventListener("pointerdown", (e) => { if (!e.isPrimary || e.button !== 0) return; pid = e.pointerId; try { btn.setPointerCapture(pid); } catch (x) {} start("pointer"); });
  btn.addEventListener("pointermove", (e) => {
    if (state !== "hold" || e.pointerId !== pid) return;
    const r = btn.getBoundingClientRect(), pad = 10;
    if (e.clientX < r.left - pad || e.clientX > r.right + pad || e.clientY < r.top - pad || e.clientY > r.bottom + pad) { cancel(); try { btn.releasePointerCapture(pid); } catch (x) {} }
  });
  ["pointerup", "pointercancel", "lostpointercapture"].forEach((t) => btn.addEventListener(t, cancel));
  btn.addEventListener("keydown", (e) => { if (e.key === "Escape") { cancel(); return; } if ((e.key === "Enter" || e.key === " ") && !e.repeat) { e.preventDefault(); start("key"); } });
  btn.addEventListener("keyup", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); cancel(); } });
  btn.addEventListener("blur", cancel);
  btn.addEventListener("click", (e) => e.preventDefault());
  return btn;
}

// the actual removal, shared by the Storage page and the Models panel
async function uninstallModel(m, rowEl) {
  const name = typeof parseModel === "function" ? parseModel(m.name, m.size || 0).pretty : m.name;
  let res; try { res = await api().delete_model(m.path); } catch (e) { res = { ok: false, error: "Could not reach the app" }; }
  if (!res || !res.ok) { toast((res && res.error) || "Could not uninstall it"); return false; }
  toast(`Uninstalled ${name}${m.size ? " · freed " + gb(m.size) : ""}`);
  if (rowEl && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    rowEl.style.height = rowEl.offsetHeight + "px"; rowEl.style.overflow = "hidden"; void rowEl.offsetHeight;
    rowEl.classList.add("hd-gone"); rowEl.style.height = "0px";
    await new Promise((r) => setTimeout(r, 380));
  }
  return true;
}
