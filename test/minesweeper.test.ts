import { jest } from "@jest/globals";
import { createElement } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import type { CellState } from "../app/components/minesweeper";

const mockLocale = {
  Settings: {
    Minesweeper: {
      Mines: "Mines",
      Time: "Time",
      Restart: "Restart",
      Dig: "Dig",
      Flag: "Flag",
      Won: "Won",
      Lost: "Lost",
      Hint: "Hint",
    },
    Interaction: { Type: { Minesweeper: "Minesweeper" } },
  },
};

const styleProxy = new Proxy(
  {},
  { get: (_, prop) => (typeof prop === "string" ? prop : undefined) },
);

jest.mock("@/app/locales", () => ({
  __esModule: true,
  default: mockLocale,
}));
jest.unstable_mockModule("@/app/locales", () => ({
  default: mockLocale,
}));
jest.unstable_mockModule("@/app/components/minesweeper.module.scss", () => ({
  default: styleProxy,
}));

let Minesweeper: typeof import("../app/components/minesweeper").Minesweeper;
let MINESWEEPER_PRESETS: typeof import("../app/components/minesweeper").MINESWEEPER_PRESETS;
let createEmptyBoard: typeof import("../app/components/minesweeper").createEmptyBoard;
let placeMines: typeof import("../app/components/minesweeper").placeMines;
let revealCell: typeof import("../app/components/minesweeper").revealCell;
let chordCell: typeof import("../app/components/minesweeper").chordCell;
let toggleFlag: typeof import("../app/components/minesweeper").toggleFlag;
let checkWin: typeof import("../app/components/minesweeper").checkWin;

beforeAll(async () => {
  const mod = await import("../app/components/minesweeper");
  Minesweeper = mod.Minesweeper;
  MINESWEEPER_PRESETS = mod.MINESWEEPER_PRESETS;
  createEmptyBoard = mod.createEmptyBoard;
  placeMines = mod.placeMines;
  revealCell = mod.revealCell;
  chordCell = mod.chordCell;
  toggleFlag = mod.toggleFlag;
  checkWin = mod.checkWin;
});

function makeCustomBoard(
  mineCoords: Array<[number, number]>,
  rows = 4,
  cols = 4,
): CellState[][] {
  const board = createEmptyBoard(rows, cols);
  for (const [r, c] of mineCoords) {
    board[r][c].mine = true;
  }
  const dirs = [
    [-1, -1],
    [-1, 0],
    [-1, 1],
    [0, -1],
    [0, 1],
    [1, -1],
    [1, 0],
    [1, 1],
  ];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (board[r][c].mine) continue;
      let adj = 0;
      for (const [dr, dc] of dirs) {
        const nr = r + dr;
        const nc = c + dc;
        if (
          nr >= 0 &&
          nr < rows &&
          nc >= 0 &&
          nc < cols &&
          board[nr][nc].mine
        ) {
          adj++;
        }
      }
      board[r][c].adjacent = adj;
    }
  }
  return board;
}

describe("minesweeper core logic", () => {
  test("placeMines keeps first click and its 3x3 neighborhood mine-free", () => {
    const empty = createEmptyBoard(9, 9);
    const board = placeMines(empty, 10, 4, 4, () => 0.42);

    let mineCount = 0;
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        if (board[r][c].mine) {
          mineCount++;
          expect(Math.abs(r - 4) <= 1 && Math.abs(c - 4) <= 1).toBe(false);
        }
      }
    }
    expect(mineCount).toBe(10);
    expect(board[4][4].adjacent).toBe(0);
  });

  test("revealCell flood-fills zero cells and detects win", () => {
    // 3x3 board with 1 mine at (2, 2)
    const board = makeCustomBoard([[2, 2]], 3, 3);
    const res = revealCell(board, 0, 0);

    expect(res.status).toBe("won");
    expect(res.revealedCount).toBe(8);
    expect(checkWin(res.board)).toBe(true);
    // Remaining mine is auto-flagged on win
    expect(res.board[2][2].flagged).toBe(true);
  });

  test("revealCell detects mine hit and reveals all unflagged mines", () => {
    const board = makeCustomBoard(
      [
        [0, 0],
        [3, 3],
      ],
      4,
      4,
    );
    const res = revealCell(board, 0, 0);
    expect(res.status).toBe("lost");
    expect(res.board[0][0].exploded).toBe(true);
    expect(res.board[0][0].revealed).toBe(true);
    expect(res.board[3][3].revealed).toBe(true);
  });

  test("toggleFlag toggles unrevealed cells and ignores revealed cells", () => {
    const board = makeCustomBoard([[2, 2]], 3, 3);
    const flagged = toggleFlag(board, 2, 2);
    expect(flagged.changed).toBe(true);
    expect(flagged.board[2][2].flagged).toBe(true);

    const unflagged = toggleFlag(flagged.board, 2, 2);
    expect(unflagged.changed).toBe(true);
    expect(unflagged.board[2][2].flagged).toBe(false);

    const revealed = revealCell(board, 0, 0).board;
    const blocked = toggleFlag(revealed, 0, 0);
    expect(blocked.changed).toBe(false);
  });

  test("chordCell opens remaining safe neighbors when flag count matches", () => {
    // 3x3 with mine at (0, 0); (1, 1) has adjacent = 1
    const board = makeCustomBoard([[0, 0]], 3, 3);
    const step1 = revealCell(board, 1, 1);
    expect(step1.status).toBe("playing");

    const step2 = toggleFlag(step1.board, 0, 0);
    const step3 = chordCell(step2.board, 1, 1);
    expect(step3.status).toBe("won");
    expect(step3.revealedCount).toBe(7);
  });

  test.each(["easy", "medium", "hard"] as const)(
    "%s preserves flags placed before the first reveal and keeps corner clicks safe",
    (difficulty) => {
      const { rows, cols, mines } = MINESWEEPER_PRESETS[difficulty];
      const empty = toggleFlag(createEmptyBoard(rows, cols), 0, 1).board;
      const placed = placeMines(empty, mines, 0, 0, () => 0.42);
      expect(placed.flat().filter((cell) => cell.mine)).toHaveLength(mines);
      expect(placed[0][1].flagged).toBe(true);
      expect(placed[0][0].adjacent).toBe(0);
      const result = revealCell(placed, 0, 0);
      expect(result.status).toBe("playing");
      expect(result.board[0][1].revealed).toBe(false);
      expect(empty.flat().some((cell) => cell.mine || cell.revealed)).toBe(
        false,
      );
    },
  );

  test("dense boards fall back to the safe neighborhood but never mine the first cell", () => {
    const placed = placeMines(createEmptyBoard(2, 2), 10, 0, 0, () => 0.42);
    expect(placed[0][0].mine).toBe(false);
    expect(placed.flat().filter((cell) => cell.mine)).toHaveLength(3);
    expect(revealCell(placed, 0, 0).status).toBe("won");
  });

  test("a flagged safe cell blocks flood-fill and victory until it is unflagged", () => {
    const original = makeCustomBoard([[2, 2]], 3, 3);
    const flagged = toggleFlag(original, 1, 2).board;
    expect(revealCell(flagged, 1, 2)).toEqual({
      board: flagged,
      status: "playing",
      revealedCount: 0,
    });
    const result = revealCell(flagged, 0, 0);
    expect(result.status).toBe("playing");
    expect(result.revealedCount).toBe(7);
    expect(checkWin(result.board)).toBe(false);
    const unflagged = toggleFlag(result.board, 1, 2).board;
    const won = revealCell(unflagged, 1, 2);
    expect(won.status).toBe("won");
    expect(won.revealedCount).toBe(1);
    expect(won.board[2][2].flagged).toBe(true);
    expect(original.flat().some((cell) => cell.flagged || cell.revealed)).toBe(
      false,
    );
  });

  test("repeated reveals and invalid targets leave the board untouched", () => {
    const board = revealCell(makeCustomBoard([[0, 0]]), 1, 1).board;
    for (const [r, c] of [
      [1, 1],
      [-1, 0],
      [4, 4],
    ]) {
      expect(revealCell(board, r, c).board).toBe(board);
      expect(revealCell(board, r, c).revealedCount).toBe(0);
    }
    expect(toggleFlag(board, -1, 0)).toEqual({ board, changed: false });
  });

  test("chording ignores covered cells, zero cells and too few or too many flags", () => {
    let board = makeCustomBoard([[0, 0]], 3, 3);
    expect(chordCell(board, 1, 1).board).toBe(board);
    board = revealCell(board, 1, 1).board;
    expect(chordCell(board, 1, 1).board).toBe(board);
    board = toggleFlag(toggleFlag(board, 0, 0).board, 0, 1).board;
    expect(chordCell(board, 1, 1).board).toBe(board);
    const empty = revealCell(createEmptyBoard(3, 3), 0, 0).board;
    expect(chordCell(empty, 0, 0).revealedCount).toBe(0);
  });

  test("a mistaken chord explodes a mine, exposes other unflagged mines and preserves wrong flags", () => {
    let board = makeCustomBoard([
      [0, 0],
      [0, 3],
      [3, 3],
    ]);
    board = revealCell(board, 1, 1).board;
    board = toggleFlag(board, 0, 1).board;
    board = toggleFlag(board, 3, 3).board;
    const snapshot = JSON.stringify(board);
    const result = chordCell(board, 1, 1);
    expect(result.status).toBe("lost");
    expect(result.board[0][0].exploded).toBe(true);
    expect(result.board[0][3].revealed).toBe(true);
    expect(result.board[3][3]).toMatchObject({
      mine: true,
      flagged: true,
      revealed: false,
    });
    expect(result.board[0][1]).toMatchObject({
      mine: false,
      flagged: true,
      revealed: false,
    });
    expect(checkWin(result.board)).toBe(false);
    expect(JSON.stringify(board)).toBe(snapshot);
  });

  test("corner chords reveal each safe cell once and completed chords are no-ops", () => {
    let board = makeCustomBoard([[0, 1]], 2, 2);
    board = revealCell(board, 0, 0).board;
    board = toggleFlag(board, 0, 1).board;
    const won = chordCell(board, 0, 0);
    expect(won.status).toBe("won");
    expect(won.revealedCount).toBe(2);
    expect(chordCell(won.board, 0, 0).board).toBe(won.board);
  });
});

const storageKey = "nextchat-minesweeper-difficulty";

// jsdom does not provide PointerEvent or ResizeObserver.
class TestPointerEvent extends MouseEvent {
  pointerId: number;
  pointerType: string;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerId = init.pointerId ?? 1;
    this.pointerType = init.pointerType ?? "mouse";
  }
}

describe("minesweeper interaction", () => {
  let resize: () => void;
  beforeAll(() => {
    Object.defineProperty(window, "PointerEvent", {
      configurable: true,
      value: TestPointerEvent,
    });
  });
  beforeEach(() => {
    jest.useFakeTimers();
    window.localStorage.clear();
    jest.spyOn(Math, "random").mockReturnValue(0.42);
    global.ResizeObserver = jest.fn((callback: ResizeObserverCallback) => {
      resize = () => callback([], {} as ResizeObserver);
      return {
        observe: jest.fn(),
        unobserve: jest.fn(),
        disconnect: jest.fn(),
      };
    }) as unknown as typeof ResizeObserver;
  });
  afterEach(() => {
    cleanup();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const cells = () => screen.getAllByRole("gridcell");
  const face = () => screen.getByRole("button", { name: "Restart" });
  const mount = () => render(createElement(Minesweeper, { muted: true }));
  const down = (cell: HTMLElement, pointerType = "mouse", button = 0) =>
    fireEvent.pointerDown(cell, {
      pointerId: 1,
      pointerType,
      button,
      clientX: 5,
      clientY: 5,
    });
  const up = (cell: HTMLElement, pointerType = "mouse", button = 0) =>
    fireEvent.pointerUp(cell, {
      pointerId: 1,
      pointerType,
      button,
      clientX: 5,
      clientY: 5,
    });
  const tap = (cell: HTMLElement, pointerType = "mouse", button = 0) => {
    down(cell, pointerType, button);
    up(cell, pointerType, button);
  };

  test("restores and saves difficulty and resets board dimensions", () => {
    window.localStorage.setItem(storageKey, "hard");
    mount();
    expect(cells()).toHaveLength(256);
    fireEvent.click(screen.getByRole("button", { name: "12×12" }));
    expect(cells()).toHaveLength(144);
    expect(window.localStorage.getItem(storageKey)).toBe("medium");
    fireEvent.click(face());
    expect(cells()).toHaveLength(144);
  });

  test.each(["invalid", "", "null"])(
    "invalid saved difficulty %s falls back to easy",
    (saved) => {
      window.localStorage.setItem(storageKey, saved);
      mount();
      expect(cells()).toHaveLength(81);
    },
  );

  test("unavailable storage allows playing and changing difficulty", () => {
    jest.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    mount();
    expect(cells()).toHaveLength(81);
    fireEvent.click(screen.getByRole("button", { name: "16×16" }));
    expect(cells()).toHaveLength(256);
    tap(cells()[0]);
    expect(cells()[0]).toHaveClass("revealed");
  });

  test("measures container/panel insets and wrapped controls for the available board space", () => {
    const { container } = mount();
    const outer = container.firstElementChild as HTMLElement;
    const panel = outer.firstElementChild as HTMLElement;
    Object.defineProperties(outer, {
      clientWidth: { value: 320 },
      clientHeight: { value: 640 },
    });
    jest.spyOn(window, "getComputedStyle").mockImplementation(
      (element) =>
        ({
          paddingLeft: "16px",
          paddingRight: "16px",
          paddingTop: element === outer ? "20px" : "14px",
          paddingBottom: element === outer ? "84px" : "16px",
          borderLeftWidth: "1px",
          borderRightWidth: "1px",
          borderTopWidth: "1px",
          borderBottomWidth: "1px",
          rowGap: "12px",
        }) as CSSStyleDeclaration,
    );
    [36, 64, 0, 32].forEach((height, index) => {
      jest
        .spyOn(panel.children[index], "getBoundingClientRect")
        .mockReturnValue({ height } as DOMRect);
    });
    act(() => resize());
    expect(panel.style.getPropertyValue("--board-width")).toBe("254px");
    expect(panel.style.getPropertyValue("--board-height")).toBe("336px");
  });

  test.each(["mouse", "touch"])(
    "%s press shows the surprised face and releases exactly once",
    (pointerType) => {
      mount();
      const cell = cells()[0];
      down(cell, pointerType);
      expect(face()).toHaveAttribute("data-mood", "tense");
      expect(cell).toHaveClass("pressed");
      up(cell, pointerType);
      expect(cell).toHaveClass("revealed");
      expect(face()).toHaveAttribute("data-mood", "idle");
      // The compatibility click after pointerup must not turn a reveal into a chord/flag.
      fireEvent.click(cell, { detail: 1 });
      expect(cell).toHaveClass("revealed");
    },
  );

  test.each(["leave", "cancel", "blur", "outside-up", "move"])(
    "%s clears long press and does not consume the next tap",
    (action) => {
      mount();
      const cell = cells()[0];
      down(cell, "touch");
      act(() => jest.advanceTimersByTime(320));
      expect(cell).toHaveAttribute("data-flagged", "true");
      if (action === "leave") fireEvent.pointerLeave(cell);
      if (action === "cancel") fireEvent.pointerCancel(cell);
      if (action === "blur") fireEvent.blur(window);
      if (action === "outside-up") fireEvent.pointerUp(window);
      if (action === "move")
        fireEvent.pointerMove(cell, {
          pointerId: 1,
          pointerType: "touch",
          clientX: 30,
          clientY: 30,
        });
      expect(face()).toHaveAttribute("data-mood", "idle");
      fireEvent.click(cell, { detail: 1 });
      tap(cells()[80], "touch");
      expect(cells()[80]).toHaveClass("revealed");
      expect(cell).toHaveAttribute("data-flagged", "true");
    },
  );

  test.each(["leave", "cancel", "blur", "outside-up", "move"])(
    "%s before the long-press threshold cancels the timer",
    (action) => {
      mount();
      const cell = cells()[0];
      down(cell, "touch");
      if (action === "leave") fireEvent.pointerLeave(cell);
      if (action === "cancel") fireEvent.pointerCancel(cell);
      if (action === "blur") fireEvent.blur(window);
      if (action === "outside-up") fireEvent.pointerUp(window);
      if (action === "move")
        fireEvent.pointerMove(cell, {
          pointerId: 1,
          pointerType: "touch",
          clientX: 30,
          clientY: 30,
        });
      act(() => jest.advanceTimersByTime(500));
      up(cell, "touch");
      expect(cell).not.toHaveAttribute("data-flagged");
      expect(cell).toHaveClass("covered");
      expect(cell).not.toHaveClass("pressed");
      expect(face()).toHaveAttribute("data-mood", "idle");
    },
  );

  test("long press toggles a flag only once and the following tap is independent", () => {
    mount();
    const cell = cells()[0];
    down(cell, "touch");
    act(() => jest.advanceTimersByTime(320));
    fireEvent.contextMenu(cell);
    up(cell, "touch");
    fireEvent.click(cell, { detail: 1 });
    expect(cell).toHaveAttribute("data-flagged", "true");
    down(cell, "touch");
    act(() => jest.advanceTimersByTime(320));
    up(cell, "touch");
    expect(cell).not.toHaveAttribute("data-flagged");
    tap(cell, "touch");
    expect(cell).toHaveClass("revealed");
  });

  test.each([
    ["mouse", 0],
    ["touch", 0],
    ["mouse", 1],
  ] as const)(
    "%s button %s previews only eligible neighbors and chords on release",
    (pointerType, button) => {
      mount();
      tap(cells()[40]);
      const model = revealCell(
        placeMines(createEmptyBoard(9, 9), 10, 4, 4, () => 0.42),
        4,
        4,
      ).board;
      const index = model
        .flat()
        .findIndex(
          (cell, i) =>
            cell.revealed &&
            cell.adjacent > 0 &&
            model.some((row, nr) =>
              row.some(
                (neighbor, nc) =>
                  Math.abs(nr - Math.floor(i / 9)) <= 1 &&
                  Math.abs(nc - (i % 9)) <= 1 &&
                  !neighbor.revealed &&
                  !neighbor.mine,
              ),
            ),
        );
      const r = Math.floor(index / 9);
      const c = index % 9;
      const neighbors: number[] = [];
      model.forEach((row, nr) =>
        row.forEach((cell, nc) => {
          if (
            Math.abs(nr - r) <= 1 &&
            Math.abs(nc - c) <= 1 &&
            !cell.revealed
          ) {
            if (cell.mine) fireEvent.contextMenu(cells()[nr * 9 + nc]);
            else neighbors.push(nr * 9 + nc);
          }
        }),
      );
      expect(neighbors.length).toBeGreaterThan(0);
      const number = cells()[index];
      down(number, pointerType, button);
      expect(face()).toHaveAttribute("data-mood", "tense");
      const preview = cells().filter((cell) =>
        cell.classList.contains("pressed"),
      );
      expect(preview).toEqual(neighbors.map((i) => cells()[i]));
      act(() => jest.advanceTimersByTime(500));
      expect(number).not.toHaveAttribute("data-flagged");
      up(number, pointerType, button);
      neighbors.forEach((i) => expect(cells()[i]).toHaveClass("revealed"));
      expect(cells().some((cell) => cell.classList.contains("pressed"))).toBe(
        false,
      );
      expect(face()).not.toHaveAttribute("data-mood", "tense");
    },
  );

  test("losing reveals mines and wrong flags and keeps the terminal face on further presses", () => {
    mount();
    tap(cells()[40]);
    const model = revealCell(
      placeMines(createEmptyBoard(9, 9), 10, 4, 4, () => 0.42),
      4,
      4,
    ).board;
    const wrongFlag = model
      .flat()
      .findIndex((cell) => !cell.mine && !cell.revealed);
    fireEvent.contextMenu(cells()[wrongFlag]);
    const mine = model.flat().findIndex((cell) => cell.mine);
    tap(cells()[mine]);
    expect(face()).toHaveAttribute("data-mood", "lost");
    expect(cells()[wrongFlag]).toHaveClass("wrong-flag");
    model.flat().forEach((cell, index) => {
      if (cell.mine) expect(cells()[index]).toHaveClass("revealed");
    });
    down(cells()[wrongFlag]);
    expect(face()).toHaveAttribute("data-mood", "lost");
  });

  test("a chord preview cancels cleanly and a flag-count mismatch opens nothing", () => {
    mount();
    tap(cells()[40]);
    const number = cells().find((cell) =>
      /^[1-8]$/.test(cell.textContent ?? ""),
    )!;
    const revealedBefore = cells().filter((cell) =>
      cell.classList.contains("revealed"),
    ).length;
    down(number);
    fireEvent.pointerLeave(number);
    expect(face()).toHaveAttribute("data-mood", "idle");
    expect(cells().some((cell) => cell.classList.contains("pressed"))).toBe(
      false,
    );
    up(number);
    tap(number);
    expect(
      cells().filter((cell) => cell.classList.contains("revealed")),
    ).toHaveLength(revealedBefore);
  });

  test("flag mode before the first click preserves flags and victory keeps the happy face", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: /Flag/ }));
    tap(cells()[1]);
    expect(cells()[1]).toHaveAttribute("data-flagged", "true");
    expect(cells()[0]).toHaveClass("covered");
    fireEvent.click(screen.getByRole("button", { name: /Dig/ }));
    down(cells()[1]);
    expect(face()).toHaveAttribute("data-mood", "tense");
    up(cells()[1]);
    expect(cells()[1]).toHaveAttribute("data-flagged", "true");
    tap(cells()[0]);
    expect(cells()[0]).toHaveClass("revealed");
    expect(cells()[1]).toHaveAttribute("data-flagged", "true");
    fireEvent.contextMenu(cells()[1]);
    const model = placeMines(createEmptyBoard(9, 9), 10, 0, 0, () => 0.42);
    const grid = cells();
    model.flat().forEach((cell, index) => {
      if (!cell.mine && grid[index].classList.contains("covered"))
        tap(grid[index]);
    });
    expect(face()).toHaveAttribute("data-mood", "won");
    const mine = cells()[model.flat().findIndex((cell) => cell.mine)];
    expect(mine).toHaveAttribute("data-flagged", "true");
    down(mine);
    expect(face()).toHaveAttribute("data-mood", "won");
    up(mine);
    expect(mine).toHaveAttribute("data-flagged", "true");
  });

  test("unmount clears a pending long-press timer", () => {
    const { unmount } = mount();
    down(cells()[0], "touch");
    expect(jest.getTimerCount()).toBe(1);
    unmount();
    expect(jest.getTimerCount()).toBe(0);
  });

  test("reset and difficulty changes clear active presses and pending timers", () => {
    mount();
    down(cells()[0], "touch");
    fireEvent.click(face());
    expect(face()).toHaveAttribute("data-mood", "idle");
    down(cells()[0], "touch");
    fireEvent.click(screen.getByRole("button", { name: "16×16" }));
    act(() => jest.advanceTimersByTime(500));
    expect(cells()).toHaveLength(256);
    expect(cells().some((cell) => cell.hasAttribute("data-flagged"))).toBe(
      false,
    );
    expect(face()).toHaveAttribute("data-mood", "idle");
  });
});
