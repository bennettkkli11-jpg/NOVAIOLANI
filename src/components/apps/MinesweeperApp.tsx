import React, { useState, useEffect } from 'react';
import { Flag, Bomb, RotateCcw, Trophy, Clock } from 'lucide-react';
import { sound } from '../../services/sound';

const ROWS = 9;
const COLS = 9;
const MINES = 10;

interface Cell {
  r: number;
  c: number;
  isMine: boolean;
  isRevealed: boolean;
  isFlagged: boolean;
  neighborMines: number;
}

export const MinesweeperApp: React.FC = () => {
  const [grid, setGrid] = useState<Cell[][]>([]);
  const [gameOver, setGameOver] = useState(false);
  const [gameWon, setGameWon] = useState(false);
  const [timer, setTimer] = useState(0);
  const [started, setStarted] = useState(false);

  const initGame = () => {
    sound.playClick();
    const newGrid: Cell[][] = [];

    // Create empty grid
    for (let r = 0; r < ROWS; r++) {
      const row: Cell[] = [];
      for (let c = 0; c < COLS; c++) {
        row.push({
          r,
          c,
          isMine: false,
          isRevealed: false,
          isFlagged: false,
          neighborMines: 0,
        });
      }
      newGrid.push(row);
    }

    // Place mines
    let placed = 0;
    while (placed < MINES) {
      const randR = Math.floor(Math.random() * ROWS);
      const randC = Math.floor(Math.random() * COLS);
      if (!newGrid[randR][randC].isMine) {
        newGrid[randR][randC].isMine = true;
        placed++;
      }
    }

    // Count neighbor mines
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (!newGrid[r][c].isMine) {
          let count = 0;
          for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
              const nr = r + dr;
              const nc = c + dc;
              if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS && newGrid[nr][nc].isMine) {
                count++;
              }
            }
          }
          newGrid[r][c].neighborMines = count;
        }
      }
    }

    setGrid(newGrid);
    setGameOver(false);
    setGameWon(false);
    setTimer(0);
    setStarted(false);
  };

  useEffect(() => {
    initGame();
  }, []);

  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (started && !gameOver && !gameWon) {
      interval = setInterval(() => setTimer((t) => t + 1), 1000);
    }
    return () => clearInterval(interval);
  }, [started, gameOver, gameWon]);

  const revealCell = (r: number, c: number) => {
    if (gameOver || gameWon || grid[r][c].isFlagged || grid[r][c].isRevealed) return;
    sound.playClick();
    setStarted(true);

    const copy = grid.map((row) => row.map((cell) => ({ ...cell })));

    if (copy[r][c].isMine) {
      // Boom!
      sound.playNotification();
      setGameOver(true);
      // reveal all mines
      copy.forEach((row) =>
        row.forEach((cell) => {
          if (cell.isMine) cell.isRevealed = true;
        })
      );
      setGrid(copy);
      return;
    }

    // Flood fill blank cells
    const flood = (cr: number, cc: number) => {
      if (cr < 0 || cr >= ROWS || cc < 0 || cc >= COLS || copy[cr][cc].isRevealed || copy[cr][cc].isFlagged) {
        return;
      }
      copy[cr][cc].isRevealed = true;
      if (copy[cr][cc].neighborMines === 0) {
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            flood(cr + dr, cc + dc);
          }
        }
      }
    };

    flood(r, c);

    // Check win condition
    let unrevealedSafe = 0;
    copy.forEach((row) =>
      row.forEach((cell) => {
        if (!cell.isMine && !cell.isRevealed) unrevealedSafe++;
      })
    );

    if (unrevealedSafe === 0) {
      sound.playNotification();
      setGameWon(true);
    }

    setGrid(copy);
  };

  const toggleFlag = (e: React.MouseEvent, r: number, c: number) => {
    e.preventDefault();
    if (gameOver || gameWon || grid[r][c].isRevealed) return;
    sound.playClick();
    setStarted(true);

    setGrid((prev) =>
      prev.map((row, ri) =>
        row.map((cell, ci) => (ri === r && ci === c ? { ...cell, isFlagged: !cell.isFlagged } : cell))
      )
    );
  };

  const flaggedCount = grid.flat().filter((c) => c.isFlagged).length;

  return (
    <div className="flex flex-col h-full w-full bg-slate-950 text-slate-100 p-6 select-none items-center justify-center">
      {/* Score Header */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 px-6 mb-4 flex items-center justify-between w-80 shadow-md">
        <div className="flex items-center gap-1.5 font-mono text-red-400 font-bold text-sm">
          <Bomb className="w-4 h-4" />
          <span>{MINES - flaggedCount}</span>
        </div>

        <button
          onClick={initGame}
          className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-lg transition-transform active:scale-95"
        >
          {gameOver ? '😵' : gameWon ? '😎' : '🙂'}
        </button>

        <div className="flex items-center gap-1.5 font-mono text-emerald-400 font-bold text-sm">
          <Clock className="w-4 h-4" />
          <span>{timer.toString().padStart(3, '0')}</span>
        </div>
      </div>

      {/* 9x9 Grid */}
      <div className="bg-slate-900 border-2 border-slate-800 rounded-xl p-2 shadow-2xl">
        <div className="grid grid-cols-9 gap-1">
          {grid.map((row, r) =>
            row.map((cell, c) => {
              return (
                <button
                  key={`${r}-${c}`}
                  onClick={() => revealCell(r, c)}
                  onContextMenu={(e) => toggleFlag(e, r, c)}
                  className={`w-7 h-7 md:w-8 md:h-8 rounded-sm font-mono font-bold text-xs flex items-center justify-center transition-all ${
                    cell.isRevealed
                      ? cell.isMine
                        ? 'bg-red-600 text-white'
                        : 'bg-slate-950/80 text-slate-200 border border-slate-800/60'
                      : 'bg-slate-800 hover:bg-slate-700 border-t border-l border-slate-700 border-b-2 border-r-2 border-slate-900 text-slate-300'
                  }`}
                >
                  {cell.isRevealed ? (
                    cell.isMine ? (
                      <Bomb className="w-4 h-4" />
                    ) : cell.neighborMines > 0 ? (
                      <span
                        className={
                          cell.neighborMines === 1
                            ? 'text-blue-400'
                            : cell.neighborMines === 2
                            ? 'text-emerald-400'
                            : cell.neighborMines === 3
                            ? 'text-red-400'
                            : 'text-purple-400'
                        }
                      >
                        {cell.neighborMines}
                      </span>
                    ) : null
                  ) : cell.isFlagged ? (
                    <Flag className="w-3.5 h-3.5 text-red-500 fill-current" />
                  ) : null}
                </button>
              );
            })
          )}
        </div>
      </div>

      <div className="text-[11px] text-slate-500 mt-4">
        Left-click to reveal · Right-click to flag mine
      </div>
    </div>
  );
};
