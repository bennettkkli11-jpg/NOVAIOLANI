import React, { useState, useEffect } from 'react';
import { Activity, Cpu, HardDrive, Zap, Layers } from 'lucide-react';

export const SystemMonitorApp: React.FC = () => {
  const [cpuHistory, setCpuHistory] = useState<number[]>([18, 22, 19, 28, 35, 24, 20, 26, 31, 29, 25, 22]);
  const [ramUsed, setRamUsed] = useState(2450); // MB
  const [activeThreads, setActiveThreads] = useState(48);

  useEffect(() => {
    const interval = setInterval(() => {
      const nextCpu = Math.floor(Math.random() * 25 + 15);
      setCpuHistory((prev) => [...prev.slice(1), nextCpu]);
      setRamUsed((prev) => Math.min(8192, Math.max(1800, prev + Math.floor((Math.random() - 0.5) * 60))));
      setActiveThreads((prev) => Math.min(80, Math.max(30, prev + Math.floor((Math.random() - 0.5) * 4))));
    }, 1200);
    return () => clearInterval(interval);
  }, []);

  const curCpu = cpuHistory[cpuHistory.length - 1];

  return (
    <div className="flex flex-col h-full w-full bg-slate-950 text-slate-100 p-6 select-none justify-between">
      {/* Top Stat Cards */}
      <div className="grid grid-cols-3 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
            <span className="flex items-center gap-1.5 font-medium">
              <Cpu className="w-4 h-4 text-blue-400" /> Virtual CPU
            </span>
            <span className="font-mono text-emerald-400 font-bold">{curCpu}%</span>
          </div>
          <div className="text-xl font-bold font-mono text-white mb-2">4 Cores @ 3.4 GHz</div>
          <div className="w-full bg-slate-950 rounded-full h-2 overflow-hidden border border-slate-800">
            <div style={{ width: `${curCpu}%` }} className="h-full bg-blue-500 transition-all duration-500" />
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
            <span className="flex items-center gap-1.5 font-medium">
              <Zap className="w-4 h-4 text-purple-400" /> Virtual Memory
            </span>
            <span className="font-mono text-purple-400 font-bold">{Math.round((ramUsed / 8192) * 100)}%</span>
          </div>
          <div className="text-xl font-bold font-mono text-white mb-2">
            {(ramUsed / 1024).toFixed(1)} GB / 8.0 GB
          </div>
          <div className="w-full bg-slate-950 rounded-full h-2 overflow-hidden border border-slate-800">
            <div style={{ width: `${(ramUsed / 8192) * 100}%` }} className="h-full bg-purple-500 transition-all duration-500" />
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
            <span className="flex items-center gap-1.5 font-medium">
              <Layers className="w-4 h-4 text-emerald-400" /> Web Threads
            </span>
            <span className="font-mono text-emerald-400 font-bold">Active</span>
          </div>
          <div className="text-xl font-bold font-mono text-white mb-2">{activeThreads} Threads</div>
          <div className="text-xs text-slate-500">Compositor latency: 4.2ms</div>
        </div>
      </div>

      {/* Real-time CPU Load Visual Graph */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 my-auto">
        <div className="flex items-center justify-between text-xs mb-3">
          <span className="font-semibold text-slate-300">Live CPU Usage Graph</span>
          <span className="text-slate-500 font-mono">1.2s poll interval</span>
        </div>
        <div className="flex items-end gap-2 h-36 pt-4 border-b border-slate-800">
          {cpuHistory.map((val, idx) => (
            <div key={idx} className="flex-1 flex flex-col items-center justify-end h-full">
              <div
                style={{ height: `${val}%` }}
                className="w-full rounded-t bg-gradient-to-t from-blue-600 to-cyan-400 transition-all duration-500"
              />
              <span className="text-[9px] font-mono text-slate-500 mt-1">{val}%</span>
            </div>
          ))}
        </div>
      </div>

      <div className="text-[11px] text-slate-500 text-center">
        NovaOS Hardware Compositor · 60 FPS Smooth VSync
      </div>
    </div>
  );
};
