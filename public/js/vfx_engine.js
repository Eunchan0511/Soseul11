/**
 * 소설게임 — 하이레즈 캔버스 2D 화려한 VFX 엔진 (Pre-3D 오리지널 복원)
 *
 * - 월드 좌표계(ctx camera transform 내부)에서 직접 고해상도 스무스 캔버스 2D로 렌더링
 * - 마법진 일절 금지: 베텔게우스의 창 플라즈마 빔, 초승달 검격/강타 아크, 다면체 수정 가시,
 *   지진 균열, 전격 볼트, 추적 화살 트레일, 분신/기린 잔상, 타격 역경직/카메라 흔들림 제공
 */
(function (global) {
  "use strict";

  const MAX_PARTICLES = 260;

  function createVfxState() {
    return {
      shake: 0,
      kickX: 0,
      kickY: 0,
      tilt: 0,
      flashColor: "#FFFFFF",
      flashAlpha: 0,
      dmgVignette: 0,
      hitstop: 0
    };
  }

  function addShake(vfx, amount, dirX = 0, dirY = 0) {
    if (!vfx) return;
    vfx.shake = Math.min(28, Math.max(vfx.shake, amount) + amount * 0.28);
    if (dirX || dirY) {
      vfx.kickX = Math.max(-18, Math.min(18, vfx.kickX + dirX * amount * 0.65));
      vfx.kickY = Math.max(-18, Math.min(18, vfx.kickY + dirY * amount * 0.65));
    }
    if (amount >= 10) {
      vfx.tilt = (Math.random() - 0.5) * Math.min(0.022, amount * 0.0011);
    }
  }

  function addFlash(vfx, color = "#FFFFFF", alpha = 0.20) {
    if (!vfx) return;
    vfx.flashColor = color;
    vfx.flashAlpha = Math.max(vfx.flashAlpha, Math.min(0.28, alpha));
  }

  function addDmgVignette(vfx, alpha = 0.36) {
    if (!vfx) return;
    vfx.dmgVignette = Math.min(0.55, Math.max(vfx.dmgVignette, alpha));
  }

  function addHitstop(vfx, frames = 2) {
    if (!vfx) return;
    vfx.hitstop = Math.max(vfx.hitstop, Math.min(3, Math.round(frames)));
  }

  function updateCameraVfx(vfx) {
    if (!vfx) return;
    vfx.shake *= 0.84;
    if (vfx.shake < 0.25) vfx.shake = 0;
    vfx.kickX *= 0.76;
    vfx.kickY *= 0.76;
    if (Math.abs(vfx.kickX) < 0.1) vfx.kickX = 0;
    if (Math.abs(vfx.kickY) < 0.1) vfx.kickY = 0;
    vfx.tilt *= 0.78;
    if (Math.abs(vfx.tilt) < 0.0002) vfx.tilt = 0;
    vfx.flashAlpha *= 0.80;
    if (vfx.flashAlpha < 0.01) vfx.flashAlpha = 0;
    vfx.dmgVignette *= 0.88;
    if (vfx.dmgVignette < 0.01) vfx.dmgVignette = 0;
  }

  function getCameraShakeOffset(vfx) {
    if (!vfx) return { ox: 0, oy: 0, tilt: 0 };
    return {
      ox: (Math.random() - 0.5) * vfx.shake * 1.45 + vfx.kickX,
      oy: (Math.random() - 0.5) * vfx.shake * 1.45 + vfx.kickY,
      tilt: vfx.tilt
    };
  }

  function pushParticle(particles, p) {
    if (!particles) return;
    while (particles.length >= MAX_PARTICLES) particles.shift();
    particles.push(p);
  }

  function spawnHitSparks(particles, x, y, color = "#FCA5A5", count = 10, speed = 5.5) {
    const shapes = ["streak", "star", "square"];
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = speed * (0.45 + Math.random() * 0.85);
      const life = 12 + Math.floor(Math.random() * 12);
      const shape = shapes[i % 3];
      pushParticle(particles, {
        x, y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        drag: 0.88,
        gravity: shape === "square" ? 0.12 : 0,
        size: shape === "star" ? 4 + Math.random() * 3.5 : 2.5 + Math.random() * 3,
        rot: ang,
        spin: (Math.random() - 0.5) * 0.25,
        color: i % 4 === 0 ? "#FFFFFF" : color,
        glow: shape !== "square",
        shape,
        life,
        maxLife: life
      });
    }
  }

  function spawnSlashSparks(particles, x, y, ang, r, spread, color = "#38BDF8", count = 12) {
    for (let i = 0; i < count; i++) {
      const t = (i / Math.max(1, count - 1)) * 2 - 1;
      const a = ang + t * spread * 0.95;
      const rr = r * (0.62 + Math.random() * 0.42);
      const px = x + Math.cos(a) * rr;
      const py = y + Math.sin(a) * rr;
      const tang = a + (Math.random() > 0.2 ? 1.25 : 0.35);
      const spd = 2.6 + Math.random() * 4.2;
      const life = 11 + Math.floor(Math.random() * 10);
      const shape = i % 3 === 0 ? "star" : "streak";
      pushParticle(particles, {
        x: px, y: py,
        vx: Math.cos(tang) * spd,
        vy: Math.sin(tang) * spd,
        drag: 0.89,
        gravity: 0,
        size: shape === "star" ? 4 + Math.random() * 2.5 : 3 + Math.random() * 2.5,
        rot: tang,
        spin: (Math.random() - 0.5) * 0.2,
        color: i % 3 === 0 ? "#FFFFFF" : color,
        glow: true,
        shape,
        life,
        maxLife: life
      });
    }
  }

  function spawnBeamParticles(particles, x, y, ang, len, w, color = "#FB923C", coreColor = "#FEF08A", count = 20) {
    const cos = Math.cos(ang), sin = Math.sin(ang);
    const nx = -sin, ny = cos;
    for (let i = 0; i < count; i++) {
      const d = (0.06 + Math.random() * 0.94) * len;
      const off = (Math.random() - 0.5) * w * 0.95;
      const px = x + cos * d + nx * off;
      const py = y + sin * d + ny * off;
      const spd = 2.2 + Math.random() * 5.0;
      const scatterAng = ang + (Math.random() - 0.5) * 1.1;
      const life = 13 + Math.floor(Math.random() * 13);
      const shape = i % 2 === 0 ? "streak" : "star";
      pushParticle(particles, {
        x: px, y: py,
        vx: Math.cos(scatterAng) * spd,
        vy: Math.sin(scatterAng) * spd,
        drag: 0.89,
        gravity: 0,
        size: 3.2 + Math.random() * 3.5,
        rot: scatterAng,
        spin: (Math.random() - 0.5) * 0.28,
        color: i % 3 === 0 ? coreColor : color,
        glow: true,
        shape,
        life,
        maxLife: life
      });
    }
  }

  function spawnRingBurst(particles, x, y, r, color = "#FACC15", count = 18, shape = "star") {
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
      const rr = r * (0.12 + Math.random() * 0.45);
      const spd = 3.2 + Math.random() * 5.4;
      const life = 16 + Math.floor(Math.random() * 14);
      const s = (shape === "rock" && i % 3 === 0) ? "smoke" : shape;
      pushParticle(particles, {
        x: x + Math.cos(ang) * rr,
        y: y + Math.sin(ang) * rr,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - (s === "rock" ? 1.8 : 0),
        drag: s === "smoke" ? 0.92 : 0.89,
        gravity: s === "rock" ? 0.22 : 0,
        size: s === "smoke" ? 6 + Math.random() * 4 : 3.5 + Math.random() * 3.5,
        rot: ang,
        spin: (Math.random() - 0.5) * 0.25,
        color: (i % 4 === 0 && s !== "rock" && s !== "smoke") ? "#FFFFFF" : color,
        glow: s === "star" || s === "streak",
        shape: s,
        life,
        maxLife: life
      });
    }
  }

  function spawnDashBurst(particles, x, y, dx, dy, color = "#22D3EE") {
    const baseAng = Math.atan2(-dy, -dx);
    for (let i = 0; i < 10; i++) {
      const ang = baseAng + (Math.random() - 0.5) * 0.9;
      const spd = 2.0 + Math.random() * 4.5;
      const isSmoke = i >= 6;
      const life = isSmoke ? 16 : 12 + Math.floor(Math.random() * 7);
      pushParticle(particles, {
        x: x + (Math.random() - 0.5) * 14,
        y: y + 10 + (Math.random() - 0.5) * 10,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        drag: 0.88,
        gravity: isSmoke ? -0.05 : 0,
        size: isSmoke ? 5 + Math.random() * 3 : 3 + Math.random() * 2.5,
        rot: ang,
        spin: 0,
        color: isSmoke ? "#94A3B8" : (i % 2 === 0 ? "#FFFFFF" : color),
        glow: !isSmoke,
        shape: isSmoke ? "smoke" : "streak",
        life,
        maxLife: life
      });
    }
  }

  function spawnFootstepDust(particles, x, y, vx = 0, vy = 0, heavy = false) {
    const count = heavy ? 4 : 2;
    const mag = Math.hypot(vx, vy) || 1;
    const bdx = -vx / mag;
    const bdy = -vy / mag;
    for (let i = 0; i < count; i++) {
      const life = heavy ? 16 : 11;
      pushParticle(particles, {
        x: x + (Math.random() - 0.5) * (heavy ? 18 : 12),
        y: y + 12 + (Math.random() - 0.5) * 4,
        vx: bdx * (0.4 + Math.random() * 0.9) + (Math.random() - 0.5) * 0.8,
        vy: bdy * 0.3 - (0.35 + Math.random() * 0.55),
        drag: 0.90,
        gravity: -0.02,
        size: heavy ? 4.5 + Math.random() * 2.5 : 2.5 + Math.random() * 1.5,
        rot: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 0.14,
        color: i % 2 === 0 ? "#E2E8F0" : "#CBD5E1",
        glow: false,
        shape: "smoke",
        life,
        maxLife: life
      });
    }
  }

  function spawnHealParticles(particles, x, y, r, count = 16) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rr = Math.random() * r * 0.88;
      const life = 24 + Math.floor(Math.random() * 18);
      const isPlus = i % 2 === 0;
      pushParticle(particles, {
        x: x + Math.cos(ang) * rr,
        y: y + Math.sin(ang) * rr * 0.75 + 6,
        vx: (Math.random() - 0.5) * 0.7,
        vy: -(1.2 + Math.random() * 1.8),
        drag: 0.97,
        gravity: -0.02,
        size: isPlus ? 4.5 + Math.random() * 2.5 : 3.5 + Math.random() * 2.5,
        rot: 0,
        spin: isPlus ? 0 : 0.12,
        color: isPlus ? "#4ADE80" : "#FDE047",
        glow: true,
        shape: isPlus ? "plus" : "star",
        life,
        maxLife: life
      });
    }
  }

  function spawnKillExplosion(particles, x, y, color = "#FB7185", isBoss = false) {
    const count = isBoss ? 48 : 18;
    const palette = isBoss
      ? ["#FACC15", "#EF4444", "#FB923C", "#FFFFFF", "#38BDF8"]
      : [color, "#FACC15", "#FFFFFF", "#FB923C"];
    const shapes = ["star", "square", "streak"];
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.3;
      const spd = (isBoss ? 4.5 : 2.6) + Math.random() * (isBoss ? 8.5 : 5.2);
      const life = (isBoss ? 28 : 16) + Math.floor(Math.random() * 16);
      const shape = shapes[i % 3];
      pushParticle(particles, {
        x, y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - (isBoss ? 1.2 : 0),
        drag: 0.90,
        gravity: shape === "square" ? 0.14 : 0,
        size: (isBoss ? 5 : 3) + Math.random() * (isBoss ? 5 : 3),
        rot: ang,
        spin: (Math.random() - 0.5) * 0.3,
        color: palette[i % palette.length],
        glow: shape !== "square",
        shape,
        life,
        maxLife: life
      });
    }
  }

  function makeCracksEffect(x, y, r, color = "#F59E0B", life = 42) {
    const branches = [];
    const n = 7 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) {
      const baseAng = (i / n) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const segs = 3 + Math.floor(Math.random() * 2);
      const pts = [{ x, y }];
      let cx = x, cy = y;
      for (let s = 1; s <= segs; s++) {
        const step = (r / segs) * (0.72 + Math.random() * 0.35);
        const a = baseAng + (Math.random() - 0.5) * 0.55;
        cx += Math.cos(a) * step;
        cy += Math.sin(a) * step;
        pts.push({ x: cx, y: cy });
      }
      branches.push(pts);
    }
    return { type: "cracks", x, y, r, color, life, maxLife: life, branches };
  }

  function makeLightningEffect(x1, y1, x2, y2, color = "#818CF8", life = 14) {
    const pts = [{ x: x1, y: y1 }];
    const steps = 6;
    const dx = x2 - x1, dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const amp = Math.min(26, Math.max(8, len * 0.12));
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const off = (Math.random() - 0.5) * 2 * amp;
      pts.push({
        x: x1 + dx * t + nx * off,
        y: y1 + dy * t + ny * off
      });
    }
    pts.push({ x: x2, y: y2 });
    return { type: "lightning", pts, color, life, maxLife: life };
  }

  function makePillarEffect(x, y, color = "#FACC15", r = 46, life = 34) {
    return { type: "pillar", x, y, r, color, life, maxLife: life };
  }

  function updateParticles(particles) {
    if (!particles) return;
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life--;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      p.x += p.vx;
      p.y += p.vy;
      p.vx *= p.drag || 0.90;
      p.vy *= p.drag || 0.90;
      if (p.gravity) p.vy += p.gravity;
      if (p.spin) p.rot += p.spin;
    }
  }

  // ===========================================================================
  // SMOOTH HIGH-RESOLUTION CANVAS 2D PRIMITIVES (World-Space Coordinates)
  // ===========================================================================
  function toRgba(hex, a) {
    if (!hex || hex[0] !== "#" || hex.length !== 7) return `rgba(255,255,255,${a})`;
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
  }

  function drawStarFlare(ctx, x, y, rOuter, rInner, color) {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const r = i % 2 === 0 ? rOuter : rInner;
      const px = x + Math.cos(a) * r;
      const py = y + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  function drawCrystalThorn(ctx, sx, sy, w, h, mainCol, hiCol, edgeCol) {
    // Ground shadow
    ctx.fillStyle = "rgba(15, 23, 42, 0.35)";
    ctx.beginPath();
    ctx.ellipse(sx, sy + 2, w * 1.15, w * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();

    // Main crystal body
    ctx.beginPath();
    ctx.moveTo(sx, sy - h);
    ctx.lineTo(sx + w * 0.85, sy - h * 0.25);
    ctx.lineTo(sx + w, sy);
    ctx.lineTo(sx - w, sy);
    ctx.lineTo(sx - w * 0.85, sy - h * 0.25);
    ctx.closePath();
    ctx.fillStyle = mainCol;
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = edgeCol || "#1A2E05";
    ctx.stroke();

    // Bright specular left facet
    ctx.beginPath();
    ctx.moveTo(sx, sy - h);
    ctx.lineTo(sx - w * 0.85, sy - h * 0.25);
    ctx.lineTo(sx - w * 0.1, sy);
    ctx.lineTo(sx + w * 0.15, sy - h * 0.35);
    ctx.closePath();
    ctx.fillStyle = hiCol;
    ctx.fill();
  }

  function drawCrescentSlash(ctx, cx, cy, r, a0, a1, thickness, fillCol) {
    const steps = 22;
    const outerPts = [];
    const innerPts = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const a = a0 + (a1 - a0) * t;
      const bell = Math.sin(t * Math.PI);
      const rOut = r + thickness * 0.18 * bell;
      const rIn = Math.max(8, r - thickness * (0.25 + 0.85 * bell));
      outerPts.push([cx + Math.cos(a) * rOut, cy + Math.sin(a) * rOut]);
      innerPts.push([cx + Math.cos(a) * rIn, cy + Math.sin(a) * rIn]);
    }
    ctx.beginPath();
    ctx.moveTo(outerPts[0][0], outerPts[0][1]);
    for (let i = 1; i < outerPts.length; i++) ctx.lineTo(outerPts[i][0], outerPts[i][1]);
    for (let i = innerPts.length - 1; i >= 0; i--) ctx.lineTo(innerPts[i][0], innerPts[i][1]);
    ctx.closePath();
    ctx.fillStyle = fillCol;
    ctx.fill();
  }

  function drawGroundEffects(ctx, effects, tick) {
    const drawChar = global.drawCharHiRes;

    for (const e of effects) {
      if (e.delay && e.delay > 0) continue;

      if (e.type === "cracks") {
        const alpha = Math.max(0, e.life / (e.maxLife || 42));
        ctx.save();
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        // Soft ground glow under epicenter
        const g = ctx.createRadialGradient(e.x, e.y, 4, e.x, e.y, e.r);
        g.addColorStop(0, toRgba(e.color || "#F59E0B", alpha * 0.35));
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
        ctx.fill();

        for (const pts of e.branches) {
          ctx.beginPath();
          pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
          ctx.strokeStyle = toRgba("#0F172A", alpha * 0.88);
          ctx.lineWidth = 6.5;
          ctx.stroke();

          ctx.strokeStyle = toRgba(e.color || "#F59E0B", alpha * 0.92);
          ctx.lineWidth = 3.2;
          ctx.stroke();

          ctx.strokeStyle = toRgba("#FEF08A", alpha * 0.85);
          ctx.lineWidth = 1.3;
          ctx.stroke();
        }
        ctx.restore();
      } else if (e.type === "spikeZone") {
        const alpha = Math.min(1, e.life / 24);
        ctx.save();
        ctx.globalAlpha = alpha;
        // Verdant earth aura
        const grad = ctx.createRadialGradient(e.x, e.y, 8, e.x, e.y, e.r);
        grad.addColorStop(0, "rgba(132, 204, 22, 0.32)");
        grad.addColorStop(0.75, "rgba(77, 124, 15, 0.22)");
        grad.addColorStop(1, "rgba(20, 83, 45, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = "rgba(163, 230, 53, 0.72)";
        ctx.lineWidth = 2.5;
        ctx.stroke();

        // Perimeter & interior crystalline thorns
        for (let k = 0; k < 14; k++) {
          const a = (k / 14) * Math.PI * 2 + (k % 3) * 0.22;
          const rr = k % 3 === 0 ? e.r * 0.84 : k % 3 === 1 ? e.r * 0.54 : e.r * 0.26;
          const sx = e.x + Math.cos(a) * rr;
          const sy = e.y + Math.sin(a) * rr;
          const th = 22 + Math.sin(tick * 0.16 + k * 1.4) * 5;
          drawCrystalThorn(ctx, sx, sy, 7, th, "#65A30D", "#ECFCCB", "#1A2E05");
        }
        ctx.restore();
      } else if (e.type === "heal") {
        const ratio = Math.max(0, e.life / (e.maxLife || 60));
        const prog = 1 - ratio;
        ctx.save();
        const grad = ctx.createRadialGradient(e.x, e.y, 10, e.x, e.y, e.r);
        grad.addColorStop(0, toRgba("#4ADE80", ratio * 0.30));
        grad.addColorStop(0.7, toRgba("#22C55E", ratio * 0.16));
        grad.addColorStop(1, "rgba(34, 197, 94, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = toRgba("#4ADE80", ratio * 0.85);
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r * (0.35 + prog * 0.65), 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = toRgba("#DCFCE7", ratio * 0.75);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r * (0.2 + prog * 0.5), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      } else if (e.type === "bossSlam") {
        const prog = 1 - e.life / (e.maxLife || 36);
        ctx.save();
        const g = ctx.createRadialGradient(e.x, e.y, 4, e.x, e.y, e.r);
        g.addColorStop(0, "rgba(239, 68, 68, 0.08)");
        g.addColorStop(0.85, "rgba(239, 68, 68, 0.28)");
        g.addColorStop(1, "rgba(220, 38, 38, 0.45)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = "rgba(239, 68, 68, 0.9)";
        ctx.lineWidth = 3;
        ctx.stroke();

        // Inner filling danger gauge
        ctx.fillStyle = "rgba(250, 204, 21, 0.18)";
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r * prog, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = "#FDE047";
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.restore();
      } else if (e.type === "obstacle") {
        const isSelf = e.owner === "self";
        ctx.save();
        // Ground shadow
        ctx.fillStyle = "rgba(15, 23, 42, 0.32)";
        ctx.fillRect(e.x - 14, e.y - 11, 32, 32);
        // Translucent glowing prism block (Seo Yeonwoo passes through own)
        ctx.fillStyle = isSelf ? "rgba(56, 189, 248, 0.48)" : "rgba(244, 63, 94, 0.85)";
        ctx.fillRect(e.x - 16, e.y - 16, 32, 32);
        // Top bevel highlight
        ctx.fillStyle = isSelf ? "rgba(186, 230, 253, 0.55)" : "rgba(255, 228, 230, 0.45)";
        ctx.fillRect(e.x - 14, e.y - 14, 28, 7);
        ctx.strokeStyle = isSelf ? "#7DD3FC" : "#FDA4AF";
        ctx.lineWidth = 2;
        if (isSelf) ctx.setLineDash([4, 3]);
        ctx.strokeRect(e.x - 16, e.y - 16, 32, 32);
        ctx.setLineDash([]);
        ctx.restore();
      } else if (e.type === "clone") {
        const isSelf = e.owner !== "remote";
        ctx.save();
        ctx.strokeStyle = isSelf ? "rgba(56, 189, 248, 0.6)" : "rgba(56, 189, 248, 0.85)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(e.x, e.y + 14, 12, 5, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = isSelf ? 0.58 : 0.94;
        if (drawChar && e.char) {
          drawChar(ctx, e.char, Math.round(e.x - 24), Math.round(e.y - 38), 1, e.dir || "down", 1, tick, {
            lastFlipX: !!e.lastFlipX,
            moving: false
          });
        }
        ctx.restore();
      } else if (e.type === "afterimage") {
        const fade = Math.max(0.08, e.life / (e.maxLife || 16));
        const sc = e.giraffe ? 1.5 : 1;
        const oyOff = e.giraffe ? 43 : 38;
        ctx.save();
        ctx.globalAlpha = fade * 0.52;
        const gx = e.x, gy = e.y;
        const glowCol = e.tint === "cyan" ? "#22D3EE" : "#FACC15";
        const rg = ctx.createRadialGradient(gx, gy, 2, gx, gy, 22 * sc);
        rg.addColorStop(0, toRgba(glowCol, fade * 0.55));
        rg.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.arc(gx, gy, 22 * sc, 0, Math.PI * 2);
        ctx.fill();
        if (drawChar && e.char) {
          drawChar(ctx, e.char, Math.round(e.x - 24 * sc), Math.round(e.y - oyOff * sc), sc, e.dir || "down", 1, tick, {
            giraffe: !!e.giraffe,
            tint: e.tint || "gold",
            alpha: fade * 0.58,
            dashing: !!(e.dashing || e.tint === "cyan"),
            lastFlipX: !!e.lastFlipX,
            moving: false
          });
        }
        ctx.restore();
      }
    }
  }

  function drawPlayerAuras(ctx, pl, tick) {
    if (!pl || pl.dead) return;
    const pulse = Math.sin(tick * 0.22);

    if (pl.berserkTimer > 0) {
      ctx.save();
      const grad = ctx.createRadialGradient(pl.x, pl.y + 4, 4, pl.x, pl.y + 4, 28 + pulse * 3);
      grad.addColorStop(0, "rgba(244, 63, 94, 0.36)");
      grad.addColorStop(0.7, "rgba(225, 29, 72, 0.16)");
      grad.addColorStop(1, "rgba(244, 63, 94, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(pl.x, pl.y + 12, 26 + pulse * 2.5, 11 + pulse * 1.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(251, 113, 133, 0.78)";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    if (pl.giraffeTimer > 0) {
      ctx.save();
      const grad = ctx.createRadialGradient(pl.x, pl.y + 6, 6, pl.x, pl.y + 6, 36 + pulse * 4);
      grad.addColorStop(0, "rgba(250, 204, 21, 0.32)");
      grad.addColorStop(1, "rgba(250, 204, 21, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(pl.x, pl.y + 14, 32 + pulse * 2.5, 13 + pulse * 1.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(253, 224, 71, 0.75)";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    if (pl.trailTimer > 0) {
      ctx.save();
      ctx.strokeStyle = "rgba(56, 189, 248, 0.72)";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(pl.x, pl.y + 13, 20 + pulse * 1.8, 8.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawForegroundEffects(ctx, effects, tick) {
    for (const e of effects) {
      if (e.delay && e.delay > 0) continue;

      if (e.type === "beam") {
        const ratio = Math.max(0, e.life / (e.maxLife || 16));
        const pulse = 1 + Math.sin(tick * 0.9) * 0.08;
        const wNow = e.w * (0.45 + 0.55 * ratio) * pulse;
        ctx.save();
        ctx.translate(e.x, e.y);
        ctx.rotate(e.ang);

        // 1. Additive luminous plasma outer bloom
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = Math.min(0.65, ratio * 0.75);
        ctx.fillStyle = e.color || "#EF4444";
        ctx.beginPath();
        ctx.roundRect(0, -wNow * 1.15, e.len, wNow * 2.3, wNow);
        ctx.fill();

        // Muzzle radial bloom
        const mg = ctx.createRadialGradient(4, 0, 2, 4, 0, wNow * 2.1);
        mg.addColorStop(0, "#FFFFFF");
        mg.addColorStop(0.35, e.core || "#FEF08A");
        mg.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = mg;
        ctx.beginPath();
        ctx.arc(4, 0, wNow * 2.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // 2. Bold colored beam body with tapered lance tip
        ctx.globalAlpha = Math.min(1, ratio * 1.15);
        ctx.fillStyle = e.color || "#EF4444";
        ctx.beginPath();
        ctx.moveTo(0, -wNow * 0.55);
        ctx.lineTo(e.len - wNow * 0.8, -wNow * 0.55);
        ctx.lineTo(e.len + wNow * 0.65, 0);
        ctx.lineTo(e.len - wNow * 0.8, wNow * 0.55);
        ctx.lineTo(0, wNow * 0.55);
        ctx.closePath();
        ctx.fill();

        // 3. Bright white-gold core streak
        ctx.fillStyle = e.core || "#FEF08A";
        ctx.beginPath();
        ctx.moveTo(2, -wNow * 0.26);
        ctx.lineTo(e.len - wNow * 0.4, -wNow * 0.22);
        ctx.lineTo(e.len + wNow * 0.45, 0);
        ctx.lineTo(e.len - wNow * 0.4, wNow * 0.22);
        ctx.lineTo(2, wNow * 0.26);
        ctx.closePath();
        ctx.fill();

        // 4. Traveling shockwave ovals along the spear
        if (wNow >= 14) {
          ctx.strokeStyle = toRgba("#FFFFFF", ratio * 0.82);
          ctx.lineWidth = 2.2;
          for (let rIdx = 0; rIdx < 3; rIdx++) {
            const rx = ((tick * 16 + rIdx * 120) % Math.max(40, e.len - 20)) + 16;
            ctx.beginPath();
            ctx.ellipse(rx, 0, 5, wNow * 0.85, 0, 0, Math.PI * 2);
            ctx.stroke();
          }
        }

        // 5. Crisp muzzle & tip star flares
        drawStarFlare(ctx, 4, 0, wNow * 0.95, wNow * 0.24, "#FFFFFF");
        drawStarFlare(ctx, e.len, 0, wNow * 0.78, wNow * 0.2, e.core || "#FEF08A");
        ctx.restore();
      } else if (e.type === "cone") {
        const ratio = Math.max(0, e.life / (e.maxLife || 13));
        const prog = 1 - ratio;
        const sp = e.spread || 1.0;
        ctx.save();

        if (e.style === "punch") {
          ctx.globalAlpha = Math.min(1, ratio * 1.25);
          for (let k = 0; k < 3; k++) {
            const kr = e.r * (0.45 + k * 0.24 + prog * 0.22);
            drawCrescentSlash(ctx, e.x, e.y, kr, e.ang - sp * 0.65, e.ang + sp * 0.65, 11 - k * 2, k === 2 ? "#FFFFFF" : (e.color || "#4ADE80"));
          }
        } else {
          const isHeavy = e.style === "heavy";
          const sweepAng = (e.ang - sp) + Math.min(1.15, prog * 1.2) * (sp * 2);
          const arcSpan = isHeavy ? sp * 1.7 : sp * 1.48;
          const a0 = Math.max(e.ang - sp, sweepAng - arcSpan);
          const a1 = Math.min(e.ang + sp, sweepAng + 0.16);

          // Additive outer slash glow
          ctx.save();
          ctx.globalCompositeOperation = "lighter";
          ctx.globalAlpha = ratio * 0.52;
          drawCrescentSlash(ctx, e.x, e.y, e.r + 3, a0, a1, isHeavy ? 32 : 22, e.color || "#38BDF8");
          ctx.restore();

          // Main chromatic crescent
          ctx.globalAlpha = Math.min(1, ratio * 1.3);
          drawCrescentSlash(ctx, e.x, e.y, e.r, a0, a1, isHeavy ? 26 : 18, e.color || "#38BDF8");

          // Sharp white leading edge
          drawCrescentSlash(ctx, e.x, e.y, e.r, a0 + (a1 - a0) * 0.25, a1, isHeavy ? 9 : 6.5, "#FFFFFF");
        }
        ctx.restore();
      } else if (e.type === "ring") {
        const maxL = e.maxLife || 24;
        const ratio = Math.max(0, e.life / maxL);
        const p = 1 - ratio;
        const outerR = Math.max(6, e.maxR * (0.18 + 0.82 * Math.sqrt(p)));
        const innerR = Math.max(4, e.maxR * Math.min(1, p * 1.15));
        ctx.save();
        ctx.globalAlpha = Math.min(1, ratio * 1.15);

        // Soft interior shock flash
        const rg = ctx.createRadialGradient(e.x, e.y, outerR * 0.4, e.x, e.y, outerR);
        rg.addColorStop(0, "rgba(0,0,0,0)");
        rg.addColorStop(0.8, toRgba(e.color || "#FACC15", 0.20 * ratio));
        rg.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.arc(e.x, e.y, outerR, 0, Math.PI * 2);
        ctx.fill();

        // Crisp colored shockwave ring
        ctx.strokeStyle = e.color || "#FACC15";
        ctx.lineWidth = e.style === "quake" ? 7 * ratio + 2 : 4.5 * ratio + 1.5;
        ctx.beginPath();
        ctx.arc(e.x, e.y, outerR, 0, Math.PI * 2);
        ctx.stroke();

        // Fast bright inner ring
        ctx.strokeStyle = toRgba("#FFFFFF", ratio * 0.88);
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(e.x, e.y, innerR * 0.86, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      } else if (e.type === "spike") {
        const ratio = Math.max(0, e.life / (e.maxLife || 24));
        const pop = Math.min(1, (1 - ratio) * 4.5 + 0.25);
        ctx.save();
        ctx.globalAlpha = Math.min(1, ratio * 2.2);
        drawCrystalThorn(ctx, e.x, e.y, 9, 32 * pop, e.color || "#84CC16", "#ECFCCB", "#1A2E05");
        ctx.restore();
      } else if (e.type === "homing") {
        ctx.save();
        // Smooth glowing arrow trail
        if (e.trail && e.trail.length > 1) {
          ctx.lineCap = "round";
          for (let t = 1; t < e.trail.length; t++) {
            const frac = t / e.trail.length;
            ctx.strokeStyle = t === e.trail.length - 1 ? "#FFFFFF" : toRgba(e.color || "#34D399", frac * 0.85);
            ctx.lineWidth = 1.5 + frac * 3.5;
            ctx.beginPath();
            ctx.moveTo(e.trail[t - 1].x, e.trail[t - 1].y);
            ctx.lineTo(e.trail[t].x, e.trail[t].y);
            ctx.stroke();
          }
        }
        const a = Math.atan2(e.vy, e.vx);
        ctx.translate(e.x, e.y);
        ctx.rotate(a);

        // Energy arrow glow
        ctx.fillStyle = toRgba(e.color || "#34D399", 0.32);
        ctx.beginPath();
        ctx.ellipse(2, 0, 15, 7, 0, 0, Math.PI * 2);
        ctx.fill();

        // Arrow shaft & glowing broadhead
        ctx.strokeStyle = e.color || "#34D399";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-11, 0);
        ctx.lineTo(10, 0);
        ctx.stroke();

        ctx.fillStyle = "#FFFFFF";
        ctx.beginPath();
        ctx.moveTo(14, 0);
        ctx.lineTo(4, -5);
        ctx.lineTo(6, 0);
        ctx.lineTo(4, 5);
        ctx.closePath();
        ctx.fill();

        // Fletching
        ctx.strokeStyle = "#A7F3D0";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-11, 0); ctx.lineTo(-15, -4);
        ctx.moveTo(-11, 0); ctx.lineTo(-15, 4);
        ctx.stroke();
        ctx.restore();
      } else if (e.type === "pillar") {
        const ratio = Math.max(0, e.life / (e.maxLife || 34));
        const r = e.r || 46;
        const w = r * (0.45 + 0.35 * ratio);
        ctx.save();
        ctx.globalCompositeOperation = "lighter";

        const grad = ctx.createLinearGradient(e.x, e.y, e.x, e.y - 260);
        grad.addColorStop(0, toRgba(e.color || "#FACC15", ratio * 0.72));
        grad.addColorStop(0.55, toRgba(e.color || "#FACC15", ratio * 0.35));
        grad.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = grad;
        ctx.fillRect(e.x - w, e.y - 260, w * 2, 268);

        // Bright white core column
        const coreGrad = ctx.createLinearGradient(e.x, e.y, e.x, e.y - 240);
        coreGrad.addColorStop(0, toRgba("#FFFFFF", ratio * 0.92));
        coreGrad.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = coreGrad;
        ctx.fillRect(e.x - w * 0.32, e.y - 240, w * 0.64, 248);

        // Base flash ellipse
        ctx.fillStyle = toRgba(e.color || "#FACC15", ratio * 0.65);
        ctx.beginPath();
        ctx.ellipse(e.x, e.y + 8, r * 0.85, r * 0.32, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (e.type === "lightning" && e.pts && e.pts.length >= 2) {
        const ratio = Math.max(0, e.life / (e.maxLife || 14));
        ctx.save();
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        e.pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));

        // Outer electric bloom
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.strokeStyle = toRgba(e.color || "#818CF8", ratio * 0.75);
        ctx.lineWidth = ratio > 0.5 ? 10 : 7;
        ctx.stroke();
        ctx.restore();

        // Colored bolt body
        ctx.strokeStyle = toRgba(e.color || "#818CF8", Math.min(1, ratio * 1.2));
        ctx.lineWidth = ratio > 0.5 ? 4.5 : 3;
        ctx.stroke();

        // Crisp white plasma core
        ctx.strokeStyle = toRgba("#FFFFFF", Math.min(1, ratio * 1.35));
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  function drawParticles(ctx, particles) {
    if (!particles || particles.length === 0) return;
    ctx.save();
    for (const p of particles) {
      const ratio = Math.max(0, p.life / (p.maxLife || 16));
      ctx.save();
      ctx.globalAlpha = p.shape === "smoke" ? ratio * 0.45 : Math.min(1, ratio * 1.35);
      if (p.glow) ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = p.color;

      if (p.shape === "star") {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot || 0);
        const s = Math.max(1.5, p.size * (0.45 + 0.55 * ratio));
        drawStarFlare(ctx, 0, 0, s, s * 0.34, p.color);
      } else if (p.shape === "streak") {
        const half = Math.max(2.5, p.size * 1.35);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot || 0);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1.5, p.size * 0.45 * ratio);
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(-half, 0);
        ctx.lineTo(half, 0);
        ctx.stroke();
      } else if (p.shape === "plus") {
        const s = Math.max(2.5, p.size * 0.9);
        ctx.fillRect(p.x - s, p.y - 1.3, s * 2, 2.6);
        ctx.fillRect(p.x - 1.3, p.y - s, 2.6, s * 2);
      } else if (p.shape === "smoke") {
        const r = Math.max(2.5, p.size * (1.2 - ratio * 0.3));
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.shape === "rock") {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot || 0);
        const s = Math.max(2, p.size * 0.85);
        ctx.fillRect(-s * 0.6, -s * 0.5, s * 1.2, s);
        ctx.strokeStyle = "#0F172A";
        ctx.lineWidth = 1;
        ctx.strokeRect(-s * 0.6, -s * 0.5, s * 1.2, s);
      } else {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot || 0);
        const s = Math.max(2, p.size * 0.9);
        ctx.fillRect(-s * 0.5, -s * 0.5, s, s);
      }
      ctx.restore();
    }
    ctx.restore();
  }

  function drawFloatingTexts(ctx, floats) {
    if (!floats || floats.length === 0) return;
    ctx.save();
    ctx.textAlign = "center";
    ctx.lineJoin = "round";
    for (const f of floats) {
      const maxL = f.maxLife || 36;
      const ratio = Math.max(0, f.life / maxL);
      const age = maxL - f.life;
      const scale = age < 6 ? 0.72 + (age / 6) * 0.5 : (age < 12 ? 1.22 - ((age - 6) / 6) * 0.22 : 1.0);
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.scale(scale, scale);
      ctx.globalAlpha = Math.min(1, ratio * 2.4);
      ctx.font = f.big
        ? "900 17px 'Pretendard', system-ui, sans-serif"
        : "800 13px 'Pretendard', system-ui, sans-serif";
      ctx.lineWidth = f.big ? 4.5 : 3.2;
      ctx.strokeStyle = "#0F172A";
      ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = f.color || "#FFFFFF";
      ctx.fillText(f.text, 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }

  function drawScreenOverlays(ctx, W, H, vfx, pl, tick) {
    ctx.save();

    if (vfx && vfx.flashAlpha > 0.01) {
      ctx.globalAlpha = vfx.flashAlpha;
      ctx.fillStyle = vfx.flashColor || "#FFFFFF";
      ctx.fillRect(0, 0, W, H);
    }

    if (vfx && vfx.dmgVignette > 0.01) {
      const a = vfx.dmgVignette;
      const t = 34;
      const top = ctx.createLinearGradient(0, 0, 0, t);
      top.addColorStop(0, `rgba(239, 68, 68, ${a})`);
      top.addColorStop(1, "rgba(239, 68, 68, 0)");
      ctx.fillStyle = top; ctx.fillRect(0, 0, W, t);
      const bot = ctx.createLinearGradient(0, H, 0, H - t);
      bot.addColorStop(0, `rgba(239, 68, 68, ${a})`);
      bot.addColorStop(1, "rgba(239, 68, 68, 0)");
      ctx.fillStyle = bot; ctx.fillRect(0, H - t, W, t);
      const lft = ctx.createLinearGradient(0, 0, t, 0);
      lft.addColorStop(0, `rgba(239, 68, 68, ${a})`);
      lft.addColorStop(1, "rgba(239, 68, 68, 0)");
      ctx.fillStyle = lft; ctx.fillRect(0, 0, t, H);
      const rgt = ctx.createLinearGradient(W, 0, W - t, 0);
      rgt.addColorStop(0, `rgba(239, 68, 68, ${a})`);
      rgt.addColorStop(1, "rgba(239, 68, 68, 0)");
      ctx.fillStyle = rgt; ctx.fillRect(W - t, 0, t, H);
    }

    if (pl && !pl.dead) {
      let edgeColor = null;
      if (pl.berserkTimer > 0) edgeColor = "rgba(244, 63, 94, 0.34)";
      else if (pl.giraffeTimer > 0) edgeColor = "rgba(250, 204, 21, 0.28)";
      else if (pl.trailTimer > 0 || pl.uDashTimer > 0) edgeColor = "rgba(34, 211, 238, 0.30)";

      if (edgeColor) {
        ctx.strokeStyle = edgeColor;
        ctx.lineWidth = 6 + Math.sin(tick * 0.25) * 2;
        ctx.strokeRect(3, 3, W - 6, H - 6);
      }

      if (pl.uDashTimer > 0 || pl.trailTimer > 0) {
        ctx.globalAlpha = 0.28;
        ctx.fillStyle = "#67E8F9";
        for (let i = 0; i < 6; i++) {
          const y = ((i * 137 + tick * 19) % Math.max(40, H - 20)) + 10;
          const x = i % 2 === 0 ? 6 : W - 38;
          ctx.fillRect(x, y, 28, 3);
        }
      }
    }

    ctx.restore();
  }

  global.VFX_ENGINE = {
    createVfxState,
    addShake,
    addFlash,
    addDmgVignette,
    addHitstop,
    updateCameraVfx,
    getCameraShakeOffset,
    spawnHitSparks,
    spawnSlashSparks,
    spawnBeamParticles,
    spawnRingBurst,
    spawnDashBurst,
    spawnFootstepDust,
    spawnHealParticles,
    spawnKillExplosion,
    makeCracksEffect,
    makeLightningEffect,
    makePillarEffect,
    updateParticles,
    drawGroundEffects,
    drawPlayerAuras,
    drawForegroundEffects,
    drawParticles,
    drawFloatingTexts,
    drawScreenOverlays
  };
})(typeof window !== "undefined" ? window : globalThis);
