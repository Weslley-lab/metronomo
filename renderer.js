/*
  Metrônomo Timer
  - Scheduler com lookahead para maior precisão (WebAudio)
  - Editor de célula rítmica em grade (Forte/Fraco/Pausa)
  - Timer (contagem regressiva) que interrompe automaticamente
*/

// ---------- Utils ----------
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const pad2 = (n) => String(n).padStart(2, '0');

function msToClock(ms) {
  const s = Math.ceil(ms / 1000);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${pad2(m)}:${pad2(r)}`;
}

function copyToClipboard(text) {
  navigator.clipboard?.writeText(text).catch(() => {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  });
}

// ---------- State persistence ----------
const STORAGE_KEY = 'metronomo_timer_v1';

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

// ---------- DOM ----------
const el = {
  statusPill: document.getElementById('statusPill'),
  bpm: document.getElementById('bpm'),
  bpmRange: document.getElementById('bpmRange'),

  // volume (knob + hidden range)
  volume: document.getElementById('volume'),
  volumeKnob: document.getElementById('volumeKnob'),
  volumeLabel: document.getElementById('volumeLabel'),

  tsNum: document.getElementById('tsNum'),
  tsDen: document.getElementById('tsDen'),
  resolution: document.getElementById('resolution'),
  sound: document.getElementById('sound'),
  theme: document.getElementById('theme'),

  timerEnabled: document.getElementById('timerEnabled'),
  timerStatus: document.getElementById('timerStatus'),
  intervalStatus: document.getElementById('intervalStatus'),
  timerMode: document.getElementById('timerMode'), // legacy
  intervalEnabled: document.getElementById('intervalEnabled'),
  breakMin: document.getElementById('breakMin'),
  breakSec: document.getElementById('breakSec'),
  cycles: document.getElementById('cycles'),
  durationMin: document.getElementById('durationMin'),
  durationSec: document.getElementById('durationSec'),
    timerPreset3: document.getElementById('timerPreset3'),
  timerPreset5: document.getElementById('timerPreset5'),
  timerPreset10: document.getElementById('timerPreset10'),
  timerPreset20: document.getElementById('timerPreset20'),
timerInput: document.getElementById('timerInput'),
  timerNote: document.getElementById('timerNote'),

  startStop: document.getElementById('startStop'),
  tap: document.getElementById('tap'),
  toggleSettings: document.getElementById('toggleSettings'),

  patternGrid: document.getElementById('patternGrid'),
  patternText: document.getElementById('patternText'),
  copyPattern: document.getElementById('copyPattern'),
  resetPattern: document.getElementById('resetPattern'),
  meterMeta: document.getElementById('meterMeta')
};


// ---------- Theme ----------
let currentTheme = 'cyber';

function applyTheme(theme) {
  const t = (theme || 'cyber').toString();
  currentTheme = t;
  document.documentElement.dataset.theme = t;
  if (el.theme) el.theme.value = t;
}

// ---------- FX (flash / pulse) ----------
const fxEl = {
  flash: document.getElementById('fxFlash')
};

function triggerFlash(kind = 'weak') {
  const node = fxEl.flash;
  if (!node) return;

  // Theme-aware presets (hue/opacity/scale)
  const presetsByTheme = {
    cyber: {
      weak:   {h:168, o:0.20, s:1.00},
      strong: {h:305, o:0.30, s:1.06},
      start:  {h:160, o:0.24, s:1.03},
      stop:   {h:10,  o:0.16, s:1.00},
      break:  {h:78,  o:0.18, s:1.02},
      work:   {h:168, o:0.20, s:1.02},
      done:   {h:126, o:0.22, s:1.04},
    },
    apple: {
      weak:   {h:206, o:0.14, s:1.00},
      strong: {h:330, o:0.18, s:1.04},
      start:  {h:210, o:0.14, s:1.02},
      stop:   {h:0,   o:0.10, s:1.00},
      break:  {h:45,  o:0.12, s:1.01},
      work:   {h:210, o:0.12, s:1.01},
      done:   {h:135, o:0.12, s:1.02},
    },
    mono: {
      weak:   {h:0,   o:0.08, s:1.00},
      strong: {h:0,   o:0.10, s:1.02},
      start:  {h:0,   o:0.10, s:1.01},
      stop:   {h:0,   o:0.08, s:1.00},
      break:  {h:0,   o:0.08, s:1.00},
      work:   {h:0,   o:0.08, s:1.00},
      done:   {h:0,   o:0.10, s:1.02},
    },
    'mono-cyan': {
      weak:   {h:188, o:0.10, s:1.00},
      strong: {h:196, o:0.14, s:1.03},
      start:  {h:188, o:0.12, s:1.02},
      stop:   {h:0,   o:0.08, s:1.00},
      break:  {h:206, o:0.10, s:1.01},
      work:   {h:188, o:0.10, s:1.01},
      done:   {h:150, o:0.10, s:1.02},
    },
    'mono-magenta': {
      weak:   {h:300, o:0.10, s:1.00},
      strong: {h:312, o:0.14, s:1.03},
      start:  {h:300, o:0.12, s:1.02},
      stop:   {h:0,   o:0.08, s:1.00},
      break:  {h:260, o:0.10, s:1.01},
      work:   {h:300, o:0.10, s:1.01},
      done:   {h:120, o:0.10, s:1.02},
    },
    'mono-lime': {
      weak:   {h:118, o:0.10, s:1.00},
      strong: {h:126, o:0.14, s:1.03},
      start:  {h:118, o:0.12, s:1.02},
      stop:   {h:0,   o:0.08, s:1.00},
      break:  {h:78,  o:0.10, s:1.01},
      work:   {h:118, o:0.10, s:1.01},
      done:   {h:150, o:0.10, s:1.02},
    },
    warm: {
      weak:   {h:32,  o:0.14, s:1.00},
      strong: {h:18,  o:0.18, s:1.04},
      start:  {h:34,  o:0.14, s:1.02},
      stop:   {h:0,   o:0.10, s:1.00},
      break:  {h:40,  o:0.14, s:1.01},
      work:   {h:34,  o:0.12, s:1.01},
      done:   {h:110, o:0.12, s:1.02},
    },
  };

  const themePresets = presetsByTheme[currentTheme] || presetsByTheme.cyber;
  const p = themePresets[kind] || themePresets.weak;

  node.style.setProperty('--fx-hue', String(p.h));
  node.style.setProperty('--fx-opacity', String(p.o));
  node.style.setProperty('--fx-scale', String(p.s));

  node.classList.remove('on');
  void node.offsetWidth;
  node.classList.add('on');
}


function scheduleFlash(kindInt, time) {
  if (!audioCtx) return;
  const delay = Math.max(0, (time - audioCtx.currentTime) * 1000);
  const k = kindInt === 2 ? 'strong' : 'weak';
  window.setTimeout(() => triggerFlash(k), delay);
}


// ---------- Pattern FX (playhead on rhythm grid) ----------
let stepButtons = [];
let visualNonce = 0;
let activeStepBtn = null;

function clearPatternPlayhead() {
  try {
    if (activeStepBtn) activeStepBtn.classList.remove('is-current', 'pulse', 'pulseBeat', 'pulseBar');
    activeStepBtn = null;
    for (const b of stepButtons) {
      if (!b) continue;
      b.classList.remove('is-current', 'pulse', 'pulseBeat', 'pulseBar');
    }
  } catch {
    // ignore
  }
}

function pulseHuesByTheme() {
  // Keep coherence with triggerFlash presets (strong/weak), plus a neutral hue for subdivisões.
  const byTheme = {
    cyber:        { strong: 305, weak: 168, sub: 190 },
    apple:        { strong: 330, weak: 206, sub: 210 },
    mono:         { strong: 0,   weak: 0,   sub: 0   },
    'mono-cyan':  { strong: 196, weak: 188, sub: 206 },
    'mono-magenta':{ strong: 312, weak: 300, sub: 260 },
    'mono-lime':  { strong: 126, weak: 118, sub: 78  },
    warm:         { strong: 18,  weak: 32,  sub: 34  },
  };
  return byTheme[currentTheme] || byTheme.cyber;
}

function triggerPatternStepVisual(stepIndex, kindInt, nonce) {
  if (nonce !== visualNonce) return;
  if (!isRunning) return;
  if (phase === 'break') return;

  const btn = stepButtons[stepIndex];
  if (!btn) return;

  // Define contexto métrico (compasso/tempo/subdivisão)
  const beatIndex = Math.floor(stepIndex / stepsPerBeat);
  const isBeatStart = (stepIndex % stepsPerBeat) === 0;
  const isBarStart = isBeatStart && beatIndex === 0;

  const hues = pulseHuesByTheme();

  // Prioridade de cor:
  // 1) Compasso (1º tempo) -> strong
  // 2) Início de tempo -> weak
  // 3) Subdivisão -> sub (varia suavemente por tempo)
  let hue = isBarStart ? hues.strong : (isBeatStart ? hues.weak : (hues.sub + (beatIndex * 14)) % 360);

  // Se o usuário marcou F/f, a cor também respeita o tipo do clique
  if (kindInt === 2) hue = hues.strong;
  else if (kindInt === 1) hue = hues.weak;

  // Opacidade: clique > pausa
  const alpha = kindInt === 0 ? 0.16 : (kindInt === 2 ? 0.34 : 0.24);

  // Move playhead
  if (activeStepBtn && activeStepBtn !== btn) {
    activeStepBtn.classList.remove('is-current');
  }
  btn.classList.add('is-current');
  activeStepBtn = btn;

  // Pulse (re-trigger animation)
  btn.style.setProperty('--play-hue', String(hue));
  btn.style.setProperty('--play-alpha', String(alpha));

  btn.classList.remove('pulse', 'pulseBeat', 'pulseBar');
  void btn.offsetWidth; // restart animation
  btn.classList.add('pulse');
  if (isBeatStart) btn.classList.add('pulseBeat');
  if (isBarStart) btn.classList.add('pulseBar');

  window.setTimeout(() => {
    // Evita sujar estado se já mudou de execução
    if (nonce !== visualNonce) return;
    btn.classList.remove('pulse', 'pulseBeat', 'pulseBar');
  }, 220);
}

function schedulePatternStepVisual(stepIndex, kindInt, time, nonce) {
  if (!audioCtx) return;
  const delay = Math.max(0, (time - audioCtx.currentTime) * 1000);
  window.setTimeout(() => triggerPatternStepVisual(stepIndex, kindInt, nonce), delay);
}


function isTimerEnabled() {
  if (el.timerEnabled) return Boolean(el.timerEnabled.checked);
  if (el.timerMode) return el.timerMode.value === 'timed';
  return true;
}

function setTimerEnabled(on) {
  const v = Boolean(on);
  if (el.timerEnabled) el.timerEnabled.checked = v;
  if (el.timerMode) el.timerMode.value = v ? 'timed' : 'infinite';
  updateToggleStatuses();
}

function updateToggleStatuses() {
  if (el.timerStatus) el.timerStatus.textContent = isTimerEnabled() ? 'Timer ligado' : 'Timer desligado';
  if (el.intervalStatus) {
    const on = Boolean(el.intervalEnabled?.checked);
    el.intervalStatus.textContent = on ? 'Intervalo ligado' : 'Intervalo desligado';
  }
}

// ---------- Audio scheduler (WebAudio) ----------
let audioCtx = null;
let masterGain = null;
let isRunning = false;

let currentStep = 0;
let nextNoteTime = 0;
let schedulerTimer = null;

const lookaheadMs = 25;
const scheduleAheadTime = 0.12;

// Pattern encoding:
// 2 = forte, 1 = fraco, 0 = pausa
let pattern = [];
let stepsPerBeat = 2;
let beatsPerBar = 4;
let beatUnit = 4;

function ensureAudio() {
  if (audioCtx) return;
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  masterGain = audioCtx.createGain();
  masterGain.gain.value = Number(el.volume.value);
  masterGain.connect(audioCtx.destination);
}


function updateKnobFromVolume() {
  const raw = Number(el.volume.value);
  const v = clamp(Number.isFinite(raw) ? raw : 0.7, 0, 1);
  const angle = -135 + (v * 270);
  const fill = v * 270;
  if (el.volumeKnob) {
    el.volumeKnob.style.setProperty('--fill', `${fill}deg`);
    el.volumeKnob.style.setProperty('--angle', `${angle}deg`);
    el.volumeKnob.style.setProperty('--pct', String(v));
    el.volumeKnob.setAttribute('aria-valuenow', String(Math.round(v * 100)));
  }
  if (el.volumeLabel) el.volumeLabel.textContent = `${Math.round(v * 100)}%`;
}

function setVolumeValue(v) {
  const vv = clamp(Number(v) || 0, 0, 1);
  el.volume.value = String(vv);
  if (audioCtx && masterGain) masterGain.gain.value = vv;
  updateKnobFromVolume();
  persist();
}

function initVolumeKnob() {
  updateKnobFromVolume();

  // manter compatibilidade: se alguém alterar o input range (mesmo escondido)
  el.volume.addEventListener('input', () => {
    setVolumeValue(el.volume.value);
  });

  if (!el.volumeKnob) return;

  let dragging = false;

  const setFromPointer = (e) => {
    const rect = el.volumeKnob.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    const dx = e.clientX - cx;
    const dy = e.clientY - cy;

    // Ângulo com 0° no topo. Normaliza para [-180, 180] para permitir atingir -135 (0%).
    let deg = (Math.atan2(dy, dx) * 180 / Math.PI) + 90;
    if (deg > 180) deg -= 360;
    if (deg < -180) deg += 360;
    const clamped = clamp(deg, -135, 135);
    const value = (clamped + 135) / 270;

    setVolumeValue(value);
  };

  el.volumeKnob.addEventListener('pointerdown', (e) => {
    dragging = true;
    el.volumeKnob.setPointerCapture?.(e.pointerId);
    setFromPointer(e);
  });

  el.volumeKnob.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    setFromPointer(e);
  });

  const stopDrag = (e) => {
    dragging = false;
    try { el.volumeKnob.releasePointerCapture?.(e.pointerId); } catch {}
  };

  el.volumeKnob.addEventListener('pointerup', stopDrag);
  el.volumeKnob.addEventListener('pointercancel', stopDrag);

  // Wheel (ajuste fino)
  el.volumeKnob.addEventListener('wheel', (e) => {
    e.preventDefault();
    const step = e.deltaY < 0 ? 0.02 : -0.02;
    setVolumeValue(Number(el.volume.value) + step);
  }, { passive: false });

  // Teclado
  el.volumeKnob.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      setVolumeValue(Number(el.volume.value) + 0.02);
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      setVolumeValue(Number(el.volume.value) - 0.02);
    }
    if (e.key === 'Home') {
      e.preventDefault();
      setVolumeValue(0);
    }
    if (e.key === 'End') {
      e.preventDefault();
      setVolumeValue(1);
    }
  });
}


function secondsPerBeat() {
  // BPM sempre refere-se ao "quarter note". Ajuste caso beatUnit != 4
  const bpm = clamp(Number(el.bpm.value) || 120, 20, 300);
  const quarter = 60 / bpm;
  // se o denominador for 8, um beat é uma colcheia (metade da semínima)
  const beatFactor = 4 / beatUnit;
  return quarter * beatFactor;
}

function stepIntervalSec() {
  // stepsPerBeat subdivide a batida
  return secondsPerBeat() / stepsPerBeat;
}

function clickSound(kind, time) {
  // kind: 2 forte, 1 fraco
  const sound = el.sound.value;
  const vol = Number(el.volume.value);

  if (!audioCtx || !masterGain) return;

  if (sound === 'click') {
    // Transiente curto (noise burst)
    const bufferSize = 256;
    const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (i / bufferSize) * 0.9;
    }
    const src = audioCtx.createBufferSource();
    src.buffer = buffer;

    const gain = audioCtx.createGain();
    const base = kind === 2 ? 1.0 : 0.65;
    const g = vol * base;

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(g, time + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.03);

    src.connect(gain);
    gain.connect(masterGain);
    src.start(time);
    src.stop(time + 0.05);
    return;
  }

  // Oscillator (sine or wood)
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();

  const strong = kind === 2;
  const freq = sound === 'wood'
    ? (strong ? 900 : 650)
    : (strong ? 1200 : 850);

  osc.type = sound === 'wood' ? 'triangle' : 'sine';
  osc.frequency.setValueAtTime(freq, time);

  const base = strong ? 1.0 : 0.6;
  const g = vol * base;

  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime(g, time + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.05);

  osc.connect(gain);
  gain.connect(masterGain);

  osc.start(time);
  osc.stop(time + 0.06);
}

function scheduleStep(stepIndex, time) {
  const kind = pattern[stepIndex] || 0;

  // Visualização no grid (sempre, inclusive em pausas)
  schedulePatternStepVisual(stepIndex, kind, time, visualNonce);

  // Áudio/flash apenas quando não for pausa
  if (kind === 0) return;
  clickSound(kind, time);
  scheduleFlash(kind, time);
}

function nextStep() {
  nextNoteTime += stepIntervalSec();
  currentStep = (currentStep + 1) % pattern.length;
}

function schedulerTick() {
  if (!audioCtx) return;
  while (nextNoteTime < audioCtx.currentTime + scheduleAheadTime) {
    scheduleStep(currentStep, nextNoteTime);
    nextStep();
  }
}

function startScheduler() {
  schedulerTimer = window.setInterval(schedulerTick, lookaheadMs);
}

function stopScheduler() {
  if (schedulerTimer) window.clearInterval(schedulerTimer);
  schedulerTimer = null;
}


// ---------- Timer (com intervalos tipo Pomodoro) ----------
let timerDisplayId = null;

// modo simples (sem intervalos)
let timerEndEpochMs = 0;

// modo intervalado
let intervalModeActive = false;
let phase = 'idle'; // 'work' | 'break' | 'idle'
let phaseEndEpochMs = 0;
let workDurationMs = 0;
let breakDurationMs = 0;
let cyclesLeft = 0;
let cyclesTotal = 0;

function durationMsFromUI() {
  // "trabalho" (metronomo tocando)
  const min = clamp(Number(el.durationMin.value) || 0, 0, 60);
  let sec = clamp(Number(el.durationSec.value) || 0, 0, 59);
  if (min >= 60) sec = 0; // 60:00 máximo
  return (min * 60 + sec) * 1000;
}

function breakMsFromUI() {
  // "intervalo" (metronomo parado)
  const min = clamp(Number(el.breakMin?.value) || 0, 0, 60);
  let sec = clamp(Number(el.breakSec?.value) || 0, 0, 59);
  if (min >= 60) sec = 0; // 60:00 máximo
  return (min * 60 + sec) * 1000;
}

function cyclesFromUI() {
  // quantidade de ciclos (trabalho + intervalo). Mantemos simples (>=1).
  const raw = Number(el.cycles?.value);
  const v = clamp(Number.isFinite(raw) ? Math.floor(raw) : 1, 1, 99);
  if (el.cycles) el.cycles.value = String(v);
  return v;
}

function parseClockToMs(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  if (s === '—' || s.toLowerCase() === 'inf' || s === '∞') return null;

  // aceita "MM:SS", "M:SS", "MMSS" e também apenas "MM"
  if (s.includes(':')) {
    const [mRaw, sRaw] = s.split(':', 2);
    const m = Number(mRaw);
    const sec = Number(sRaw);
    if (!Number.isFinite(m) || !Number.isFinite(sec)) return null;

    let total = Math.max(0, Math.round(m) * 60 + Math.round(sec));
    total = clamp(total, 0, 3600);
    return total * 1000;
  }

  // apenas dígitos
  const digits = s.replace(/[^\d]/g, '');
  if (!digits) return null;

  if (digits.length <= 2) {
    // "25" => 25 minutos
    const m = Number(digits);
    if (!Number.isFinite(m)) return null;
    return clamp(Math.max(0, Math.round(m) * 60), 0, 3600) * 1000;
  }

  // "1250" => 12:50 (últimos 2 = segundos)
  const m = Number(digits.slice(0, -2));
  const sec = Number(digits.slice(-2));
  if (!Number.isFinite(m) || !Number.isFinite(sec)) return null;

  let total = Math.max(0, Math.round(m) * 60 + Math.round(sec));
  total = clamp(total, 0, 3600);
  return total * 1000;
}

function setTimerUIEnabled(enabled) {
  const disable = !enabled;
  if (el.timerEnabled) el.timerEnabled.disabled = disable;
  if (el.timerMode) el.timerMode.disabled = disable; // legacy
  el.durationMin.disabled = disable;
  el.durationSec.disabled = disable;
  el.timerInput.disabled = disable;

  el.timerPreset3 && (el.timerPreset3.disabled = disable);
  el.timerPreset5 && (el.timerPreset5.disabled = disable);
  el.timerPreset10 && (el.timerPreset10.disabled = disable);
  el.timerPreset20 && (el.timerPreset20.disabled = disable);

  if (el.intervalEnabled) el.intervalEnabled.disabled = disable;
  if (el.breakMin) el.breakMin.disabled = disable;
  if (el.breakSec) el.breakSec.disabled = disable;
  if (el.cycles) el.cycles.disabled = disable;
}

function setTimerInputValue(value) {
  // evita “brigar” com o usuário enquanto digita
  if (document.activeElement === el.timerInput) return;
  el.timerInput.value = value;
}

function setPhaseUI(nextPhase) {
  phase = nextPhase;

  if (!isRunning) return;

  if (phase === 'break') {
    el.statusPill.textContent = 'Intervalo';
    el.statusPill.classList.add('running');
    el.statusPill.classList.add('break');
  } else {
    el.statusPill.textContent = 'Tocando';
    el.statusPill.classList.add('running');
    el.statusPill.classList.remove('break');
  }
}

function updateIntervalControlsAvailability() {
  const timed = isTimerEnabled();
  const enable = timed; // só faz sentido com timer ligado
  if (!enable && el.intervalEnabled) el.intervalEnabled.checked = false;
  if (el.intervalEnabled) el.intervalEnabled.disabled = !enable || isRunning;
  if (el.breakMin) el.breakMin.disabled = !enable || isRunning || !el.intervalEnabled?.checked;
  if (el.breakSec) el.breakSec.disabled = !enable || isRunning || !el.intervalEnabled?.checked;
  if (el.cycles) el.cycles.disabled = !enable || isRunning || !el.intervalEnabled?.checked;
  updateToggleStatuses();
}

function updateTimerHint() {
  const timed = isTimerEnabled();

  if (!timed) {
    setTimerInputValue('—');
    el.timerInput.readOnly = true;
    el.timerNote.textContent = 'Sem limite de tempo.';
    updateIntervalControlsAvailability();
    persist();
    return;
  }

  // timed
  el.timerInput.readOnly = isRunning; // durante execução vira apenas um display

  // clamp trabalho
  const minUI = clamp(Number(el.durationMin.value) || 0, 0, 60);
  el.durationMin.value = String(minUI);
  if (minUI >= 60) el.durationSec.value = '0';

  // clamp intervalo
  if (el.breakMin && el.breakSec) {
    const bMin = clamp(Number(el.breakMin.value) || 0, 0, 60);
    el.breakMin.value = String(bMin);
    if (bMin >= 60) el.breakSec.value = '0';
    el.breakSec.value = String(clamp(Number(el.breakSec.value) || 0, 0, 59));
  }

  const ms = durationMsFromUI();
  const intervalsOn = Boolean(el.intervalEnabled?.checked);
  const bms = intervalsOn ? breakMsFromUI() : 0;

  if (ms <= 0) {
    el.timerNote.textContent = 'Defina uma duração (min/seg) ou digite MM:SS.';
    setTimerInputValue('00:00');
  } else {
    if (intervalsOn && bms > 0) {
      const cyc = cyclesFromUI();
      el.timerNote.textContent = `Ciclo: ${msToClock(ms)} tocando + ${msToClock(bms)} intervalo • ${cyc}x.`;
    } else {
      el.timerNote.textContent = 'O timer começa junto com o metrônomo.';
    }
    setTimerInputValue(msToClock(ms));
  }

  updateIntervalControlsAvailability();
  persist();
}

function startTimerControllerIfNeeded() {
  intervalModeActive = false;
  phase = 'idle';

  // durante execução, sempre exibe como display
  el.timerInput.readOnly = true;

  const timed = isTimerEnabled();

  if (!timed) {
    el.timerInput.value = '—';
    el.timerNote.textContent = 'Sem limite de tempo.';
    updateIntervalControlsAvailability();
    return;
  }

  const ms = durationMsFromUI();
  if (ms <= 0) {
    el.timerInput.value = '00:00';
    el.timerInput.readOnly = false;
    el.timerNote.textContent = 'Defina uma duração válida.';
    updateIntervalControlsAvailability();
    return;
  }

  const intervalsOn = Boolean(el.intervalEnabled?.checked);
  const bms = intervalsOn ? breakMsFromUI() : 0;

  // se não houver intervalo, usa o timer simples (mesma regra antiga)
  if (!intervalsOn || bms <= 0) {
    timerEndEpochMs = Date.now() + ms;
    el.timerNote.textContent = 'Timer em execução.';
    el.timerInput.value = msToClock(ms);

    if (timerDisplayId) clearInterval(timerDisplayId);
    timerDisplayId = setInterval(() => {
      const remaining = Math.max(0, timerEndEpochMs - Date.now());
      el.timerInput.value = msToClock(remaining);

      if (remaining <= 0) {
        stopMetronome(true, 'timer');
      }
    }, 150);

    updateIntervalControlsAvailability();
    return;
  }

  // modo intervalado (Pomodoro): trabalho + intervalo
  intervalModeActive = true;
  workDurationMs = ms;
  breakDurationMs = bms;
  cyclesTotal = cyclesFromUI();
  cyclesLeft = cyclesTotal;

  // começa em "work"
  setPhaseUI('work');
  phaseEndEpochMs = Date.now() + workDurationMs;
  el.timerNote.textContent = `Ciclo 1/${cyclesTotal}: tocando`;

  if (timerDisplayId) clearInterval(timerDisplayId);
  timerDisplayId = setInterval(() => {
    const remaining = Math.max(0, phaseEndEpochMs - Date.now());
    el.timerInput.value = msToClock(remaining);

    if (remaining > 0) return;

    // transição de fase
    if (phase === 'work') {
      // para apenas o metrônomo (mantém "sessão" ativa)
      stopScheduler();

      
      clearPatternPlayhead();
// pequeno aviso sonoro (curto e discreto)
      try {
        ensureAudio();
        const t = audioCtx.currentTime + 0.01;
        clickSound(1, t);
      } catch {}

      setPhaseUI('break');
      triggerFlash('break');
      phaseEndEpochMs = Date.now() + breakDurationMs;
      const done = (cyclesTotal - cyclesLeft) + 1;
      el.timerNote.textContent = `Ciclo ${done}/${cyclesTotal}: intervalo`;
      return;
    }

    if (phase === 'break') {
      cyclesLeft = Math.max(0, cyclesLeft - 1);

      if (cyclesLeft <= 0) {
        stopMetronome(true, 'intervals');
        return;
      }

      // inicia próximo ciclo
      const nextCycle = (cyclesTotal - cyclesLeft) + 1;
      setPhaseUI('work');
      triggerFlash('work');

      // reancora o scheduler para começar o clique limpo no início do compasso
      currentStep = 0;
      nextNoteTime = audioCtx.currentTime + 0.06;
      startScheduler();

      phaseEndEpochMs = Date.now() + workDurationMs;
      el.timerNote.textContent = `Ciclo ${nextCycle}/${cyclesTotal}: tocando`;

      // aviso curto
      try {
        ensureAudio();
        const t = audioCtx.currentTime + 0.01;
        clickSound(2, t);
      } catch {}
    }
  }, 150);

  updateIntervalControlsAvailability();
}

function stopTimerDisplay() {
  if (timerDisplayId) clearInterval(timerDisplayId);
  timerDisplayId = null;

  timerEndEpochMs = 0;
  intervalModeActive = false;
  phase = 'idle';
  phaseEndEpochMs = 0;
  cyclesLeft = 0;
  cyclesTotal = 0;
}


// ---------- Pattern/grid ----------
function rebuildPatternFromSettings(preservePattern = false) {
  beatsPerBar = clamp(Number(el.tsNum.value) || 4, 1, 32);
  beatUnit = clamp(Number(el.tsDen.value) || 4, 1, 32);
  stepsPerBeat = clamp(Number(el.resolution.value) || 2, 1, 16);

  // UI meta
  if (el.meterMeta) {
    const sub = stepsPerBeat === 1 ? '1 subdivisão' : `${stepsPerBeat} subdivisões`;
    el.meterMeta.textContent = `${beatsPerBar}/${beatUnit} • ${sub}`;
  }

  const totalSteps = beatsPerBar * stepsPerBeat;

  if (!preservePattern || pattern.length !== totalSteps) {
    pattern = new Array(totalSteps).fill(0);
    // padrão: clique em todas as batidas; forte no 1
    for (let b = 0; b < beatsPerBar; b++) {
      const idx = b * stepsPerBeat;
      pattern[idx] = (b === 0) ? 2 : 1;
    }
  }

  renderPatternGrid();
  updatePatternText();
  persist();

  // se estiver tocando, re-ancora o scheduler de forma suave
  if (isRunning && audioCtx) {
    // Reinicializa ciclo para alinhar ao novo tamanho do compasso
    currentStep = 0;
    nextNoteTime = audioCtx.currentTime + 0.06;
  }
}

function cycleKind(value) {
  // 0 -> 1 -> 2 -> 0
  if (value === 0) return 1;
  if (value === 1) return 2;
  return 0;
}

function kindLabel(k) {
  return k === 2 ? 'F' : (k === 1 ? 'f' : '—');
}

function updatePatternText() {
  // string simples: F=forte, f=fraco, -=pausa
  const s = pattern.map(k => (k === 2 ? 'F' : (k === 1 ? 'f' : '-'))).join('');
  el.patternText.textContent = s;
}

function renderPatternGrid() {
  el.patternGrid.innerHTML = '';

  
  stepButtons = new Array(pattern.length);
  activeStepBtn = null;
const totalSteps = pattern.length;
  el.patternGrid.style.gridTemplateColumns = `repeat(${totalSteps}, minmax(0, 1fr))`;

  for (let i = 0; i < totalSteps; i++) {
    const btn = document.createElement('button');
    btn.className = 'step';
    btn.type = 'button';
    btn.dataset.index = String(i);
    btn.dataset.idx = String(i + 1);

    const beatIndex = Math.floor(i / stepsPerBeat);
    const isBeatStart = (i % stepsPerBeat) === 0;

    btn.dataset.beat = String(beatIndex);
    if (isBeatStart) btn.classList.add('beatStart');

    

    stepButtons[i] = btn;
setStepVisual(btn, pattern[i], isBeatStart);

    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.index);
      pattern[idx] = cycleKind(pattern[idx]);
      setStepVisual(btn, pattern[idx], (idx % stepsPerBeat) === 0);
      updatePatternText();
      persist();
    });

    btn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const idx = Number(btn.dataset.index);
      // clique direito: zera (pausa)
      pattern[idx] = 0;
      setStepVisual(btn, pattern[idx], (idx % stepsPerBeat) === 0);
      updatePatternText();
      persist();
    });

    el.patternGrid.appendChild(btn);
  }
}

function setStepVisual(btn, kind, isBeatStart) {
  btn.classList.remove('strong', 'weak', 'rest');
  btn.classList.add(kind === 2 ? 'strong' : (kind === 1 ? 'weak' : 'rest'));
  btn.textContent = kindLabel(kind);
  btn.title = isBeatStart
    ? 'Início da batida (clique: alternar / botão direito: pausa)'
    : 'Subdivisão (clique: alternar / botão direito: pausa)';
}

// ---------- Controls ----------
function setRunningUI(running) {
  const label = running
    ? (phase === 'break' ? 'Intervalo' : 'Tocando')
    : 'Parado';

  el.statusPill.textContent = label;
  el.statusPill.classList.toggle('running', running);
  el.statusPill.classList.toggle('break', running && phase === 'break');

  document.body.classList.toggle('isRunning', running);
  el.startStop.textContent = running ? 'Parar' : 'Iniciar';

  // bloqueia alterações críticas durante execução para evitar confusão
  el.tsNum.disabled = running;
  el.tsDen.disabled = running;
  el.resolution.disabled = running;
  el.sound.disabled = running;

  setTimerUIEnabled(!running);
}

function startMetronome() {
  ensureAudio();
  audioCtx.resume?.();

  if (!pattern.length) rebuildPatternFromSettings(false);

  currentStep = 0;
  nextNoteTime = audioCtx.currentTime + 0.06;

  isRunning = true;
  setRunningUI(true);
  triggerFlash('start');

  
  // reinicia a visualização do compasso no grid
  visualNonce++;
  clearPatternPlayhead();
startScheduler();
  startTimerControllerIfNeeded();

  persist();
}

function stopMetronome(fromTimer = false, reason = 'manual') {
  if (!isRunning) return;

  isRunning = false;
  stopScheduler();
  stopTimerDisplay();
  setRunningUI(false);
  
  // limpa playhead/pulsos do grid
  visualNonce++;
  clearPatternPlayhead();
if (!fromTimer) triggerFlash('stop');

  // garante que o display volte a ser editável após parada manual
  el.timerInput.readOnly = false;

  if (fromTimer) {
    // beep final
    try {
      ensureAudio();
      const t = audioCtx.currentTime + 0.01;
      clickSound(2, t);
      clickSound(2, t + 0.12);
    } catch {}

    if (reason === 'intervals') {
      el.timerNote.textContent = 'Ciclo concluído.';
    } else {
      el.timerNote.textContent = 'Fim do timer.';
      triggerFlash('done');
    }
    el.timerInput.value = '00:00';
  } else {
    el.timerNote.textContent = 'Pronto. Inicie para tocar e, se desejar, use o timer.';
  }

  persist();
  if (!fromTimer) updateTimerHint();
}

function toggleStartStop() {
  if (isRunning) stopMetronome(false);
  else startMetronome();
}

// Tap tempo
let tapTimes = [];
function tapTempo() {
  const now = performance.now();
  tapTimes.push(now);
  if (tapTimes.length > 8) tapTimes.shift();
  if (tapTimes.length < 2) return;

  const intervals = [];
  for (let i = 1; i < tapTimes.length; i++) intervals.push(tapTimes[i] - tapTimes[i - 1]);
  const avg = intervals.reduce((a, b) => a + b, 0) / intervals.length;
  if (avg <= 0) return;

  const bpm = clamp(Math.round(60000 / avg), 20, 300);
  el.bpm.value = String(bpm);
  if (el.bpmRange) el.bpmRange.value = String(bpm);
  persist();

  // se estiver rodando, não reinicia o ciclo, apenas ajusta a cadência
}

// ---------- Persistence glue ----------
function currentUIState() {
  return {
    bpm: clamp(Number(el.bpm.value) || 120, 20, 300),
    volume: clamp(Number(el.volume.value) || 0.7, 0, 1),
    tsNum: clamp(Number(el.tsNum.value) || 4, 1, 32),
    tsDen: clamp(Number(el.tsDen.value) || 4, 1, 32),
    resolution: clamp(Number(el.resolution.value) || 2, 1, 16),
    sound: el.sound.value,
    theme: el.theme?.value || 'cyber',
    timerEnabled: isTimerEnabled(),
    timerMode: isTimerEnabled() ? 'timed' : 'infinite',
    intervalEnabled: Boolean(el.intervalEnabled?.checked),
    breakMin: clamp(Number(el.breakMin?.value) || 0, 0, 60),
    breakSec: clamp(Number(el.breakSec?.value) || 0, 0, 59),
    cycles: clamp(Number(el.cycles?.value) || 1, 1, 99),
    durationMin: clamp(Number(el.durationMin.value) || 0, 0, 60),
    durationSec: clamp(Number(el.durationSec.value) || 0, 0, 59),
    pattern
  };
}

function applyUIState(s) {
  if (!s) return;

  if (typeof s.bpm === 'number') {
    const v = String(clamp(s.bpm, 20, 300));
    el.bpm.value = v;
    if (el.bpmRange) el.bpmRange.value = v;
  }
  if (typeof s.volume === 'number') el.volume.value = String(clamp(s.volume, 0, 1));
  if (typeof s.tsNum === 'number') el.tsNum.value = String(clamp(s.tsNum, 1, 32));
  if (typeof s.tsDen === 'number') el.tsDen.value = String(clamp(s.tsDen, 1, 32));
  if (typeof s.resolution === 'number') el.resolution.value = String(clamp(s.resolution, 1, 16));
  if (typeof s.sound === 'string') el.sound.value = s.sound;
  if (typeof s.theme === 'string') applyTheme(s.theme);
  if (typeof s.timerEnabled === 'boolean') {
    setTimerEnabled(s.timerEnabled);
  } else if (typeof s.timerMode === 'string') {
    setTimerEnabled(s.timerMode !== 'infinite');
  }
  if (typeof s.intervalEnabled === 'boolean' && el.intervalEnabled) el.intervalEnabled.checked = s.intervalEnabled;
  if (typeof s.breakMin === 'number' && el.breakMin) el.breakMin.value = String(clamp(s.breakMin, 0, 60));
  if (typeof s.breakSec === 'number' && el.breakSec) el.breakSec.value = String(clamp(s.breakSec, 0, 59));
  if (typeof s.cycles === 'number' && el.cycles) el.cycles.value = String(clamp(s.cycles, 1, 99));
  if (typeof s.durationMin === 'number') el.durationMin.value = String(clamp(s.durationMin, 0, 60));
  if (typeof s.durationSec === 'number') el.durationSec.value = String(clamp(s.durationSec, 0, 59));

  // pattern será aplicado após rebuild
  if (Array.isArray(s.pattern)) pattern = s.pattern.slice();
}

function persist() {
  saveState(currentUIState());
}

// ---------- Wire up ----------
(function init() {
  // Load persisted state
  const saved = loadState();
  if (saved) applyUIState(saved);
  // Ensure a theme is always applied
  applyTheme(saved?.theme || el.theme?.value || 'cyber');

  // Build pattern/grid
  rebuildPatternFromSettings(true);
  // Volume (knob)
  initVolumeKnob();

  // FX cleanup (remove class after animation)
  fxEl.flash?.addEventListener('animationend', () => fxEl.flash.classList.remove('on'));

  // Rebuild pattern on meter/resolution changes
  el.tsNum.addEventListener('change', () => rebuildPatternFromSettings(false));
  el.tsDen.addEventListener('change', () => rebuildPatternFromSettings(false));
  el.resolution.addEventListener('change', () => rebuildPatternFromSettings(false));

  el.sound.addEventListener('change', () => persist());
  el.theme?.addEventListener('change', () => {
    applyTheme(el.theme.value);
    persist();
  });

  const syncBpmUI = (raw) => {
    const v = clamp(Number(raw) || 120, 20, 300);
    el.bpm.value = String(v);
    if (el.bpmRange) el.bpmRange.value = String(v);
    persist();
  };

  el.bpm.addEventListener('input', () => syncBpmUI(el.bpm.value));
  el.bpmRange?.addEventListener('input', () => syncBpmUI(el.bpmRange.value));


  // Timer: digitação no display grande + seletores
  const commitTimerInput = () => {
    const ms = parseClockToMs(el.timerInput.value);
    if (ms === null) {
      // se não conseguir interpretar, volta para o valor atual do seletor
      updateTimerHint();
      return;
    }

    // normaliza (carrega segundos > 59)
    const totalSec = Math.max(0, Math.round(ms / 1000));
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;

    setTimerEnabled(true);
    el.durationMin.value = String(clamp(min, 0, 60));
    el.durationSec.value = String(clamp(sec, 0, 59));
    updateTimerHint();
  };
  // Timer on/off (toggle)
  el.timerEnabled?.addEventListener('change', () => {
    // Ao desligar o timer, desliga intervalos (pois ficam inativos)
    if (!isTimerEnabled() && el.intervalEnabled) el.intervalEnabled.checked = false;
    updateToggleStatuses();
    updateTimerHint();
  });

  el.durationMin.addEventListener('input', updateTimerHint);
  el.durationSec.addEventListener('input', updateTimerHint);

  el.intervalEnabled?.addEventListener('change', () => {
    updateToggleStatuses();
    updateTimerHint();
  });
  el.breakMin?.addEventListener('input', updateTimerHint);
  el.breakSec?.addEventListener('input', updateTimerHint);
  el.cycles?.addEventListener('input', updateTimerHint);

  el.timerInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      el.timerInput.blur();
    }
  });
  el.timerInput.addEventListener('blur', commitTimerInput);

  updateTimerHint();


  // Buttons
  el.startStop.addEventListener('click', toggleStartStop);
  el.tap.addEventListener('click', tapTempo);


  // Timer presets (atalhos 3/5/10/20 min)
  const bindPreset = (btn, minutes) => {
    if (!btn) return;
    btn.addEventListener('click', () => {
      // garante que o timer esteja ligado
      if (el.timerEnabled && !el.timerEnabled.checked) el.timerEnabled.checked = true;

      // aplica duração
      el.durationMin.value = String(clamp(Number(minutes) || 0, 0, 60));
      el.durationSec.value = '0';

      updateToggleStatuses();
      updateTimerHint();
    });
  };

  bindPreset(el.timerPreset3, 3);
  bindPreset(el.timerPreset5, 5);
  bindPreset(el.timerPreset10, 10);
  bindPreset(el.timerPreset20, 20);


  el.toggleSettings?.addEventListener('click', () => {
    const d = document.getElementById('advanced');
    if (!d) return;
    d.open = !d.open;
    if (d.open) d.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  el.resetPattern.addEventListener('click', () => {
    rebuildPatternFromSettings(false);
  });

  // Timer presets
  const applyDuration = (min, sec) => {
    setTimerEnabled(true);
    el.durationMin.value = String(min);
    el.durationSec.value = String(sec);
    updateTimerHint();
  };

  const preset25 = document.getElementById('preset25');
  const preset15 = document.getElementById('preset15');
  const clearTimer = document.getElementById('clearTimer');

  preset25?.addEventListener('click', () => applyDuration(25, 0));
  preset15?.addEventListener('click', () => applyDuration(15, 0));
  clearTimer?.addEventListener('click', () => applyDuration(0, 0));

  el.copyPattern.addEventListener('click', () => {
    const s = pattern.map(k => (k === 2 ? 'F' : (k === 1 ? 'f' : '-'))).join('');
    copyToClipboard(s);
    el.copyPattern.textContent = 'Copiado';
    setTimeout(() => (el.copyPattern.textContent = 'Copiar padrão'), 900);
  });

  // Keyboard shortcut
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
      e.preventDefault();
      toggleStartStop();
    }
  });

  // Stop on tab close / reload
  window.addEventListener('beforeunload', () => {
    try { stopMetronome(false); } catch {}
  });
})();
