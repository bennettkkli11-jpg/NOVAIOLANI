import React, { useState, useEffect } from 'react';
import { Timer, Play, Pause, RotateCcw, CheckCircle2, Coffee, Flame } from 'lucide-react';
import { sound } from '../../services/sound';

type TimerMode = 'work' | 'shortBreak' | 'longBreak';

const TIMER_DURATIONS: Record<TimerMode, number> = {
  work: 25 * 60,
  shortBreak: 5 * 60,
  longBreak: 15 * 60,
};

export const PomodoroApp: React.FC<{ onNotify?: (msg: string, type?: 'info' | 'success' | 'warning') => void }> = ({ onNotify }) => {
  const [mode, setMode] = useState<TimerMode>('work');
  const [timeLeft, setTimeLeft] = useState<number>(TIMER_DURATIONS.work);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [completedSessions, setCompletedSessions] = useState<number>(0);

  useEffect(() => {
    let interval: any = null;
    if (isRunning && timeLeft > 0) {
      interval = setInterval(() => {
        setTimeLeft((t) => t - 1);
      }, 1000);
    } else if (timeLeft === 0 && isRunning) {
      setIsRunning(false);
      sound.playClick();
      if (mode === 'work') {
        setCompletedSessions((c) => c + 1);
        onNotify?.('Pomodoro session completed! Time for a break.', 'success');
      } else {
        onNotify?.('Break finished! Ready to focus.', 'info');
      }
    }
    return () => clearInterval(interval);
  }, [isRunning, timeLeft, mode, onNotify]);

  const switchMode = (newMode: TimerMode) => {
    sound.playClick();
    setIsRunning(false);
    setMode(newMode);
    setTimeLeft(TIMER_DURATIONS[newMode]);
  };

  const toggleTimer = () => {
    sound.playClick();
    setIsRunning((r) => !r);
  };

  const resetTimer = () => {
    sound.playClick();
    setIsRunning(false);
    setTimeLeft(TIMER_DURATIONS[mode]);
  };

  const minutes = Math.floor(timeLeft / 60);
  const seconds = timeLeft % 60;
  const timeString = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

  const progress = ((TIMER_DURATIONS[mode] - timeLeft) / TIMER_DURATIONS[mode]) * 100;

  return (
    <div className="flex flex-col h-full w-full bg-slate-950 text-slate-100 p-6 items-center justify-center select-none">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-8 shadow-2xl flex flex-col items-center space-y-6">
        {/* Header */}
        <div className="flex items-center gap-2 text-amber-400">
          <Timer className="w-6 h-6" />
          <h1 className="text-lg font-bold text-white tracking-tight">Nova Focus Pomodoro</h1>
        </div>

        {/* Mode Selector Tabs */}
        <div className="flex items-center bg-slate-950 p-1 rounded-full border border-slate-800 w-full text-xs font-semibold">
          <button
            type="button"
            onClick={() => switchMode('work')}
            className={`flex-1 py-2 rounded-full transition-colors ${mode === 'work' ? 'bg-[#5433EB] text-white shadow' : 'text-slate-400 hover:text-white'}`}
          >
            Work (25m)
          </button>
          <button
            type="button"
            onClick={() => switchMode('shortBreak')}
            className={`flex-1 py-2 rounded-full transition-colors ${mode === 'shortBreak' ? 'bg-emerald-600 text-white shadow' : 'text-slate-400 hover:text-white'}`}
          >
            Short Break (5m)
          </button>
          <button
            type="button"
            onClick={() => switchMode('longBreak')}
            className={`flex-1 py-2 rounded-full transition-colors ${mode === 'longBreak' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'}`}
          >
            Long Break (15m)
          </button>
        </div>

        {/* Circular Countdown Display */}
        <div className="relative w-52 h-52 rounded-full bg-slate-950 border-4 border-slate-800 flex flex-col items-center justify-center shadow-inner">
          <div className="absolute inset-2 rounded-full border-2 border-slate-800/50 flex items-center justify-center pointer-events-none">
            <div className="text-5xl font-ext500 font-mono tracking-tighter text-white">
              {timeString}
            </div>
          </div>
          <div className="absolute bottom-6 text-[11px] font-mono uppercase tracking-widest text-slate-400">
            {mode === 'work' ? 'Focus Session' : 'Rest & Recharge'}
          </div>
        </div>

        {/* Controls */}
        <div className="flex items-center gap-4 w-full justify-center">
          <button
            type="button"
            onClick={toggleTimer}
            className={`flex-1 h-12 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 shadow-lg transition-colors ${
              isRunning ? 'bg-amber-600 hover:bg-amber-500 text-white' : 'bg-[#5433EB] hover:bg-[#4323D8] text-white'
            }`}
          >
            {isRunning ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
            <span>{isRunning ? 'Pause Timer' : 'Start Focus'}</span>
          </button>

          <button
            type="button"
            onClick={resetTimer}
            className="w-12 h-12 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition-colors shadow"
            title="Reset Timer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>

        {/* Stats */}
        <div className="flex items-center justify-between w-full pt-2 border-t border-slate-800 text-xs text-slate-400 font-mono">
          <span className="flex items-center gap-1.5">
            <Flame className="w-3.5 h-3.5 text-amber-400" /> Completed: {completedSessions}
          </span>
          <span className="text-emerald-400">Stay Productive</span>
        </div>
      </div>
    </div>
  );
};
