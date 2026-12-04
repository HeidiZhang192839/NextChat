const BUTTON_SELECTOR =
  'button, [role="button"], [role="menuitem"], .clickable, input[type="checkbox"], input[type="radio"]';

let audioCtx: AudioContext | null = null;
let lastClickTime = 0;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!audioCtx) {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctx) return null;
    audioCtx = new Ctx();
  }
  return audioCtx;
}

function synthesizeClick(ac: AudioContext) {
  const t = ac.currentTime;
  const jitter = 0.97 + Math.random() * 0.06;

  // Soft tactile body
  const bodyOsc = ac.createOscillator();
  const bodyGain = ac.createGain();
  bodyOsc.type = "sine";
  bodyOsc.frequency.setValueAtTime(540 * jitter, t);
  bodyOsc.frequency.exponentialRampToValueAtTime(210 * jitter, t + 0.024);

  bodyGain.gain.setValueAtTime(0.0001, t);
  bodyGain.gain.linearRampToValueAtTime(0.065, t + 0.0025);
  bodyGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.026);

  bodyOsc.connect(bodyGain);
  bodyGain.connect(ac.destination);
  bodyOsc.start(t);
  bodyOsc.stop(t + 0.03);

  // Crisp glass-tap transient
  const tickOsc = ac.createOscillator();
  const tickGain = ac.createGain();
  tickOsc.type = "triangle";
  tickOsc.frequency.setValueAtTime(1750 * jitter, t);
  tickOsc.frequency.exponentialRampToValueAtTime(980 * jitter, t + 0.01);

  tickGain.gain.setValueAtTime(0.0001, t);
  tickGain.gain.linearRampToValueAtTime(0.024, t + 0.0015);
  tickGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.012);

  tickOsc.connect(tickGain);
  tickGain.connect(ac.destination);
  tickOsc.start(t);
  tickOsc.stop(t + 0.015);
}

export function playButtonClick() {
  const now = performance.now();
  if (now - lastClickTime < 35) return;

  const ac = getAudioContext();
  if (!ac) return;
  lastClickTime = now;

  if (ac.state === "suspended") {
    ac.resume()
      .then(() => {
        if (ac.state === "running") synthesizeClick(ac);
      })
      .catch(() => {});
    return;
  }

  if (ac.state === "running") {
    synthesizeClick(ac);
  }
}

function findActiveButton(target: EventTarget | null): Element | null {
  if (!(target instanceof Element)) return null;
  const el = target.closest(BUTTON_SELECTOR);
  if (!el) return null;
  if (el.matches(':disabled, [aria-disabled="true"]')) return null;
  return el;
}

export function installButtonSoundListener(): () => void {
  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (findActiveButton(e.target)) {
      playButtonClick();
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.repeat || (e.key !== "Enter" && e.key !== " ")) return;
    if (
      e.target instanceof HTMLTextAreaElement ||
      (e.target instanceof HTMLInputElement &&
        e.target.type !== "checkbox" &&
        e.target.type !== "radio" &&
        e.target.type !== "button" &&
        e.target.type !== "submit")
    ) {
      return;
    }
    if (findActiveButton(e.target)) {
      playButtonClick();
    }
  };

  document.addEventListener("pointerdown", onPointerDown, true);
  document.addEventListener("keydown", onKeyDown, true);

  return () => {
    document.removeEventListener("pointerdown", onPointerDown, true);
    document.removeEventListener("keydown", onKeyDown, true);
  };
}
