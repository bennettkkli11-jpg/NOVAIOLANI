import React, { useState } from 'react';
import { Delete, History, RotateCcw } from 'lucide-react';
import { sound } from '../../services/sound';

export const CalculatorApp: React.FC = () => {
  const [display, setDisplay] = useState('0');
  const [equation, setEquation] = useState('');
  const [history, setHistory] = useState<string[]>([]);

  const handleDigit = (d: string) => {
    sound.playClick();
    setDisplay((prev) => (prev === '0' || prev === 'Error' ? d : prev + d));
  };

  const handleOp = (op: string) => {
    sound.playClick();
    setEquation(`${display} ${op} `);
    setDisplay('0');
  };

  const handleClear = () => {
    sound.playClick();
    setDisplay('0');
    setEquation('');
  };

  const handleEqual = () => {
    sound.playNotification();
    try {
      const full = `${equation}${display}`;
      const sanitized = full.replace(/×/g, '*').replace(/÷/g, '/');
      // eslint-disable-next-line no-eval
      const res = Function(`'use strict'; return (${sanitized})`)();
      const resStr = String(Math.round(res * 100000) / 100000);
      setHistory((prev) => [`${full} = ${resStr}`, ...prev.slice(0, 10)]);
      setDisplay(resStr);
      setEquation('');
    } catch {
      setDisplay('Error');
    }
  };

  const handleSci = (fn: string) => {
    sound.playClick();
    const num = parseFloat(display);
    if (isNaN(num)) return;
    let res = 0;
    if (fn === 'sqrt') res = Math.sqrt(num);
    if (fn === 'sin') res = Math.sin(num);
    if (fn === 'cos') res = Math.cos(num);
    if (fn === 'square') res = num * num;
    if (fn === 'neg') res = -num;
    setDisplay(String(Math.round(res * 100000) / 100000));
  };

  return (
    <div className="flex flex-col h-full w-full bg-slate-950 text-slate-100 p-4 select-none">
      {/* Screen */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 mb-4 text-right">
        <div className="text-slate-500 font-mono text-xs h-5 truncate">{equation}</div>
        <div className="text-3xl font-mono font-bold text-white tracking-tight truncate mt-1">
          {display}
        </div>
      </div>

      {/* Buttons Keypad */}
      <div className="grid grid-cols-4 gap-2 flex-1">
        <button
          onClick={handleClear}
          className="p-3 rounded-lg bg-red-950/40 hover:bg-red-900/60 text-red-400 font-semibold text-sm transition-colors"
        >
          AC
        </button>
        <button
          onClick={() => handleSci('neg')}
          className="p-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 font-medium text-sm transition-colors"
        >
          ±
        </button>
        <button
          onClick={() => handleSci('sqrt')}
          className="p-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 font-medium text-sm transition-colors"
        >
          √
        </button>
        <button
          onClick={() => handleOp('÷')}
          className="p-3 rounded-lg bg-blue-600/30 hover:bg-blue-600/50 text-blue-400 font-bold text-base transition-colors"
        >
          ÷
        </button>

        {['7', '8', '9'].map((n) => (
          <button
            key={n}
            onClick={() => handleDigit(n)}
            className="p-3 rounded-lg bg-slate-900/90 hover:bg-slate-800 text-white font-mono font-semibold text-base transition-colors shadow-sm"
          >
            {n}
          </button>
        ))}
        <button
          onClick={() => handleOp('×')}
          className="p-3 rounded-lg bg-blue-600/30 hover:bg-blue-600/50 text-blue-400 font-bold text-base transition-colors"
        >
          ×
        </button>

        {['4', '5', '6'].map((n) => (
          <button
            key={n}
            onClick={() => handleDigit(n)}
            className="p-3 rounded-lg bg-slate-900/90 hover:bg-slate-800 text-white font-mono font-semibold text-base transition-colors shadow-sm"
          >
            {n}
          </button>
        ))}
        <button
          onClick={() => handleOp('-')}
          className="p-3 rounded-lg bg-blue-600/30 hover:bg-blue-600/50 text-blue-400 font-bold text-base transition-colors"
        >
          −
        </button>

        {['1', '2', '3'].map((n) => (
          <button
            key={n}
            onClick={() => handleDigit(n)}
            className="p-3 rounded-lg bg-slate-900/90 hover:bg-slate-800 text-white font-mono font-semibold text-base transition-colors shadow-sm"
          >
            {n}
          </button>
        ))}
        <button
          onClick={() => handleOp('+')}
          className="p-3 rounded-lg bg-blue-600/30 hover:bg-blue-600/50 text-blue-400 font-bold text-base transition-colors"
        >
          +
        </button>

        <button
          onClick={() => handleDigit('0')}
          className="col-span-2 p-3 rounded-lg bg-slate-900/90 hover:bg-slate-800 text-white font-mono font-semibold text-base transition-colors shadow-sm"
        >
          0
        </button>
        <button
          onClick={() => handleDigit('.')}
          className="p-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-mono font-semibold text-base transition-colors"
        >
          .
        </button>
        <button
          onClick={handleEqual}
          className="p-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold text-base transition-colors shadow-md"
        >
          =
        </button>
      </div>

      {/* History Log */}
      {history.length > 0 && (
        <div className="mt-3 pt-2 border-t border-slate-900 text-[11px] text-slate-500 font-mono truncate">
          Last: {history[0]}
        </div>
      )}
    </div>
  );
};
