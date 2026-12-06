"use strict";
// A glyph whip beside the send button. Cracking it switches thinking off (Low mode) so replies come back faster;
// cracking it again puts your old thinking mode back. The whip is drawn from the same . : + % # @ glyphs as the progress bar.
(function () {
  const send = document.getElementById("send"); if (!send || document.getElementById("whip")) return;
  const b = document.createElement("button"); b.id = "whip"; b.type = "button"; b.className = "whip"; b.setAttribute("aria-pressed", "false");
  b.innerHTML = '<span class="wh-g">~~~</span>'; b.title = "Whip: skip thinking so replies come faster"; send.before(b);
  const ICON = '<svg viewBox="0 0 28 14" width="28" height="14" aria-hidden="true"><rect x="1" y="7" width="8" height="4" rx="2" fill="currentColor" opacity=".9"/><path d="M9 8 C14 8 15 3 20 3 S25 6 27 2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
  b.innerHTML = '<span class="wh-g">' + ICON + '</span>';
  let prev = null;
  const g = b.querySelector(".wh-g");
  // a real whip: a chain of points under simple physics. The handle swings back, then forward, the chain unfolds and its tip
  // passes the speed of a crack, which flashes, throws sparks and makes a snap.
  const N = 26, SEG = 15;
  let cv = null, raf = 0;
  function snap() { try { const A = new (window.AudioContext || window.webkitAudioContext)(), n = A.sampleRate * 0.12, buf = A.createBuffer(1, n, A.sampleRate), d = buf.getChannelData(0); for (let k = 0; k < n; k++) d[k] = (Math.random() * 2 - 1) * Math.pow(1 - k / n, 6); const src = A.createBufferSource(), f = A.createBiquadFilter(); f.type = "highpass"; f.frequency.value = 1800; src.buffer = buf; src.connect(f); f.connect(A.destination); src.start(); } catch (e) {} }
  const LINES = ["Okay!", "Okay, okay!", "Okay okay okay!", "On it!", "Okay, going faster!", "Okay, okay, okay!"], EASE = ["Okay, easing off.", "Okay, back to thinking."];
  function say(text) {
    const line = [...document.querySelectorAll("#messages .line.ai .msc")].pop(), br = (line || b).getBoundingClientRect();
    document.querySelectorAll(".whip-say").forEach((n) => n.remove());
    const el = document.createElement("div"); el.className = "whip-say"; el.style.left = Math.max(8, Math.min(innerWidth - 220, br.left + (line ? br.width + 6 : -80))) + "px"; el.style.top = Math.max(8, br.top - (line ? 4 : 44)) + "px"; document.body.appendChild(el);
    let n = 0; const ty = setInterval(() => { el.textContent = "❯ " + text.slice(0, ++n) + (n < text.length ? "▌" : ""); if (n >= text.length) clearInterval(ty); }, 38);
    setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 400); }, 2400 + text.length * 40);
    try { if (typeof Mascot !== "undefined") Mascot.emote("curious"); } catch (e) {}
  }
  function crack() {
    cancelAnimationFrame(raf); if (cv) cv.remove();
    cv = document.createElement("canvas"); cv.className = "whip-cv"; cv.width = innerWidth; cv.height = innerHeight; document.body.appendChild(cv);
    const x = cv.getContext("2d"), r = b.getBoundingClientRect(), hx0 = r.left + r.width / 2, hy0 = r.top + r.height / 2;
    const P = [], O = []; for (let k = 0; k < N; k++) { P.push({ x: hx0 - k * SEG, y: hy0 - 4 }); O.push({ x: hx0 - k * SEG, y: hy0 - 4 }); }
    const sparks = []; let t0 = performance.now(), cracked = false, flash = 0, lastTip = { x: P[N - 1].x, y: P[N - 1].y };
    const frame = (now) => {
      const t = (now - t0) / 1000; if (t > 1.9) { cv.remove(); cv = null; return; }
      // the hand: draws back (up and right), then snaps forward and up-left, then eases home
      let hx = hx0, hy = hy0 - 4;
      if (t < 0.32) { const u = t / 0.32; hx = hx0 + 46 * u; hy = hy0 - 4 - 70 * u; }
      else if (t < 0.46) { const u = (t - 0.32) / 0.14, e = u * u; hx = hx0 + 46 - 130 * e; hy = hy0 - 74 + 40 * e; }
      else { const u = Math.min(1, (t - 0.46) / 0.5); hx = hx0 - 84 + 84 * u; hy = hy0 - 34 + 30 * u; }
      P[0].x = hx; P[0].y = hy;
      for (let k = 1; k < N; k++) { const p = P[k], o = O[k], vx = (p.x - o.x) * 0.985, vy = (p.y - o.y) * 0.985; o.x = p.x; o.y = p.y; p.x += vx; p.y += vy + 0.35; }
      for (let it = 0; it < 14; it++) for (let k = 1; k < N; k++) { const a = P[k - 1], c = P[k]; let dx = c.x - a.x, dy = c.y - a.y, d = Math.hypot(dx, dy) || 1, df = (d - SEG) / d; if (k === 1) { c.x -= dx * df; c.y -= dy * df; } else { a.x += dx * df * 0.5; a.y += dy * df * 0.5; c.x -= dx * df * 0.5; c.y -= dy * df * 0.5; } }
      const tip = P[N - 1], sp = Math.hypot(tip.x - lastTip.x, tip.y - lastTip.y); lastTip = { x: tip.x, y: tip.y };
      if (!cracked && t > 0.4 && sp > 34) { cracked = true; flash = 1; snap(); for (let k = 0; k < 18; k++) { const a = Math.random() * 6.283, v = 2 + Math.random() * 6; sparks.push({ x: tip.x, y: tip.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, l: 1, c: ".:+%#@"[k % 6] }); } }
      x.clearRect(0, 0, cv.width, cv.height);
      // the whip is written in glyphs: heavy ones at the handle, thinning to dots at the tip, each turned along the line
      x.textAlign = "center"; x.textBaseline = "middle";
      const GL = "@#%+:.", ink = (k) => GL[Math.min(GL.length - 1, Math.floor(k / N * GL.length))];
      for (let k = 1; k < N; k++) {
        const a = P[k - 1], c = P[k], ang2 = Math.atan2(c.y - a.y, c.x - a.x), size = 17 - 8 * (k / N);
        x.font = `700 ${size}px Cascadia Mono, Consolas, monospace`;
        for (let q = 0; q < 2; q++) { const f = q / 2; x.save(); x.translate(a.x + (c.x - a.x) * f, a.y + (c.y - a.y) * f); x.rotate(ang2); x.fillStyle = `rgba(255,${200 - k * 3},${110 - k * 2},${1 - k / (N * 1.3)})`; x.shadowColor = "rgba(255,171,65,.55)"; x.shadowBlur = 8; x.fillText(ink(k), 0, 0); x.restore(); }
      }
      const h1 = P[0], h2 = P[1], ang = Math.atan2(h1.y - h2.y, h1.x - h2.x);
      x.save(); x.translate(h1.x, h1.y); x.rotate(ang); x.font = "800 18px Cascadia Mono, Consolas, monospace"; x.fillStyle = "#ffe1ac"; x.shadowColor = "rgba(255,171,65,.8)"; x.shadowBlur = 10; x.fillText("#%#@", 14, 0); x.restore();
      // the crack
      if (flash > 0) { x.fillStyle = `rgba(255,236,190,${flash * 0.9})`; x.beginPath(); x.arc(tip.x, tip.y, 6 + (1 - flash) * 34, 0, 6.283); x.fill(); x.strokeStyle = `rgba(255,171,65,${flash})`; x.lineWidth = 2; x.beginPath(); x.arc(tip.x, tip.y, 10 + (1 - flash) * 60, 0, 6.283); x.stroke(); flash -= 0.07; }
      x.font = "600 13px Cascadia Mono, Consolas, monospace"; x.textAlign = "center";
      for (const s of sparks) { s.x += s.vx; s.y += s.vy; s.vy += 0.12; s.l -= 0.025; if (s.l > 0) { x.fillStyle = `rgba(255,190,90,${s.l})`; x.fillText(s.c, s.x, s.y); } }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  }
  b.onclick = () => {
    const on = !b.classList.contains("on");
    if (on) { prev = state.settings.mode || null; state.settings.mode = "low"; }
    else { if (prev) state.settings.mode = prev; else delete state.settings.mode; prev = null; }
    b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); crack(); save();
    setTimeout(() => say((on ? LINES : EASE)[Math.floor(Math.random() * (on ? LINES : EASE).length)]), on ? 520 : 200);
    toast(on ? "Whipped: thinking is off, replies will be faster" : "Whip put away: thinking mode restored");
    const mb = document.getElementById("mode-btn"); if (mb && typeof modeKey === "function") mb.dispatchEvent(new Event("modechange"));
  };
  // if you change the thinking mode yourself, the whip lets go
  setInterval(() => { if (b.classList.contains("on") && modeKey() !== "low") { b.classList.remove("on"); b.setAttribute("aria-pressed", "false"); prev = null; } }, 700);
})();
