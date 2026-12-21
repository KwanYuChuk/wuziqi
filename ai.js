/**
 * 五子棋離線 AI 引擎
 * 支援三種難度：easy（入門）、medium（進階）、hard（大師）
 * 使用局部棋型分析 + 候選點剪枝 + Alpha-Beta 極小極大搜尋
 */
(function (global) {
  "use strict";

  const BOARD_SIZE = 15;
  const EMPTY = 0;
  const BLACK = 1;
  const WHITE = 2;

  const DIRECTIONS = [
    [0, 1],  // 橫
    [1, 0],  // 直
    [1, 1],  // 主對角
    [1, -1], // 副對角
  ];

  // 棋型分數表
  const SCORE = {
    FIVE: 1000000,
    LIVE_FOUR: 120000,
    DOUBLE_FOUR: 110000,
    FOUR_THREE: 100000,
    DOUBLE_THREE: 50000,
    BLOCKED_FOUR: 14000,
    LIVE_THREE: 11000,
    JUMP_LIVE_THREE: 9500,
    BLOCKED_THREE: 1200,
    LIVE_TWO: 850,
    JUMP_LIVE_TWO: 600,
    BLOCKED_TWO: 120,
    LIVE_ONE: 30,
  };

  function inBounds(r, c) {
    return r >= 0 && r < BOARD_SIZE && c >= 0 && c < BOARD_SIZE;
  }

  /**
   * 檢查在 (r, c) 落子後是否達成五連
   * 回傳 null 或 { winner, line: [[r, c], ...] }
   */
  function checkWin(board, r, c) {
    const color = board[r][c];
    if (color === EMPTY) return null;

    for (let d = 0; d < DIRECTIONS.length; d++) {
      const dr = DIRECTIONS[d][0];
      const dc = DIRECTIONS[d][1];
      const cells = [[r, c]];

      let nr = r + dr;
      let nc = c + dc;
      while (inBounds(nr, nc) && board[nr][nc] === color) {
        cells.push([nr, nc]);
        nr += dr;
        nc += dc;
      }

      nr = r - dr;
      nc = c - dc;
      while (inBounds(nr, nc) && board[nr][nc] === color) {
        cells.unshift([nr, nc]);
        nr -= dr;
        nc -= dc;
      }

      if (cells.length >= 5) {
        return { winner: color, line: cells };
      }
    }
    return null;
  }

  function isBoardFull(board) {
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        if (board[r][c] === EMPTY) return false;
      }
    }
    return true;
  }

  /**
   * 評估單一線段對指定玩家的分數與威脅計數
   * 線段定義為起點 (r0, c0)、步進 (dr, dc)、長度 len
   */
  function evaluateLineForPlayer(board, r0, c0, dr, dc, len, player) {
    let totalScore = 0;
    let fives = 0;
    let liveFours = 0;
    let blockedFours = 0;
    let liveThrees = 0;

    let idx = 0;
    while (idx < len) {
      // 跳過對手棋子
      const cell = board[r0 + idx * dr][c0 + idx * dc];
      if (cell !== EMPTY && cell !== player) {
        idx++;
        continue;
      }

      // 找出一段不含對手棋子的區間 [segStart, segEnd]
      const segStart = idx;
      while (idx < len) {
        const v = board[r0 + idx * dr][c0 + idx * dc];
        if (v !== EMPTY && v !== player) break;
        idx++;
      }
      const segEnd = idx - 1;
      const segLen = segEnd - segStart + 1;

      // 區間長度小於 5 不可能連成五子
      if (segLen < 5) continue;

      // 掃描此區間內所有連續的 player 棋子段
      let prevRunStart = -1;
      let prevRunEnd = -1;
      let prevRunLen = 0;

      let k = segStart;
      while (k <= segEnd) {
        if (board[r0 + k * dr][c0 + k * dc] !== player) {
          k++;
          continue;
        }

        const runStart = k;
        while (k <= segEnd && board[r0 + k * dr][c0 + k * dc] === player) {
          k++;
        }
        const runEnd = k - 1;
        const runLen = runEnd - runStart + 1;

        const leftOpen = runStart > segStart;
        const rightOpen = runEnd < segEnd;
        const openEnds = (leftOpen ? 1 : 0) + (rightOpen ? 1 : 0);

        if (runLen >= 5) {
          totalScore += SCORE.FIVE;
          fives++;
        } else if (runLen === 4) {
          if (openEnds === 2) {
            totalScore += SCORE.LIVE_FOUR;
            liveFours++;
          } else if (openEnds === 1) {
            totalScore += SCORE.BLOCKED_FOUR;
            blockedFours++;
          }
        } else if (runLen === 3) {
          if (openEnds === 2 && segLen >= 6) {
            totalScore += SCORE.LIVE_THREE;
            liveThrees++;
          } else if (openEnds >= 1) {
            totalScore += SCORE.BLOCKED_THREE;
          }
        } else if (runLen === 2) {
          if (openEnds === 2 && segLen >= 6) {
            totalScore += SCORE.LIVE_TWO;
          } else if (openEnds >= 1) {
            totalScore += SCORE.BLOCKED_TWO;
          }
        } else if (runLen === 1) {
          if (openEnds === 2 && segLen >= 6) {
            totalScore += SCORE.LIVE_ONE;
          }
        }

        // 檢查與前一段之間是否剛好隔一個空位（跳四、跳活三、跳活二）
        if (prevRunLen > 0 && runStart - prevRunEnd === 2) {
          const combined = prevRunLen + runLen;
          const jumpLeftOpen = prevRunStart > segStart;
          const jumpRightOpen = runEnd < segEnd;
          if (combined >= 4) {
            // 例如 XXX_X、XX_XX、X_XXX：補上中間空位即連五
            totalScore += SCORE.BLOCKED_FOUR;
            blockedFours++;
          } else if (combined === 3) {
            if (jumpLeftOpen && jumpRightOpen) {
              totalScore += SCORE.JUMP_LIVE_THREE;
              liveThrees++;
            } else {
              totalScore += SCORE.BLOCKED_THREE;
            }
          } else if (combined === 2) {
            if (jumpLeftOpen && jumpRightOpen && segLen >= 6) {
              totalScore += SCORE.JUMP_LIVE_TWO;
            }
          }
        }

        prevRunStart = runStart;
        prevRunEnd = runEnd;
        prevRunLen = runLen;
      }
    }

    return { score: totalScore, fives, liveFours, blockedFours, liveThrees };
  }

  /**
   * 評估某一點 (r, c) 若由 player 落子後的局部戰術淨增益（含雙活三、衝四活三等組合加分）
   */
  function evaluateMovePoint(board, r, c, player) {
    let score = 0;
    let fives = 0;
    let liveFours = 0;
    let blockedFours = 0;
    let liveThrees = 0;

    for (let d = 0; d < DIRECTIONS.length; d++) {
      const dr = DIRECTIONS[d][0];
      const dc = DIRECTIONS[d][1];

      // 往反方向最多退 5 格作為局部線段起點
      let sr = r;
      let sc = c;
      let stepsBack = 0;
      while (stepsBack < 5 && inBounds(sr - dr, sc - dc)) {
        sr -= dr;
        sc -= dc;
        stepsBack++;
      }

      // 往正方向最多走 5 格
      let er = r;
      let ec = c;
      let stepsFwd = 0;
      while (stepsFwd < 5 && inBounds(er + dr, ec + dc)) {
        er += dr;
        ec += dc;
        stepsFwd++;
      }

      const len = stepsBack + stepsFwd + 1;
      const before = evaluateLineForPlayer(board, sr, sc, dr, dc, len, player);
      board[r][c] = player;
      const after = evaluateLineForPlayer(board, sr, sc, dr, dc, len, player);
      board[r][c] = EMPTY;

      score += Math.max(0, after.score - before.score);
      fives += Math.max(0, after.fives - before.fives);
      liveFours += Math.max(0, after.liveFours - before.liveFours);
      blockedFours += Math.max(0, after.blockedFours - before.blockedFours);
      liveThrees += Math.max(0, after.liveThrees - before.liveThrees);
    }

    // 組合殺棋加權
    if (fives > 0) {
      score += SCORE.FIVE;
    } else if (liveFours > 0) {
      score += SCORE.LIVE_FOUR;
    } else if (blockedFours >= 2) {
      score += SCORE.DOUBLE_FOUR;
    } else if (blockedFours >= 1 && liveThrees >= 1) {
      score += SCORE.FOUR_THREE;
    } else if (liveThrees >= 2) {
      score += SCORE.DOUBLE_THREE;
    }

    // 輕微中心偏好（開局較自然）
    const distFromCenter = Math.abs(r - 7) + Math.abs(c - 7);
    score += Math.max(0, 14 - distFromCenter) * 4;

    return { score, fives, liveFours, blockedFours, liveThrees };
  }

  // 預計算全盤 72 條長度 >= 5 的線段
  const ALL_LINES = (function buildLines() {
    const lines = [];
    // 橫線
    for (let r = 0; r < BOARD_SIZE; r++) {
      lines.push([r, 0, 0, 1, BOARD_SIZE]);
    }
    // 直線
    for (let c = 0; c < BOARD_SIZE; c++) {
      lines.push([0, c, 1, 0, BOARD_SIZE]);
    }
    // 主對角線 (dr=1, dc=1)
    for (let c = 0; c <= BOARD_SIZE - 5; c++) {
      lines.push([0, c, 1, 1, BOARD_SIZE - c]);
    }
    for (let r = 1; r <= BOARD_SIZE - 5; r++) {
      lines.push([r, 0, 1, 1, BOARD_SIZE - r]);
    }
    // 副對角線 (dr=1, dc=-1)
    for (let c = 4; c < BOARD_SIZE; c++) {
      lines.push([0, c, 1, -1, c + 1]);
    }
    for (let r = 1; r <= BOARD_SIZE - 5; r++) {
      lines.push([r, BOARD_SIZE - 1, 1, -1, BOARD_SIZE - r]);
    }
    return lines;
  })();

  /**
   * 評估整個棋盤對 aiColor 的局面分數
   * sideToMove 表示當前輪到誰下（先手方威脅權重略高）
   */
  function evaluateBoard(board, aiColor, sideToMove) {
    const oppColor = aiColor === BLACK ? WHITE : BLACK;
    let aiScore = 0;
    let oppScore = 0;
    let aiFours = 0;
    let aiLiveThrees = 0;
    let oppFours = 0;
    let oppLiveThrees = 0;

    for (let i = 0; i < ALL_LINES.length; i++) {
      const line = ALL_LINES[i];
      const aiRes = evaluateLineForPlayer(board, line[0], line[1], line[2], line[3], line[4], aiColor);
      aiScore += aiRes.score;
      aiFours += aiRes.liveFours + aiRes.blockedFours;
      aiLiveThrees += aiRes.liveThrees;

      const oppRes = evaluateLineForPlayer(board, line[0], line[1], line[2], line[3], line[4], oppColor);
      oppScore += oppRes.score;
      oppFours += oppRes.liveFours + oppRes.blockedFours;
      oppLiveThrees += oppRes.liveThrees;
    }

    if (aiFours >= 2) aiScore += SCORE.DOUBLE_FOUR * 0.5;
    else if (aiFours >= 1 && aiLiveThrees >= 1) aiScore += SCORE.FOUR_THREE * 0.5;
    else if (aiLiveThrees >= 2) aiScore += SCORE.DOUBLE_THREE * 0.5;

    if (oppFours >= 2) oppScore += SCORE.DOUBLE_FOUR * 0.5;
    else if (oppFours >= 1 && oppLiveThrees >= 1) oppScore += SCORE.FOUR_THREE * 0.5;
    else if (oppLiveThrees >= 2) oppScore += SCORE.DOUBLE_THREE * 0.5;

    // 輪到對方走時，略為提高防守危機權重
    const defenseWeight = sideToMove === oppColor ? 1.18 : 0.92;
    return aiScore - oppScore * defenseWeight;
  }

  /**
   * 產生候選落子點（只考慮距離現有棋子 2 格內的空位），並按戰術價值排序
   */
  function generateCandidates(board, currentColor, maxCount) {
    const oppColor = currentColor === BLACK ? WHITE : BLACK;
    const seen = new Uint8Array(BOARD_SIZE * BOARD_SIZE);
    const candidates = [];
    let stoneCount = 0;

    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        if (board[r][c] === EMPTY) continue;
        stoneCount++;

        const rMin = Math.max(0, r - 2);
        const rMax = Math.min(BOARD_SIZE - 1, r + 2);
        const cMin = Math.max(0, c - 2);
        const cMax = Math.min(BOARD_SIZE - 1, c + 2);

        for (let nr = rMin; nr <= rMax; nr++) {
          for (let nc = cMin; nc <= cMax; nc++) {
            if (board[nr][nc] !== EMPTY) continue;
            const key = nr * BOARD_SIZE + nc;
            if (seen[key]) continue;
            seen[key] = 1;

            const atk = evaluateMovePoint(board, nr, nc, currentColor);
            const def = evaluateMovePoint(board, nr, nc, oppColor);

            // 攻守綜合排序分（優先考慮必勝與必防點）
            const priority = atk.score * 1.05 + def.score * 1.0;
            candidates.push({
              row: nr,
              col: nc,
              priority,
              atk,
              def,
            });
          }
        }
      }
    }

    if (stoneCount === 0) {
      return [{ row: 7, col: 7, priority: 1000, atk: null, def: null }];
    }

    candidates.sort((a, b) => b.priority - a.priority);
    if (maxCount && candidates.length > maxCount) {
      return candidates.slice(0, maxCount);
    }
    return candidates;
  }

  /**
   * 立即戰術檢查：若存在一步連五（直接獲勝）或必須堵截的對手連五，立即回傳
   */
  function findImmediateTacticalMove(candidates, difficulty) {
    // 1. 己方一步成五 -> 必走
    for (let i = 0; i < candidates.length; i++) {
      if (candidates[i].atk && candidates[i].atk.fives > 0) {
        return candidates[i];
      }
    }
    // 2. 對手下一步成五 -> 必堵
    for (let i = 0; i < candidates.length; i++) {
      if (candidates[i].def && candidates[i].def.fives > 0) {
        return candidates[i];
      }
    }
    // 進階與大師：己方一步形成活四 -> 幾乎必勝，直接落子
    if (difficulty !== "easy") {
      for (let i = 0; i < candidates.length; i++) {
        if (candidates[i].atk && candidates[i].atk.liveFours > 0) {
          return candidates[i];
        }
      }
    }
    return null;
  }

  /**
   * 決定電腦下一步落子
   */
  function chooseMove(board, aiColor, difficulty) {
    const mode = difficulty || "medium";
    const oppColor = aiColor === BLACK ? WHITE : BLACK;

    // 統計盤面棋子數
    let stones = 0;
    let firstR = 7;
    let firstC = 7;
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        if (board[r][c] !== EMPTY) {
          stones++;
          firstR = r;
          firstC = c;
        }
      }
    }

    // 空盤下天元
    if (stones === 0) {
      return { row: 7, col: 7 };
    }

    // 第二手：貼著對手第一子往中心方向斜落或直落，開局變化更自然
    if (stones === 1) {
      const dr = firstR <= 7 ? 1 : -1;
      const dc = firstC <= 7 ? 1 : -1;
      const options = [
        [firstR + dr, firstC + dc],
        [firstR + dr, firstC],
        [firstR, firstC + dc],
      ].filter(([r, c]) => inBounds(r, c) && board[r][c] === EMPTY);

      const pick = options[Math.floor(Math.random() * options.length)];
      if (pick) return { row: pick[0], col: pick[1] };
    }

    const candidates = generateCandidates(board, aiColor, 20);
    if (candidates.length === 0) return null;

    // 必勝 / 必防快速判定
    const tactical = findImmediateTacticalMove(candidates, mode);
    if (tactical) {
      return { row: tactical.row, col: tactical.col };
    }

    // 入門難度：基於局部戰術評分並加入適度隨機性，讓新手有良好體驗
    if (mode === "easy") {
      const poolSize = Math.min(4, candidates.length);
      // 若最高分威脅很大（例如對手活三），仍高機率防守
      if (candidates[0].def.liveFours > 0 || candidates[0].def.liveThrees > 0) {
        if (Math.random() < 0.72) {
          return { row: candidates[0].row, col: candidates[0].col };
        }
      }
      const scored = candidates.slice(0, poolSize).map((cand) => ({
        cand,
        noisy: cand.priority * (0.78 + Math.random() * 0.42),
      }));
      scored.sort((a, b) => b.noisy - a.noisy);
      return { row: scored[0].cand.row, col: scored[0].cand.col };
    }

    // 進階與大師難度：Alpha-Beta 搜尋
    const searchDepth = mode === "hard" ? 4 : 2;
    const branchLimit = mode === "hard" ? 10 : 12;
    const timeLimitMs = mode === "hard" ? 420 : 180;
    const startTime = Date.now();
    let timedOut = false;

    function alphaBeta(depth, alpha, beta, maximizing, currentColor) {
      if (Date.now() - startTime > timeLimitMs) {
        timedOut = true;
        return evaluateBoard(board, aiColor, currentColor);
      }

      if (depth === 0) {
        return evaluateBoard(board, aiColor, currentColor);
      }

      const moves = generateCandidates(board, currentColor, branchLimit);
      if (moves.length === 0) {
        return 0;
      }

      const nextColor = currentColor === BLACK ? WHITE : BLACK;

      if (maximizing) {
        let best = -Infinity;
        for (let i = 0; i < moves.length; i++) {
          const m = moves[i];
          board[m.row][m.col] = currentColor;

          let val;
          if (m.atk && m.atk.fives > 0) {
            // 越快獲勝分數越高
            val = SCORE.FIVE * 10 + depth * 1000;
          } else {
            val = alphaBeta(depth - 1, alpha, beta, false, nextColor);
          }

          board[m.row][m.col] = EMPTY;

          if (val > best) best = val;
          if (best > alpha) alpha = best;
          if (beta <= alpha || timedOut) break;
        }
        return best;
      } else {
        let best = Infinity;
        for (let i = 0; i < moves.length; i++) {
          const m = moves[i];
          board[m.row][m.col] = currentColor;

          let val;
          if (m.atk && m.atk.fives > 0) {
            val = -SCORE.FIVE * 10 - depth * 1000;
          } else {
            val = alphaBeta(depth - 1, alpha, beta, true, nextColor);
          }

          board[m.row][m.col] = EMPTY;

          if (val < best) best = val;
          if (best < beta) beta = best;
          if (beta <= alpha || timedOut) break;
        }
        return best;
      }
    }

    const rootMoves = candidates.slice(0, branchLimit);
    let bestMove = rootMoves[0];
    let bestScore = -Infinity;
    let alpha = -Infinity;
    const beta = Infinity;

    for (let i = 0; i < rootMoves.length; i++) {
      const m = rootMoves[i];
      board[m.row][m.col] = aiColor;
      const val = alphaBeta(searchDepth - 1, alpha, beta, false, oppColor);
      board[m.row][m.col] = EMPTY;

      if (timedOut && i > 0) break;

      if (val > bestScore) {
        bestScore = val;
        bestMove = m;
      }
      if (bestScore > alpha) {
        alpha = bestScore;
      }
      if (timedOut) break;
    }

    return { row: bestMove.row, col: bestMove.col };
  }

  const GomokuAI = {
    BOARD_SIZE,
    EMPTY,
    BLACK,
    WHITE,
    checkWin,
    isBoardFull,
    evaluateMovePoint,
    evaluateBoard,
    chooseMove,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = GomokuAI;
  }
  global.GomokuAI = GomokuAI;
})(typeof window !== "undefined" ? window : globalThis);
