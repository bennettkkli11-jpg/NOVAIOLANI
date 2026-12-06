import React, { useRef, useState, useEffect } from 'react';
import { Palette, Download, Trash2, Undo, Eraser, Pen, Circle, Square } from 'lucide-react';
import { sound } from '../../services/sound';

export const PaintApp: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [color, setColor] = useState('#38bdf8');
  const [size, setSize] = useState(4);
  const [isDrawing, setIsDrawing] = useState(false);
  const [tool, setTool] = useState<'brush' | 'eraser'>('brush');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }, []);

  const startDraw = (e: React.MouseEvent<HTMLCanvasElement>) => {
    setIsDrawing(true);
    draw(e);
  };

  const stopDraw = () => {
    setIsDrawing(false);
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.beginPath();
    }
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    ctx.lineWidth = size;
    ctx.lineCap = 'round';
    ctx.strokeStyle = tool === 'eraser' ? '#0f172a' : color;

    ctx.lineTo(x, y);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const clearCanvas = () => {
    sound.playClick();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  };

  const downloadDrawing = () => {
    sound.playNotification();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `drawing_${Date.now()}.png`;
    a.click();
  };

  const colors = ['#ffffff', '#ef4444', '#f97316', '#eab308', '#22c55e', '#06b6d4', '#38bdf8', '#8b5cf6', '#ec4899'];

  return (
    <div className="flex flex-col h-full w-full bg-slate-950 text-slate-100 overflow-hidden select-none">
      {/* Ribbon toolbar */}
      <div className="flex items-center justify-between px-3 py-2 bg-slate-900 border-b border-slate-800 text-xs">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setTool('brush')}
            className={`p-1.5 rounded transition-colors ${tool === 'brush' ? 'bg-blue-600 text-white' : 'hover:bg-slate-800 text-slate-400'}`}
            title="Brush"
          >
            <Pen className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setTool('eraser')}
            className={`p-1.5 rounded transition-colors ${tool === 'eraser' ? 'bg-blue-600 text-white' : 'hover:bg-slate-800 text-slate-400'}`}
            title="Eraser"
          >
            <Eraser className="w-3.5 h-3.5" />
          </button>

          <div className="h-4 w-[1px] bg-slate-800 mx-1" />

          {/* Color palette */}
          <div className="flex items-center gap-1">
            {colors.map((c) => (
              <button
                key={c}
                onClick={() => {
                  setColor(c);
                  setTool('brush');
                }}
                style={{ backgroundColor: c }}
                className={`w-4 h-4 rounded-full border transition-transform ${color === c && tool === 'brush' ? 'scale-125 border-white' : 'border-transparent'}`}
              />
            ))}
            <input
              type="color"
              value={color}
              onChange={(e) => {
                setColor(e.target.value);
                setTool('brush');
              }}
              className="w-5 h-5 bg-transparent border-none cursor-pointer ml-1"
            />
          </div>

          <div className="h-4 w-[1px] bg-slate-800 mx-1" />

          {/* Size */}
          <div className="flex items-center gap-1.5">
            <span className="text-slate-500 text-[10px]">Size:</span>
            {[2, 4, 8, 16].map((s) => (
              <button
                key={s}
                onClick={() => setSize(s)}
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${size === s ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-white'}`}
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={clearCanvas}
            className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-red-400"
            title="Clear Canvas"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={downloadDrawing}
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white font-medium text-xs transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export PNG</span>
          </button>
        </div>
      </div>

      {/* Canvas workspace */}
      <div className="flex-1 overflow-auto bg-slate-950 p-4 flex items-center justify-center">
        <canvas
          ref={canvasRef}
          width={640}
          height={420}
          onMouseDown={startDraw}
          onMouseUp={stopDraw}
          onMouseMove={draw}
          onMouseLeave={stopDraw}
          className="border border-slate-800 rounded-lg shadow-2xl cursor-crosshair bg-slate-900"
        />
      </div>
    </div>
  );
};
