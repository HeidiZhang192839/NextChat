"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import clsx from "clsx";
import Locale from "../locales";
import type { InteractionType } from "../store/config";
import { GyroBalls } from "./gyro-balls";
import { Minesweeper } from "./minesweeper";
import styles from "./bubble-wrap.module.scss";

interface Bubble {
  x: number;
  y: number;
  r: number;
  popped: boolean;
  popAge: number;
  inflateDelay: number;
  wobble: number;
  wobbleV: number;
  seed: number;
}

interface PopSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  len: number;
}

const INTERACTIVE_UI_SELECTOR =
  'button, a, input, textarea, select, [role="button"], [role="menuitem"], [contenteditable="true"], .clickable, .markdown-body';

// Independent Web Audio synthesizer for crisp, organic bubble-wrap pops
class BubblePopAudio {
  private ctx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    if (!this.noiseBuf && this.ctx) {
      const len = Math.floor(this.ctx.sampleRate * 0.04);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.24));
      }
      this.noiseBuf = buf;
    }
    return this.ctx;
  }

  play() {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuf) return;

    const now = ctx.currentTime;
    const jitter = 0.88 + Math.random() * 0.26;

    // 1. Sharp plastic snap (band-passed impulse noise)
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(2400 * jitter, now);
    filter.Q.setValueAtTime(1.4, now);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.0001, now);
    nGain.gain.linearRampToValueAtTime(0.24, now + 0.0015);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.022);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.028);

    // 2. Resonant air-dome pop (rapid pitch-drop sine thump)
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(520 * jitter, now);
    osc.frequency.exponentialRampToValueAtTime(105 * jitter, now + 0.032);

    const oGain = ctx.createGain();
    oGain.gain.setValueAtTime(0.0001, now);
    oGain.gain.linearRampToValueAtTime(0.18, now + 0.002);
    oGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.038);

    osc.connect(oGain);
    oGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.042);
  }
}

const popAudio = new BubblePopAudio();

// Android vibrates on each pop. iOS 18+ uses the native label activation below.
function triggerPhoneHaptic(iosHapticLabel?: HTMLLabelElement) {
  if (typeof navigator.vibrate === "function") {
    navigator.vibrate(18);
  } else {
    iosHapticLabel?.click();
  }
}

function createBubbleSheet(width: number, height: number): Bubble[] {
  const isSmall = width < 640;
  const r = isSmall ? 23 : 26;
  const spacingX = r * 2.18;
  const spacingY = r * 1.9;
  const cols = Math.ceil(width / spacingX) + 2;
  const rows = Math.ceil(height / spacingY) + 2;

  const totalW = (cols - 1) * spacingX;
  const totalH = (rows - 1) * spacingY;
  const offsetX = (width - totalW) * 0.5;
  const offsetY = (height - totalH) * 0.5;
  const cx = width * 0.5;
  const cy = height * 0.5;
  const maxDist = Math.hypot(cx, cy) || 1;

  const next: Bubble[] = [];
  for (let row = 0; row < rows; row++) {
    const rowShift = row % 2 === 1 ? spacingX * 0.5 : 0;
    for (let col = 0; col < cols; col++) {
      const x = offsetX + col * spacingX + rowShift;
      const y = offsetY + row * spacingY;
      if (x < -r * 0.5 || x > width + r * 0.5) continue;
      if (y < -r * 0.5 || y > height + r * 0.5) continue;
      const distNorm = Math.hypot(x - cx, y - cy) / maxDist;
      next.push({
        x,
        y,
        r,
        popped: false,
        popAge: 0,
        inflateDelay: distNorm * 0.28,
        wobble: 0,
        wobbleV: 0,
        seed: Math.random() * Math.PI * 2,
      });
    }
  }
  return next;
}

function BubbleWrapCanvas(props: {
  dark?: boolean;
  background?: boolean;
  resetSignal?: number;
  onStatsChange?: (popped: number, total: number) => void;
}) {
  const {
    dark = false,
    background = false,
    resetSignal = 0,
    onStatsChange,
  } = props;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hapticLabelRef = useRef<HTMLLabelElement | null>(null);
  const darkRef = useRef(dark);
  darkRef.current = dark;
  const onStatsRef = useRef(onStatsChange);
  onStatsRef.current = onStatsChange;

  const bubblesRef = useRef<Bubble[]>([]);
  const sparksRef = useRef<PopSpark[]>([]);
  const sheetStartTimeRef = useRef(0);
  const activePointersRef = useRef<Set<number>>(new Set());
  const poppedCountRef = useRef(0);
  const refillTimerRef = useRef<number | null>(null);
  const sizeRef = useRef({ width: 0, height: 0 });

  const rebuild = (w: number, h: number) => {
    if (refillTimerRef.current) {
      window.clearTimeout(refillTimerRef.current);
      refillTimerRef.current = null;
    }
    const next = createBubbleSheet(w, h);
    bubblesRef.current = next;
    sparksRef.current = [];
    poppedCountRef.current = 0;
    sheetStartTimeRef.current = performance.now();
    onStatsRef.current?.(0, next.length);
  };

  useEffect(() => {
    if (resetSignal > 0 && sizeRef.current.width > 0) {
      rebuild(sizeRef.current.width, sizeRef.current.height);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetSignal]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const hapticLabel =
      hapticLabelRef.current ?? document.createElement("label");
    let hapticSwitch: HTMLInputElement | null = null;
    if (typeof navigator.vibrate !== "function") {
      const input = document.createElement("input");
      if ("switch" in input) {
        input.type = "checkbox";
        input.setAttribute("switch", "");
        input.setAttribute("aria-hidden", "true");
        input.tabIndex = -1;
        // Isolate the native switch from globals.scss's custom checkbox styles.
        // Keep it rendered with native dimensions and opacity: 0 (visibility: hidden suppresses iOS Taptic feedback).
        input.style.cssText =
          "all: initial; appearance: auto; -webkit-appearance: auto; position: fixed; top: 0; left: 0; margin: 0; opacity: 0; pointer-events: none;";
        input.addEventListener("click", (e) => e.stopPropagation());
        hapticLabel.appendChild(input);
        hapticSwitch = input;
        if (background) {
          hapticLabel.setAttribute("aria-hidden", "true");
          hapticLabel.style.cssText =
            "position: fixed; top: 0; left: 0; opacity: 0; pointer-events: none;";
          document.body.appendChild(hapticLabel);
        }
      }
    }

    const hapticPointers = new Set<number>();
    let pendingNativeHaptic = false;
    const onHapticClick = (e: MouseEvent) => {
      // Let a real tap activate the label's switch only after a successful pop.
      // A JS .click() is not a replacement for this on iOS 26.5+.
      if (!pendingNativeHaptic || !e.isTrusted) e.preventDefault();
      pendingNativeHaptic = false;
    };
    if (hapticSwitch && !background) {
      hapticLabel.addEventListener("click", onHapticClick);
    }

    const resize = () => {
      const parent = canvas.parentElement;
      const width = background
        ? parent?.clientWidth || window.innerWidth
        : window.innerWidth;
      const height = background
        ? parent?.clientHeight || window.innerHeight
        : window.innerHeight;
      if (width <= 0 || height <= 0) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      sizeRef.current = { width, height };
      rebuild(width, height);
    };

    resize();

    let ro: ResizeObserver | null = null;
    if (background && canvas.parentElement) {
      ro = new ResizeObserver(resize);
      ro.observe(canvas.parentElement);
    } else {
      window.addEventListener("resize", resize);
    }

    const popAt = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      if (x < 0 || y < 0 || x > rect.width || y > rect.height) return false;

      const bubbles = bubblesRef.current;
      let poppedNow = 0;

      for (let i = 0; i < bubbles.length; i++) {
        const b = bubbles[i];
        if (b.popped) continue;
        const dx = x - b.x;
        const dy = y - b.y;
        const hitR = b.r * 1.02;
        if (dx * dx + dy * dy <= hitR * hitR) {
          b.popped = true;
          b.popAge = 0.001;
          poppedNow++;
          popAudio.play();
          triggerPhoneHaptic();

          for (let s = 0; s < 7; s++) {
            const ang = (s / 7) * Math.PI * 2 + Math.random() * 0.45;
            const spd = 2.6 + Math.random() * 2.8;
            sparksRef.current.push({
              x: b.x + Math.cos(ang) * (b.r * 0.55),
              y: b.y + Math.sin(ang) * (b.r * 0.55),
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd,
              life: 0,
              maxLife: 13 + Math.random() * 7,
              len: 5 + Math.random() * 5,
            });
          }

          const neighborDist = b.r * 2.7;
          const neighborDistSq = neighborDist * neighborDist;
          for (let j = 0; j < bubbles.length; j++) {
            const nb = bubbles[j];
            if (nb.popped) continue;
            const ndx = nb.x - b.x;
            const ndy = nb.y - b.y;
            if (ndx * ndx + ndy * ndy <= neighborDistSq) {
              nb.wobbleV += 0.14;
            }
          }
          break;
        }
      }

      if (poppedNow > 0) {
        poppedCountRef.current += poppedNow;
        onStatsRef.current?.(poppedCountRef.current, bubbles.length);
        if (poppedCountRef.current >= bubbles.length && bubbles.length > 0) {
          if (refillTimerRef.current) {
            window.clearTimeout(refillTimerRef.current);
          }
          refillTimerRef.current = window.setTimeout(() => {
            rebuild(sizeRef.current.width, sizeRef.current.height);
          }, 460);
        }
      }
      return poppedNow > 0;
    };

    const isBlockedTarget = (target: EventTarget | null) => {
      if (!background || !(target instanceof Element)) return false;
      return Boolean(target.closest(INTERACTIVE_UI_SELECTOR));
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (isBlockedTarget(e.target)) return;
      pendingNativeHaptic = false;
      activePointersRef.current.add(e.pointerId);
      if (!background) {
        canvas.setPointerCapture?.(e.pointerId);
      }
      if (popAt(e.clientX, e.clientY)) hapticPointers.add(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!activePointersRef.current.has(e.pointerId)) return;
      if (popAt(e.clientX, e.clientY)) hapticPointers.add(e.pointerId);
    };

    const onPointerUp = (e: PointerEvent) => {
      activePointersRef.current.delete(e.pointerId);
      if (!hapticPointers.delete(e.pointerId) || !hapticSwitch) return;
      if (background) {
        // Best effort for older iOS: non-mouse pointerup has user activation.
        // Newer iOS requires a real label tap, unavailable behind the chat UI.
        triggerPhoneHaptic(hapticLabel);
      } else {
        // The ensuing trusted click bubbles from the canvas to its label.
        pendingNativeHaptic = true;
      }
    };

    const onPointerCancel = (e: PointerEvent) => {
      activePointersRef.current.delete(e.pointerId);
      hapticPointers.delete(e.pointerId);
      pendingNativeHaptic = false;
    };

    const target: EventTarget = background ? window : canvas;
    target.addEventListener("pointerdown", onPointerDown as EventListener);
    target.addEventListener("pointermove", onPointerMove as EventListener);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);

    let rafId = 0;

    const draw = (now: number) => {
      const { width, height } = sizeRef.current;
      const elapsed = (now - sheetStartTimeRef.current) / 1000;
      const isDark = darkRef.current;
      const bgAlpha = background ? 0.65 : 1;

      ctx.clearRect(0, 0, width, height);

      // Subtle plastic sheet diagonal sheen
      const sheen = ctx.createLinearGradient(0, 0, width, height);
      if (isDark) {
        sheen.addColorStop(0, `rgba(255, 255, 255, ${0.035 * bgAlpha})`);
        sheen.addColorStop(0.5, `rgba(180, 215, 255, ${0.015 * bgAlpha})`);
        sheen.addColorStop(1, `rgba(255, 255, 255, ${0.04 * bgAlpha})`);
      } else {
        sheen.addColorStop(0, `rgba(255, 255, 255, ${0.32 * bgAlpha})`);
        sheen.addColorStop(0.5, `rgba(220, 236, 252, ${0.14 * bgAlpha})`);
        sheen.addColorStop(1, `rgba(255, 255, 255, ${0.28 * bgAlpha})`);
      }
      ctx.fillStyle = sheen;
      ctx.fillRect(0, 0, width, height);

      const bubbles = bubblesRef.current;

      for (let i = 0; i < bubbles.length; i++) {
        const b = bubbles[i];

        const localT = Math.max(0, (elapsed - b.inflateDelay) / 0.34);
        let entryScale = 1;
        if (localT < 1) {
          const inv = 1 - localT;
          entryScale =
            0.62 +
            0.38 * (1 - inv * inv * inv) +
            Math.sin(localT * Math.PI) * 0.05;
        }

        if (Math.abs(b.wobble) > 0.001 || Math.abs(b.wobbleV) > 0.001) {
          b.wobbleV = (b.wobbleV - b.wobble * 0.26) * 0.78;
          b.wobble += b.wobbleV;
        } else {
          b.wobble = 0;
          b.wobbleV = 0;
        }

        const r = b.r * entryScale * (1 + b.wobble * 0.08);

        if (!b.popped) {
          ctx.beginPath();
          ctx.arc(b.x + 1.5, b.y + 2.5, r, 0, Math.PI * 2);
          ctx.fillStyle = isDark
            ? `rgba(0, 0, 0, ${0.36 * bgAlpha})`
            : `rgba(30, 58, 95, ${0.1 * bgAlpha})`;
          ctx.fill();

          const bodyGrad = ctx.createRadialGradient(
            b.x - r * 0.32,
            b.y - r * 0.34,
            r * 0.12,
            b.x,
            b.y,
            r,
          );
          if (isDark) {
            bodyGrad.addColorStop(0, `rgba(255, 255, 255, ${0.22 * bgAlpha})`);
            bodyGrad.addColorStop(
              0.55,
              `rgba(180, 210, 245, ${0.08 * bgAlpha})`,
            );
            bodyGrad.addColorStop(
              0.88,
              `rgba(140, 185, 235, ${0.14 * bgAlpha})`,
            );
            bodyGrad.addColorStop(1, `rgba(255, 255, 255, ${0.24 * bgAlpha})`);
          } else {
            bodyGrad.addColorStop(0, `rgba(255, 255, 255, ${0.88 * bgAlpha})`);
            bodyGrad.addColorStop(
              0.52,
              `rgba(232, 244, 255, ${0.42 * bgAlpha})`,
            );
            bodyGrad.addColorStop(
              0.86,
              `rgba(192, 218, 244, ${0.34 * bgAlpha})`,
            );
            bodyGrad.addColorStop(1, `rgba(255, 255, 255, ${0.72 * bgAlpha})`);
          }
          ctx.beginPath();
          ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
          ctx.fillStyle = bodyGrad;
          ctx.fill();

          ctx.lineWidth = 1.15;
          ctx.strokeStyle = isDark
            ? `rgba(210, 232, 255, ${0.24 * bgAlpha})`
            : `rgba(120, 152, 188, ${0.28 * bgAlpha})`;
          ctx.stroke();

          ctx.save();
          ctx.translate(b.x - r * 0.34, b.y - r * 0.34);
          ctx.rotate(-Math.PI / 4);
          ctx.beginPath();
          ctx.ellipse(0, 0, r * 0.28, r * 0.13, 0, 0, Math.PI * 2);
          ctx.fillStyle = isDark
            ? `rgba(255, 255, 255, ${0.42 * bgAlpha})`
            : `rgba(255, 255, 255, ${0.92 * bgAlpha})`;
          ctx.fill();
          ctx.restore();

          ctx.beginPath();
          ctx.arc(b.x, b.y, r * 0.76, 0.22 * Math.PI, 0.48 * Math.PI);
          ctx.strokeStyle = isDark
            ? `rgba(180, 220, 255, ${0.2 * bgAlpha})`
            : `rgba(255, 255, 255, ${0.65 * bgAlpha})`;
          ctx.lineWidth = 1.6;
          ctx.lineCap = "round";
          ctx.stroke();
        } else {
          if (b.popAge < 1) {
            b.popAge = Math.min(1, b.popAge + 0.085);
          }

          ctx.beginPath();
          ctx.arc(b.x, b.y, r * 0.92, 0, Math.PI * 2);
          ctx.fillStyle = isDark
            ? `rgba(0, 0, 0, ${0.18 * bgAlpha})`
            : `rgba(120, 145, 172, ${0.09 * bgAlpha})`;
          ctx.fill();
          ctx.lineWidth = 1;
          ctx.strokeStyle = isDark
            ? `rgba(255, 255, 255, ${0.09 * bgAlpha})`
            : `rgba(120, 148, 178, ${0.2 * bgAlpha})`;
          ctx.stroke();

          ctx.beginPath();
          for (let c = 0; c < 3; c++) {
            const ang = b.seed + c * 2.09;
            const x1 = b.x + Math.cos(ang) * r * 0.15;
            const y1 = b.y + Math.sin(ang) * r * 0.15;
            const x2 = b.x + Math.cos(ang + 0.35) * r * 0.62;
            const y2 = b.y + Math.sin(ang + 0.35) * r * 0.62;
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
          }
          ctx.strokeStyle = isDark
            ? `rgba(255, 255, 255, ${0.12 * bgAlpha})`
            : `rgba(255, 255, 255, ${0.55 * bgAlpha})`;
          ctx.lineWidth = 1.1;
          ctx.lineCap = "round";
          ctx.stroke();

          if (b.popAge < 1) {
            const ringR = r * (0.9 + b.popAge * 0.55);
            const alpha = (1 - b.popAge) * (isDark ? 0.45 : 0.6);
            ctx.beginPath();
            ctx.arc(b.x, b.y, ringR, 0, Math.PI * 2);
            ctx.strokeStyle = isDark
              ? `rgba(186, 230, 253, ${alpha})`
              : `rgba(56, 189, 248, ${alpha})`;
            ctx.lineWidth = 2 * (1 - b.popAge) + 0.5;
            ctx.stroke();
          }
        }
      }

      const sparks = sparksRef.current;
      for (let i = sparks.length - 1; i >= 0; i--) {
        const sp = sparks[i];
        sp.life += 1;
        if (sp.life >= sp.maxLife) {
          sparks.splice(i, 1);
          continue;
        }
        sp.x += sp.vx;
        sp.y += sp.vy;
        sp.vx *= 0.88;
        sp.vy *= 0.88;
        const t = 1 - sp.life / sp.maxLife;
        const speed = Math.hypot(sp.vx, sp.vy) || 1;
        const ux = sp.vx / speed;
        const uy = sp.vy / speed;

        ctx.beginPath();
        ctx.moveTo(sp.x, sp.y);
        ctx.lineTo(sp.x - ux * sp.len * t, sp.y - uy * sp.len * t);
        ctx.strokeStyle = isDark
          ? `rgba(224, 242, 254, ${t * 0.75})`
          : `rgba(255, 255, 255, ${t * 0.95})`;
        ctx.lineWidth = 1.6 * t + 0.4;
        ctx.lineCap = "round";
        ctx.stroke();
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(rafId);
      if (refillTimerRef.current) {
        window.clearTimeout(refillTimerRef.current);
      }
      ro?.disconnect();
      if (!background) {
        window.removeEventListener("resize", resize);
      }
      target.removeEventListener("pointerdown", onPointerDown as EventListener);
      target.removeEventListener("pointermove", onPointerMove as EventListener);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      activePointersRef.current.clear();
      hapticLabel.removeEventListener("click", onHapticClick);
      hapticSwitch?.remove();
      if (background) hapticLabel.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [background]);

  if (background) {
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

  return (
    <label ref={hapticLabelRef} className={styles.canvas}>
      <canvas ref={canvasRef} className={styles.canvas} />
    </label>
  );
}

export function BubbleWrapBackground(props: { dark?: boolean }) {
  return <BubbleWrapCanvas dark={props.dark} background />;
}

export function WaitingInteractionOverlay(props: {
  active: boolean;
  type: InteractionType;
  isThinking?: boolean;
  dark?: boolean;
  muted?: boolean;
  onDismiss: () => void;
}) {
  const {
    active,
    type,
    isThinking,
    dark = false,
    muted = false,
    onDismiss,
  } = props;

  const [mounted, setMounted] = useState(false);
  const [phase, setPhase] = useState<"entering" | "entered" | "exiting">(
    "entering",
  );
  const [poppedCount, setPoppedCount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [resetSignal, setResetSignal] = useState(0);

  useEffect(() => {
    if (active) {
      const showTimer = window.setTimeout(() => {
        setMounted(true);
        setPhase("entering");
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            setPhase("entered");
          });
        });
      }, 160);
      return () => window.clearTimeout(showTimer);
    }

    if (mounted) {
      setPhase("exiting");
      const hideTimer = window.setTimeout(() => {
        setMounted(false);
      }, 300);
      return () => window.clearTimeout(hideTimer);
    }
  }, [active, mounted]);

  useEffect(() => {
    if (!mounted) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onDismiss();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mounted, onDismiss]);

  if (!mounted || typeof document === "undefined") {
    return null;
  }

  const statusText = isThinking
    ? Locale.Settings.BubbleWrap.Thinking
    : Locale.Settings.BubbleWrap.Waiting;

  return createPortal(
    <div
      className={clsx(styles.overlay, {
        [styles.dark]: dark,
        [styles.entered]: phase === "entered",
        [styles.exiting]: phase === "exiting",
      })}
      role="dialog"
      aria-label={
        type === "bubble"
          ? Locale.Settings.Interaction.Type.Bubble
          : type === "minesweeper"
          ? Locale.Settings.Interaction.Type.Minesweeper
          : Locale.Settings.Interaction.Type.Water
      }
    >
      <div className={styles.sheet}>
        {type === "bubble" ? (
          <BubbleWrapCanvas
            dark={dark}
            resetSignal={resetSignal}
            onStatsChange={(popped, total) => {
              setPoppedCount(popped);
              setTotalCount(total);
            }}
          />
        ) : type === "minesweeper" ? (
          <Minesweeper dark={dark} muted={muted} resetSignal={resetSignal} />
        ) : (
          <GyroBalls muted={muted} dark={dark} />
        )}
      </div>

      <div className={styles.hud} onPointerDown={(e) => e.stopPropagation()}>
        <span className={styles.status}>
          <span className={styles["pulse-dot"]} />
          {statusText}
        </span>
        {type === "bubble" && totalCount > 0 && (
          <>
            <span className={styles.divider} />
            <span className={styles.counter}>
              {Locale.Settings.BubbleWrap.Popped(poppedCount)}
            </span>
          </>
        )}
        {type === "bubble" && poppedCount > 0 && (
          <button
            type="button"
            className={styles["hud-btn"]}
            onClick={() => setResetSignal((n) => n + 1)}
          >
            {Locale.Settings.BubbleWrap.Refill}
          </button>
        )}
        <button type="button" className={styles["hud-btn"]} onClick={onDismiss}>
          {Locale.Settings.BubbleWrap.Hide}
        </button>
      </div>
    </div>,
    document.body,
  );
}
