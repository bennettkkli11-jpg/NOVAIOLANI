import { Chess, Square } from 'chess.js';

export interface EvaluationResult {
  score: number; // in centipawns
  scoreDisplay: string; // e.g. "+1.42" or "Mate in 3"
  bestMove: string; // e.g. "e2e4"
  bestMoveSan: string; // e.g. "e4"
  pv: string[]; // principal variation SAN array
  depth: number;
  nodes: number;
  winChanceWhite: number; // 0 to 100 percentage
}

const PIECE_VALUES: Record<string, number> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 20000,
};

const PST_PAWN = [
  0,  0,  0,  0,  0,  0,  0,  0,
  50, 50, 50, 50, 50, 50, 50, 50,
  10, 10, 20, 30, 30, 20, 10, 10,
   5,  5, 10, 25, 25, 10,  5,  5,
   0,  0,  0, 20, 20,  0,  0,  0,
   5, -5,-10,  0,  0,-10, -5,  5,
   5, 10, 10,-20,-20, 10, 10,  5,
   0,  0,  0,  0,  0,  0,  0,  0
];

const PST_KNIGHT = [
  -50,-40,-30,-30,-30,-30,-40,-50,
  -40,-20,  0,  0,  0,  0,-20,-40,
  -30,  0, 10, 15, 15, 10,  0,-30,
  -30,  5, 15, 20, 20, 15,  5,-30,
  -30,  0, 15, 20, 20, 15,  0,-30,
  -30,  5, 10, 15, 15, 10,  5,-30,
  -40,-20,  0,  5,  5,  0,-20,-40,
  -50,-40,-30,-30,-30,-30,-40,-50,
];

function evaluateBoard(chess: Chess): number {
  let score = 0;
  const board = chess.board();

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = board[r][c];
      if (!piece) continue;

      const val = PIECE_VALUES[piece.type];
      const sign = piece.color === 'w' ? 1 : -1;

      let positional = 0;
      const idx = piece.color === 'w' ? (7 - r) * 8 + c : r * 8 + c;

      if (piece.type === 'p') {
        positional = sign === 1 ? PST_PAWN[idx] : PST_PAWN[63 - idx];
      } else if (piece.type === 'n') {
        positional = PST_KNIGHT[idx];
      }

      score += sign * (val + positional);
    }
  }

  const savedTurn = chess.turn();
  const moves = chess.moves({ verbose: true });
  score += (savedTurn === 'w' ? 1 : -1) * moves.length * 6;

  return score;
}

let nodeCounter = 0;

function minimax(
  chess: Chess,
  depth: number,
  alpha: number,
  beta: number,
  isMaximizing: boolean,
  maxNodes: number
): { score: number; bestMove?: string } {
  nodeCounter++;
  if (nodeCounter >= maxNodes || depth === 0 || chess.isGameOver()) {
    return { score: evaluateBoard(chess) };
  }

  const moves = chess.moves({ verbose: true });
  if (moves.length === 0) {
    if (chess.isCheck()) {
      return { score: isMaximizing ? -99999 + (10 - depth) : 99999 - (10 - depth) };
    }
    return { score: 0 };
  }

  moves.sort((a, b) => {
    const scoreA = (a.captured ? PIECE_VALUES[a.captured] * 10 : 0) + (a.san.includes('+') ? 50 : 0);
    const scoreB = (b.captured ? PIECE_VALUES[b.captured] * 10 : 0) + (b.san.includes('+') ? 50 : 0);
    return scoreB - scoreA;
  });

  let bestMoveStr: string | undefined = moves[0] ? `${moves[0].from}${moves[0].to}${moves[0].promotion ?? ''}` : undefined;

  if (isMaximizing) {
    let maxEval = -Infinity;
    for (const move of moves) {
      if (nodeCounter >= maxNodes) break;
      chess.move(move);
      const evalRes = minimax(chess, depth - 1, alpha, beta, false, maxNodes);
      chess.undo();
      if (evalRes.score > maxEval) {
        maxEval = evalRes.score;
        bestMoveStr = `${move.from}${move.to}${move.promotion ?? ''}`;
      }
      alpha = Math.max(alpha, evalRes.score);
      if (beta <= alpha) break;
    }
    return { score: maxEval, bestMove: bestMoveStr };
  } else {
    let minEval = Infinity;
    for (const move of moves) {
      if (nodeCounter >= maxNodes) break;
      chess.move(move);
      const evalRes = minimax(chess, depth - 1, alpha, beta, true, maxNodes);
      chess.undo();
      if (evalRes.score < minEval) {
        minEval = evalRes.score;
        bestMoveStr = `${move.from}${move.to}${move.promotion ?? ''}`;
      }
      beta = Math.min(beta, evalRes.score);
      if (beta <= alpha) break;
    }
    return { score: minEval, bestMove: bestMoveStr };
  }
}

export function analyzePosition(fen: string, depth = 4, nodeLimit = 20): EvaluationResult {
  const chess = new Chess(fen);
  const isWhiteTurn = chess.turn() === 'w';

  nodeCounter = 0;
  const searchResult = minimax(chess, depth, -Infinity, Infinity, isWhiteTurn, nodeLimit);
  const cpScore = searchResult.score;

  let scoreDisplay = '';
  if (Math.abs(cpScore) > 90000) {
    const mateIn = Math.ceil((100000 - Math.abs(cpScore)) / 2);
    scoreDisplay = cpScore > 0 ? `Mate in ${mateIn}` : `-Mate in ${mateIn}`;
  } else {
    const pawnVal = (cpScore / 100).toFixed(2);
    scoreDisplay = cpScore >= 0 ? `+${pawnVal}` : `${pawnVal}`;
  }

  const winChanceWhite = Math.max(2, Math.min(98, Math.round(50 + 50 * (2 / (1 + Math.exp(-0.004 * cpScore)) - 1))));

  let bestMove = searchResult.bestMove || 'e2e4';
  let bestMoveSan = bestMove;
  const pv: string[] = [];

  try {
    const from = bestMove.slice(0, 2) as Square;
    const to = bestMove.slice(2, 4) as Square;
    const promotion = bestMove[4];
    const testChess = new Chess(fen);
    const m = testChess.move({ from, to, promotion });
    if (m) {
      bestMoveSan = m.san;
      pv.push(m.san);
      const nextMoves = testChess.moves({ verbose: true });
      if (nextMoves.length > 0) {
        pv.push(nextMoves[0].san);
      }
    }
  } catch {
    bestMoveSan = bestMove;
  }

  return {
    score: cpScore,
    scoreDisplay,
    bestMove,
    bestMoveSan,
    pv,
    depth,
    nodes: nodeCounter,
    winChanceWhite,
  };
}
