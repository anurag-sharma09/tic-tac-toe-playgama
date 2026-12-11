/**
 * ai.js — Tic-Tac-Toe Board Evaluator & AI Opponent
 * Supports Easy (random), Medium (50% smart blocking/winning, 50% random),
 * and Hard (unbeatable Minimax with alpha-beta pruning).
 */
(function (global) {
  "use strict";

  const WIN_LINES = [
    [0, 1, 2], // Row 1
    [3, 4, 5], // Row 2
    [6, 7, 8], // Row 3
    [0, 3, 6], // Col 1
    [1, 4, 7], // Col 2
    [2, 5, 8], // Col 3
    [0, 4, 8], // Main Diagonal
    [2, 4, 6], // Anti Diagonal
  ];

  /**
   * Checks if either player has achieved 3-in-a-row.
   * @param {Array<string|null>} board
   * @returns {{winner: string, line: number[], lineIndex: number}|null}
   */
  function checkWinner(board) {
    for (let i = 0; i < WIN_LINES.length; i++) {
      const [a, b, c] = WIN_LINES[i];
      if (board[a] && board[a] === board[b] && board[a] === board[c]) {
        return {
          winner: board[a],
          line: [a, b, c],
          lineIndex: i,
        };
      }
    }
    return null;
  }

  /**
   * Returns an array of empty board indices.
   * @param {Array<string|null>} board
   * @returns {number[]}
   */
  function getAvailableMoves(board) {
    const moves = [];
    for (let i = 0; i < board.length; i++) {
      if (!board[i]) {
        moves.push(i);
      }
    }
    return moves;
  }

  function isBoardFull(board) {
    for (let i = 0; i < board.length; i++) {
      if (!board[i]) return false;
    }
    return true;
  }

  function pickRandom(items) {
    return items[Math.floor(Math.random() * items.length)];
  }

  /**
   * Returns a shuffled shallow copy (Fisher-Yates) for natural tie-breaking.
   */
  function shuffled(items) {
    const copy = items.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  /**
   * Finds an immediate 1-move win for `player`, or -1 if none exists.
   */
  function findImmediateWin(board, player) {
    for (let i = 0; i < WIN_LINES.length; i++) {
      const [a, b, c] = WIN_LINES[i];
      const values = [board[a], board[b], board[c]];
      const playerCount = values.filter((v) => v === player).length;
      const emptyCount = values.filter((v) => !v).length;

      if (playerCount === 2 && emptyCount === 1) {
        if (!board[a]) return a;
        if (!board[b]) return b;
        return c;
      }
    }
    return -1;
  }

  /**
   * Easy AI: Picks any valid empty cell at random.
   */
  function getEasyMove(board) {
    const available = getAvailableMoves(board);
    return available.length ? pickRandom(available) : -1;
  }

  /**
   * Medium AI: 50% chance of smart winning/blocking move, 50% random move.
   */
  function getMediumMove(board, aiPlayer, humanPlayer) {
    const available = getAvailableMoves(board);
    if (!available.length) return -1;

    if (Math.random() < 0.5) {
      // 1. Take immediate winning move if available
      const winMove = findImmediateWin(board, aiPlayer);
      if (winMove !== -1) return winMove;

      // 2. Block opponent's immediate winning move if needed
      const blockMove = findImmediateWin(board, humanPlayer);
      if (blockMove !== -1) return blockMove;

      // 3. Otherwise prefer center, then corners, then random
      if (!board[4]) return 4;
      const openCorners = [0, 2, 6, 8].filter((idx) => !board[idx]);
      if (openCorners.length) return pickRandom(openCorners);
    }

    return pickRandom(available);
  }

  /**
   * Minimax with Alpha-Beta Pruning.
   * Depth penalty ensures AI prefers faster wins and delays losses.
   */
  function minimax(board, depth, isMaximizing, alpha, beta, aiPlayer, humanPlayer) {
    const result = checkWinner(board);
    if (result) {
      return result.winner === aiPlayer ? 10 - depth : depth - 10;
    }
    if (isBoardFull(board)) {
      return 0;
    }

    const available = getAvailableMoves(board);

    if (isMaximizing) {
      let best = -Infinity;
      for (let i = 0; i < available.length; i++) {
        const idx = available[i];
        board[idx] = aiPlayer;
        const score = minimax(board, depth + 1, false, alpha, beta, aiPlayer, humanPlayer);
        board[idx] = null;

        if (score > best) best = score;
        if (best > alpha) alpha = best;
        if (beta <= alpha) break;
      }
      return best;
    } else {
      let best = Infinity;
      for (let i = 0; i < available.length; i++) {
        const idx = available[i];
        board[idx] = humanPlayer;
        const score = minimax(board, depth + 1, true, alpha, beta, aiPlayer, humanPlayer);
        board[idx] = null;

        if (score < best) best = score;
        if (best < beta) beta = best;
        if (beta <= alpha) break;
      }
      return best;
    }
  }

  /**
   * Hard AI: Unbeatable Minimax with alpha-beta pruning.
   */
  function getHardMove(board, aiPlayer, humanPlayer) {
    const available = getAvailableMoves(board);
    if (!available.length) return -1;

    // Fast optimal opening on an empty board
    if (available.length === 9) {
      return pickRandom([0, 2, 4, 6, 8]);
    }

    const workBoard = board.slice();
    const candidates = shuffled(available);
    let bestScore = -Infinity;
    let bestMove = candidates[0];

    for (let i = 0; i < candidates.length; i++) {
      const idx = candidates[i];
      workBoard[idx] = aiPlayer;
      const score = minimax(workBoard, 0, false, -Infinity, Infinity, aiPlayer, humanPlayer);
      workBoard[idx] = null;

      if (score > bestScore) {
        bestScore = score;
        bestMove = idx;
      }
    }

    return bestMove;
  }

  /**
   * Computes the AI's next cell index for the requested difficulty.
   * @param {Array<string|null>} board
   * @param {'easy'|'medium'|'hard'} difficulty
   * @param {string} [aiPlayer='O']
   * @returns {number} Cell index 0..8, or -1 if board is full
   */
  function getBestMove(board, difficulty = "hard", aiPlayer = "O") {
    const humanPlayer = aiPlayer === "X" ? "O" : "X";

    switch (difficulty) {
      case "easy":
        return getEasyMove(board);
      case "medium":
        return getMediumMove(board, aiPlayer, humanPlayer);
      case "hard":
      default:
        return getHardMove(board, aiPlayer, humanPlayer);
    }
  }

  const TicTacToeAI = {
    WIN_LINES,
    checkWinner,
    getAvailableMoves,
    isBoardFull,
    getBestMove,
  };

  global.TicTacToeAI = TicTacToeAI;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = TicTacToeAI;
  }
})(typeof window !== "undefined" ? window : globalThis);
