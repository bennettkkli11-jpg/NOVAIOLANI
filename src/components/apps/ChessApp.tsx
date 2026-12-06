import React, { useState, useRef, useEffect } from 'react';
import { Crown, RotateCw, ExternalLink, ShieldCheck, Play, Award, Cpu, BookOpen, RefreshCw, Copy, Check } from 'lucide-react';
import { sound } from '../../services/sound';
import { Chess, Square } from 'chess.js';
import { analyzePosition, EvaluationResult } from '../../services/stockfishEngine';

export const CHESS_SITE_URL = 'https://chess-ai.figma.site';

export const ChessApp: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'site' | 'analysis' | 'credits'>('analysis');
  const [reloadKey, setReloadKey] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  // Chess Analysis state
  const [chess] = useState<Chess>(() => new Chess());
  const [fen, setFen] = useState<string>(() => new Chess().fen());
  const [history, setHistory] = useState<string[]>([]);
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [possibleMoves, setPossibleMoves] = useState<Square[]>([]);
  const [evaluation, setEvaluation] = useState<EvaluationResult | null>(null);
  const [engineDepth, setEngineDepth] = useState<number>(4);
  const [nodeLimit, setNodeLimit] = useState<number>(20);
  const [boardFlipped, setBoardFlipped] = useState<boolean>(false);
  const [copiedPgn, setCopiedPgn] = useState<boolean>(false);
  const [draggedSquare, setDraggedSquare] = useState<Square | null>(null);

  // Run engine analysis whenever FEN, depth, or nodeLimit changes
  useEffect(() => {
    if (activeTab === 'analysis') {
      const timer = setTimeout(() => {
        try {
          const res = analyzePosition(fen, engineDepth, nodeLimit);
          setEvaluation(res);
        } catch (err) {
          console.error('Engine analysis error:', err);
        }
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [fen, engineDepth, nodeLimit, activeTab]);

  const handleReload = () => {
    sound.playClick();
    setIsLoading(true);
    setReloadKey((k) => k + 1);
  };

  const makeMove = (from: Square, to: Square) => {
    try {
      const move = chess.move({
        from,
        to,
        promotion: 'q',
      });
      if (move) {
        sound.playClick();
        setFen(chess.fen());
        setHistory(chess.history());
        setSelectedSquare(null);
        setPossibleMoves([]);
        return true;
      }
    } catch {}
    return false;
  };

  const handleSquareClick = (square: Square) => {
    sound.playClick();
    if (selectedSquare === null) {
      const piece = chess.get(square);
      if (piece && piece.color === chess.turn()) {
        setSelectedSquare(square);
        const moves = chess.moves({ square, verbose: true });
        setPossibleMoves(moves.map((m) => m.to));
      }
    } else {
      if (selectedSquare === square) {
        setSelectedSquare(null);
        setPossibleMoves([]);
        return;
      }
      const success = makeMove(selectedSquare, square);
      if (!success) {
        const piece = chess.get(square);
        if (piece && piece.color === chess.turn()) {
          setSelectedSquare(square);
          const moves = chess.moves({ square, verbose: true });
          setPossibleMoves(moves.map((m) => m.to));
          return;
        }
        setSelectedSquare(null);
        setPossibleMoves([]);
      }
    }
  };

  // HTML5 Drag and Drop handlers for seamless piece dragging
  const handleDragStart = (e: React.DragEvent, square: Square) => {
    const piece = chess.get(square);
    if (!piece || piece.color !== chess.turn()) {
      e.preventDefault();
      return;
    }
    setDraggedSquare(square);
    setSelectedSquare(square);
    const moves = chess.moves({ square, verbose: true });
    setPossibleMoves(moves.map((m) => m.to));
    e.dataTransfer.setData('text/plain', square);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleDrop = (e: React.DragEvent, targetSquare: Square) => {
    e.preventDefault();
    const sourceSquare = draggedSquare || (e.dataTransfer.getData('text/plain') as Square);
    if (sourceSquare && sourceSquare !== targetSquare) {
      makeMove(sourceSquare, targetSquare);
    }
    setDraggedSquare(null);
  };

  const handleResetBoard = () => {
    sound.playClick();
    chess.reset();
    setFen(chess.fen());
    setHistory([]);
    setSelectedSquare(null);
    setPossibleMoves([]);
  };

  const handlePlayBestMove = () => {
    if (!evaluation || !evaluation.bestMove) return;
    sound.playClick();
    try {
      const from = evaluation.bestMove.slice(0, 2) as Square;
      const to = evaluation.bestMove.slice(2, 4) as Square;
      const promotion = evaluation.bestMove[4];
      chess.move({ from, to, promotion });
      setFen(chess.fen());
      setHistory(chess.history());
      setSelectedSquare(null);
      setPossibleMoves([]);
    } catch {}
  };

  const handleCopyPgn = () => {
    sound.playClick();
    try {
      navigator.clipboard.writeText(chess.pgn());
      setCopiedPgn(true);
      setTimeout(() => setCopiedPgn(false), 2000);
    } catch {}
  };

  const boardFiles = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const boardRanks = ['8', '7', '6', '5', '4', '3', '2', '1'];
  const currentBoard = chess.board();

  return (
    <div className="flex flex-col h-full w-full bg-slate-950 text-slate-100 overflow-hidden select-none">
      {/* Top Application Bar & Tabs */}
      <div className="flex flex-wrap items-center justify-between px-3 py-2 bg-slate-900 border-b border-slate-800 text-xs gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6 h-6 rounded-md bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
            <Crown className="w-4 h-4" />
          </div>
          <span className="font-bold text-white tracking-tight">Stockfish 18 Chess Studio</span>
          <span className="text-slate-500">·</span>
          <div className="flex items-center bg-slate-950 rounded-lg p-0.5 border border-slate-800">
            <button
              type="button"
              onClick={() => {
                sound.playClick();
                setActiveTab('analysis');
              }}
              className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                activeTab === 'analysis' ? 'bg-amber-500 text-slate-950 shadow-sm' : 'text-slate-400 hover:text-white'
              }`}
            >
              Stockfish Analysis
            </button>
            <button
              type="button"
              onClick={() => {
                sound.playClick();
                setActiveTab('site');
              }}
              className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                activeTab === 'site' ? 'bg-amber-500 text-slate-950 shadow-sm' : 'text-slate-400 hover:text-white'
              }`}
            >
              Chess Site
            </button>
            <button
              type="button"
              onClick={() => {
                sound.playClick();
                setActiveTab('credits');
              }}
              className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                activeTab === 'credits' ? 'bg-amber-500 text-slate-950 shadow-sm' : 'text-slate-400 hover:text-white'
              }`}
            >
              Credits &amp; Authors
            </button>
          </div>
        </div>

        {/* Toolbar Controls */}
        <div className="flex items-center gap-2 shrink-0">
          {activeTab === 'site' && (
            <>
              <button
                type="button"
                onClick={handleReload}
                title="Reload Chess AI"
                className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition-colors"
              >
                <RotateCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-amber-400' : ''}`} />
              </button>
              <a
                href={CHESS_SITE_URL}
                target="_blank"
                rel="noopener noreferrer"
                title="Open in new browser tab"
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors"
              >
                <span>Open Tab</span>
                <ExternalLink className="w-3 h-3 text-blue-400" />
              </a>
            </>
          )}
          <span className="flex items-center gap-1 text-[10px] text-slate-400 bg-slate-950 px-2 py-0.5 rounded-full border border-slate-800">
            <ShieldCheck className="w-3 h-3 text-emerald-400" /> 20-Node Stockfish NNUE Active
          </span>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 relative bg-slate-950 overflow-hidden flex flex-col">
        {activeTab === 'site' && (
          <div className="flex-1 relative bg-slate-950">
            {isLoading && (
              <div className="absolute inset-0 bg-slate-950 flex flex-col items-center justify-center gap-3 z-10 text-slate-400">
                <div className="w-8 h-8 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
                <div className="text-xs font-mono text-slate-300">Loading chess-ai.figma.site...</div>
              </div>
            )}
            <iframe
              key={reloadKey}
              ref={iframeRef}
              src={CHESS_SITE_URL}
              title="Chess AI"
              onLoad={() => setIsLoading(false)}
              className="w-full h-full border-0 bg-white"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"
            />
          </div>
        )}

        {activeTab === 'analysis' && (
          <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 bg-slate-950 overflow-hidden">
            {/* Left: Chess Board & Controls */}
            <div className="lg:col-span-7 flex flex-col items-center justify-center p-4 gap-4 bg-slate-900/60 border-r border-slate-800/80 overflow-y-auto">
              <div className="flex items-center justify-between w-full max-w-[440px] px-1 text-xs">
                <div className="flex items-center gap-2 font-mono text-slate-300">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
                  <span>Turn: {chess.turn() === 'w' ? 'White to move' : 'Black to move'}</span>
                  {chess.isCheck() && <span className="text-rose-400 font-bold px-1.5 py-0.5 rounded bg-rose-500/10">CHECK</span>}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setBoardFlipped((f) => !f)}
                    className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium transition-colors"
                  >
                    Flip Board
                  </button>
                  <button
                    type="button"
                    onClick={handleResetBoard}
                    className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium transition-colors flex items-center gap-1"
                  >
                    <RefreshCw className="w-3 h-3" /> Reset
                  </button>
                </div>
              </div>

              {/* Chessboard Container with Seamless Drag & Drop */}
              <div className="relative w-[360px] h-[360px] sm:w-[420px] sm:h-[420px] bg-slate-900 rounded-xl border-4 border-slate-800 shadow-2xl overflow-hidden grid grid-cols-8 grid-rows-8">
                {(boardFlipped ? [...boardRanks].reverse() : boardRanks).map((r, ri) =>
                  (boardFlipped ? [...boardFiles].reverse() : boardFiles).map((file, fi) => {
                    const square = `${file}${r}` as Square;
                    const rIdx = boardFlipped ? ri : 7 - ri;
                    const cIdx = boardFlipped ? 7 - fi : fi;
                    const piece = currentBoard[rIdx][cIdx];
                    const isDark = (ri + fi) % 2 === 1;
                    const isSelected = selectedSquare === square;
                    const isPossibleMove = possibleMoves.includes(square);

                    const pieceSymbols: Record<string, string> = {
                      pw: '♙', nw: '♘', bw: '♗', rw: '♖', qw: '♕', kw: '♔',
                      pb: '♟', nb: '♞', bb: '♝', rb: '♜', qb: '♛', kb: '♚',
                    };

                    return (
                      <div
                        key={square}
                        onClick={() => handleSquareClick(square)}
                        onDragOver={handleDragOver}
                        onDrop={(e) => handleDrop(e, square)}
                        className={`relative flex items-center justify-center text-4xl sm:text-5xl cursor-pointer select-none transition-colors ${
                          isDark ? 'bg-[#769656]' : 'bg-[#eeeed2]'
                        } ${isSelected ? 'ring-4 ring-amber-400 inset-0 z-10' : ''}`}
                      >
                        {/* Coordinate labels */}
                        {fi === 0 && (
                          <span className={`absolute top-0.5 left-1 text-[10px] font-mono font-bold ${isDark ? 'text-[#eeeed2]' : 'text-[#769656]'}`}>
                            {r}
                          </span>
                        )}
                        {ri === 7 && (
                          <span className={`absolute bottom-0.5 right-1 text-[10px] font-mono font-bold ${isDark ? 'text-[#eeeed2]' : 'text-[#769656]'}`}>
                            {file}
                          </span>
                        )}

                        {/* Possible move indicator */}
                        {isPossibleMove && (
                          <div className="absolute w-4 h-4 rounded-full bg-black/30 z-10 pointer-events-none" />
                        )}

                        {piece && (
                          <span
                            draggable={piece.color === chess.turn()}
                            onDragStart={(e) => handleDragStart(e, square)}
                            className={`transform transition-transform hover:scale-110 drop-shadow-md cursor-grab active:cursor-grabbing ${
                              piece.color === 'w' ? 'text-white drop-shadow-[0_2px_2px_rgba(0,0,0,0.8)]' : 'text-slate-950 drop-shadow-[0_1px_1px_rgba(255,255,255,0.3)]'
                            }`}
                          >
                            {pieceSymbols[`${piece.type}${piece.color}`]}
                          </span>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {/* Quick Play Best Move Bar */}
              <div className="flex items-center justify-between w-full max-w-[440px] px-1">
                <button
                  type="button"
                  onClick={handlePlayBestMove}
                  disabled={!evaluation}
                  className="flex-1 h-10 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 shadow-md transition-colors"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>Play Stockfish Best Move ({evaluation?.bestMoveSan || '...'})</span>
                </button>
              </div>
            </div>

            {/* Right: Stockfish Evaluation & Analysis Panel */}
            <div className="lg:col-span-5 flex flex-col bg-slate-950 p-5 space-y-5 overflow-y-auto">
              {/* Header */}
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <div className="p-2 rounded-lg bg-amber-500/10 text-amber-400">
                    <Cpu className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-white">Stockfish 18 NNUE Engine</h2>
                    <p className="text-[11px] text-slate-400 font-mono">20 Nodes Budget · Depth {engineDepth}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1 bg-slate-900 rounded-lg p-1 border border-slate-800 text-xs font-mono">
                  <span className="px-2 py-0.5 text-slate-400">Nodes:</span>
                  {[10, 20, 50].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setNodeLimit(n)}
                      className={`px-2 py-0.5 rounded ${nodeLimit === n ? 'bg-amber-500 text-slate-950 font-bold' : 'text-slate-300 hover:text-white'}`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              {/* Evaluation Bar & Score */}
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-400 font-medium">Evaluation Score (20 Nodes)</span>
                  <span className="text-lg font-bold font-mono text-amber-400">
                    {evaluation?.scoreDisplay || '0.00'}
                  </span>
                </div>

                {/* Visual Eval Bar */}
                <div className="space-y-1">
                  <div className="h-3 w-full bg-slate-800 rounded-full overflow-hidden flex border border-slate-700">
                    <div
                      className="bg-white transition-all duration-300"
                      style={{ width: `${evaluation?.winChanceWhite ?? 50}%` }}
                    />
                    <div className="flex-1 bg-slate-950" />
                  </div>
                  <div className="flex justify-between text-[10px] text-slate-500 font-mono">
                    <span>White Win Chance ({evaluation?.winChanceWhite ?? 50}%)</span>
                    <span>Black Win Chance ({100 - (evaluation?.winChanceWhite ?? 50)}%)</span>
                  </div>
                </div>
              </div>

              {/* Best Move & PV Variation */}
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-2.5">
                <div className="text-xs text-slate-400 font-medium uppercase tracking-wider">Stockfish Recommendation</div>
                <div className="flex items-center justify-between bg-slate-950 px-3.5 py-2.5 rounded-lg border border-slate-800">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-mono uppercase bg-amber-500/20 text-amber-400 px-2 py-0.5 rounded">Best Move</span>
                    <span className="font-mono font-bold text-white text-sm">{evaluation?.bestMoveSan || '---'}</span>
                  </div>
                  <span className="text-xs text-slate-400 font-mono">({evaluation?.bestMove || '----'})</span>
                </div>

                {evaluation?.pv && evaluation.pv.length > 0 && (
                  <div className="text-[11px] text-slate-400 font-mono bg-slate-950/60 p-2.5 rounded-lg border border-slate-800/80">
                    <span className="text-slate-500">Principal Variation: </span>
                    <span className="text-slate-200">{evaluation.pv.join(' → ')}</span>
                  </div>
                )}
              </div>

              {/* Move History / PGN */}
              <div className="flex-1 flex flex-col p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-2 min-h-[140px]">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-400 font-medium">Move History ({history.length})</span>
                  <button
                    type="button"
                    onClick={handleCopyPgn}
                    className="flex items-center gap-1 text-[11px] text-amber-400 hover:text-amber-300 font-mono transition-colors"
                  >
                    {copiedPgn ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedPgn ? 'Copied PGN' : 'Copy PGN'}</span>
                  </button>
                </div>
                <div className="flex-1 bg-slate-950 p-3 rounded-lg border border-slate-800 font-mono text-xs overflow-y-auto max-h-[160px] text-slate-300 flex flex-wrap gap-x-3 gap-y-1 content-start">
                  {history.length === 0 ? (
                    <span className="text-slate-600 italic">No moves played yet. Drag pieces or click to move.</span>
                  ) : (
                    history.map((m, idx) => (
                      <span key={idx} className={idx % 2 === 0 ? 'text-amber-300' : 'text-slate-300'}>
                        {idx % 2 === 0 && <span className="text-slate-600 mr-1">{Math.floor(idx / 2) + 1}.</span>}
                        {m}
                      </span>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'credits' && (
          <div className="flex-1 bg-slate-950 p-8 overflow-y-auto space-y-6 max-w-4xl mx-auto">
            <div className="space-y-2 border-b border-slate-800 pb-5">
              <div className="flex items-center gap-2 text-amber-400">
                <Award className="w-6 h-6" />
                <h1 className="text-xl font-bold text-white">Stockfish 18 &amp; Fishtest Credits</h1>
              </div>
              <p className="text-sm text-slate-400 leading-relaxed">
                Stockfish is a free and strong UCI chess engine released under the GNU General Public License v3.0 (GPL-3.0). It features advanced tree search, alpha-beta search, and Efficiently Updatable Neural Networks (NNUE).
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Crown className="w-4 h-4 text-amber-400" /> Project Founders &amp; Inventors
                </h3>
                <ul className="text-xs text-slate-300 space-y-1.5 font-mono">
                  <li>• Tord Romstad (romstad)</li>
                  <li>• Marco Costalba (mcostalba)</li>
                  <li>• Joona Kiiski (zamar)</li>
                  <li>• Gary Linscott (glinscott — Fishtest)</li>
                  <li>• Yu Nasu (ynasu87 — NNUE Inventor)</li>
                  <li>• Motohiro Isozaki (yaneurao)</li>
                  <li>• Hisayori Noda (nodchip)</li>
                </ul>
              </div>

              <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-blue-400" /> Top Fishtest CPU Contributors (&gt;10k Hours)
                </h3>
                <div className="text-xs text-slate-300 space-y-1 font-mono max-h-[160px] overflow-y-auto pr-2">
                  <div>• noobpwnftw (44,393,697 hrs)</div>
                  <div>• vdv (40,310,071 hrs)</div>
                  <div>• technologov (26,837,013 hrs)</div>
                  <div>• linrock (12,002,619 hrs)</div>
                  <div>• okrout (3,381,480 hrs)</div>
                  <div>• olafm (3,177,488 hrs)</div>
                  <div>• mlang (3,026,000 hrs)</div>
                  <div>• TueRens (2,412,343 hrs)</div>
                  <div>• pemo (2,344,675 hrs)</div>
                  <div>• sebastronomy (1,807,277 hrs)</div>
                </div>
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-2 text-xs text-slate-400 font-mono">
              <div className="text-white font-bold flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-emerald-400" /> License &amp; Citation
              </div>
              <p>
                Repository: <a href="https://github.com/official-stockfish/Stockfish" target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:underline">github.com/official-stockfish/Stockfish</a>
              </p>
              <p>
                Website: <a href="https://stockfishchess.org/" target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:underline">stockfishchess.org</a>
              </p>
              <p className="text-slate-500 pt-2">
                Licensed under GNU General Public License v3.0 (GPL-3.0). Free software for all chess players and developers.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
