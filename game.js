/**
 * 五子棋主程式：棋盤渲染、互動控制、計時、悔棋、提示與本機戰績
 */
(function () {
  "use strict";

  const AI = window.GomokuAI;
  const Sound = new window.GomokuSound();

  const BOARD_SIZE = AI.BOARD_SIZE;
  const EMPTY = AI.EMPTY;
  const BLACK = AI.BLACK;
  const WHITE = AI.WHITE;
  const STORAGE_KEY = "offline_gomoku_stats_v1";
  const COL_LABELS = "ABCDEFGHIJKLMNO";

  // 星位座標（天元 + 四角星位）
  const STAR_POINTS = [
    [3, 3],
    [3, 11],
    [7, 7],
    [11, 3],
    [11, 11],
  ];

  // DOM 元素
  const canvas = document.getElementById("gomoku-canvas");
  const ctx = canvas.getContext("2d");

  const turnDot = document.getElementById("turn-dot");
  const turnText = document.getElementById("turn-text");
  const moveCountEl = document.getElementById("move-count");
  const timerDisplayEl = document.getElementById("timer-display");
  const thinkingOverlay = document.getElementById("thinking-overlay");

  const resultBanner = document.getElementById("result-banner");
  const resultIcon = document.getElementById("result-icon");
  const resultTitle = document.getElementById("result-title");
  const resultDesc = document.getElementById("result-desc");

  const btnRestart = document.getElementById("btn-restart");
  const btnUndo = document.getElementById("btn-undo");
  const btnHint = document.getElementById("btn-hint");
  const btnSurrender = document.getElementById("btn-surrender");
  const btnBannerRestart = document.getElementById("btn-banner-restart");
  const btnBannerReview = document.getElementById("btn-banner-review");
  const btnResetStats = document.getElementById("btn-reset-stats");

  const toggleNumbers = document.getElementById("toggle-numbers");
  const toggleCoords = document.getElementById("toggle-coords");
  const toggleSound = document.getElementById("toggle-sound");

  const statWinsEl = document.getElementById("stat-wins");
  const statLossesEl = document.getElementById("stat-losses");
  const statDrawsEl = document.getElementById("stat-draws");

  const difficultyButtons = Array.from(document.querySelectorAll("#difficulty-group .seg-btn"));
  const sideButtons = Array.from(document.querySelectorAll("#side-group .seg-btn"));

  // 遊戲狀態
  const state = {
    board: createEmptyBoard(),
    history: [], // { row, col, color }
    playerColor: BLACK,
    aiColor: WHITE,
    currentTurn: BLACK,
    difficulty: "medium",
    gameOver: false,
    winner: null,
    winLine: [],
    aiThinking: false,
    hoverCell: null,
    hintCell: null,
    showNumbers: false,
    showCoords: true,
    elapsedSeconds: 0,
    timerId: null,
    aiTimeoutId: null,
    lastRecordedOutcome: null,
    stats: loadStats(),
  };

  // 離屏快取木紋棋盤背景（避免每次重繪重新生成木紋）
  let woodPatternCanvas = null;

  // 棋盤幾何參數（隨畫面大小更新）
  const metrics = {
    size: 640,
    dpr: 1,
    padding: 40,
    cellSize: 40,
  };

  function createEmptyBoard() {
    return Array.from({ length: BOARD_SIZE }, () => new Array(BOARD_SIZE).fill(EMPTY));
  }

  function loadStats() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { wins: 0, losses: 0, draws: 0 };
      const parsed = JSON.parse(raw);
      return {
        wins: Number(parsed.wins) || 0,
        losses: Number(parsed.losses) || 0,
        draws: Number(parsed.draws) || 0,
      };
    } catch (_) {
      return { wins: 0, losses: 0, draws: 0 };
    }
  }

  function saveStats() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.stats));
    } catch (_) {
      // 忽略無痕模式或本機儲存受限情況
    }
  }

  function renderStats() {
    statWinsEl.textContent = String(state.stats.wins);
    statLossesEl.textContent = String(state.stats.losses);
    statDrawsEl.textContent = String(state.stats.draws);
  }

  /* ==================== 棋盤尺寸與渲染 ==================== */

  function buildWoodBackground(size) {
    const off = document.createElement("canvas");
    off.width = size;
    off.height = size;
    const octx = off.getContext("2d");

    // 溫潤榧木漸層底色
    const grad = octx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, "#e9c585");
    grad.addColorStop(0.5, "#dfb46d");
    grad.addColorStop(1, "#d3a258");
    octx.fillStyle = grad;
    octx.fillRect(0, 0, size, size);

    // 柔和木紋線條
    octx.save();
    for (let i = 0; i < 65; i++) {
      const y = (i / 65) * size;
      octx.beginPath();
      octx.moveTo(0, y);
      const amp = 4 + (i % 5) * 1.4;
      const freq = 0.008 + (i % 3) * 0.003;
      for (let x = 0; x <= size; x += 24) {
        octx.lineTo(x, y + Math.sin(x * freq + i) * amp);
      }
      octx.strokeStyle = i % 2 === 0 ? "rgba(128, 78, 28, 0.055)" : "rgba(255, 240, 205, 0.06)";
      octx.lineWidth = 1.2 + (i % 3) * 0.6;
      octx.stroke();
    }
    octx.restore();

    return off;
  }

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    const cssSize = Math.max(280, Math.floor(rect.width));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    metrics.size = cssSize;
    metrics.dpr = dpr;
    metrics.padding = Math.round(cssSize * (state.showCoords ? 0.068 : 0.052));
    metrics.cellSize = (cssSize - metrics.padding * 2) / (BOARD_SIZE - 1);

    canvas.width = Math.round(cssSize * dpr);
    canvas.height = Math.round(cssSize * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    woodPatternCanvas = buildWoodBackground(cssSize);
    drawBoard();
  }

  function gridToPixel(row, col) {
    return {
      x: metrics.padding + col * metrics.cellSize,
      y: metrics.padding + row * metrics.cellSize,
    };
  }

  function pixelToGrid(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;

    const col = Math.round((x - metrics.padding) / metrics.cellSize);
    const row = Math.round((y - metrics.padding) / metrics.cellSize);

    if (row < 0 || row >= BOARD_SIZE || col < 0 || col >= BOARD_SIZE) {
      return null;
    }

    const pos = gridToPixel(row, col);
    const dist = Math.hypot(x - pos.x, y - pos.y);
    if (dist > metrics.cellSize * 0.48) {
      return null;
    }
    return { row, col };
  }

  function drawBoard() {
    const { size, padding, cellSize } = metrics;
    ctx.clearRect(0, 0, size, size);

    // 1. 木紋背景
    if (woodPatternCanvas) {
      ctx.drawImage(woodPatternCanvas, 0, 0, size, size);
    }

    // 2. 棋盤格線
    const boardEnd = padding + cellSize * (BOARD_SIZE - 1);
    ctx.strokeStyle = "rgba(62, 39, 17, 0.78)";
    for (let i = 0; i < BOARD_SIZE; i++) {
      const offset = padding + i * cellSize;
      const isEdge = i === 0 || i === BOARD_SIZE - 1;
      ctx.lineWidth = isEdge ? 1.8 : 1;

      ctx.beginPath();
      ctx.moveTo(padding, offset);
      ctx.lineTo(boardEnd, offset);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(offset, padding);
      ctx.lineTo(offset, boardEnd);
      ctx.stroke();
    }

    // 3. 星位與天元
    ctx.fillStyle = "rgba(56, 35, 14, 0.88)";
    const starRadius = Math.max(3, cellSize * 0.11);
    for (let i = 0; i < STAR_POINTS.length; i++) {
      const pt = gridToPixel(STAR_POINTS[i][0], STAR_POINTS[i][1]);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, starRadius, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. 座標刻度
    if (state.showCoords) {
      ctx.fillStyle = "rgba(74, 48, 22, 0.78)";
      const fontSize = Math.max(10, Math.round(cellSize * 0.31));
      ctx.font = `600 ${fontSize}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      for (let i = 0; i < BOARD_SIZE; i++) {
        const pos = padding + i * cellSize;
        // 上下字母 A-O
        ctx.fillText(COL_LABELS[i], pos, padding * 0.45);
        ctx.fillText(COL_LABELS[i], pos, size - padding * 0.45);
        // 左右數字 15-1
        const rowNum = String(BOARD_SIZE - i);
        ctx.fillText(rowNum, padding * 0.45, pos);
        ctx.fillText(rowNum, size - padding * 0.45, pos);
      }
    }

    // 5. 提示點標記
    if (state.hintCell && !state.gameOver && !state.aiThinking) {
      const pt = gridToPixel(state.hintCell.row, state.hintCell.col);
      ctx.save();
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, cellSize * 0.38, 0, Math.PI * 2);
      ctx.strokeStyle = "#1f8a5b";
      ctx.lineWidth = 2.6;
      ctx.setLineDash([5, 4]);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(pt.x, pt.y, cellSize * 0.14, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(31, 138, 91, 0.85)";
      ctx.fill();
      ctx.restore();
    }

    // 6. 滑鼠懸停半透明預覽
    if (
      state.hoverCell &&
      !state.gameOver &&
      !state.aiThinking &&
      state.currentTurn === state.playerColor &&
      state.board[state.hoverCell.row][state.hoverCell.col] === EMPTY
    ) {
      drawStone(state.hoverCell.row, state.hoverCell.col, state.playerColor, 0.38);
    }

    // 7. 已落棋子
    for (let i = 0; i < state.history.length; i++) {
      const move = state.history[i];
      drawStone(move.row, move.col, move.color, 1);

      if (state.showNumbers) {
        drawMoveNumber(move.row, move.col, i + 1, move.color);
      }
    }

    // 8. 最後一手標記（若未顯示手數編號則繪製紅點，若顯示編號則繪製紅框）
    if (state.history.length > 0 && state.winLine.length === 0) {
      const last = state.history[state.history.length - 1];
      const pt = gridToPixel(last.row, last.col);
      ctx.save();
      if (state.showNumbers) {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, cellSize * 0.43, 0, Math.PI * 2);
        ctx.strokeStyle = "#e04836";
        ctx.lineWidth = 2.2;
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(3.2, cellSize * 0.115), 0, Math.PI * 2);
        ctx.fillStyle = "#e04836";
        ctx.fill();
      }
      ctx.restore();
    }

    // 9. 勝利五連高亮
    if (state.winLine.length >= 5) {
      const first = gridToPixel(state.winLine[0][0], state.winLine[0][1]);
      const last = gridToPixel(
        state.winLine[state.winLine.length - 1][0],
        state.winLine[state.winLine.length - 1][1]
      );

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(first.x, first.y);
      ctx.lineTo(last.x, last.y);
      ctx.strokeStyle = "rgba(232, 69, 44, 0.85)";
      ctx.lineWidth = Math.max(4, cellSize * 0.14);
      ctx.lineCap = "round";
      ctx.stroke();

      for (let i = 0; i < state.winLine.length; i++) {
        const pt = gridToPixel(state.winLine[i][0], state.winLine[i][1]);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, cellSize * 0.45, 0, Math.PI * 2);
        ctx.strokeStyle = "#ffd166";
        ctx.lineWidth = 2.6;
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawStone(row, col, color, alpha) {
    const { cellSize } = metrics;
    const pt = gridToPixel(row, col);
    const radius = cellSize * 0.43;

    ctx.save();
    ctx.globalAlpha = alpha;

    // 陰影
    if (alpha > 0.8) {
      ctx.shadowColor = "rgba(28, 18, 6, 0.42)";
      ctx.shadowBlur = cellSize * 0.18;
      ctx.shadowOffsetX = cellSize * 0.06;
      ctx.shadowOffsetY = cellSize * 0.09;
    }

    const grad = ctx.createRadialGradient(
      pt.x - radius * 0.32,
      pt.y - radius * 0.34,
      radius * 0.08,
      pt.x,
      pt.y,
      radius
    );

    if (color === BLACK) {
      grad.addColorStop(0, "#616161");
      grad.addColorStop(0.35, "#232323");
      grad.addColorStop(1, "#0a0a0a");
    } else {
      grad.addColorStop(0, "#ffffff");
      grad.addColorStop(0.68, "#f0ece3");
      grad.addColorStop(1, "#cfc8ba");
    }

    ctx.beginPath();
    ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    // 白子邊框微描邊，增強與淺木盤的對比
    if (color === WHITE && alpha > 0.8) {
      ctx.shadowColor = "transparent";
      ctx.strokeStyle = "rgba(110, 96, 75, 0.35)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawMoveNumber(row, col, num, color) {
    const pt = gridToPixel(row, col);
    const fontSize = Math.max(10, Math.round(metrics.cellSize * (num >= 100 ? 0.3 : 0.35)));
    ctx.save();
    ctx.font = `700 ${fontSize}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = color === BLACK ? "#f7f3eb" : "#221d17";
    ctx.fillText(String(num), pt.x, pt.y + 0.5);
    ctx.restore();
  }

  /* ==================== 遊戲流程控制 ==================== */

  function formatTime(totalSeconds) {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function startTimer() {
    stopTimer();
    state.timerId = setInterval(() => {
      if (!state.gameOver) {
        state.elapsedSeconds++;
        timerDisplayEl.textContent = formatTime(state.elapsedSeconds);
      }
    }, 1000);
  }

  function stopTimer() {
    if (state.timerId) {
      clearInterval(state.timerId);
      state.timerId = null;
    }
  }

  function updateUI() {
    moveCountEl.textContent = String(state.history.length);
    timerDisplayEl.textContent = formatTime(state.elapsedSeconds);

    const canInteract = !state.gameOver && !state.aiThinking && state.currentTurn === state.playerColor;
    canvas.classList.toggle("disabled", !canInteract);
    thinkingOverlay.classList.toggle("hidden", !state.aiThinking);

    // 按鈕狀態
    const canUndo =
      !state.aiThinking &&
      state.history.length > 0 &&
      !(state.playerColor === WHITE && state.history.length === 1);
    btnUndo.disabled = !canUndo;
    btnHint.disabled = !canInteract;
    btnSurrender.disabled = state.gameOver || state.aiThinking || state.history.length === 0;

    // 狀態徽章
    if (state.gameOver) {
      if (state.winner === state.playerColor) {
        turnDot.className = `stone-dot ${state.playerColor === BLACK ? "black" : "white"}`;
        turnText.textContent = "對局結束 · 您獲勝了！";
      } else if (state.winner === state.aiColor) {
        turnDot.className = `stone-dot ${state.aiColor === BLACK ? "black" : "white"}`;
        turnText.textContent = "對局結束 · 電腦獲勝";
      } else {
        turnDot.className = "stone-dot white";
        turnText.textContent = "對局結束 · 和局";
      }
    } else if (state.aiThinking) {
      turnDot.className = `stone-dot ${state.aiColor === BLACK ? "black" : "white"}`;
      turnText.textContent = `電腦思考中（${state.aiColor === BLACK ? "黑棋" : "白棋"}）`;
    } else {
      turnDot.className = `stone-dot ${state.playerColor === BLACK ? "black" : "white"}`;
      turnText.textContent = `輪到您落子（${state.playerColor === BLACK ? "黑棋" : "白棋"}）`;
    }
  }

  function placeStone(row, col, color) {
    if (state.board[row][col] !== EMPTY || state.gameOver) return false;

    state.board[row][col] = color;
    state.history.push({ row, col, color });
    state.hintCell = null;

    if (state.history.length === 1 && !state.timerId) {
      startTimer();
    }

    Sound.playPlace(color === BLACK);

    // 判定勝負或和局
    const winResult = AI.checkWin(state.board, row, col);
    if (winResult) {
      finishGame(winResult.winner, winResult.line, false);
      return true;
    }

    if (AI.isBoardFull(state.board)) {
      finishGame(null, [], false);
      return true;
    }

    state.currentTurn = color === BLACK ? WHITE : BLACK;
    drawBoard();
    updateUI();
    return true;
  }

  function finishGame(winner, winLine, bySurrender) {
    state.gameOver = true;
    state.winner = winner;
    state.winLine = winLine || [];
    state.aiThinking = false;
    state.hintCell = null;
    stopTimer();

    if (winner === state.playerColor) {
      state.stats.wins++;
      state.lastRecordedOutcome = "wins";
      Sound.playWin();
      resultIcon.textContent = "🏆";
      resultTitle.textContent = "恭喜獲勝！";
      resultDesc.textContent = `${winner === BLACK ? "黑棋" : "白棋"}五子連珠，共計 ${state.history.length} 手（用時 ${formatTime(state.elapsedSeconds)}）`;
    } else if (winner === state.aiColor) {
      state.stats.losses++;
      state.lastRecordedOutcome = "losses";
      Sound.playLose();
      resultIcon.textContent = bySurrender ? "🏳️" : "🤖";
      resultTitle.textContent = bySurrender ? "您已認輸" : "電腦獲勝";
      resultDesc.textContent = bySurrender
        ? `本局共進行 ${state.history.length} 手，調整策略再挑戰一次吧！`
        : `${winner === BLACK ? "黑棋" : "白棋"}五子連珠，共計 ${state.history.length} 手（用時 ${formatTime(state.elapsedSeconds)}）`;
    } else {
      state.stats.draws++;
      state.lastRecordedOutcome = "draws";
      resultIcon.textContent = "🤝";
      resultTitle.textContent = "旗鼓相當，和局！";
      resultDesc.textContent = "棋盤已滿，雙方未分勝負。";
    }

    saveStats();
    renderStats();
    drawBoard();
    updateUI();

    setTimeout(() => {
      if (state.gameOver) {
        resultBanner.classList.remove("hidden");
      }
    }, 320);
  }

  function scheduleAIMove() {
    if (state.gameOver || state.currentTurn !== state.aiColor) return;

    state.aiThinking = true;
    updateUI();

    // 使用短暫延遲讓瀏覽器先渲染「思考中」狀態與玩家落子畫面
    const delay = state.difficulty === "easy" ? 260 : 180;
    state.aiTimeoutId = setTimeout(() => {
      state.aiTimeoutId = null;
      if (state.gameOver || state.currentTurn !== state.aiColor) {
        state.aiThinking = false;
        updateUI();
        return;
      }

      const move = AI.chooseMove(state.board, state.aiColor, state.difficulty);
      state.aiThinking = false;

      if (move) {
        placeStone(move.row, move.col, state.aiColor);
      } else {
        finishGame(null, [], false);
      }
    }, delay);
  }

  function startNewGame() {
    if (state.aiTimeoutId) {
      clearTimeout(state.aiTimeoutId);
      state.aiTimeoutId = null;
    }
    stopTimer();

    state.board = createEmptyBoard();
    state.history = [];
    state.currentTurn = BLACK;
    state.gameOver = false;
    state.winner = null;
    state.winLine = [];
    state.aiThinking = false;
    state.hoverCell = null;
    state.hintCell = null;
    state.elapsedSeconds = 0;
    state.lastRecordedOutcome = null;

    resultBanner.classList.add("hidden");
    drawBoard();
    updateUI();

    // 若玩家執白後手，由電腦執黑先行
    if (state.aiColor === BLACK) {
      startTimer();
      scheduleAIMove();
    }
  }

  function undoMove() {
    if (state.aiThinking || state.history.length === 0) return;

    // 決定撤回 1 手或 2 手，使回合回到玩家手中
    const lastMove = state.history[state.history.length - 1];
    let stepsToPop = 1;
    if (lastMove.color === state.aiColor && state.history.length >= 2) {
      stepsToPop = 2;
    } else if (lastMove.color === state.aiColor && state.history.length === 1) {
      // 玩家執白時無法撤回電腦的開局第一手
      return;
    }

    // 若剛結束對局，先隱藏結果彈窗、撤銷該局已寫入的戰績並恢復計時
    const wasGameOver = state.gameOver;
    if (wasGameOver) {
      if (state.lastRecordedOutcome && state.stats[state.lastRecordedOutcome] > 0) {
        state.stats[state.lastRecordedOutcome]--;
        state.lastRecordedOutcome = null;
        saveStats();
        renderStats();
      }
      state.gameOver = false;
      state.winner = null;
      state.winLine = [];
      resultBanner.classList.add("hidden");
      startTimer();
    }

    for (let i = 0; i < stepsToPop; i++) {
      const removed = state.history.pop();
      if (removed) {
        state.board[removed.row][removed.col] = EMPTY;
      }
    }

    state.currentTurn = state.playerColor;
    state.hintCell = null;
    Sound.playUndo();
    drawBoard();
    updateUI();
  }

  function showHint() {
    if (state.gameOver || state.aiThinking || state.currentTurn !== state.playerColor) return;
    // 使用進階以上算力提供建議落子點
    const suggestion = AI.chooseMove(state.board, state.playerColor, "medium");
    if (suggestion) {
      state.hintCell = suggestion;
      drawBoard();
    }
  }

  function surrenderGame() {
    if (state.gameOver || state.aiThinking || state.history.length === 0) return;
    finishGame(state.aiColor, [], true);
  }

  /* ==================== 事件綁定 ==================== */

  canvas.addEventListener("mousemove", (e) => {
    if (state.gameOver || state.aiThinking || state.currentTurn !== state.playerColor) {
      if (state.hoverCell) {
        state.hoverCell = null;
        drawBoard();
      }
      return;
    }

    const cell = pixelToGrid(e.clientX, e.clientY);
    const changed =
      (!cell && state.hoverCell) ||
      (cell && (!state.hoverCell || cell.row !== state.hoverCell.row || cell.col !== state.hoverCell.col));

    if (changed) {
      state.hoverCell = cell;
      drawBoard();
    }
  });

  canvas.addEventListener("mouseleave", () => {
    if (state.hoverCell) {
      state.hoverCell = null;
      drawBoard();
    }
  });

  canvas.addEventListener("click", (e) => {
    if (state.gameOver || state.aiThinking || state.currentTurn !== state.playerColor) return;
    const cell = pixelToGrid(e.clientX, e.clientY);
    if (!cell) return;
    if (state.board[cell.row][cell.col] !== EMPTY) return;

    const placed = placeStone(cell.row, cell.col, state.playerColor);
    if (placed && !state.gameOver) {
      scheduleAIMove();
    }
  });

  btnRestart.addEventListener("click", startNewGame);
  btnBannerRestart.addEventListener("click", startNewGame);
  btnBannerReview.addEventListener("click", () => {
    resultBanner.classList.add("hidden");
  });
  btnUndo.addEventListener("click", undoMove);
  btnHint.addEventListener("click", showHint);
  btnSurrender.addEventListener("click", surrenderGame);

  btnResetStats.addEventListener("click", () => {
    state.stats = { wins: 0, losses: 0, draws: 0 };
    saveStats();
    renderStats();
  });

  difficultyButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const nextDiff = btn.dataset.difficulty;
      if (!nextDiff || nextDiff === state.difficulty) return;
      state.difficulty = nextDiff;
      difficultyButtons.forEach((b) => b.classList.toggle("active", b === btn));
    });
  });

  sideButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const nextSide = Number(btn.dataset.side);
      if (nextSide !== BLACK && nextSide !== WHITE) return;
      if (nextSide === state.playerColor) return;

      state.playerColor = nextSide;
      state.aiColor = nextSide === BLACK ? WHITE : BLACK;
      sideButtons.forEach((b) => b.classList.toggle("active", b === btn));
      startNewGame();
    });
  });

  toggleNumbers.addEventListener("change", () => {
    state.showNumbers = toggleNumbers.checked;
    drawBoard();
  });

  toggleCoords.addEventListener("change", () => {
    state.showCoords = toggleCoords.checked;
    resizeCanvas();
  });

  toggleSound.addEventListener("change", () => {
    Sound.enabled = toggleSound.checked;
  });

  // 鍵盤快捷鍵
  window.addEventListener("keydown", (e) => {
    if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
    const key = e.key.toLowerCase();
    if (key === "z") {
      e.preventDefault();
      undoMove();
    } else if (key === "h") {
      e.preventDefault();
      showHint();
    } else if (key === "r" && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      startNewGame();
    }
  });

  window.addEventListener("resize", resizeCanvas);

  // 初始化
  renderStats();
  resizeCanvas();
  updateUI();
})();
