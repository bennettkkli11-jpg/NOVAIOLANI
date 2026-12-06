import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Play, RotateCcw, Pause, Trophy, ArrowDown, ArrowLeft, ArrowRight, RotateCw, Volume2 } from 'lucide-react';
import { sound } from '../../services/sound';

const BOARD_WIDTH = 10;
const BOARD_HEIGHT = 20;

type TetrominoType = 'I' | 'J' | 'L' | 'O' | 'S' | 'T' | 'Z';

const TETROMINOES: Record<TetrominoType, { shape: number[][]; color: string; border: string }> = {
  I: { shape: [[0, 0, 0, 0], [1, 1, 1, 1], [0, 0, 0, 0], [0, 0, 0, 0]], color: 'bg-cyan-500', border: 'border-cyan-400' },
  J: { shape: [[1, 0, 0], [1, 1, 1], [0, 0, 0]], color: 'bg-blue-600', border: 'border-blue-400' },
  L: { shape: [[0, 0, 1], [1, 1, 1], [0, 0, 0]], color: 'bg-amber-500', border: 'border-amber-400' },
  O: { shape: [[1, 1], [1, 1]], color: 'bg-yellow-400', border: 'border-yellow-300' },
  S: { shape: [[0, 1, 1], [1, 1, 0], [0, 0, 0]], color: 'bg-emerald-500', border: 'border-emerald-400' },
  T: { shape: [[0, 1, 0], [1, 1, 1], [0, 0, 0]], color: 'bg-purple-600', border: 'border-purple-400' },
  Z: { shape: [[1, 1, 0], [0, 1, 1], [0, 0, 0]], color: 'bg-red-500', border: 'border-red-400' },
};

const PIECES: TetrominoType[] = ['I', 'J', 'L', 'O', 'S', 'T', 'Z'];

interface Piece {
  type: TetrominoType;
  shape: number[][];
  x: number;
  y: number;
}

export const TetrisApp: React.FC = () => {
  const [board, setBoard] = useState<(string | null)[][]>(() =>
    Array.from({ length: BOARD_HEIGHT }, () => Array(BOARD_WIDTH).fill(null))
  );
  const [currentPiece, setCurrentPiece] = useState<Piece | null>(null);
  const [nextPieceType, setNextPieceType] = useState<TetrominoType>('T');
  const [holdPieceType, setHoldPieceType] = useState<TetrominoType | null>(null);
  const [canHold, setCanHold] = useState(true);
  const [score, setScore] = useState(0);
  const [lines, setLines] = useState(0);
  const [level, setLevel] = useState(1);
  const [gameOver, setGameOver] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [highScore, setHighScore] = useState(() => {
    return parseInt(localStorage.getItem('novaos_tetris_highscore') || '0', 10);
  });

  const requestRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);
  const dropInterval = Math.max(120, 800 - (level - 1) * 70);

  const getRandomPiece = (): TetrominoType => {
    return PIECES[Math.floor(Math.random() * PIECES.length)];
  };

  const spawnPiece = useCallback((typeToSpawn?: TetrominoType) => {
    const type = typeToSpawn || nextPieceType;
    const shape = TETROMINOES[type].shape;
    const x = Math.floor((BOARD_WIDTH - shape[0].length) / 2);
    const y = 0;

    // Check game over
    for (let r = 0; r < shape.length; r++) {
      for (let c = 0; c < shape[r].length; c++) {
        if (shape[r][c] && board[y + r]?.[x + c]) {
          setGameOver(true);
          sound.playNotification();
          return;
        }
      }
    }

    setCurrentPiece({ type, shape, x, y });
    setNextPieceType(getRandomPiece());
    setCanHold(true);
  }, [board, nextPieceType]);

  const checkCollision = (shape: number[][], x: number, y: number, currentBoard: (string | null)[][]) => {
    for (let r = 0; r < shape.length; r++) {
      for (let c = 0; c < shape[r].length; c++) {
        if (shape[r][c]) {
          const newX = x + c;
          const newY = y + r;
          if (newX < 0 || newX >= BOARD_WIDTH || newY >= BOARD_HEIGHT) {
            return true;
          }
          if (newY >= 0 && currentBoard[newY][newX]) {
            return true;
          }
        }
      }
    }
    return false;
  };

  const lockPiece = useCallback(() => {
    if (!currentPiece) return;
    sound.playClick();

    const newBoard = board.map((row) => [...row]);
    const { shape, x, y, type } = currentPiece;

    for (let r = 0; r < shape.length; r++) {
      for (let c = 0; c < shape[r].length; c++) {
        if (shape[r][c] && y + r >= 0) {
          newBoard[y + r][x + c] = type;
        }
      }
    }

    // Clear completed lines
    let clearedLines = 0;
    const filteredBoard = newBoard.filter((row) => {
      const isFull = row.every((cell) => cell !== null);
      if (isFull) clearedLines++;
      return !isFull;
    });

    while (filteredBoard.length < BOARD_HEIGHT) {
      filteredBoard.unshift(Array(BOARD_WIDTH).fill(null));
    }

    if (clearedLines > 0) {
      sound.playNotification();
      const points = [0, 100, 300, 500, 800][clearedLines] * level;
      const newScore = score + points;
      const newLines = lines + clearedLines;
      const newLevel = Math.floor(newLines / 10) + 1;

      setScore(newScore);
      setLines(newLines);
      setLevel(newLevel);
      if (newScore > highScore) {
        setHighScore(newScore);
        localStorage.setItem('novaos_tetris_highscore', String(newScore));
      }
    }

    setBoard(filteredBoard);
    spawnPiece();
  }, [currentPiece, board, score, lines, level, highScore, spawnPiece]);

  const move = useCallback(
    (dir: number) => {
      if (!currentPiece || gameOver || isPaused) return;
      if (!checkCollision(currentPiece.shape, currentPiece.x + dir, currentPiece.y, board)) {
        setCurrentPiece((prev) => (prev ? { ...prev, x: prev.x + dir } : null));
      }
    },
    [currentPiece, gameOver, isPaused, board]
  );

  const rotate = useCallback(() => {
    if (!currentPiece || gameOver || isPaused) return;
    const orig = currentPiece.shape;
    const rotated = orig[0].map((_, idx) => orig.map((row) => row[idx]).reverse());

    if (!checkCollision(rotated, currentPiece.x, currentPiece.y, board)) {
      sound.playClick();
      setCurrentPiece((prev) => (prev ? { ...prev, shape: rotated } : null));
    } else if (!checkCollision(rotated, currentPiece.x - 1, currentPiece.y, board)) {
      sound.playClick();
      setCurrentPiece((prev) => (prev ? { ...prev, shape: rotated, x: prev.x - 1 } : null));
    } else if (!checkCollision(rotated, currentPiece.x + 1, currentPiece.y, board)) {
      sound.playClick();
      setCurrentPiece((prev) => (prev ? { ...prev, shape: rotated, x: prev.x + 1 } : null));
    }
  }, [currentPiece, gameOver, isPaused, board]);

  const drop = useCallback(() => {
    if (!currentPiece || gameOver || isPaused) return;
    if (!checkCollision(currentPiece.shape, currentPiece.x, currentPiece.y + 1, board)) {
      setCurrentPiece((prev) => (prev ? { ...prev, y: prev.y + 1 } : null));
    } else {
      lockPiece();
    }
  }, [currentPiece, gameOver, isPaused, board, lockPiece]);

  const hardDrop = useCallback(() => {
    if (!currentPiece || gameOver || isPaused) return;
    let newY = currentPiece.y;
    while (!checkCollision(currentPiece.shape, currentPiece.x, newY + 1, board)) {
      newY++;
    }
    setCurrentPiece((prev) => (prev ? { ...prev, y: newY } : null));
    setTimeout(lockPiece, 10);
  }, [currentPiece, gameOver, isPaused, board, lockPiece]);

  const handleHold = useCallback(() => {
    if (!currentPiece || !canHold || gameOver || isPaused) return;
    sound.playClick();
    const currentType = currentPiece.type;
    if (holdPieceType) {
      setCurrentPiece({
        type: holdPieceType,
        shape: TETROMINOES[holdPieceType].shape,
        x: Math.floor((BOARD_WIDTH - TETROMINOES[holdPieceType].shape[0].length) / 2),
        y: 0,
      });
      setHoldPieceType(currentType);
    } else {
      setHoldPieceType(currentType);
      spawnPiece();
    }
    setCanHold(false);
  }, [currentPiece, canHold, holdPieceType, gameOver, isPaused, spawnPiece]);

  // Game loop
  useEffect(() => {
    const loop = (time: number) => {
      if (!lastTimeRef.current) lastTimeRef.current = time;
      const delta = time - lastTimeRef.current;

      if (delta > dropInterval && !isPaused && !gameOver && currentPiece) {
        drop();
        lastTimeRef.current = time;
      }

      requestRef.current = requestAnimationFrame(loop);
    };

    requestRef.current = requestAnimationFrame(loop);
    return () => {
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
    };
  }, [drop, dropInterval, isPaused, gameOver, currentPiece]);

  // Keyboard events
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (gameOver) return;
      if (e.key === 'ArrowLeft' || e.key === 'a') {
        e.preventDefault();
        move(-1);
      } else if (e.key === 'ArrowRight' || e.key === 'd') {
        e.preventDefault();
        move(1);
      } else if (e.key === 'ArrowDown' || e.key === 's') {
        e.preventDefault();
        drop();
      } else if (e.key === 'ArrowUp' || e.key === 'w') {
        e.preventDefault();
        rotate();
      } else if (e.key === ' ') {
        e.preventDefault();
        hardDrop();
      } else if (e.key === 'c' || e.key === 'Shift') {
        e.preventDefault();
        handleHold();
      } else if (e.key === 'p') {
        setIsPaused((p) => !p);
      }
    };

    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [move, drop, rotate, hardDrop, handleHold, gameOver]);

  // Start game on mount
  useEffect(() => {
    if (!currentPiece) {
      spawnPiece('T');
    }
  }, []);

  const restartGame = () => {
    sound.playNotification();
    setBoard(Array.from({ length: BOARD_HEIGHT }, () => Array(BOARD_WIDTH).fill(null)));
    setScore(0);
    setLines(0);
    setLevel(1);
    setGameOver(false);
    setIsPaused(false);
    setHoldPieceType(null);
    setCurrentPiece(null);
    setTimeout(() => spawnPiece(getRandomPiece()), 50);
  };

  return (
    <div className="flex h-full w-full bg-slate-950 text-slate-100 p-4 select-none items-center justify-center gap-6 overflow-hidden">
      {/* Left Panel: Hold & Stats */}
      <div className="flex flex-col gap-4 w-32 shrink-0">
        {/* Hold Piece */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 text-center">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">Hold (C)</div>
          <div className="w-16 h-16 mx-auto bg-slate-950 rounded-lg flex items-center justify-center border border-slate-800">
            {holdPieceType && (
              <div className="grid gap-0.5">
                {TETROMINOES[holdPieceType].shape.map((row, r) => (
                  <div key={r} className="flex gap-0.5">
                    {row.map((cell, c) => (
                      <div
                        key={c}
                        className={`w-3 h-3 rounded-sm ${
                          cell ? TETROMINOES[holdPieceType].color : 'invisible'
                        }`}
                      />
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Score & Level */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-3">
          <div>
            <div className="text-[10px] text-slate-500 uppercase font-bold">Score</div>
            <div className="text-xl font-bold font-mono text-emerald-400">{score}</div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500 uppercase font-bold">Lines</div>
            <div className="text-sm font-semibold font-mono text-blue-400">{lines}</div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500 uppercase font-bold">Level</div>
            <div className="text-sm font-semibold font-mono text-purple-400">{level}</div>
          </div>
          <div className="pt-2 border-t border-slate-800">
            <div className="text-[10px] text-slate-500 uppercase font-bold flex items-center gap-1">
              <Trophy className="w-3 h-3 text-amber-400" /> Best
            </div>
            <div className="text-xs font-mono text-amber-300 font-semibold">{highScore}</div>
          </div>
        </div>

        <button
          onClick={() => setIsPaused(!isPaused)}
          className="py-1.5 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-medium text-slate-300 flex items-center justify-center gap-1.5 transition-colors"
        >
          {isPaused ? <Play className="w-3.5 h-3.5 text-emerald-400" /> : <Pause className="w-3.5 h-3.5 text-amber-400" />}
          <span>{isPaused ? 'Resume' : 'Pause'}</span>
        </button>
      </div>

      {/* Main 10x20 Game Board */}
      <div className="relative bg-slate-900 border-2 border-slate-800 rounded-xl p-1.5 shadow-2xl">
        <div className="grid grid-rows-20 gap-0.5 bg-slate-950 p-1 rounded-lg">
          {board.map((row, r) => (
            <div key={r} className="grid grid-cols-10 gap-0.5">
              {row.map((cell, c) => {
                let colorClass = 'bg-slate-900/60 border-slate-900';
                if (cell) {
                  colorClass = `${TETROMINOES[cell as TetrominoType].color} ${TETROMINOES[cell as TetrominoType].border} shadow-sm`;
                }

                // Check active falling piece
                if (currentPiece) {
                  const pr = r - currentPiece.y;
                  const pc = c - currentPiece.x;
                  if (
                    pr >= 0 &&
                    pr < currentPiece.shape.length &&
                    pc >= 0 &&
                    pc < currentPiece.shape[0].length &&
                    currentPiece.shape[pr][pc]
                  ) {
                    colorClass = `${TETROMINOES[currentPiece.type].color} ${TETROMINOES[currentPiece.type].border} shadow-md`;
                  }
                }

                return (
                  <div
                    key={c}
                    className={`w-5 h-5 md:w-6 md:h-6 rounded-sm border ${colorClass} transition-colors`}
                  />
                );
              })}
            </div>
          ))}
        </div>

        {/* Game Over / Pause Overlay */}
        {(gameOver || isPaused) && (
          <div className="absolute inset-0 bg-slate-950/85 backdrop-blur-xs rounded-xl flex flex-col items-center justify-center p-6 text-center">
            {gameOver ? (
              <>
                <h3 className="text-xl font-black text-red-400 mb-1 tracking-wider uppercase">Game Over</h3>
                <p className="text-xs text-slate-400 mb-4 font-mono">Final Score: {score}</p>
                <button
                  onClick={restartGame}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center gap-2 shadow-lg transition-colors"
                >
                  <RotateCcw className="w-4 h-4" /> Play Again
                </button>
              </>
            ) : (
              <>
                <h3 className="text-lg font-bold text-amber-400 mb-4 tracking-wider uppercase">Paused</h3>
                <button
                  onClick={() => setIsPaused(false)}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-2 shadow-lg transition-colors"
                >
                  <Play className="w-4 h-4" /> Continue
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* Right Panel: Next Piece & Controls Guide */}
      <div className="flex flex-col gap-4 w-36 shrink-0">
        {/* Next Piece */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 text-center">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">Next</div>
          <div className="w-16 h-16 mx-auto bg-slate-950 rounded-lg flex items-center justify-center border border-slate-800">
            <div className="grid gap-0.5">
              {TETROMINOES[nextPieceType].shape.map((row, r) => (
                <div key={r} className="flex gap-0.5">
                  {row.map((cell, c) => (
                    <div
                      key={c}
                      className={`w-3 h-3 rounded-sm ${
                        cell ? TETROMINOES[nextPieceType].color : 'invisible'
                      }`}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Controls Guide */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 text-[11px] text-slate-400 space-y-1.5">
          <div className="font-semibold text-slate-300 text-xs mb-1">Controls</div>
          <div className="flex justify-between">
            <span>Move:</span> <kbd className="text-slate-200 font-mono">← / →</kbd>
          </div>
          <div className="flex justify-between">
            <span>Rotate:</span> <kbd className="text-slate-200 font-mono">↑</kbd>
          </div>
          <div className="flex justify-between">
            <span>Soft Drop:</span> <kbd className="text-slate-200 font-mono">↓</kbd>
          </div>
          <div className="flex justify-between">
            <span>Hard Drop:</span> <kbd className="text-slate-200 font-mono">Space</kbd>
          </div>
          <div className="flex justify-between">
            <span>Hold Piece:</span> <kbd className="text-slate-200 font-mono">C</kbd>
          </div>
        </div>

        <button
          onClick={restartGame}
          className="py-1.5 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-300 flex items-center justify-center gap-1.5 transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Restart</span>
        </button>
      </div>
    </div>
  );
};
