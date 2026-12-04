"use client";

import { useEffect, useRef } from "react";

const NODES = 12;
const NODE_COS = new Float32Array(NODES);
const NODE_SIN = new Float32Array(NODES);
for (let i = 0; i < NODES; i++) {
  const a = (i / NODES) * Math.PI * 2;
  NODE_COS[i] = Math.cos(a);
  NODE_SIN[i] = Math.sin(a);
}

interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  mass: number;
  d: Float32Array;
  dv: Float32Array;
  paletteIdx: number;
  sleepFrames: number;
  sleeping: boolean;
}

const LIGHT_PALETTE = [
  {
    hue: "rgba(198, 232, 255, 0.44)",
    tint: "rgba(125, 200, 248, 0.28)",
    rim: "rgba(255, 255, 255, 0.96)",
  },
  {
    hue: "rgba(214, 240, 255, 0.42)",
    tint: "rgba(148, 212, 250, 0.26)",
    rim: "rgba(255, 255, 255, 0.96)",
  },
  {
    hue: "rgba(204, 242, 248, 0.4)",
    tint: "rgba(128, 212, 226, 0.24)",
    rim: "rgba(255, 255, 255, 0.95)",
  },
];

const DARK_PALETTE = [
  {
    hue: "rgba(96, 178, 235, 0.16)",
    tint: "rgba(48, 128, 198, 0.24)",
    rim: "rgba(210, 238, 255, 0.42)",
  },
  {
    hue: "rgba(118, 192, 242, 0.15)",
    tint: "rgba(58, 142, 208, 0.22)",
    rim: "rgba(220, 242, 255, 0.4)",
  },
  {
    hue: "rgba(92, 192, 214, 0.15)",
    tint: "rgba(44, 138, 168, 0.22)",
    rim: "rgba(205, 244, 250, 0.4)",
  },
];

export function GyroBalls(props: { muted?: boolean; dark?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const soundEnabledRef = useRef(!props.muted);
  const darkRef = useRef(Boolean(props.dark));

  useEffect(() => {
    soundEnabledRef.current = !props.muted;
  }, [props.muted]);

  useEffect(() => {
    darkRef.current = Boolean(props.dark);
  }, [props.dark]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    // Synthesized crystalline glass-marble sound engine (zero external audio files)
    let audioCtx: AudioContext | null = null;
    let lastSoundTime = 0;

    const ensureAudio = () => {
      if (!soundEnabledRef.current) return null;
      if (!audioCtx) {
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (!Ctx) return null;
        audioCtx = new Ctx();
      }
      if (audioCtx.state === "suspended") {
        audioCtx.resume().catch(() => {});
      }
      return audioCtx.state === "running" ? audioCtx : null;
    };

    // Physical water-droplet sound engine (Minnaert upward pitch-chirp resonance)
    const playWaterDrop = (
      impact: number,
      avgRadius: number,
      isWall: boolean,
    ) => {
      if (!soundEnabledRef.current) return;
      // Scale threshold & cooldown up when many droplets are stacked so resting piles stay quiet
      const crowd = Math.max(0, Math.min(1, (balls.length - 18) / 80));
      const minImpact = (isWall ? 2.8 : 1.9) + crowd * 1.9;
      if (impact < minImpact) return;

      const nowMs = performance.now();
      const cooldown = 110 + crowd * 150;
      if (nowMs - lastSoundTime < cooldown) return;

      const ac = ensureAudio();
      if (!ac) return;
      lastSoundTime = nowMs;

      const t = ac.currentTime;
      const intensity = Math.min(1, (impact - minImpact) / 8);
      const volume = (isWall ? 0.045 : 0.09) * (0.35 + intensity * 0.65);

      // Smaller droplets chirp higher; larger droplets give a deeper "bloop"
      const norm = Math.max(0, Math.min(1, (50 - avgRadius) / 32));
      const startFreq =
        (340 + norm * 360) *
        (isWall ? 0.85 : 1.0) *
        (0.94 + Math.random() * 0.12);
      const endFreq = startFreq * (isWall ? 1.65 : 2.05);
      const duration = isWall ? 0.07 : 0.095;

      const osc = ac.createOscillator();
      const gain = ac.createGain();

      osc.type = "sine";
      osc.frequency.setValueAtTime(startFreq, t);
      osc.frequency.exponentialRampToValueAtTime(endFreq, t + duration * 0.82);

      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(volume, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);

      osc.connect(gain);
      gain.connect(ac.destination);

      osc.start(t);
      osc.stop(t + duration + 0.02);
    };

    let width = 0;
    let height = 0;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const balls: Ball[] = [];
    const gravity = { x: 0, y: 0.16 };
    let hasGyro = false;

    const pointer = {
      x: -9999,
      y: -9999,
      vx: 0,
      vy: 0,
      active: false,
      lastMove: 0,
    };

    let isCharging = true;
    let highBattery = true;

    const getTargetCount = (w: number, h: number) => {
      const mobile = w < 640;
      if (mobile) {
        return isCharging || highBattery ? 18 : 8;
      }
      if (isCharging) {
        // Fill ~half the desktop chat canvas with crystal water droplets (capped at 120 for 60fps)
        const avgArea = Math.PI * 31 * 31;
        const estimated = Math.round((w * h * 0.48 * 0.78) / avgArea);
        return Math.min(120, Math.max(55, estimated));
      }
      return highBattery ? 28 : 12;
    };

    const createBall = (w: number, h: number, index: number): Ball => {
      const minR = w < 640 ? 15 : 20;
      const maxR = w < 640 ? 32 : 42;
      const r = minR + Math.random() * (maxR - minR);
      return {
        x: r + Math.random() * Math.max(10, w - r * 2),
        y: r + Math.random() * Math.max(10, h - r * 2),
        vx: (Math.random() - 0.5) * 1.4,
        vy: (Math.random() - 0.5) * 1.4,
        r,
        mass: r * r,
        d: new Float32Array(NODES),
        dv: new Float32Array(NODES),
        paletteIdx: index % LIGHT_PALETTE.length,
        sleepFrames: 0,
        sleeping: false,
      };
    };

    const wakeAll = () => {
      for (const b of balls) {
        b.sleeping = false;
        b.sleepFrames = 0;
      }
    };

    const lastGravity = { x: gravity.x, y: gravity.y };

    const syncBallCount = (w: number, h: number) => {
      if (w <= 0 || h <= 0) return;
      const target = getTargetCount(w, h);
      while (balls.length < target) {
        balls.push(createBall(w, h, balls.length));
      }
      if (balls.length > target) {
        balls.length = target;
      }
    };

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      width = parent.clientWidth;
      height = parent.clientHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (balls.length === 0 && width > 0 && height > 0) {
        syncBallCount(width, height);
      } else {
        syncBallCount(width, height);
        for (const b of balls) {
          b.x = Math.min(Math.max(b.r, b.x), Math.max(b.r, width - b.r));
          b.y = Math.min(Math.max(b.r, b.y), Math.max(b.r, height - b.r));
        }
        wakeAll();
      }
    };

    // Battery-aware droplet density: plugged-in desktop fills half the screen
    type BatteryManagerLike = {
      charging: boolean;
      level: number;
      addEventListener: (type: string, listener: () => void) => void;
      removeEventListener: (type: string, listener: () => void) => void;
    };
    let batteryRef: BatteryManagerLike | null = null;
    const onBatteryChange = () => {
      if (!batteryRef) return;
      isCharging = batteryRef.charging;
      highBattery = batteryRef.level >= 0.5;
      syncBallCount(width, height);
    };
    const nav = navigator as Navigator & {
      getBattery?: () => Promise<BatteryManagerLike>;
    };
    let disposed = false;
    if (typeof nav.getBattery === "function") {
      nav
        .getBattery()
        .then((battery) => {
          if (disposed) return;
          batteryRef = battery;
          onBatteryChange();
          battery.addEventListener("chargingchange", onBatteryChange);
          battery.addEventListener("levelchange", onBatteryChange);
        })
        .catch(() => {});
    }

    const onDeviceOrientation = (e: DeviceOrientationEvent) => {
      if (e.gamma == null || e.beta == null) return;
      hasGyro = true;
      // gamma: left-right tilt [-90, 90], beta: front-back tilt [-180, 180]
      const gx = Math.max(-1, Math.min(1, e.gamma / 42));
      const gy = Math.max(-1, Math.min(1, (e.beta - 35) / 42));
      gravity.x = gx * 0.42;
      gravity.y = gy * 0.42;
    };

    const onDeviceMotion = (e: DeviceMotionEvent) => {
      const acc = e.acceleration;
      if (!acc) return;
      const shake =
        Math.abs(acc.x || 0) + Math.abs(acc.y || 0) + Math.abs(acc.z || 0);
      if (shake > 16) {
        wakeAll();
        for (const b of balls) {
          b.vx += (Math.random() - 0.5) * 6;
          b.vy += (Math.random() - 0.5) * 6;
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const nx = e.clientX - rect.left;
      const ny = e.clientY - rect.top;
      if (pointer.active) {
        pointer.vx = Math.max(-28, Math.min(28, (nx - pointer.x) * 0.65));
        pointer.vy = Math.max(-28, Math.min(28, (ny - pointer.y) * 0.65));
      }
      pointer.x = nx;
      pointer.y = ny;
      pointer.active =
        nx >= 0 && nx <= rect.width && ny >= 0 && ny <= rect.height;
      pointer.lastMove = performance.now();

      // On desktop without gyroscope, subtly tilt virtual gravity with cursor position
      if (!hasGyro && rect.width > 0 && rect.height > 0 && pointer.active) {
        const rx = (nx / rect.width - 0.5) * 2;
        const ry = (ny / rect.height - 0.5) * 2;
        gravity.x = rx * 0.14;
        gravity.y = 0.12 + ry * 0.14;
      }
    };

    const onPointerLeave = () => {
      pointer.active = false;
      pointer.vx = 0;
      pointer.vy = 0;
      if (!hasGyro) {
        gravity.x = 0;
        gravity.y = 0.16;
      }
    };

    // Request iOS 13+ DeviceOrientation permission and unlock Web Audio on first user interaction
    let permissionRequested = false;
    const onFirstInteraction = () => {
      ensureAudio();
      if (permissionRequested) return;
      permissionRequested = true;
      const DOE = DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<string>;
      };
      if (typeof DOE?.requestPermission === "function") {
        DOE.requestPermission().catch(() => {});
      }
    };

    // Inject localized asymmetric dent + flank bulge at contact direction (nx, ny)
    const deformAt = (b: Ball, nx: number, ny: number, strength: number) => {
      const s = Math.min(0.24, strength);
      for (let i = 0; i < NODES; i++) {
        const dot = NODE_COS[i] * nx + NODE_SIN[i] * ny;
        if (dot > 0.32) {
          // Local flattening/indent on the impact face
          const t = (dot - 0.32) / 0.68;
          b.dv[i] -= s * t * t;
        } else {
          // Side flanks bulge out to conserve droplet volume
          const flank = 1 - dot * dot;
          b.dv[i] += s * 0.36 * flank;
          if (dot < -0.5) {
            b.dv[i] += s * 0.1 * (-dot - 0.5);
          }
        }
      }
    };

    const traceDropletPath = (
      cx: number,
      cy: number,
      r: number,
      d: Float32Array,
    ) => {
      const last = NODES - 1;
      const xLast = cx + NODE_COS[last] * r * (1 + d[last]);
      const yLast = cy + NODE_SIN[last] * r * (1 + d[last]);
      const x0 = cx + NODE_COS[0] * r * (1 + d[0]);
      const y0 = cy + NODE_SIN[0] * r * (1 + d[0]);

      ctx.beginPath();
      ctx.moveTo((xLast + x0) * 0.5, (yLast + y0) * 0.5);
      for (let i = 0; i < NODES; i++) {
        const next = (i + 1) % NODES;
        const xi = cx + NODE_COS[i] * r * (1 + d[i]);
        const yi = cy + NODE_SIN[i] * r * (1 + d[i]);
        const xn = cx + NODE_COS[next] * r * (1 + d[next]);
        const yn = cy + NODE_SIN[next] * r * (1 + d[next]);
        ctx.quadraticCurveTo(xi, yi, (xi + xn) * 0.5, (yi + yn) * 0.5);
      }
      ctx.closePath();
    };

    const drawBall = (b: Ball) => {
      const isDark = darkRef.current;
      const color = (isDark ? DARK_PALETTE : LIGHT_PALETTE)[b.paletteIdx];

      // Soft contact shadow following the organic contour
      traceDropletPath(b.x + 2, b.y + 6, b.r * 0.96, b.d);
      ctx.fillStyle = isDark
        ? "rgba(0, 0, 0, 0.28)"
        : "rgba(15, 23, 42, 0.055)";
      ctx.fill();

      // Organic surface-tension water droplet body (fixed screen-space lighting -> zero highlight flicker)
      const lx = b.x - b.r * 0.32;
      const ly = b.y - b.r * 0.34;
      const bodyGrad = ctx.createRadialGradient(
        lx,
        ly,
        b.r * 0.08,
        b.x,
        b.y,
        b.r * 1.15,
      );
      bodyGrad.addColorStop(0, color.rim);
      bodyGrad.addColorStop(0.45, color.hue);
      bodyGrad.addColorStop(1, color.tint);

      traceDropletPath(b.x, b.y, b.r, b.d);
      ctx.fillStyle = bodyGrad;
      ctx.fill();

      // Delicate glossy rim along deformed edge
      ctx.lineWidth = 1;
      ctx.strokeStyle = isDark
        ? "rgba(205, 235, 255, 0.34)"
        : "rgba(255, 255, 255, 0.82)";
      ctx.stroke();

      // Crisp specular highlight anchored to top-left
      const specGrad = ctx.createRadialGradient(lx, ly, 0, lx, ly, b.r * 0.42);
      specGrad.addColorStop(
        0,
        isDark ? "rgba(235, 248, 255, 0.56)" : "rgba(255, 255, 255, 0.94)",
      );
      specGrad.addColorStop(
        1,
        isDark ? "rgba(235, 248, 255, 0)" : "rgba(255, 255, 255, 0)",
      );

      ctx.beginPath();
      ctx.arc(b.x - b.r * 0.3, b.y - b.r * 0.32, b.r * 0.38, 0, Math.PI * 2);
      ctx.fillStyle = specGrad;
      ctx.fill();
    };

    const step = () => {
      const bounce = 0.74;
      const pointerMoving =
        pointer.active && performance.now() - pointer.lastMove < 140;
      const nextDv = new Float32Array(NODES);

      // Wake settled droplets only when gravity actually changes meaningfully
      if (
        Math.hypot(gravity.x - lastGravity.x, gravity.y - lastGravity.y) > 0.025
      ) {
        wakeAll();
        lastGravity.x = gravity.x;
        lastGravity.y = gravity.y;
      }

      const prevX = new Float32Array(balls.length);
      const prevY = new Float32Array(balls.length);

      for (let idx = 0; idx < balls.length; idx++) {
        const b = balls[idx];
        prevX[idx] = b.x;
        prevY[idx] = b.y;

        // Cursor bumper interaction wakes touched droplets only while cursor is actively moving
        if (pointerMoving) {
          const dx = b.x - pointer.x;
          const dy = b.y - pointer.y;
          const dist = Math.hypot(dx, dy);
          const hitRadius = b.r + 48;
          if (dist > 0.001 && dist < hitRadius) {
            b.sleeping = false;
            b.sleepFrames = 0;
            const nx = dx / dist;
            const ny = dy / dist;
            const push = (1 - dist / hitRadius) * 1.35;
            b.vx += nx * push + pointer.vx * 0.2;
            b.vy += ny * push + pointer.vy * 0.2;
            // Dent the side facing the cursor
            deformAt(b, -nx, -ny, Math.min(0.18, push * 0.11));
          }
        }

        if (b.sleeping) continue;

        const preSpeed = Math.hypot(b.vx, b.vy);
        // Stronger damping at low speed so resting stacks settle completely still
        const damping = preSpeed < 0.7 ? 0.84 : 0.992;
        b.vx = (b.vx + gravity.x) * damping;
        b.vy = (b.vy + gravity.y) * damping;

        // Clamp max speed so droplets stay smooth and graceful
        const speed = Math.hypot(b.vx, b.vy);
        if (speed > 14) {
          b.vx = (b.vx / speed) * 14;
          b.vy = (b.vy / speed) * 14;
        }

        // Subtle teardrop aerodynamic drag when moving fast (deadzone keeps resting droplets round)
        if (speed > 2.2) {
          const vxNorm = b.vx / speed;
          const vyNorm = b.vy / speed;
          const drag = Math.min(0.025, (speed - 2.2) * 0.004);
          for (let i = 0; i < NODES; i++) {
            const dot = NODE_COS[i] * vxNorm + NODE_SIN[i] * vyNorm;
            // Slightly blunt front, slightly tapered trailing wake
            b.dv[i] += drag * (-dot * 0.55 + (dot * dot - 0.5) * 0.9);
          }
        }

        // Update 12-node surface-tension wave membrane (area-preserving)
        let maxAbs = 0;
        for (let i = 0; i < NODES; i++) {
          const prev = b.d[(i + NODES - 1) % NODES];
          const curr = b.d[i];
          const next = b.d[(i + 1) % NODES];
          const force = -0.14 * curr + 0.22 * (prev + next - 2 * curr);
          nextDv[i] = (b.dv[i] + force) * 0.84;
        }
        let mean = 0;
        for (let i = 0; i < NODES; i++) {
          b.dv[i] = nextDv[i];
          b.d[i] += b.dv[i];
          mean += b.d[i];
        }
        mean /= NODES;
        for (let i = 0; i < NODES; i++) {
          const v = Math.max(-0.34, Math.min(0.38, b.d[i] - mean));
          b.d[i] = v;
          const a = Math.abs(v) + Math.abs(b.dv[i]);
          if (a > maxAbs) maxAbs = a;
        }
        if (maxAbs < 0.004) {
          b.d.fill(0);
          b.dv.fill(0);
        }

        b.x += b.vx;
        b.y += b.vy;

        // Soft wall bounce + localized wall flattening on real impacts
        if (b.x - b.r < 0) {
          const hit = Math.abs(b.vx);
          playWaterDrop(hit, b.r, true);
          b.x = b.r;
          b.vx = hit < 1.2 ? 0 : hit * bounce;
          if (hit > 1.4) deformAt(b, -1, 0, (hit - 1.0) * 0.065);
        } else if (b.x + b.r > width) {
          const hit = Math.abs(b.vx);
          playWaterDrop(hit, b.r, true);
          b.x = width - b.r;
          b.vx = hit < 1.2 ? 0 : -hit * bounce;
          if (hit > 1.4) deformAt(b, 1, 0, (hit - 1.0) * 0.065);
        }
        if (b.y - b.r < 0) {
          const hit = Math.abs(b.vy);
          playWaterDrop(hit, b.r, true);
          b.y = b.r;
          b.vy = hit < 1.2 ? 0 : hit * bounce;
          if (hit > 1.4) deformAt(b, 0, -1, (hit - 1.0) * 0.065);
        } else if (b.y + b.r > height) {
          const hit = Math.abs(b.vy);
          playWaterDrop(hit, b.r, true);
          b.y = height - b.r;
          b.vy = hit < 1.2 ? 0 : -hit * bounce;
          if (hit > 1.4) deformAt(b, 0, 1, (hit - 1.0) * 0.065);
        }
      }

      // 4-pass position relaxation with slop + sleep-aware pairs so resting stacks stay 100% still
      for (let pass = 0; pass < 4; pass++) {
        for (let i = 0; i < balls.length; i++) {
          for (let j = i + 1; j < balls.length; j++) {
            const a = balls[i];
            const b = balls[j];
            if (a.sleeping && b.sleeping) continue;

            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const dist = Math.hypot(dx, dy);
            const minDist = a.r + b.r;
            if (dist > 0.001 && dist < minDist) {
              const nx = dx / dist;
              const ny = dy / dist;

              if (pass === 0) {
                const rvx = b.vx - a.vx;
                const rvy = b.vy - a.vy;
                const velAlongNormal = rvx * nx + rvy * ny;
                if (velAlongNormal < 0) {
                  const impact = -velAlongNormal;
                  // Real impact wakes a sleeping neighbor so momentum transfers cleanly
                  if (impact > 0.45) {
                    if (a.sleeping) {
                      a.sleeping = false;
                      a.sleepFrames = 0;
                    }
                    if (b.sleeping) {
                      b.sleeping = false;
                      b.sleepFrames = 0;
                    }
                  }
                  if (!a.sleeping && !b.sleeping) {
                    playWaterDrop(impact, (a.r + b.r) * 0.5, false);
                    if (impact > 1.4) {
                      const strength = (impact - 1.0) * 0.055;
                      deformAt(a, nx, ny, strength);
                      deformAt(b, -nx, -ny, strength);
                    }
                    const restitution = impact < 1.2 ? 0 : 0.76;
                    const impulse =
                      (-(1 + restitution) * velAlongNormal) /
                      (1 / a.mass + 1 / b.mass);
                    a.vx -= (impulse / a.mass) * nx;
                    a.vy -= (impulse / a.mass) * ny;
                    b.vx += (impulse / b.mass) * nx;
                    b.vy += (impulse / b.mass) * ny;
                  } else if (a.sleeping && !b.sleeping) {
                    const restitution = impact < 1.2 ? 0 : 0.6;
                    b.vx -= (1 + restitution) * velAlongNormal * nx;
                    b.vy -= (1 + restitution) * velAlongNormal * ny;
                  } else if (!a.sleeping && b.sleeping) {
                    const restitution = impact < 1.2 ? 0 : 0.6;
                    a.vx += (1 + restitution) * velAlongNormal * nx;
                    a.vy += (1 + restitution) * velAlongNormal * ny;
                  }
                }
              }

              const rawOverlap = minDist - dist;
              if (rawOverlap > 0.35) {
                const corr = (rawOverlap - 0.35) * 0.42;
                if (!a.sleeping && !b.sleeping) {
                  a.x -= nx * corr;
                  a.y -= ny * corr;
                  b.x += nx * corr;
                  b.y += ny * corr;
                } else if (!a.sleeping) {
                  a.x -= nx * corr * 1.4;
                  a.y -= ny * corr * 1.4;
                } else if (!b.sleeping) {
                  b.x += nx * corr * 1.4;
                  b.y += ny * corr * 1.4;
                }
              }
            }
          }
        }
        // Keep awake droplets inside bounds on every relaxation pass
        for (const b of balls) {
          if (b.sleeping) continue;
          if (b.x < b.r) {
            b.x = b.r;
            if (b.vx < 0) b.vx = 0;
          } else if (b.x > width - b.r) {
            b.x = width - b.r;
            if (b.vx > 0) b.vx = 0;
          }
          if (b.y < b.r) {
            b.y = b.r;
            if (b.vy < 0) b.vy = 0;
          } else if (b.y > height - b.r) {
            b.y = height - b.r;
            if (b.vy > 0) b.vy = 0;
          }
        }
      }

      // Put settled droplets cleanly to sleep so dense stacks never micro-twitch
      for (let idx = 0; idx < balls.length; idx++) {
        const b = balls[idx];
        if (b.sleeping) continue;
        const moved = Math.hypot(b.x - prevX[idx], b.y - prevY[idx]);
        const spd = Math.hypot(b.vx, b.vy);
        if (moved < 0.25 && spd < 0.35) {
          b.sleepFrames += 1;
          if (b.sleepFrames >= 24) {
            b.sleeping = true;
            b.vx = 0;
            b.vy = 0;
            b.d.fill(0);
            b.dv.fill(0);
          }
        } else {
          b.sleepFrames = 0;
        }
      }

      pointer.vx *= 0.8;
      pointer.vy *= 0.8;
    };

    let rafId = 0;
    const render = () => {
      if (document.visibilityState === "visible") {
        ctx.clearRect(0, 0, width, height);
        if (!reducedMotion) {
          step();
        }
        for (const b of balls) {
          drawBall(b);
        }
      }
      rafId = requestAnimationFrame(render);
    };

    const ro = new ResizeObserver(resize);
    if (canvas.parentElement) ro.observe(canvas.parentElement);
    resize();

    window.addEventListener("deviceorientation", onDeviceOrientation, true);
    window.addEventListener("devicemotion", onDeviceMotion, true);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onPointerLeave);
    window.addEventListener("pointerdown", onFirstInteraction, {
      passive: true,
    });
    window.addEventListener("keydown", onFirstInteraction, { passive: true });

    rafId = requestAnimationFrame(render);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      if (batteryRef) {
        batteryRef.removeEventListener("chargingchange", onBatteryChange);
        batteryRef.removeEventListener("levelchange", onBatteryChange);
      }
      window.removeEventListener(
        "deviceorientation",
        onDeviceOrientation,
        true,
      );
      window.removeEventListener("devicemotion", onDeviceMotion, true);
      window.removeEventListener("pointermove", onPointerMove);
      document.documentElement.removeEventListener(
        "pointerleave",
        onPointerLeave,
      );
      window.removeEventListener("pointerdown", onFirstInteraction);
      window.removeEventListener("keydown", onFirstInteraction);
      if (audioCtx) {
        audioCtx.close().catch(() => {});
        audioCtx = null;
      }
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none",
        zIndex: 0,
      }}
      aria-hidden="true"
    />
  );
}
