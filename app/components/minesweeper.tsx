"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import Locale from "../locales";
import styles from "./minesweeper.module.scss";

export type MinesweeperDifficulty = "easy" | "medium" | "hard";

export interface MinesweeperPreset {
  rows: number;
  cols: number;
  mines: number;
}

export const MINESWEEPER_PRESETS: Record<
  MinesweeperDifficulty,
  MinesweeperPreset
> = {
  easy: { rows: 9, cols: 9, mines: 10 },
  medium: { rows: 12, cols: 12, mines: 22 },
  hard: { rows: 16, cols: 16, mines: 40 },
};

export interface CellState {
  mine: boolean;
  revealed: boolean;
  flagged: boolean;
  adjacent: number;
  exploded?: boolean;
}

export type GameStatus = "ready" | "playing" | "won" | "lost";

const DIRS = [
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, -1],
  [0, 1],
  [1, -1],
  [1, 0],
  [1, 1],
];

export function createEmptyBoard(rows: number, cols: number): CellState[][] {
  return Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => ({
      mine: false,
      revealed: false,
      flagged: false,
      adjacent: 0,
    })),
  );
}

function cloneBoard(board: CellState[][]): CellState[][] {
  return board.map((row) => row.map((cell) => ({ ...cell })));
}

export function placeMines(
  board: CellState[][],
  mineCount: number,
  safeRow: number,
  safeCol: number,
  rng: () => number = Math.random,
): CellState[][] {
  const rows = board.length;
  const cols = board[0]?.length ?? 0;
  const next = cloneBoard(board);

  const candidates: Array<[number, number]> = [];
  const fallbackCandidates: Array<[number, number]> = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (r === safeRow && c === safeCol) continue;
      const inSafeZone =
        Math.abs(r - safeRow) <= 1 && Math.abs(c - safeCol) <= 1;
      if (inSafeZone) {
        fallbackCandidates.push([r, c]);
      } else {
        candidates.push([r, c]);
      }
    }
  }

  const pool =
    candidates.length >= mineCount
      ? candidates
      : [...candidates, ...fallbackCandidates];

  // Fisher-Yates shuffle
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  const count = Math.min(mineCount, pool.length);
  for (let i = 0; i < count; i++) {
    const [r, c] = pool[i];
    next[r][c].mine = true;
  }

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (next[r][c].mine) continue;
      let adj = 0;
      for (const [dr, dc] of DIRS) {
        const nr = r + dr;
        const nc = c + dc;
        if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && next[nr][nc].mine) {
          adj++;
        }
      }
      next[r][c].adjacent = adj;
    }
  }

  return next;
}

export function checkWin(board: CellState[][]): boolean {
  for (let r = 0; r < board.length; r++) {
    for (let c = 0; c < board[r].length; c++) {
      const cell = board[r][c];
      if (!cell.mine && !cell.revealed) return false;
    }
  }
  return true;
}

function finalizeWin(board: CellState[][]): void {
  for (let r = 0; r < board.length; r++) {
    for (let c = 0; c < board[r].length; c++) {
      if (board[r][c].mine) {
        board[r][c].flagged = true;
      }
    }
  }
}

function revealAllMines(board: CellState[][]): void {
  for (let r = 0; r < board.length; r++) {
    for (let c = 0; c < board[r].length; c++) {
      if (board[r][c].mine && !board[r][c].flagged) {
        board[r][c].revealed = true;
      }
    }
  }
}

export function revealCell(
  board: CellState[][],
  row: number,
  col: number,
): { board: CellState[][]; status: GameStatus; revealedCount: number } {
  const rows = board.length;
  const cols = board[0]?.length ?? 0;
  const target = board[row]?.[col];
  if (!target || target.revealed || target.flagged) {
    return { board, status: "playing", revealedCount: 0 };
  }

  const next = cloneBoard(board);
  const cell = next[row][col];

  if (cell.mine) {
    cell.revealed = true;
    cell.exploded = true;
    revealAllMines(next);
    return { board: next, status: "lost", revealedCount: 1 };
  }

  const queue: Array<[number, number]> = [[row, col]];
  cell.revealed = true;
  let revealedCount = 1;

  for (let head = 0; head < queue.length; head++) {
    const [r, c] = queue[head];
    if (next[r][c].adjacent !== 0) continue;
    for (const [dr, dc] of DIRS) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
      const nb = next[nr][nc];
      if (!nb.revealed && !nb.flagged && !nb.mine) {
        nb.revealed = true;
        revealedCount++;
        if (nb.adjacent === 0) {
          queue.push([nr, nc]);
        }
      }
    }
  }

  if (checkWin(next)) {
    finalizeWin(next);
    return { board: next, status: "won", revealedCount };
  }

  return { board: next, status: "playing", revealedCount };
}

export function chordCell(
  board: CellState[][],
  row: number,
  col: number,
): { board: CellState[][]; status: GameStatus; revealedCount: number } {
  const rows = board.length;
  const cols = board[0]?.length ?? 0;
  const target = board[row]?.[col];
  if (!target || !target.revealed || target.adjacent <= 0) {
    return { board, status: "playing", revealedCount: 0 };
  }

  let flagCount = 0;
  const unrevealedNeighbors: Array<[number, number]> = [];
  for (const [dr, dc] of DIRS) {
    const nr = row + dr;
    const nc = col + dc;
    if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
    const nb = board[nr][nc];
    if (nb.flagged) {
      flagCount++;
    } else if (!nb.revealed) {
      unrevealedNeighbors.push([nr, nc]);
    }
  }

  if (flagCount !== target.adjacent || unrevealedNeighbors.length === 0) {
    return { board, status: "playing", revealedCount: 0 };
  }

  let current = board;
  let totalRevealed = 0;
  let hitMine = false;

  for (const [nr, nc] of unrevealedNeighbors) {
    const res = revealCell(current, nr, nc);
    current = res.board;
    totalRevealed += res.revealedCount;
    if (res.status === "lost") {
      hitMine = true;
      break;
    }
    if (res.status === "won") {
      return { board: current, status: "won", revealedCount: totalRevealed };
    }
  }

  return {
    board: current,
    status: hitMine ? "lost" : "playing",
    revealedCount: totalRevealed,
  };
}

export function toggleFlag(
  board: CellState[][],
  row: number,
  col: number,
): { board: CellState[][]; changed: boolean } {
  const target = board[row]?.[col];
  if (!target || target.revealed) {
    return { board, changed: false };
  }
  const next = cloneBoard(board);
  next[row][col].flagged = !next[row][col].flagged;
  return { board: next, changed: true };
}

class MinesweeperAudio {
  private ctx: AudioContext | null = null;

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
    return this.ctx;
  }

  playReveal(count: number) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const pitchBoost = Math.min(count, 12) * 18;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(520 + pitchBoost, now);
    osc.frequency.exponentialRampToValueAtTime(
      340 + pitchBoost * 0.5,
      now + 0.045,
    );

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  playFlag(placed: boolean) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(placed ? 680 : 480, now);
    osc.frequency.exponentialRampToValueAtTime(placed ? 880 : 340, now + 0.04);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.08, now + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.048);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.052);
  }

  playBoom() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.24);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  playWin() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];

    notes.forEach((freq, idx) => {
      const t = now + idx * 0.075;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t);

      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.1, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }
}

const mineAudio = new MinesweeperAudio();
const DIFFICULTY_STORAGE_KEY = "nextchat-minesweeper-difficulty";

function vibrate(pattern: number | number[]) {
  if (
    typeof navigator !== "undefined" &&
    typeof navigator.vibrate === "function"
  ) {
    navigator.vibrate(pattern);
  }
}

type FaceMood = "idle" | "tense" | "won" | "lost";

function MineIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M8 1.5v2.2M8 12.3v2.2M1.5 8h2.2M12.3 8h2.2M3.4 3.4l1.6 1.6M11 11l1.6 1.6M12.6 3.4L11 5M5 11l-1.6 1.6"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="8" cy="8" r="3.6" fill="currentColor" />
      <circle cx="6.8" cy="6.8" r="1" fill="var(--mine-glint, #fff)" />
    </svg>
  );
}

function FlagIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M4.5 2.5v11"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path d="M5.2 2.8L12.8 5.8L5.2 8.8V2.8Z" fill="var(--flag-color)" />
      <path
        d="M3 13.5h4.2"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function WrongFlagIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M4 4l8 8M12 4l-8 8"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

function ClockIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="8" cy="8.5" r="5.5" stroke="currentColor" strokeWidth="1.4" />
      <path
        d="M8 5.5v3l2 1.2M6.5 1.8h3"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function DigIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <rect
        x="2.5"
        y="2.5"
        width="11"
        height="11"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <circle cx="8" cy="8" r="1.6" fill="currentColor" />
    </svg>
  );
}

function FaceIcon({ mood }: { mood: FaceMood }) {
  return (
    <svg
      className={styles["face-icon"]}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth="1.5" />
      {mood === "won" ? (
        <>
          <rect
            x="5.2"
            y="7"
            width="4"
            height="2.6"
            rx="0.8"
            fill="currentColor"
          />
          <rect
            x="10.8"
            y="7"
            width="4"
            height="2.6"
            rx="0.8"
            fill="currentColor"
          />
          <path
            d="M9.2 7.8h1.6M7 12.6c.8 1.2 1.8 1.7 3 1.7s2.2-.5 3-1.7"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </>
      ) : mood === "lost" ? (
        <>
          <path
            d="M6.4 7.2l2 2M8.4 7.2l-2 2M11.6 7.2l2 2M13.6 7.2l-2 2"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
          />
          <path
            d="M7.2 13.8c.8-1 1.7-1.4 2.8-1.4s2 .4 2.8 1.4"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </>
      ) : mood === "tense" ? (
        <>
          <circle cx="7.4" cy="8.2" r="1" fill="currentColor" />
          <circle cx="12.6" cy="8.2" r="1" fill="currentColor" />
          <circle
            cx="10"
            cy="13"
            r="1.6"
            stroke="currentColor"
            strokeWidth="1.4"
          />
        </>
      ) : (
        <>
          <circle cx="7.4" cy="8.2" r="1" fill="currentColor" />
          <circle cx="12.6" cy="8.2" r="1" fill="currentColor" />
          <path
            d="M7.2 12.4c.8 1 1.7 1.5 2.8 1.5s2-.5 2.8-1.5"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </>
      )}
    </svg>
  );
}

function formatCounter(value: number): string {
  const clamped = Math.max(-99, Math.min(999, value));
  if (clamped < 0) {
    return `-${String(Math.abs(clamped)).padStart(2, "0")}`;
  }
  return String(clamped).padStart(3, "0");
}

export function Minesweeper(props: {
  dark?: boolean;
  muted?: boolean;
  resetSignal?: number;
}) {
  const { dark = false, muted = false, resetSignal = 0 } = props;

  const [difficulty, setDifficulty] = useState<MinesweeperDifficulty>("easy");
  const preset = MINESWEEPER_PRESETS[difficulty];

  const [board, setBoard] = useState<CellState[][]>(() =>
    createEmptyBoard(preset.rows, preset.cols),
  );
  const [status, setStatus] = useState<GameStatus>("ready");
  const [tool, setTool] = useState<"dig" | "flag">("dig");
  const [seconds, setSeconds] = useState(0);
  const [pressedCell, setPressedCell] = useState<{
    row: number;
    col: number;
  } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const activePressRef = useRef<{
    pointerId: number;
    row: number;
    col: number;
    button: number;
    x: number;
    y: number;
  } | null>(null);

  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);

  const clearPress = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    activePressRef.current = null;
    longPressTriggeredRef.current = false;
    setPressedCell(null);
  }, []);

  const resetGame = useCallback(
    (diff: MinesweeperDifficulty) => {
      clearPress();
      const p = MINESWEEPER_PRESETS[diff];
      setBoard(createEmptyBoard(p.rows, p.cols));
      setStatus("ready");
      setSeconds(0);
    },
    [clearPress],
  );

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(DIFFICULTY_STORAGE_KEY);
      if (saved === "easy" || saved === "medium" || saved === "hard") {
        setDifficulty(saved);
        resetGame(saved);
      }
    } catch {
      // Storage can be disabled by browser privacy settings.
    }
  }, [resetGame]);

  useEffect(() => {
    const container = containerRef.current!;
    const panel = panelRef.current!;
    const chrome = Array.from(panel.children).filter(
      (child) => child.getAttribute("role") !== "grid",
    );
    const measure = () => {
      const outer = getComputedStyle(container);
      const inner = getComputedStyle(panel);
      const width =
        container.clientWidth -
        parseFloat(outer.paddingLeft) -
        parseFloat(outer.paddingRight) -
        parseFloat(inner.paddingLeft) -
        parseFloat(inner.paddingRight) -
        parseFloat(inner.borderLeftWidth) -
        parseFloat(inner.borderRightWidth);
      const height =
        container.clientHeight -
        parseFloat(outer.paddingTop) -
        parseFloat(outer.paddingBottom) -
        parseFloat(inner.paddingTop) -
        parseFloat(inner.paddingBottom) -
        parseFloat(inner.borderTopWidth) -
        parseFloat(inner.borderBottomWidth) -
        parseFloat(inner.rowGap) * chrome.length -
        chrome.reduce(
          (sum, child) => sum + child.getBoundingClientRect().height,
          0,
        );
      panel.style.setProperty("--board-width", `${Math.max(0, width)}px`);
      panel.style.setProperty("--board-height", `${Math.max(0, height)}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    chrome.forEach((child) => observer.observe(child));
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (resetSignal > 0) {
      resetGame(difficulty);
    }
  }, [resetSignal, difficulty, resetGame]);

  useEffect(() => {
    if (status !== "playing") return;
    const timer = window.setInterval(() => {
      setSeconds((s) => (s < 999 ? s + 1 : 999));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [status]);

  useEffect(() => {
    window.addEventListener("pointerup", clearPress);
    window.addEventListener("pointercancel", clearPress);
    window.addEventListener("blur", clearPress);
    return () => {
      window.removeEventListener("pointerup", clearPress);
      window.removeEventListener("pointercancel", clearPress);
      window.removeEventListener("blur", clearPress);
      clearPress();
    };
  }, [clearPress]);

  const flaggedCount = useMemo(() => {
    let count = 0;
    for (const row of board) {
      for (const cell of row) {
        if (cell.flagged) count++;
      }
    }
    return count;
  }, [board]);

  const remainingMines = preset.mines - flaggedCount;

  const handleDifficultyChange = (nextDiff: MinesweeperDifficulty) => {
    if (nextDiff === difficulty) return;
    setDifficulty(nextDiff);
    resetGame(nextDiff);
    try {
      window.localStorage.setItem(DIFFICULTY_STORAGE_KEY, nextDiff);
    } catch {
      // The game remains usable when storage is unavailable.
    }
  };

  const applyFlag = useCallback(
    (r: number, c: number) => {
      if (status === "won" || status === "lost") return;
      const res = toggleFlag(board, r, c);
      if (!res.changed) return;
      setBoard(res.board);
      if (!muted) mineAudio.playFlag(res.board[r][c].flagged);
      vibrate(12);
    },
    [board, muted, status],
  );

  const applyReveal = useCallback(
    (r: number, c: number) => {
      if (status === "won" || status === "lost") return;

      let workingBoard = board;
      if (status === "ready") {
        if (board[r][c].flagged) return;
        workingBoard = placeMines(board, preset.mines, r, c);
      }

      const cell = workingBoard[r][c];
      const res = cell.revealed
        ? chordCell(workingBoard, r, c)
        : revealCell(workingBoard, r, c);

      if (res.revealedCount === 0 && status !== "ready") return;

      setBoard(res.board);
      setStatus(res.status);

      if (res.status === "lost") {
        if (!muted) mineAudio.playBoom();
        vibrate([35, 30, 50]);
      } else if (res.status === "won") {
        if (!muted) mineAudio.playWin();
        vibrate([15, 40, 20]);
      } else {
        if (!muted) mineAudio.playReveal(res.revealedCount);
        vibrate(8);
      }
    },
    [board, muted, preset.mines, status],
  );

  const handleCellPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    r: number,
    c: number,
  ) => {
    if (status === "won" || status === "lost") return;
    if (e.button !== 0 && e.button !== 1) return;
    if (activePressRef.current) return;
    const cell = board[r][c];
    if (e.button === 1 && (!cell.revealed || cell.adjacent === 0)) return;
    if (e.button === 1) e.preventDefault();

    clearPress();
    activePressRef.current = {
      pointerId: e.pointerId,
      row: r,
      col: c,
      button: e.button,
      x: e.clientX,
      y: e.clientY,
    };
    if (!cell.revealed || cell.adjacent > 0) {
      setPressedCell({ row: r, col: c });
    }
    if (e.pointerType === "mouse" || cell.revealed) return;

    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      longPressTimerRef.current = null;
      setPressedCell(null);
      applyFlag(r, c);
    }, 320);
  };

  const handleCellPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const press = activePressRef.current;
    if (!press || press.pointerId !== e.pointerId || e.pointerType === "mouse")
      return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (
      Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10 ||
      e.clientX < rect.left ||
      e.clientX >= rect.right ||
      e.clientY < rect.top ||
      e.clientY >= rect.bottom
    ) {
      clearPress();
    }
  };

  const handleCellClick = (r: number, c: number) => {
    if (tool === "flag" && !board[r][c].revealed) {
      applyFlag(r, c);
    } else {
      applyReveal(r, c);
    }
  };

  const handleCellPointerUp = (
    e: React.PointerEvent<HTMLDivElement>,
    r: number,
    c: number,
  ) => {
    const press = activePressRef.current;
    if (!press || press.pointerId !== e.pointerId || press.button !== e.button)
      return;
    const shouldOpen =
      press.row === r && press.col === c && !longPressTriggeredRef.current;
    clearPress();
    if (shouldOpen) {
      if (press.button === 1) applyReveal(r, c);
      else handleCellClick(r, c);
    }
  };

  const handleCellContextMenu = (
    e: React.MouseEvent<HTMLDivElement>,
    r: number,
    c: number,
  ) => {
    e.preventDefault();
    // Touch long-press is handled by the timer, including browsers that emit contextmenu.
    if (
      activePressRef.current ||
      ("pointerType" in e.nativeEvent && e.nativeEvent.pointerType === "touch")
    )
      return;
    applyFlag(r, c);
  };

  const faceMood: FaceMood =
    status === "won"
      ? "won"
      : status === "lost"
      ? "lost"
      : pressedCell
      ? "tense"
      : "idle";

  const bannerText =
    status === "won"
      ? Locale.Settings.Minesweeper.Won
      : status === "lost"
      ? Locale.Settings.Minesweeper.Lost
      : Locale.Settings.Minesweeper.Hint;

  return (
    <div
      ref={containerRef}
      className={clsx(styles.container, { [styles.dark]: dark })}
    >
      <div
        ref={panelRef}
        className={styles.panel}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div className={styles.topbar}>
          <div
            className={styles.stat}
            aria-label={Locale.Settings.Minesweeper.Mines}
          >
            <MineIcon className={styles["stat-icon"]} />
            <span className={styles["stat-value"]}>
              {formatCounter(remainingMines)}
            </span>
          </div>

          <button
            type="button"
            className={clsx(styles["face-btn"], {
              [styles["face-won"]]: faceMood === "won",
              [styles["face-lost"]]: faceMood === "lost",
            })}
            data-mood={faceMood}
            onClick={() => resetGame(difficulty)}
            title={Locale.Settings.Minesweeper.Restart}
            aria-label={Locale.Settings.Minesweeper.Restart}
          >
            <FaceIcon mood={faceMood} />
          </button>

          <div
            className={styles.stat}
            aria-label={Locale.Settings.Minesweeper.Time}
          >
            <ClockIcon className={styles["stat-icon"]} />
            <span className={styles["stat-value"]}>
              {formatCounter(seconds)}
            </span>
          </div>
        </div>

        <div className={styles.controls}>
          <div className={styles.segmented} role="group">
            {(["easy", "medium", "hard"] as MinesweeperDifficulty[]).map(
              (diff) => (
                <button
                  key={diff}
                  type="button"
                  className={clsx(styles["seg-btn"], {
                    [styles.active]: difficulty === diff,
                  })}
                  onClick={() => handleDifficultyChange(diff)}
                >
                  {diff === "easy"
                    ? "9×9"
                    : diff === "medium"
                    ? "12×12"
                    : "16×16"}
                </button>
              ),
            )}
          </div>

          <div className={styles.segmented} role="group">
            <button
              type="button"
              className={clsx(styles["seg-btn"], {
                [styles.active]: tool === "dig",
              })}
              onClick={() => setTool("dig")}
            >
              <DigIcon className={styles["seg-icon"]} />
              <span>{Locale.Settings.Minesweeper.Dig}</span>
            </button>
            <button
              type="button"
              className={clsx(styles["seg-btn"], {
                [styles.active]: tool === "flag",
              })}
              onClick={() => setTool("flag")}
            >
              <FlagIcon className={styles["seg-icon"]} />
              <span>{Locale.Settings.Minesweeper.Flag}</span>
            </button>
          </div>
        </div>

        <div
          className={styles.board}
          role="grid"
          aria-label={Locale.Settings.Interaction.Type.Minesweeper}
          style={
            {
              "--rows": preset.rows,
              "--cols": preset.cols,
            } as React.CSSProperties
          }
        >
          {board.map((row, r) =>
            row.map((cell, c) => {
              const isWrongFlag =
                status === "lost" && cell.flagged && !cell.mine;
              const isPressed =
                pressedCell &&
                !cell.revealed &&
                !cell.flagged &&
                ((pressedCell.row === r && pressedCell.col === c) ||
                  (board[pressedCell.row][pressedCell.col].revealed &&
                    Math.abs(pressedCell.row - r) <= 1 &&
                    Math.abs(pressedCell.col - c) <= 1));
              const numClass =
                cell.revealed && !cell.mine && cell.adjacent > 0
                  ? styles[`n${cell.adjacent}`]
                  : undefined;

              let content: React.ReactNode = null;
              let cellLabel: string | undefined;
              if (isWrongFlag) {
                content = <WrongFlagIcon className={styles["cell-icon"]} />;
                cellLabel = `${Locale.Settings.Minesweeper.Flag} ✕`;
              } else if (cell.flagged) {
                content = <FlagIcon className={styles["cell-icon"]} />;
                cellLabel = Locale.Settings.Minesweeper.Flag;
              } else if (cell.revealed && cell.mine) {
                content = <MineIcon className={styles["cell-icon"]} />;
                cellLabel = Locale.Settings.Minesweeper.Mines;
              } else if (cell.revealed && cell.adjacent > 0) {
                content = cell.adjacent;
              }

              return (
                <div
                  key={`${r}-${c}`}
                  role="gridcell"
                  aria-label={cellLabel}
                  data-flagged={cell.flagged ? "true" : undefined}
                  className={clsx(
                    styles.cell,
                    cell.revealed ? styles.revealed : styles.covered,
                    {
                      [styles.chordable]: cell.revealed && cell.adjacent > 0,
                      [styles.exploded]: Boolean(cell.exploded),
                      [styles["wrong-flag"]]: isWrongFlag,
                      [styles.pressed]: Boolean(isPressed),
                    },
                    numClass,
                  )}
                  onPointerDown={(e) => handleCellPointerDown(e, r, c)}
                  onPointerMove={handleCellPointerMove}
                  onPointerUp={(e) => handleCellPointerUp(e, r, c)}
                  onPointerLeave={clearPress}
                  onPointerCancel={clearPress}
                  onClick={(e) => {
                    if (e.detail === 0) handleCellClick(r, c);
                  }}
                  onAuxClick={(e) => {
                    if (e.button === 1) e.preventDefault();
                  }}
                  onContextMenu={(e) => handleCellContextMenu(e, r, c)}
                >
                  {content}
                </div>
              );
            }),
          )}
        </div>

        <div
          className={clsx(styles.banner, {
            [styles.won]: status === "won",
            [styles.lost]: status === "lost",
          })}
        >
          {bannerText}
        </div>
      </div>
    </div>
  );
}
