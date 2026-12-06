import React, { useState, useEffect, useCallback } from 'react';
import { Gamepad2, Play, RotateCcw, Trophy, ArrowUp, ArrowDown, ArrowLeft, ArrowRight } from 'lucide-react';
import { sound } from '../../services/sound';

type Point = { x: number; y: number };
const GRID_SIZE = 20;
const INITIAL_SNAKE: Point[] = [
  { x: 10, y: 10 },
  { x: 10, y: 11 },
  { x: 10, y: 12 },
];
const INITIAL_DIRECTION: Point = { x: 0, y: -1 };

export const SnakeApp: React.FC<{ onNotify?: (msg: string, type?: 'info' | 'success' | 'warning') => void }> = () => {
  const [snake, setSnake] = useState<Point[]>(INITIAL_SNAKE);
  const [direction, setDirection] = useState<Point>(INITIAL_DIRECTION);
  const [food, setFood] = useState<Point>({ x: 5, y: 5 });
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isGameOver, setIsGameOver] = useState<boolean>(false);
  const [score, setScore] = useState<number>(0);
  const [highScore, setHighScore] = useState<number>(() => {
    try {
      return Number(localStorage.getItem('novaos_snake_high') || 0);
    } catch {
      return 0;
    }
  });

  const spawnFood = useCallback((currentSnake: Point[]): Point => {
    let newFood: Point;
    while (true) {
      newFood = {
        x: Math.floor(Math.random() * GRID_SIZE),
        y: Math.floor(Math.random() * GRID_SIZE),
      };
      const collision = currentSnake.some((seg) => seg.x === newFood.x && seg.y === newFood.y);
      if (!collision) break;
    }
    return newFood;
  }, []);

  const handleStartGame = () => {
    sound.playClick();
    const freshSnake = INITIAL_SNAKE;
    setSnake(freshSnake);
    setDirection(INITIAL_DIRECTION);
    setFood(spawnFood(freshSnake));
    setScore(0);
    setIsGameOver(false);
    setIsPlaying(true);
  };

  const handleGameOver = useCallback((finalScore: number) => {
    sound.playClick();
    setIsPlaying(false);
    setIsGameOver(true);
    if (finalScore > highScore) {
      setHighScore(finalScore);
      try {
        localStorage.setItem('novaos_snake_high', String(finalScore));
      } catch {}
    }
  }, [highScore]);

  const moveSnake = useCallback(() => {
    if (!isPlaying || isGameOver) return;

    setSnake((prevSnake) => {
      const head = { x: prevSnake[0].x + direction.x, y: prevSnake[0].y + direction.y };

      // Wall collision
      if (head.x < 0 || head.x >= GRID_SIZE || head.y < 0 || head.y >= GRID_SIZE) {
        handleGameOver(score);
        return prevSnake;
      }

      // Self collision
      if (prevSnake.slice(1).some((seg) => seg.x === head.x && seg.y === head.y)) {
        handleGameOver(score);
        return prevSnake;
      }

      const newSnake = [head, ...prevSnake];

      // Eat food
      if (head.x === food.x && head.y === food.y) {
        sound.playClick();
        const newScore = score + 10;
        setScore(newScore);
        setFood(spawnFood(newSnake));
      } else {
        newSnake.pop();
      }

      return newSnake;
    });
  }, [isPlaying, isGameOver, direction, food, score, spawnFood, handleGameOver]);

  useEffect(() => {
    const interval = setInterval(moveSnake, 110);
    return () => clearInterval(interval);
  }, [moveSnake]);

  // Keyboard controls
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isPlaying) return;
      if (['ArrowUp', 'KeyW'].includes(e.code) && direction.y === 0) {
        setDirection({ x: 0, y: -1 });
        e.preventDefault();
      } else if (['ArrowDown', 'KeyS'].includes(e.code) && direction.y === 0) {
        setDirection({ x: 0, y: 1 });
        e.preventDefault();
      } else if (['ArrowLeft', 'KeyA'].includes(e.code) && direction.x === 0) {
        setDirection({ x: -1, y: 0 });
        e.preventDefault();
      } else if (['ArrowRight', 'KeyD'].includes(e.code) && direction.x === 0) {
        setDirection({ x: 1, y: 0 });
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPlaying, direction]);

  return (
    <div className="flex flex-col h-full w-full bg-slate-950 text-slate-100 p-6 items-center justify-center select-none overflow-hidden">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-2xl flex flex-col items-center space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between w-full">
          <div className="flex items-center gap-2 text-emerald-400">
            <Gamepad2 className="w-5 h-5" />
            <h1 className="text-sm font-bold text-white">Retro Snake Arcade</h1>
          </div>
          <div className="flex items-center gap-3 font-mono text-xs">
            <span className="text-slate-400">Score: <strong className="text-white">{score}</strong></span>
            <span className="flex items-center gap-1 text-amber-400"><Trophy className="w-3.5 h-3.5" /> {highScore}</span>
          </div>
        </div>

        {/* Game Canvas Board */}
        <div className="relative w-[340px] h-[340px] sm:w-[380px] sm:h-[380px] bg-slate-950 rounded-2xl border-2 border-slate-800 overflow-hidden grid grid-cols-20 grid-rows-20 shadow-inner">
          {Array.from({ length: GRID_SIZE * GRID_SIZE }).map((_, i) => {
            const x = i % GRID_SIZE;
            const y = Math.floor(i / GRID_SIZE);
            const isSnakeHead = snake[0].x === x && snake[0].y === y;
            const isSnakeBody = !isSnakeHead && snake.some((seg) => seg.x === x && seg.y === y);
            const isFood = food.x === x && food.y === y;

            let cellBg = 'bg-transparent';
            if (isSnakeHead) cellBg = 'bg-emerald-400 rounded-sm shadow-[0_0_8px_rgba(52,211,153,0.8)]';
            else if (isSnakeBody) cellBg = 'bg-emerald-600 rounded-sm';
            else if (isFood) cellBg = 'bg-rose-500 rounded-full shadow-[0_0_8px_rgba(244,63,94,0.9)] animate-pulse';

            return <div key={i} className={`w-full h-full ${cellBg}`} />;
          })}

          {!isPlaying && !isGameOver && (
            <div className="absolute inset-0 bg-black/70 backdrop-blur-sm flex flex-col items-center justify-center gap-3 z-20">
              <div className="text-lg font-bold text-white">Ready to Play?</div>
              <button
                type="button"
                onClick={handleStartGame}
                className="px-6 py-2.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-2 shadow-lg transition-transform hover:scale-105"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Start Game</span>
              </button>
            </div>
          )}

          {isGameOver && (
            <div className="absolute inset-0 bg-black/80 backdrop-blur-sm flex flex-col items-center justify-center gap-3 z-20">
              <div className="text-xl font-ext500 text-rose-500">Game Over!</div>
              <div className="text-xs font-mono text-slate-300">Final Score: {score}</div>
              <button
                type="button"
                onClick={handleStartGame}
                className="px-6 py-2.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-2 shadow-lg transition-transform hover:scale-105"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Play Again</span>
              </button>
            </div>
          )}
        </div>

        {/* On-Screen D-Pad for Mobile/Touch */}
        <div className="grid grid-cols-3 gap-2 w-40">
          <div />
          <button
            type="button"
            onClick={() => { if (direction.y === 0) setDirection({ x: 0, y: -1 }); }}
            className="h-10 bg-slate-800 hover:bg-slate-700 rounded-xl flex items-center justify-center text-white active:bg-slate-600"
          >
            <ArrowUp className="w-4 h-4" />
          </button>
          <div />
          <button
            type="button"
            onClick={() => { if (direction.x === 0) setDirection({ x: -1, y: 0 }); }}
            className="h-10 bg-slate-800 hover:bg-slate-700 rounded-xl flex items-center justify-center text-white active:bg-slate-600"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => { if (direction.y === 0) setDirection({ x: 0, y: 1 }); }}
            className="h-10 bg-slate-800 hover:bg-slate-700 rounded-xl flex items-center justify-center text-white active:bg-slate-600"
          >
            <ArrowDown className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => { if (direction.x === 0) setDirection({ x: 1, y: 0 }); }}
            className="h-10 bg-slate-800 hover:bg-slate-700 rounded-xl flex items-center justify-center text-white active:bg-slate-600"
          >
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
