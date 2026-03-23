/**
 * ============================================================
 *  SNAKE GAME — script.js
 *  Features: Canvas rendering, requestAnimationFrame loop,
 *  speed scaling, localStorage high score, sound effects,
 *  pause/resume, mobile D-Pad controls, smooth UI transitions
 * ============================================================
 */

/* ============================================================
   1. CONSTANTS & CONFIGURATION
   ============================================================ */
const GRID_SIZE   = 20;   // Number of cells per axis
const CELL_PAD    = 1;    // Visual padding inside each cell (px, logical)

// Speed levels: interval in ms between game ticks
const SPEED_LEVELS = [160, 135, 110, 88, 68];

// Scoring
const POINTS_PER_FOOD = 10;

/* ============================================================
   2. DOM REFERENCES
   ============================================================ */
const canvas         = document.getElementById('game-canvas');
const ctx            = canvas.getContext('2d');
const scoreEl        = document.getElementById('score');
const hiScoreEl      = document.getElementById('hi-score');
const startHiScoreEl = document.getElementById('start-hi-score');
const finalScoreEl   = document.getElementById('final-score');
const finalHiScoreEl = document.getElementById('final-hi-score');
const startScreen    = document.getElementById('start-screen');
const gameoverScreen = document.getElementById('gameover-screen');
const pauseOverlay   = document.getElementById('pause-overlay');
const startBtn       = document.getElementById('start-btn');
const restartBtn     = document.getElementById('restart-btn');
const menuBtn        = document.getElementById('menu-btn');
const pauseBtn       = document.getElementById('pause-btn');
const soundBtn       = document.getElementById('sound-btn');
const speedPips      = document.querySelectorAll('.pip');
const dpadBtns       = document.querySelectorAll('.dpad-btn');

/* ============================================================
   3. AUDIO ENGINE (Web Audio API — no external files needed)
   ============================================================ */
let audioCtx = null;
let soundEnabled = true;

/**
 * Lazily initialise AudioContext on first user gesture
 * (browser policy requires user interaction before audio).
 */
function initAudio() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
}

/**
 * Play a short synthesised beep.
 * @param {number} freq      - Frequency in Hz
 * @param {string} type      - Oscillator type: sine | square | sawtooth | triangle
 * @param {number} duration  - Duration in seconds
 * @param {number} gain      - Volume 0–1
 */
function playTone(freq, type = 'square', duration = 0.08, gain = 0.18) {
  if (!soundEnabled || !audioCtx) return;
  try {
    const osc = audioCtx.createOscillator();
    const env = audioCtx.createGain();
    osc.connect(env);
    env.connect(audioCtx.destination);
    osc.type = type;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    env.gain.setValueAtTime(gain, audioCtx.currentTime);
    env.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    osc.start(audioCtx.currentTime);
    osc.stop(audioCtx.currentTime + duration);
  } catch (e) { /* silently ignore audio errors */ }
}

function playEatSound() {
  playTone(520, 'square', 0.06, 0.18);
  setTimeout(() => playTone(740, 'square', 0.06, 0.14), 55);
}

function playGameOverSound() {
  playTone(300, 'sawtooth', 0.12, 0.2);
  setTimeout(() => playTone(220, 'sawtooth', 0.14, 0.18), 110);
  setTimeout(() => playTone(150, 'sawtooth', 0.22, 0.2),  220);
}

/* ============================================================
   4. GAME STATE
   ============================================================ */
let snake, direction, nextDirection, food;
let score, hiScore, speedLevel;
let gameRunning, gamePaused, gameOver;
let lastTimestamp, tickAccumulator, tickInterval;
let animFrameId = null;

// Particle effects pool
let particles = [];

/** Load high score from localStorage */
function loadHiScore() {
  hiScore = parseInt(localStorage.getItem('snakeHiScore') || '0', 10);
  hiScoreEl.textContent       = hiScore;
  startHiScoreEl.textContent  = hiScore;
}

/** Save high score to localStorage */
function saveHiScore() {
  localStorage.setItem('snakeHiScore', hiScore.toString());
}

/* ============================================================
   5. CANVAS SIZING
   ============================================================ */
/**
 * Resize the canvas to fill its CSS container (square aspect ratio
 * guaranteed by CSS). Called on init and on window resize.
 */
function resizeCanvas() {
  const wrap = document.getElementById('canvas-wrap');
  const size = wrap.clientWidth;
  canvas.width  = size;
  canvas.height = size;
}

/* ============================================================
   6. GAME INITIALISATION
   ============================================================ */
function initGame() {
  resizeCanvas();

  // Place snake in the centre, length 3, moving right
  const mid = Math.floor(GRID_SIZE / 2);
  snake = [
    { x: mid,     y: mid },
    { x: mid - 1, y: mid },
    { x: mid - 2, y: mid },
  ];

  direction     = { x: 1, y: 0 };
  nextDirection = { x: 1, y: 0 };

  score         = 0;
  speedLevel    = 0;
  tickInterval  = SPEED_LEVELS[speedLevel];
  tickAccumulator = 0;
  lastTimestamp  = null;
  gameRunning    = true;
  gamePaused     = false;
  gameOver       = false;
  particles      = [];

  scoreEl.textContent  = 0;
  hiScoreEl.textContent = hiScore;
  updateSpeedPips();

  spawnFood();
  hideGameover();
  hidePause();

  // Start the loop
  if (animFrameId) cancelAnimationFrame(animFrameId);
  animFrameId = requestAnimationFrame(gameLoop);
}

/* ============================================================
   7. FOOD SPAWNING
   ============================================================ */
function spawnFood() {
  let pos;
  do {
    pos = {
      x: Math.floor(Math.random() * GRID_SIZE),
      y: Math.floor(Math.random() * GRID_SIZE),
    };
  } while (snake.some(s => s.x === pos.x && s.y === pos.y));
  food = pos;
}

/* ============================================================
   8. GAME LOOP (requestAnimationFrame + fixed timestep)
   ============================================================ */
/**
 * Main loop. Uses a fixed-timestep accumulator so the snake moves
 * at a deterministic speed regardless of display refresh rate.
 */
function gameLoop(timestamp) {
  if (!gameRunning) return;
  if (gamePaused) {
    // Keep requesting frames so we can resume smoothly
    animFrameId = requestAnimationFrame(gameLoop);
    return;
  }

  // First frame: seed timestamp
  if (!lastTimestamp) lastTimestamp = timestamp;
  const delta = timestamp - lastTimestamp;
  lastTimestamp = timestamp;

  tickAccumulator += delta;

  // Advance game ticks
  while (tickAccumulator >= tickInterval) {
    tickAccumulator -= tickInterval;
    tick();
    if (!gameRunning) break;
  }

  // Render every frame (interpolation could be added here for ultra-smooth movement)
  render();
  updateParticles();
  renderParticles();

  if (gameRunning) {
    animFrameId = requestAnimationFrame(gameLoop);
  }
}

/* ============================================================
   9. GAME TICK (movement, collision, scoring)
   ============================================================ */
function tick() {
  // Commit the queued direction
  direction = { ...nextDirection };

  // New head position
  const head = {
    x: snake[0].x + direction.x,
    y: snake[0].y + direction.y,
  };

  // --- Wall collision ---
  if (head.x < 0 || head.x >= GRID_SIZE || head.y < 0 || head.y >= GRID_SIZE) {
    endGame();
    return;
  }

  // --- Self collision ---
  if (snake.some(s => s.x === head.x && s.y === head.y)) {
    endGame();
    return;
  }

  // Move snake: add head
  snake.unshift(head);

  // --- Food collision ---
  if (head.x === food.x && head.y === food.y) {
    score += POINTS_PER_FOOD;
    scoreEl.textContent = score;
    animScoreBump(scoreEl);

    // Update high score
    if (score > hiScore) {
      hiScore = score;
      hiScoreEl.textContent = hiScore;
      animScoreBump(hiScoreEl);
      saveHiScore();
    }

    // Spawn particles at food location
    spawnParticles(food.x, food.y);

    // Increase speed every 50 points, up to max level
    const newLevel = Math.min(
      Math.floor(score / 50),
      SPEED_LEVELS.length - 1
    );
    if (newLevel !== speedLevel) {
      speedLevel   = newLevel;
      tickInterval = SPEED_LEVELS[speedLevel];
      updateSpeedPips();
    }

    playEatSound();
    spawnFood();
    // Don't remove tail — snake grows
  } else {
    // Remove tail
    snake.pop();
  }
}

/* ============================================================
   10. RENDERING
   ============================================================ */
function cellSize() {
  return canvas.width / GRID_SIZE;
}

function render() {
  const cs = cellSize();
  const w  = canvas.width;
  const h  = canvas.height;

  // --- Background ---
  ctx.fillStyle = '#050a0e';
  ctx.fillRect(0, 0, w, h);

  // --- Grid lines ---
  ctx.strokeStyle = 'rgba(0,229,255,0.04)';
  ctx.lineWidth   = 0.5;
  for (let i = 0; i <= GRID_SIZE; i++) {
    ctx.beginPath();
    ctx.moveTo(i * cs, 0);
    ctx.lineTo(i * cs, h);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i * cs);
    ctx.lineTo(w, i * cs);
    ctx.stroke();
  }

  // --- Food ---
  renderFood(cs);

  // --- Snake ---
  renderSnake(cs);
}

/** Draw food as a glowing diamond/circle */
function renderFood(cs) {
  const fx = food.x * cs + cs / 2;
  const fy = food.y * cs + cs / 2;
  const r  = cs * 0.32;

  // Glow halo
  const grd = ctx.createRadialGradient(fx, fy, 0, fx, fy, cs * 0.7);
  grd.addColorStop(0, 'rgba(255,59,92,0.35)');
  grd.addColorStop(1, 'rgba(255,59,92,0)');
  ctx.fillStyle = grd;
  ctx.fillRect(food.x * cs, food.y * cs, cs, cs);

  // Core circle
  ctx.save();
  ctx.shadowColor = '#ff3b5c';
  ctx.shadowBlur  = 14;
  ctx.beginPath();
  ctx.arc(fx, fy, r, 0, Math.PI * 2);
  ctx.fillStyle = '#ff3b5c';
  ctx.fill();

  // Shine
  ctx.beginPath();
  ctx.arc(fx - r * 0.28, fy - r * 0.28, r * 0.35, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fill();
  ctx.restore();
}

/** Draw each snake segment with rounded rects and head eyes */
function renderSnake(cs) {
  const pad = cs * 0.1;
  const seg = cs - pad * 2;
  const rad = cs * 0.22;

  snake.forEach((s, i) => {
    const x = s.x * cs + pad;
    const y = s.y * cs + pad;

    if (i === 0) {
      // Head
      ctx.save();
      ctx.shadowColor = '#00ff88';
      ctx.shadowBlur  = 18;
      ctx.fillStyle   = '#00ff88';
      roundRect(ctx, x, y, seg, seg, rad);
      ctx.fill();
      ctx.restore();

      // Eyes
      drawSnakeEyes(s, cs);
    } else {
      // Body — fades slightly toward tail
      const alpha = Math.max(0.45, 1 - (i / snake.length) * 0.55);
      ctx.save();
      ctx.shadowColor = `rgba(0,201,106,${alpha * 0.6})`;
      ctx.shadowBlur  = 8;
      ctx.fillStyle   = `rgba(0,201,106,${alpha})`;
      roundRect(ctx, x, y, seg, seg, rad * 0.85);
      ctx.fill();
      ctx.restore();

      // Subtle inner highlight
      ctx.save();
      ctx.fillStyle = `rgba(0,255,136,${alpha * 0.2})`;
      roundRect(ctx, x + 2, y + 2, seg - 4, (seg - 4) * 0.4, rad * 0.5);
      ctx.fill();
      ctx.restore();
    }
  });
}

/** Draw two white eye dots on the snake head */
function drawSnakeEyes(headCell, cs) {
  const cx = headCell.x * cs + cs / 2;
  const cy = headCell.y * cs + cs / 2;
  const er = cs * 0.09;  // eye radius
  const off = cs * 0.18; // offset from centre

  // Determine eye positions based on direction
  let e1, e2;
  if (direction.x === 1) {       // right
    e1 = { x: cx + off, y: cy - off };
    e2 = { x: cx + off, y: cy + off };
  } else if (direction.x === -1) { // left
    e1 = { x: cx - off, y: cy - off };
    e2 = { x: cx - off, y: cy + off };
  } else if (direction.y === -1) { // up
    e1 = { x: cx - off, y: cy - off };
    e2 = { x: cx + off, y: cy - off };
  } else {                         // down
    e1 = { x: cx - off, y: cy + off };
    e2 = { x: cx + off, y: cy + off };
  }

  ctx.fillStyle = '#031a0e';
  [e1, e2].forEach(e => {
    ctx.beginPath();
    ctx.arc(e.x, e.y, er, 0, Math.PI * 2);
    ctx.fill();
  });
}

/** Helper: draw a rounded rectangle path */
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y,     x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h,     x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y,         x + r, y);
  ctx.closePath();
}

/* ============================================================
   11. PARTICLE SYSTEM
   ============================================================ */
function spawnParticles(gx, gy) {
  const cs  = cellSize();
  const cx  = gx * cs + cs / 2;
  const cy  = gy * cs + cs / 2;
  const N   = 10;

  for (let i = 0; i < N; i++) {
    const angle = (Math.PI * 2 * i) / N + Math.random() * 0.4;
    const speed = cs * (0.06 + Math.random() * 0.08);
    particles.push({
      x:    cx,
      y:    cy,
      vx:   Math.cos(angle) * speed,
      vy:   Math.sin(angle) * speed,
      life: 1,
      size: cs * (0.06 + Math.random() * 0.08),
      color: Math.random() > 0.5 ? '#ff3b5c' : '#ffd600',
    });
  }
}

function updateParticles() {
  particles = particles.filter(p => {
    p.x    += p.vx;
    p.y    += p.vy;
    p.vx   *= 0.88;
    p.vy   *= 0.88;
    p.life -= 0.06;
    return p.life > 0;
  });
}

function renderParticles() {
  particles.forEach(p => {
    ctx.save();
    ctx.globalAlpha  = p.life;
    ctx.shadowColor  = p.color;
    ctx.shadowBlur   = 8;
    ctx.fillStyle    = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  });
}

/* ============================================================
   12. END GAME
   ============================================================ */
function endGame() {
  gameRunning = false;
  gameOver    = true;
  playGameOverSound();

  // Show game-over screen after a brief delay
  setTimeout(() => {
    finalScoreEl.textContent   = score;
    finalHiScoreEl.textContent = hiScore;

    // Add "NEW BEST" label if applicable
    const existingFlash = gameoverScreen.querySelector('.new-best-flash');
    if (existingFlash) existingFlash.remove();
    if (score >= hiScore && score > 0) {
      const flash = document.createElement('div');
      flash.className   = 'new-best-flash';
      flash.textContent = '★ NEW BEST ★';
      const card = gameoverScreen.querySelector('.overlay-card');
      card.insertBefore(flash, finalHiScoreEl.closest('.result-row').nextSibling);
    }

    showGameover();
  }, 400);
}

/* ============================================================
   13. PAUSE / RESUME
   ============================================================ */
function togglePause() {
  if (!gameRunning || gameOver) return;
  gamePaused = !gamePaused;

  if (gamePaused) {
    showPause();
    pauseBtn.textContent = '▶ RESUME';
    pauseBtn.classList.add('active');
  } else {
    hidePause();
    pauseBtn.textContent = '⏸ PAUSE';
    pauseBtn.classList.remove('active');
    lastTimestamp = null; // Reset so delta doesn't spike on resume
  }
}

function showPause()  { pauseOverlay.classList.add('visible'); }
function hidePause()  { pauseOverlay.classList.remove('visible'); }

/* ============================================================
   14. SCREEN MANAGEMENT
   ============================================================ */
function showStart() {
  startHiScoreEl.textContent = hiScore;
  startScreen.classList.add('active');
}

function hideStart() {
  startScreen.classList.remove('active');
}

function showGameover() {
  gameoverScreen.classList.add('active');
}

function hideGameover() {
  gameoverScreen.classList.remove('active');
}

/* ============================================================
   15. UI HELPERS
   ============================================================ */
function updateSpeedPips() {
  speedPips.forEach((pip, i) => {
    pip.classList.toggle('active', i <= speedLevel);
  });
}

/** Briefly scale the score element for a 'bump' animation */
function animScoreBump(el) {
  el.classList.remove('score-bump');
  void el.offsetWidth; // force reflow to restart animation
  el.classList.add('score-bump');
}

/* ============================================================
   16. INPUT HANDLING
   ============================================================ */
const DIR_MAP = {
  ArrowUp:    { x: 0,  y: -1 },
  ArrowDown:  { x: 0,  y:  1 },
  ArrowLeft:  { x: -1, y:  0 },
  ArrowRight: { x: 1,  y:  0 },
  w:          { x: 0,  y: -1 },
  s:          { x: 0,  y:  1 },
  a:          { x: -1, y:  0 },
  d:          { x: 1,  y:  0 },
};

const DPAD_MAP = {
  UP:    { x: 0,  y: -1 },
  DOWN:  { x: 0,  y:  1 },
  LEFT:  { x: -1, y:  0 },
  RIGHT: { x: 1,  y:  0 },
};

/** Queue a direction change — prevent 180° reversals */
function setDirection(newDir) {
  if (!gameRunning || gamePaused) return;
  // Prevent reversing directly into self
  if (newDir.x === -direction.x && newDir.y === -direction.y) return;
  nextDirection = newDir;
}

document.addEventListener('keydown', e => {
  // Start game on Enter/Space from start screen
  if (startScreen.classList.contains('active')) {
    if (e.code === 'Enter' || e.code === 'Space') { hideStart(); initGame(); }
    return;
  }

  // Pause
  if (e.key === 'p' || e.key === 'P') {
    e.preventDefault();
    togglePause();
    return;
  }

  // Movement
  const dir = DIR_MAP[e.key];
  if (dir) {
    e.preventDefault(); // prevent page scroll
    initAudio();
    setDirection(dir);
  }
});

// D-Pad buttons
dpadBtns.forEach(btn => {
  btn.addEventListener('touchstart', e => {
    e.preventDefault();
    initAudio();
    const dir = DPAD_MAP[btn.dataset.dir];
    if (dir) setDirection(dir);
  }, { passive: false });

  btn.addEventListener('mousedown', () => {
    initAudio();
    const dir = DPAD_MAP[btn.dataset.dir];
    if (dir) setDirection(dir);
  });
});

// Swipe detection on canvas
let touchStartX = 0;
let touchStartY = 0;

canvas.addEventListener('touchstart', e => {
  touchStartX = e.touches[0].clientX;
  touchStartY = e.touches[0].clientY;
  e.preventDefault();
}, { passive: false });

canvas.addEventListener('touchend', e => {
  const dx = e.changedTouches[0].clientX - touchStartX;
  const dy = e.changedTouches[0].clientY - touchStartY;
  const absDx = Math.abs(dx);
  const absDy = Math.abs(dy);

  if (Math.max(absDx, absDy) < 15) return; // ignore taps

  initAudio();
  if (absDx > absDy) {
    setDirection(dx > 0 ? DPAD_MAP.RIGHT : DPAD_MAP.LEFT);
  } else {
    setDirection(dy > 0 ? DPAD_MAP.DOWN : DPAD_MAP.UP);
  }
  e.preventDefault();
}, { passive: false });

/* ============================================================
   17. BUTTON EVENT LISTENERS
   ============================================================ */
startBtn.addEventListener('click', () => {
  initAudio();
  hideStart();
  initGame();
});

restartBtn.addEventListener('click', () => {
  initAudio();
  hideGameover();
  initGame();
});

menuBtn.addEventListener('click', () => {
  hideGameover();
  if (animFrameId) cancelAnimationFrame(animFrameId);
  gameRunning = false;
  showStart();
});

pauseBtn.addEventListener('click', () => {
  initAudio();
  togglePause();
});

soundBtn.addEventListener('click', () => {
  initAudio();
  soundEnabled = !soundEnabled;
  soundBtn.textContent  = soundEnabled ? '🔊 SOUND' : '🔇 SOUND';
  soundBtn.classList.toggle('active', !soundEnabled);
});

/* ============================================================
   18. RESPONSIVE RESIZE
   ============================================================ */
window.addEventListener('resize', () => {
  resizeCanvas();
  // Re-render the current frame so the canvas doesn't go blank
  if (gameRunning && !gamePaused) {
    render();
    renderParticles();
  }
});

/* ============================================================
   19. BOOT
   ============================================================ */
loadHiScore();
showStart();
