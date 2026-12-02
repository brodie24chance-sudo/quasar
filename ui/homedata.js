"use strict";
// More on the Home screen: a token usage card (bars for each day, totals, which thinking levels and agents you use) and a
// storage card (a bar that grows in, and your biggest models). Both read from the same numbers as Profile and Settings.

(function build() {
  const stats = $("hm2-stats"); if (!stats) return;
  const wrap = document.createElement("div"); wrap.className = "hd-grid"; wrap.id = "hd-grid";
  wrap.innerHTML = `<section class="hd-card" id="hd-tok"><div class="hd-h"><h4>Token usage</h4><div class="hd-tabs" id="hd-tabs" role="tablist"><button data-d="7">7 days</button><button data-d="14" class="on">14 days</button><button data-d="30">30 days</button></div></div>
      <div class="hd-sums" id="hd-sums"></div><div class="hd-chart" id="hd-chart"></div><div class="hd-axis" id="hd-axis"></div><div class="hd-tip" id="hd-tip" hidden></div>
      <div class="hd-split" id="hd-split"></div></section>
    <section class="hd-card" id="hd-sto"><div class="hd-h"><h4>Storage</h4><button class="hd-link" id="hd-manage" type="button">Manage</button></div>
      <div class="hd-big"><b id="hd-used">0 GB</b><span id="hd-free"></span></div><div class="hd-bar" id="hd-bar"></div><div class="hd-leg" id="hd-leg"></div>
      <div class="hd-sub">Biggest models</div><div class="hd-models" id="hd-models"></div></section>`;
  stats.after(wrap);
  $("hd-tabs").onclick = (e) => { const b = e.target.closest("button[data-d]"); if (!b) return; HD.days = +b.dataset.d; $("hd-tabs").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); hdTokens(true); };
  $("hd-manage").onclick = () => { closePanels(); openPanel("settings"); setTimeout(() => sxShow("Storage"), 120); };
  const chart = $("hd-chart");
  chart.addEventListener("pointermove", (e) => { const c = e.target.closest(".hd-c"); const tip = $("hd-tip"); if (!c) { tip.hidden = true; return; }
    tip.textContent = `${c.dataset.l} · ${tokFmt(+c.dataset.t)} tokens · ${c.dataset.r} replies`; tip.hidden = false; const hr = $("hd-tok").getBoundingClientRect(), r = c.getBoundingClientRect();
    tip.style.left = Math.max(8, Math.min(hr.width - tip.offsetWidth - 8, r.left - hr.left + r.width / 2 - tip.offsetWidth / 2)) + "px"; tip.style.top = r.top - hr.top - 34 + "px"; });
  chart.addEventListener("pointerleave", () => ($("hd-tip").hidden = true));
})();
const HD = { days: 14 };
const ST_COL = { models: "#4f8cff", images: "#a78bfa", voice: "#2fc9d6", data: "#ffb547", other: "#8b8b95" };

function hdTokens(animate) {
  const u = typeof usage === "function" ? usage() : { days: {}, modes: {}, agents: {}, speed: { n: 0, sum: 0 }, total: 0 };
  const now = new Date(); now.setHours(0, 0, 0, 0); const rows = [];
  for (let i = HD.days - 1; i >= 0; i--) { const d = new Date(now); d.setDate(d.getDate() - i); const v = u.days[dayKey(d)] || { t: 0, r: 0 }; rows.push({ d, t: v.t, r: v.r }); }
  const sum = (n) => { let t = 0, r = 0; for (let i = 0; i < n; i++) { const d = new Date(now); d.setDate(d.getDate() - i); const v = u.days[dayKey(d)]; if (v) { t += v.t; r += v.r; } } return [t, r]; };
  const [t7, r7] = sum(7), [t30, r30] = sum(30), today = (u.days[dayKey()] || { t: 0 }).t, peak = Math.max(0, ...Object.values(u.days).map((x) => x.t));
  const avg = r30 ? Math.round(t30 / r30) : 0;
  $("hd-sums").innerHTML = [["Today", today], ["Last 7 days", t7], ["Last 30 days", t30], ["All time", u.total, u.est ? "~" : ""]].map(([l, v, pre], i) => `<div style="--d:${i * 50}ms"><b data-v="${v}" data-p="${pre || ""}">0</b><span>${l}</span></div>`).join("") + `<div style="--d:200ms"><b>${avg ? tokFmt(avg) : "-"}</b><span>per reply</span></div>`;
  $("hd-sums").querySelectorAll("b[data-v]").forEach((b) => fxCount(b, +b.dataset.v, (n) => b.dataset.p + tokFmt(n)));
  const max = Math.max(1, ...rows.map((r) => r.t)), avgDay = rows.reduce((n, r) => n + r.t, 0) / rows.length;
  $("hd-chart").style.setProperty("--n", rows.length);
  $("hd-chart").innerHTML = rows.map((r, i) => { const h = r.t ? Math.max(4, (r.t / max) * 100) : 2; const today = i === rows.length - 1;
    return `<i class="hd-c${today ? " now" : ""}${r.t ? "" : " z"}" data-t="${r.t}" data-r="${r.r}" data-l="${r.d.toLocaleDateString("en", { month: "short", day: "numeric" })}" style="--h:${h}%;--d:${i * 22}ms"></i>`; }).join("") + (avgDay > 0 ? `<u class="hd-avg" style="bottom:${(avgDay / max) * 100}%" title="Average ${tokFmt(avgDay)} a day"></u>` : "");
  $("hd-axis").innerHTML = `<span>${rows[0].d.toLocaleDateString("en", { month: "short", day: "numeric" })}</span><span>${tokFmt(max)} peak a day</span><span>Today</span>`;
  // how you use it: thinking levels and agents
  const bars = (obj, names) => { const e = Object.entries(obj || {}).sort((a, b) => b[1] - a[1]).slice(0, 4), tot = e.reduce((n, x) => n + x[1], 0) || 1;
    return e.length ? e.map(([k, v]) => `<div class="hd-r"><span>${esc(names(k))}</span><i><b style="--w:${(v / tot) * 100}%"></b></i><em>${Math.round((v / tot) * 100)}%</em></div>`).join("") : `<div class="hd-none">Nothing yet</div>`; };
  const modeName = (k) => (typeof MODES !== "undefined" && MODES[k] ? MODES[k].label : k), agName = (k) => (typeof agentById === "function" && agentById(k) ? agentById(k).name : k);
  const sp = u.speed && u.speed.n ? Math.round(u.speed.sum / u.speed.n) : 0;
  $("hd-split").innerHTML = `<div><div class="hd-sub">Thinking levels</div>${bars(u.modes, modeName)}</div><div><div class="hd-sub">Agents${sp ? ` · ${sp} tokens/s average` : ""}</div>${bars(u.agents, agName)}</div>`;
  if (animate) { const p = $("p-home"); p.classList.remove("seen"); void p.offsetWidth; setTimeout(() => p.classList.add("seen"), 30); }
}
async function hdStorage() {
  let r; try { r = await api().storage_info(); } catch (e) { return; }
  if (!r || !r.ok) return;
  const parts = [...r.folders.map((f) => ({ k: f.key, label: f.label, bytes: f.bytes })), { k: "other", label: "Other", bytes: r.other }].filter((p) => p.bytes > 0), total = Math.max(1, parts.reduce((n, p) => n + p.bytes, 0));
  fxCount($("hd-used"), r.total, (n) => gb(n)); $("hd-free").textContent = r.free ? `used · ${gb(r.free)} free on this drive` : "used by Orlune";
  $("hd-bar").innerHTML = parts.map((p, i) => `<i style="--w:${((p.bytes / total) * 100).toFixed(2)}%;--c:${ST_COL[p.k]};--d:${i * 90}ms" title="${esc(p.label)} · ${gb(p.bytes)}"></i>`).join("");
  $("hd-leg").innerHTML = parts.map((p) => `<span><i style="background:${ST_COL[p.k]}"></i>${esc(p.label)}<b>${gb(p.bytes)}</b></span>`).join("");
  const ms = [...r.models].filter((m) => m.size > 0).sort((a, b) => b.size - a.size).slice(0, 4), top = Math.max(1, ...ms.map((m) => m.size));
  $("hd-models").innerHTML = ms.length ? ms.map((m) => `<div class="hd-r"><span title="${esc(m.name)}">${esc(typeof parseModel === "function" ? parseModel(m.name, m.size).pretty : m.name)}</span><i><b style="--w:${(m.size / top) * 100}%"></b></i><em>${gb(m.size)}</em></div>`).join("") : `<div class="hd-none">No models yet</div>`;
}
const baseHomePaintHD = homePaint;
homePaint = async function () { await baseHomePaintHD(); hdTokens(false); hdStorage(); };
