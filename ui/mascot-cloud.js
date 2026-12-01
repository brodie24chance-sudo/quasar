"use strict";
// Moku's cloud. Plays frames from mascot-sheet.png (6 columns x 4 rows, 300x240 cells, cloud base 12px above the
// cell bottom) on a small canvas that sits on top of the message box and reacts to what Moku is doing.
const Mascot = (() => {
  const CW = 300, CH = 240, BASE = 12, S = 0.27;
  const W = Math.round(CW * S), H = Math.round(CH * S), FEET = Math.round((CH - BASE) * S);
  const F = (r, ...cols) => cols.map((c) => [r, c]);
  // name -> [frames, fps, motion]
  const A = {
    idle: [F(0, 0, 3, 4, 5, 4, 3), 1.6, "breathe"],
    blink: [F(0, 1), 1, "breathe"],
    look: [F(2, 3), 1, "breathe"],
    sleep: [F(0, 1, 2), 0.7, "breathe"],
    wake: [F(0, 3), 1, "jolt"],
    think: [F(1, 0, 1, 2, 1), 1.8, "bob"],
    confused: [F(1, 3), 1, "sway"],
    idea: [F(1, 4, 5, 5), 3, "hop"],
    type: [F(2, 0, 1), 2.4, ""],
    work: [F(2, 2, 3, 2), 2.4, ""],
    excited: [F(2, 4, 5), 3, "hop"],
    happy: [F(3, 0, 1, 2, 3, 4), 5, "hop"],
    content: [F(3, 4, 5), 2, "breathe"],
    move: [F(0, 3, 4), 6, ""],
  };
  // reactions the app asks for -> [animation, motion override]
  const EMOTE = { happy: ["happy", "hop"], hurt: ["confused", "shake"], sad: ["confused", "sink"], confused: ["confused", "sway"],
    angry: ["confused", "shake"], shocked: ["excited", "jolt"], wave: ["content", ""], dance: ["happy", "sway"], eat: ["excited", ""],
    curious: ["look", "sway"], idea: ["idea", "hop"] };
  const ACT = { idle: "idle", think: "think", type: "type", work: "work", dead: "confused" };

  const sheet = new Image(); let loaded = false;
  sheet.onload = () => (loaded = true); sheet.src = "mascot-sheet.png";

  const el = document.createElement("div"), cv = document.createElement("canvas"), g = cv.getContext("2d");
  const DPR = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  el.id = "mascot"; el.style.cssText = `position:fixed;left:0;top:0;width:${W}px;height:${H}px;z-index:60;pointer-events:none;will-change:transform`;
  cv.style.cssText = `width:${W}px;height:${H}px;display:block`;
  el.appendChild(cv);

  let perch = false, x = 0, y = 0, target = null, arrive = null, placed = false, enabled = true, carry = false;
  let activity = "idle", emo = null, facing = 1, moving = false, sleeping = false, waking = 0, lastActive = performance.now();
  let micro = null, nextBlink = performance.now() + 3000, nextLook = performance.now() + 11000, lastT = performance.now();

  function homePos() {
    const c = document.getElementById("box") || document.getElementById("composer"), r = c && c.getBoundingClientRect();
    const floor = r && r.height ? r.top + 4 : window.innerHeight - 70, right = r && r.width ? r.right : window.innerWidth - 40;
    return [Math.round(right - W - 24), Math.round(floor - FEET)];
  }
  function targetPos() {
    if (!target) return homePos();
    const r = target.getBoundingClientRect();
    if (perch) return [Math.round(r.right + 6), Math.round(r.bottom + 4 - FEET)];
    return [Math.round(r.left + r.width / 2 - W / 2), Math.round(r.bottom + 4 - FEET * 0.6)];
  }
  const frameOf = (name, t, start) => { const [fr, fps] = A[name]; return fr[Math.floor((t - (start || 0)) / (1000 / fps)) % fr.length]; };

  // what to show now: [[row, col], motion]
  function pick(now) {
    if (moving) return [frameOf("move", now), ""];
    if (carry) return [A.excited[0][0], "bob"];
    if (emo) { if (now > emo.until) emo = null; else return [frameOf(emo.anim, now, emo.start), emo.motion]; }
    if (waking > now) return [A.wake[0][0], "jolt"];
    if (target && !perch) return [A.look[0][0], "sway"];
    const name = ACT[activity] || "idle";
    if (activity !== "idle") { sleeping = false; return [frameOf(name, now), A[name][2]]; }
    if (now - lastActive > 45000) { sleeping = true; return [frameOf("sleep", now), "breathe"]; }
    if (sleeping) { sleeping = false; waking = now + 900; return [A.wake[0][0], "jolt"]; }
    if (!micro && now > nextBlink) { micro = { name: "blink", until: now + 160 }; nextBlink = now + 2600 + Math.random() * 3600; }
    else if (!micro && now > nextLook) { micro = { name: "look", until: now + 1400 }; nextLook = now + 10000 + Math.random() * 8000; }
    if (micro) { if (now > micro.until) micro = null; else return [A[micro.name][0][0], "breathe"]; }
    return [frameOf("idle", now), "breathe"];
  }

  function draw(now, [[row, col], motion]) {
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
    if (!loaded) return;
    const t = now / 1000; let dx = 0, dy = 0, sx = 1, sy = 1, rot = 0;
    switch (motion) {
      case "breathe": sy = 1 + Math.sin(t * 2.2) * 0.015; sx = 1 - Math.sin(t * 2.2) * 0.008; break;
      case "bob": dy = Math.sin(t * 3) * 3; break;
      case "hop": dy = -Math.abs(Math.sin(t * 7)) * 10; break;
      case "shake": dx = Math.sin(t * 40) * 2; break;
      case "sway": rot = Math.sin(t * 3.5) * 0.04; break;
      case "jolt": dy = -Math.max(0, 1 - ((now % 900) / 300)) * 8; break;
      case "sink": dy = 3; sy = 0.97; break;
    }
    if (moving) dy = -Math.abs(Math.sin(t * 11)) * 5;
    const k = S * DPR;
    g.setTransform(k * facing * sx, 0, 0, k * sy, (CW / 2 + dx) * k + (facing < 0 ? 0 : 0), (CH - BASE + dy) * k);
    if (rot) g.rotate(rot);
    g.drawImage(sheet, col * CW, row * CH, CW, CH, -CW / 2, -(CH - BASE), CW, CH);
  }

  function step() {
    if (!enabled || document.hidden) return;
    const now = performance.now(), dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
    const [tx, ty] = targetPos();
    if (!placed) { const h = homePos(); x = h[0]; y = h[1]; placed = true; }
    const dx = tx - x, dy = ty - y, dist = Math.hypot(dx, dy);
    if (dist > 3) {
      const sp = Math.min(dist, Math.max(140, dist * 5) * dt * 2.2);
      x += (dx / dist) * Math.min(dist, sp); y += (dy / dist) * Math.min(dist, sp);
      if (Math.abs(dx) > 6) facing = dx > 0 ? 1 : -1;
      moving = dist > 10; lastActive = now; sleeping = false;
    } else {
      moving = false;
      if (arrive) { const fn = arrive; arrive = null; fn(); }
      facing = 1;
    }
    if (emo || activity !== "idle" || target) lastActive = now;
    el.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
    draw(now, pick(now));
  }
  function mount() { document.body.appendChild(el); setInterval(step, 33); }
  if (document.body) mount(); else window.addEventListener("DOMContentLoaded", mount);

  return {
    // activity: idle | think | type | work | dead
    set(a) { if (a !== activity) { activity = a; carry = false; lastActive = performance.now(); } },
    // one-off reaction (ticks are 110 ms): happy | hurt | sad | confused | angry | shocked | wave | dance | eat | curious | idea
    emote(name, ticks) { const e = EMOTE[name] || EMOTE.happy, now = performance.now(); emo = { anim: e[0], motion: e[1], start: now, until: now + (ticks || 14) * 110 }; lastActive = now; },
    happy() { this.emote("happy", 10); },
    goTo(node) { if (node) { perch = false; target = node; arrive = null; } },
    perch(node) { if (node) { perch = true; target = node; arrive = null; } },
    home() { target = null; arrive = null; perch = false; },
    fetch(node) {
      if (!node) return;
      perch = false; target = node;
      arrive = () => setTimeout(() => { if (target !== node) return; carry = true; target = null; arrive = () => setTimeout(() => (carry = false), 500); }, 700);
    },
    enable(on) { enabled = !!on; el.style.display = enabled ? "" : "none"; },
  };
})();
