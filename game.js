/**
 * game.js — Main Game State, Playgama Bridge SDK Integration & UI Controller
 * Coordinates menu navigation, 1P vs AI (350ms natural delay), 2P Pass & Play,
 * SVG win-line animation, persistent storage, lifecycle events, and ad hooks.
 */
(function () {
  "use strict";

  const AI_DELAY_MS = 350;
  const WIN_MODAL_DELAY_MS = 540;
  const DRAW_MODAL_DELAY_MS = 300;
  const BRIDGE_INIT_TIMEOUT_MS = 4000;
  const INTERSTITIAL_INTERVAL = 3;
  const STAT_KEYS = ["neon_xo_wins_x", "neon_xo_wins_o", "neon_xo_draws"];
  const SVG_NS = "http://www.w3.org/2000/svg";

  // Exact SVG coordinates matching 3x3 CSS Grid with 4% gap inside viewBox="0 0 300 300"
  const WIN_LINE_COORDS = [
    { x1: 26, y1: 46, x2: 274, y2: 46 },   // Row 1 [0,1,2]
    { x1: 26, y1: 150, x2: 274, y2: 150 }, // Row 2 [3,4,5]
    { x1: 26, y1: 254, x2: 274, y2: 254 }, // Row 3 [6,7,8]
    { x1: 46, y1: 26, x2: 46, y2: 274 },   // Col 1 [0,3,6]
    { x1: 150, y1: 26, x2: 150, y2: 274 }, // Col 2 [1,4,7]
    { x1: 254, y1: 26, x2: 254, y2: 274 }, // Col 3 [2,5,8]
    { x1: 28, y1: 28, x2: 272, y2: 272 },   // Diag  [0,4,8]
    { x1: 272, y1: 28, x2: 28, y2: 272 },   // Anti  [2,4,6]
  ];

  // ==================== DOM References ====================
  const dom = {
    menuScreen: document.getElementById("menu-screen"),
    gameScreen: document.getElementById("game-screen"),
    difficultyPills: document.querySelectorAll(".pill[data-difficulty]"),
    btnStart1P: document.getElementById("btn-start-1p"),
    btnStart2P: document.getElementById("btn-start-2p"),
    btnBackMenu: document.getElementById("btn-back-menu"),
    btnMenuMute: document.getElementById("btn-menu-mute"),
    btnGameMute: document.getElementById("btn-game-mute"),
    labelPlayerX: document.getElementById("label-player-x"),
    labelPlayerO: document.getElementById("label-player-o"),
    scoreBoxX: document.getElementById("score-box-x"),
    scoreBoxO: document.getElementById("score-box-o"),
    scoreX: document.getElementById("score-x"),
    scoreDraws: document.getElementById("score-draws"),
    scoreO: document.getElementById("score-o"),
    modeBadge: document.getElementById("mode-badge"),
    turnDot: document.getElementById("turn-dot"),
    turnText: document.getElementById("turn-text"),
    board: document.getElementById("board"),
    cells: Array.from(document.querySelectorAll(".cell")),
    winLine: document.getElementById("win-line"),
    btnUndoIngame: document.getElementById("btn-undo-ingame"),
    btnRestartIngame: document.getElementById("btn-restart-ingame"),
    resultModal: document.getElementById("result-modal"),
    modalBadge: document.getElementById("modal-badge"),
    modalSymbol: document.getElementById("modal-symbol"),
    modalTitle: document.getElementById("modal-title"),
    modalSubtitle: document.getElementById("modal-subtitle"),
    btnPlayAgain: document.getElementById("btn-play-again"),
    btnModalUndo: document.getElementById("btn-modal-undo"),
  };

  // ==================== Game State ====================
  const state = {
    mode: "1p", // '1p' | '2p'
    difficulty: "medium", // 'easy' | 'medium' | 'hard'
    board: Array(9).fill(null),
    currentPlayer: "X",
    history: [],
    scores: { X: 0, O: 0, draws: 0 },
    statsDirty: false,
    roundEnded: false,
    lastOutcome: null,
    isAiThinking: false,
    aiTimerId: null,
    modalTimerId: null,
  };

  // ==================== Playgama Bridge State ====================
  const bridgeState = {
    initialized: false,
    gameReadySent: false,
    gameplayActive: false,
    playAgainCount: 0,
    pendingRewardUndo: false,
    pendingInterstitialStart: false,
  };

  // ==================== Persistent Storage (Bridge + localStorage Fallback) ====================
  function parseScoreValue(raw) {
    const parsed = parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }

  function loadLocalStats() {
    try {
      if (!window.localStorage) return { X: 0, O: 0, draws: 0 };
      return {
        X: parseScoreValue(window.localStorage.getItem(STAT_KEYS[0])),
        O: parseScoreValue(window.localStorage.getItem(STAT_KEYS[1])),
        draws: parseScoreValue(window.localStorage.getItem(STAT_KEYS[2])),
      };
    } catch (_) {
      return { X: 0, O: 0, draws: 0 };
    }
  }

  function saveLocalStats(scores) {
    try {
      if (!window.localStorage) return;
      window.localStorage.setItem(STAT_KEYS[0], String(scores.X));
      window.localStorage.setItem(STAT_KEYS[1], String(scores.O));
      window.localStorage.setItem(STAT_KEYS[2], String(scores.draws));
    } catch (_) {
      // Ignore storage errors in private/restricted environments
    }
  }

  function loadPersistentStats() {
    const bridge = window.bridge;
    if (bridgeState.initialized && bridge && bridge.storage && typeof bridge.storage.get === "function") {
      try {
        return Promise.resolve(bridge.storage.get(STAT_KEYS))
          .then((data) => {
            if (!Array.isArray(data)) return loadLocalStats();
            return {
              X: parseScoreValue(data[0]),
              O: parseScoreValue(data[1]),
              draws: parseScoreValue(data[2]),
            };
          })
          .catch(() => loadLocalStats());
      } catch (_) {
        return Promise.resolve(loadLocalStats());
      }
    }
    return Promise.resolve(loadLocalStats());
  }

  function savePersistentStats() {
    const bridge = window.bridge;
    const values = [state.scores.X, state.scores.O, state.scores.draws];

    if (bridgeState.initialized && bridge && bridge.storage && typeof bridge.storage.set === "function") {
      try {
        Promise.resolve(bridge.storage.set(STAT_KEYS, values)).catch(() => saveLocalStats(state.scores));
      } catch (_) {
        saveLocalStats(state.scores);
      }
      return;
    }

    saveLocalStats(state.scores);
  }

  function applyLoadedStats(loaded) {
    if (!loaded) return;
    if (state.statsDirty) {
      // Merge in case a match finished before async storage resolved
      state.scores.X += loaded.X;
      state.scores.O += loaded.O;
      state.scores.draws += loaded.draws;
      savePersistentStats();
    } else {
      state.scores = loaded;
    }
    updateScoreboardUI();
  }

  // ==================== Playgama Bridge Lifecycle & Ads ====================
  function sendPlatformMessage(message) {
    const bridge = window.bridge;
    if (
      bridgeState.initialized &&
      bridge &&
      bridge.platform &&
      typeof bridge.platform.sendMessage === "function"
    ) {
      try {
        bridge.platform.sendMessage(message);
      } catch (_) {
        // Ignore platform messaging errors outside portal
      }
    }
  }

  function sendGameReady() {
    if (bridgeState.gameReadySent) return;
    bridgeState.gameReadySent = true;
    sendPlatformMessage("game_ready");
  }

  function notifyGameplayStarted() {
    if (bridgeState.gameplayActive) return;
    bridgeState.gameplayActive = true;
    sendPlatformMessage("gameplay_started");
  }

  function notifyGameplayStopped() {
    if (!bridgeState.gameplayActive) return;
    bridgeState.gameplayActive = false;
    sendPlatformMessage("gameplay_stopped");
  }

  function subscribeBridgeAdEvents() {
    const bridge = window.bridge;
    if (!bridge || !bridge.advertisement || typeof bridge.advertisement.on !== "function") {
      return;
    }

    const eventNames = bridge.EVENT_NAME || {};
    const interstitialEvent = eventNames.INTERSTITIAL_STATE_CHANGED || "interstitial_state_changed";
    const rewardedEvent = eventNames.REWARDED_STATE_CHANGED || "rewarded_state_changed";

    bridge.advertisement.on(interstitialEvent, (adState) => {
      if (adState === "opened") {
        if (window.SoundFX) window.SoundFX.setAdMuted(true);
      } else if (adState === "closed" || adState === "failed") {
        if (window.SoundFX) window.SoundFX.setAdMuted(false);
        if (bridgeState.pendingInterstitialStart) {
          bridgeState.pendingInterstitialStart = false;
          if (!dom.gameScreen.hidden && !state.roundEnded) {
            notifyGameplayStarted();
          }
        }
      }
    });

    bridge.advertisement.on(rewardedEvent, (adState) => {
      if (adState === "opened") {
        if (window.SoundFX) window.SoundFX.setAdMuted(true);
      } else if (adState === "rewarded") {
        if (bridgeState.pendingRewardUndo) {
          bridgeState.pendingRewardUndo = false;
          performUndo();
        }
      } else if (adState === "closed" || adState === "failed") {
        if (window.SoundFX) window.SoundFX.setAdMuted(false);
        bridgeState.pendingRewardUndo = false;
      }
    });
  }

  function initBridge() {
    const bridge = window.bridge;
    if (!bridge || typeof bridge.initialize !== "function") {
      applyLoadedStats(loadLocalStats());
      return;
    }

    let settled = false;
    const timeoutId = setTimeout(() => {
      if (settled) return;
      settled = true;
      applyLoadedStats(loadLocalStats());
    }, BRIDGE_INIT_TIMEOUT_MS);

    Promise.resolve()
      .then(() => bridge.initialize())
      .then(() => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);

        bridgeState.initialized = true;
        subscribeBridgeAdEvents();

        return loadPersistentStats().then((stats) => {
          applyLoadedStats(stats);
          // Ensure first playable frame is painted before sending game_ready
          const signalReady = () => requestAnimationFrame(() => sendGameReady());
          if (document.readyState === "complete") {
            signalReady();
          } else {
            window.addEventListener("load", signalReady, { once: true });
          }
        });
      })
      .catch(() => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        applyLoadedStats(loadLocalStats());
      });
  }

  // ==================== SVG Mark Factory ====================
  function createMarkSvg(player) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 100 100");
    svg.setAttribute("aria-hidden", "true");
    svg.classList.add("mark-svg", player === "X" ? "mark-x" : "mark-o");

    if (player === "X") {
      const line1 = document.createElementNS(SVG_NS, "line");
      line1.setAttribute("x1", "22");
      line1.setAttribute("y1", "22");
      line1.setAttribute("x2", "78");
      line1.setAttribute("y2", "78");
      line1.classList.add("mark-stroke");

      const line2 = document.createElementNS(SVG_NS, "line");
      line2.setAttribute("x1", "78");
      line2.setAttribute("y1", "22");
      line2.setAttribute("x2", "22");
      line2.setAttribute("y2", "78");
      line2.classList.add("mark-stroke", "mark-stroke--second");

      svg.appendChild(line1);
      svg.appendChild(line2);
    } else {
      const circle = document.createElementNS(SVG_NS, "circle");
      circle.setAttribute("cx", "50");
      circle.setAttribute("cy", "50");
      circle.setAttribute("r", "31");
      circle.classList.add("mark-stroke");
      svg.appendChild(circle);
    }

    return svg;
  }

  // ==================== Timers & Cleanup ====================
  function clearPendingTimers() {
    if (state.aiTimerId !== null) {
      clearTimeout(state.aiTimerId);
      state.aiTimerId = null;
    }
    if (state.modalTimerId !== null) {
      clearTimeout(state.modalTimerId);
      state.modalTimerId = null;
    }
    state.isAiThinking = false;
  }

  // ==================== Undo Eligibility ====================
  function canUndo() {
    if (state.isAiThinking || state.history.length === 0) {
      return false;
    }
    if (state.mode === "1p") {
      // Available in 1-Player mode only after at least 1 AI turn
      return state.history.some((move) => move.player === "O");
    }
    return true;
  }

  // ==================== UI Rendering Helpers ====================
  function updateMuteUI() {
    const muted = window.SoundFX ? window.SoundFX.isMuted() : false;
    const icon = muted ? "🔇" : "🔊";
    const label = muted ? "Sound Off" : "Sound On";

    [dom.btnMenuMute, dom.btnGameMute].forEach((btn) => {
      btn.setAttribute("aria-pressed", String(muted));
      const iconEl = btn.querySelector(".sound-icon");
      if (iconEl) iconEl.textContent = icon;
      const textEl = btn.querySelector(".sound-label");
      if (textEl) textEl.textContent = label;
    });
  }

  function updateDifficultyPills(selected) {
    state.difficulty = selected;
    dom.difficultyPills.forEach((pill) => {
      const active = pill.dataset.difficulty === selected;
      pill.classList.toggle("pill--active", active);
      pill.setAttribute("aria-checked", String(active));
    });
  }

  function updateScoreboardUI() {
    dom.scoreX.textContent = String(state.scores.X);
    dom.scoreDraws.textContent = String(state.scores.draws);
    dom.scoreO.textContent = String(state.scores.O);

    dom.scoreBoxX.classList.toggle(
      "score-chip--active",
      !state.roundEnded && state.currentPlayer === "X"
    );
    dom.scoreBoxO.classList.toggle(
      "score-chip--active",
      !state.roundEnded && state.currentPlayer === "O"
    );
  }

  function updateTurnUI() {
    const locked = state.roundEnded || state.isAiThinking;
    dom.board.dataset.locked = String(locked);
    dom.board.dataset.turn = state.currentPlayer;

    dom.turnDot.classList.toggle("turn-dot--x", state.currentPlayer === "X");
    dom.turnDot.classList.toggle("turn-dot--o", state.currentPlayer === "O");

    if (state.roundEnded) {
      if (state.lastOutcome && state.lastOutcome.type === "win") {
        const winName =
          state.mode === "1p" && state.lastOutcome.winner === "O"
            ? "AI Wins!"
            : `Player ${state.lastOutcome.winner} Wins!`;
        dom.turnText.textContent = winName;
      } else {
        dom.turnText.textContent = "Round Draw!";
      }
    } else if (state.isAiThinking) {
      dom.turnText.textContent = "AI is thinking...";
    } else if (state.mode === "1p") {
      dom.turnText.textContent = state.currentPlayer === "X" ? "Your Turn (X)" : "AI Turn (O)";
    } else {
      dom.turnText.textContent = `Player ${state.currentPlayer}'s Turn`;
    }

    const undoAllowed = canUndo();
    dom.btnUndoIngame.disabled = !undoAllowed;
    dom.btnModalUndo.disabled = !undoAllowed;
    updateScoreboardUI();
  }

  function getCellAriaLabel(index, value) {
    const row = Math.floor(index / 3) + 1;
    const col = (index % 3) + 1;
    return `Row ${row}, Column ${col}, ${value ? value : "empty"}`;
  }

  function setCellVisual(index, player) {
    const cell = dom.cells[index];
    cell.innerHTML = "";
    if (player) {
      cell.classList.add("cell--taken");
      cell.appendChild(createMarkSvg(player));
    } else {
      cell.classList.remove("cell--taken", "cell--win-x", "cell--win-o");
    }
    cell.setAttribute("aria-label", getCellAriaLabel(index, player));
  }

  function hideWinLine() {
    dom.winLine.style.transition = "none";
    dom.winLine.classList.remove("win-line--visible", "win-line--x", "win-line--o");
    dom.winLine.setAttribute("stroke-dasharray", "0");
    dom.winLine.setAttribute("stroke-dashoffset", "0");
  }

  function animateWinLine(lineIndex, winner) {
    const coords = WIN_LINE_COORDS[lineIndex];
    if (!coords) return;

    const length = Math.hypot(coords.x2 - coords.x1, coords.y2 - coords.y1);

    dom.winLine.style.transition = "none";
    dom.winLine.setAttribute("x1", String(coords.x1));
    dom.winLine.setAttribute("y1", String(coords.y1));
    dom.winLine.setAttribute("x2", String(coords.x2));
    dom.winLine.setAttribute("y2", String(coords.y2));
    dom.winLine.setAttribute("stroke-dasharray", String(length));
    dom.winLine.setAttribute("stroke-dashoffset", String(length));
    dom.winLine.classList.remove("win-line--x", "win-line--o", "win-line--visible");
    dom.winLine.classList.add(winner === "X" ? "win-line--x" : "win-line--o");

    // Force style reflow before starting the CSS stroke transition
    dom.winLine.getBoundingClientRect();

    dom.winLine.style.transition = "";
    dom.winLine.classList.add("win-line--visible");
    dom.winLine.setAttribute("stroke-dashoffset", "0");
  }

  function showResultModal(outcome) {
    dom.modalSymbol.className = "modal-symbol";

    if (outcome.type === "win") {
      const winner = outcome.winner;
      const isAiWin = state.mode === "1p" && winner === "O";

      dom.modalSymbol.textContent = winner;
      dom.modalSymbol.classList.add(winner === "X" ? "modal-symbol--x" : "modal-symbol--o");

      if (state.mode === "1p") {
        dom.modalBadge.textContent = isAiWin ? "DEFEAT" : "VICTORY";
        dom.modalTitle.textContent = isAiWin ? "AI Wins!" : "You Win!";
        dom.modalSubtitle.textContent = isAiWin
          ? `The ${state.difficulty.toUpperCase()} AI outplayed you this round.`
          : "Clean 3-in-a-row victory!";
      } else {
        dom.modalBadge.textContent = "VICTORY";
        dom.modalTitle.textContent = `Player ${winner} Wins!`;
        dom.modalSubtitle.textContent = "Clean 3-in-a-row victory!";
      }
    } else {
      dom.modalBadge.textContent = "TIE GAME";
      dom.modalSymbol.textContent = "XO";
      dom.modalSymbol.classList.add("modal-symbol--draw");
      dom.modalTitle.textContent = "It's a Draw!";
      dom.modalSubtitle.textContent = "Balanced battle — nobody budged.";
    }

    dom.btnModalUndo.disabled = !canUndo();
    dom.resultModal.hidden = false;
    dom.btnPlayAgain.focus();
  }

  function hideResultModal() {
    dom.resultModal.hidden = true;
  }

  // ==================== Screen & Round Lifecycle ====================
  function startMode(mode) {
    if (window.SoundFX) window.SoundFX.playClick();

    state.mode = mode;

    if (mode === "1p") {
      dom.labelPlayerX.textContent = "YOU (X)";
      dom.labelPlayerO.textContent = "AI (O)";
      dom.modeBadge.textContent = `VS AI • ${state.difficulty.toUpperCase()}`;
    } else {
      dom.labelPlayerX.textContent = "PLAYER X";
      dom.labelPlayerO.textContent = "PLAYER O";
      dom.modeBadge.textContent = "2P PASS & PLAY";
    }

    dom.menuScreen.classList.remove("screen--active");
    dom.menuScreen.hidden = true;
    dom.gameScreen.hidden = false;
    dom.gameScreen.classList.add("screen--active");

    startNewRound();
  }

  function backToMenu() {
    if (window.SoundFX) window.SoundFX.playClick();
    clearPendingTimers();
    bridgeState.pendingRewardUndo = false;
    bridgeState.pendingInterstitialStart = false;
    hideResultModal();
    hideWinLine();
    notifyGameplayStopped();

    dom.gameScreen.classList.remove("screen--active");
    dom.gameScreen.hidden = true;
    dom.menuScreen.hidden = false;
    dom.menuScreen.classList.add("screen--active");
  }

  function startNewRound(options = {}) {
    const { deferGameplaySignal = false } = options;

    clearPendingTimers();
    bridgeState.pendingRewardUndo = false;
    hideResultModal();
    hideWinLine();

    state.board = Array(9).fill(null);
    state.currentPlayer = "X";
    state.history = [];
    state.roundEnded = false;
    state.lastOutcome = null;

    for (let i = 0; i < 9; i++) {
      setCellVisual(i, null);
    }

    updateTurnUI();
    if (!deferGameplaySignal) {
      notifyGameplayStarted();
    }
  }

  // ==================== Gameplay Actions ====================
  function handleCellClick(index) {
    if (state.roundEnded || state.isAiThinking) return;
    if (state.board[index] !== null) return;
    if (state.mode === "1p" && state.currentPlayer !== "X") return;

    makeMove(index, state.currentPlayer);
  }

  function makeMove(index, player) {
    state.board[index] = player;
    state.history.push({ index, player });
    setCellVisual(index, player);

    if (window.SoundFX) window.SoundFX.playPop(player);

    const winResult = window.TicTacToeAI.checkWinner(state.board);
    if (winResult) {
      finishRound({ type: "win", winner: winResult.winner, line: winResult.line, lineIndex: winResult.lineIndex });
      return;
    }

    if (window.TicTacToeAI.isBoardFull(state.board)) {
      finishRound({ type: "draw" });
      return;
    }

    state.currentPlayer = player === "X" ? "O" : "X";
    updateTurnUI();

    if (state.mode === "1p" && state.currentPlayer === "O") {
      scheduleAiMove();
    }
  }

  function scheduleAiMove() {
    state.isAiThinking = true;
    updateTurnUI();

    state.aiTimerId = setTimeout(() => {
      state.aiTimerId = null;
      state.isAiThinking = false;

      if (state.roundEnded || state.mode !== "1p" || state.currentPlayer !== "O") {
        return;
      }

      const moveIndex = window.TicTacToeAI.getBestMove(state.board, state.difficulty, "O");
      if (moveIndex !== -1 && state.board[moveIndex] === null) {
        makeMove(moveIndex, "O");
      }
    }, AI_DELAY_MS);
  }

  function finishRound(outcome) {
    state.roundEnded = true;
    state.lastOutcome = outcome;
    state.statsDirty = true;
    notifyGameplayStopped();

    if (outcome.type === "win") {
      state.scores[outcome.winner] += 1;
      savePersistentStats();

      const winClass = outcome.winner === "X" ? "cell--win-x" : "cell--win-o";
      outcome.line.forEach((idx) => {
        dom.cells[idx].classList.add(winClass);
      });

      animateWinLine(outcome.lineIndex, outcome.winner);

      if (window.SoundFX) {
        if (state.mode === "1p" && outcome.winner === "O") {
          window.SoundFX.playLose();
        } else {
          window.SoundFX.playWin();
        }
      }

      updateTurnUI();
      state.modalTimerId = setTimeout(() => {
        state.modalTimerId = null;
        showResultModal(outcome);
      }, WIN_MODAL_DELAY_MS);
    } else {
      state.scores.draws += 1;
      savePersistentStats();
      if (window.SoundFX) window.SoundFX.playDraw();

      updateTurnUI();
      state.modalTimerId = setTimeout(() => {
        state.modalTimerId = null;
        showResultModal(outcome);
      }, DRAW_MODAL_DELAY_MS);
    }
  }

  /**
   * Executes the move rollback cleanly.
   * In 1P mode, reverts AI + Player (2 moves) when AI made the last move,
   * or 1 move if the match ended on Player's final move, returning turn to X.
   */
  function performUndo() {
    if (!canUndo()) return;

    clearPendingTimers();

    const wasRoundEnded = state.roundEnded;
    if (wasRoundEnded) {
      hideResultModal();
      hideWinLine();

      if (state.lastOutcome) {
        if (state.lastOutcome.type === "win") {
          state.scores[state.lastOutcome.winner] = Math.max(0, state.scores[state.lastOutcome.winner] - 1);
        } else if (state.lastOutcome.type === "draw") {
          state.scores.draws = Math.max(0, state.scores.draws - 1);
        }
        savePersistentStats();
      }

      dom.cells.forEach((cell) => cell.classList.remove("cell--win-x", "cell--win-o"));
      state.roundEnded = false;
      state.lastOutcome = null;
      notifyGameplayStarted();
    }

    if (state.mode === "1p") {
      const lastMove = state.history[state.history.length - 1];
      const stepsToUndo = lastMove && lastMove.player === "O" && state.history.length >= 2 ? 2 : 1;

      for (let i = 0; i < stepsToUndo; i++) {
        const popped = state.history.pop();
        if (popped) {
          state.board[popped.index] = null;
          setCellVisual(popped.index, null);
        }
      }
      state.currentPlayer = "X";
    } else {
      const popped = state.history.pop();
      if (popped) {
        state.board[popped.index] = null;
        setCellVisual(popped.index, null);
        state.currentPlayer = popped.player;
      }
    }

    updateTurnUI();
  }

  /**
   * Handles Undo button clicks.
   * In 1P mode, triggers a Rewarded Ad when supported and only undoes on reward;
   * falls back to immediate undo when offline or outside a portal.
   */
  function handleUndoRequest() {
    if (!canUndo()) return;
    if (window.SoundFX) window.SoundFX.playClick();

    if (state.mode === "1p") {
      const bridge = window.bridge;
      const canShowRewarded =
        bridgeState.initialized &&
        bridge &&
        bridge.advertisement &&
        bridge.advertisement.isRewardedSupported &&
        typeof bridge.advertisement.showRewarded === "function";

      if (canShowRewarded) {
        if (bridgeState.pendingRewardUndo) return;
        bridgeState.pendingRewardUndo = true;

        try {
          Promise.resolve(bridge.advertisement.showRewarded()).catch(() => {
            bridgeState.pendingRewardUndo = false;
            if (window.SoundFX) window.SoundFX.setAdMuted(false);
          });
        } catch (_) {
          bridgeState.pendingRewardUndo = false;
          if (window.SoundFX) window.SoundFX.setAdMuted(false);
        }
        return;
      }
    }

    performUndo();
  }

  /**
   * Handles "Play Again" clicks, triggering an Interstitial Ad every 3rd click.
   */
  function handlePlayAgain() {
    if (window.SoundFX) window.SoundFX.playClick();

    bridgeState.playAgainCount += 1;
    const isAdInterval = bridgeState.playAgainCount % INTERSTITIAL_INTERVAL === 0;
    const bridge = window.bridge;
    const canShowInterstitial =
      bridgeState.initialized &&
      bridge &&
      bridge.advertisement &&
      bridge.advertisement.isInterstitialSupported &&
      typeof bridge.advertisement.showInterstitial === "function";

    if (isAdInterval && canShowInterstitial) {
      startNewRound({ deferGameplaySignal: true });
      bridgeState.pendingInterstitialStart = true;

      try {
        Promise.resolve(bridge.advertisement.showInterstitial()).catch(() => {
          bridgeState.pendingInterstitialStart = false;
          if (window.SoundFX) window.SoundFX.setAdMuted(false);
          notifyGameplayStarted();
        });
      } catch (_) {
        bridgeState.pendingInterstitialStart = false;
        if (window.SoundFX) window.SoundFX.setAdMuted(false);
        notifyGameplayStarted();
      }
      return;
    }

    startNewRound();
  }

  // ==================== Event Bindings ====================
  function bindEvents() {
    dom.difficultyPills.forEach((pill) => {
      pill.addEventListener("click", () => {
        if (window.SoundFX) window.SoundFX.playClick();
        updateDifficultyPills(pill.dataset.difficulty);
      });
    });

    dom.btnStart1P.addEventListener("click", () => startMode("1p"));
    dom.btnStart2P.addEventListener("click", () => startMode("2p"));
    dom.btnBackMenu.addEventListener("click", backToMenu);

    [dom.btnMenuMute, dom.btnGameMute].forEach((btn) => {
      btn.addEventListener("click", () => {
        if (window.SoundFX) {
          window.SoundFX.toggleMute();
          updateMuteUI();
        }
      });
    });

    dom.cells.forEach((cell, index) => {
      cell.addEventListener("click", () => handleCellClick(index));

      // Arrow-key navigation inside the 3x3 grid
      cell.addEventListener("keydown", (e) => {
        const row = Math.floor(index / 3);
        const col = index % 3;
        let nextIndex = null;

        if (e.key === "ArrowRight") nextIndex = row * 3 + ((col + 1) % 3);
        else if (e.key === "ArrowLeft") nextIndex = row * 3 + ((col + 2) % 3);
        else if (e.key === "ArrowDown") nextIndex = ((row + 1) % 3) * 3 + col;
        else if (e.key === "ArrowUp") nextIndex = ((row + 2) % 3) * 3 + col;

        if (nextIndex !== null) {
          e.preventDefault();
          dom.cells[nextIndex].focus();
        }
      });
    });

    dom.btnUndoIngame.addEventListener("click", handleUndoRequest);
    dom.btnRestartIngame.addEventListener("click", () => {
      if (window.SoundFX) window.SoundFX.playClick();
      startNewRound();
    });

    dom.btnPlayAgain.addEventListener("click", handlePlayAgain);
    dom.btnModalUndo.addEventListener("click", handleUndoRequest);
  }

  // ==================== Bootstrap ====================
  updateMuteUI();
  updateDifficultyPills(state.difficulty);
  bindEvents();
  initBridge();
})();
