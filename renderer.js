/*
  Metrônomo Timer
  - Scheduler com lookahead para maior precisão (WebAudio)
  - Editor de célula rítmica em grade (Forte/Fraco/Pausa)
  - Timer (contagem regressiva) que interrompe automaticamente
*/

// ---------- Utils ----------
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const pad2 = (n) => String(n).padStart(2, '0');

// ---------- Ícones (SVG inline) ----------
function createWarmupCurveIcon(kind = 'linear') {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.style.display = 'block';
  svg.style.overflow = 'visible';
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');

  // Eixos (mais sutis)
  const axis1 = document.createElementNS(svgNS, 'path');
  axis1.setAttribute('d', 'M5 19V5');
  axis1.setAttribute('stroke-width', '1.8');
  axis1.setAttribute('opacity', '0.55');

  const axis2 = document.createElementNS(svgNS, 'path');
  axis2.setAttribute('d', 'M5 19H21');
  axis2.setAttribute('stroke-width', '1.8');
  axis2.setAttribute('opacity', '0.55');

  const curve = document.createElementNS(svgNS, 'path');
  curve.setAttribute('stroke-width', '2.6');
  curve.setAttribute('opacity', '0.95');
  if (String(kind) === 'exp') {
    // Curva exponencial (acelera no final)
    curve.setAttribute('d', 'M6 16 C10 16 12 15 14 13 C16 11 18 9 20 8');
  } else {
    // Curva linear
    curve.setAttribute('d', 'M6 16 L20 8');
  }

  svg.appendChild(axis1);
  svg.appendChild(axis2);
  svg.appendChild(curve);
  return svg;
}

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


// ---------- Icons (inline SVG) ----------
const TRAIN_ICON_EDIT = `
<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
  <path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zm2.92 2.83H5v-.92l8.06-8.06.92.92L5.92 20.08zM20.71 7.04a1.003 1.003 0 0 0 0-1.42L18.37 3.29a1.003 1.003 0 0 0-1.42 0l-1.83 1.83 3.75 3.75 1.84-1.83z"/>
  <path d="M8 3h7a1 1 0 0 1 1 1v3h-2V5H9v14h5v-2h2v3a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" opacity="0.65"/>
</svg>`.trim();

const TRAIN_ICON_DELETE = `
<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
  <path d="M6 7h12l-1 14H7L6 7zm3-3h6l1 2H8l1-2z"/>
  <path d="M4 7h16v2H4z" opacity="0.7"/>
</svg>`.trim();

const TRAIN_ICON_DUP = `
<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
  <path d="M14 2H6a2 2 0 0 0-2 2v12h2V4h8V2zm4 4H10a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2zm0 16H10V8h8v14z"/>
</svg>`.trim();


// ===== Pattern glyphs (UI) =====
// Internamente seguimos usando 2=forte, 1=fraco, 0=pausa.
// Para exibir (padrão, grid e legenda) usamos símbolos com melhor leitura.
const PAT_GLYPH_STRONG = '■';
const PAT_GLYPH_WEAK   = '□';
const PAT_GLYPH_REST   = '‒'; // figure dash

function patternTextToGlyphs(raw) {
  const s = String(raw ?? '').replace(/\s+/g, '');
  if (!s || s === '—') return '—';
  const out = [];
  for (const ch of s) {
    if (ch === 'F' || ch === PAT_GLYPH_STRONG) out.push(PAT_GLYPH_STRONG);
    else if (ch === 'f' || ch === PAT_GLYPH_WEAK) out.push(PAT_GLYPH_WEAK);
    else if (ch === '-' || ch === PAT_GLYPH_REST || ch === '—') out.push(PAT_GLYPH_REST);
    else out.push(ch);
  }
  return out.join('');
}

function glyphToKind(ch) {
  // aceita tanto letras antigas quanto os novos símbolos
  if (ch === 'F' || ch === PAT_GLYPH_STRONG) return 2;
  if (ch === 'f' || ch === PAT_GLYPH_WEAK) return 1;
  if (ch === '-' || ch === PAT_GLYPH_REST || ch === '—') return 0;
  return 0;
}

function glyphTextToLegacy(raw) {
  const s = String(raw ?? '').replace(/\s+/g, '');
  if (!s || s === '—') return '';
  const out = [];
  for (const ch of s) {
    if (ch === PAT_GLYPH_STRONG) out.push('F');
    else if (ch === PAT_GLYPH_WEAK) out.push('f');
    else if (ch === PAT_GLYPH_REST) out.push('-');
    else if (ch === 'F' || ch === 'f' || ch === '-') out.push(ch);
    else if (ch === '—') out.push('-');
    else out.push(ch);
  }
  return out.join('');
}

const TRAIN_ICON_PLAYFROM = `
<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
  <!-- "Tocar daqui": barra (marcador) + play -->
  <path d="M6 5h2v14H6z" opacity="0.85"/>
  <path d="M10 7.5v9l8-4.5-8-4.5z"/>
</svg>`.trim();

const TRAIN_ICON_CHEVRON_DOWN = `
<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
  <path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z"/>
</svg>`.trim();

const TRAIN_ICON_CHART = `
<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
  <path d="M4 19h16v2H2V3h2v16z" opacity="0.85"/>
  <path d="M7 14l3-3 3 2 5-6 1.6 1.2-6.2 7.5-3.1-2.1-2.3 2.3z"/>
  <circle cx="7" cy="14" r="1.2"/>
  <circle cx="10" cy="11" r="1.2"/>
  <circle cx="13" cy="13" r="1.2"/>
  <circle cx="18" cy="7" r="1.2"/>
</svg>`.trim();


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

  // volume do som de transição (knob + hidden range)
  transitionVolume: document.getElementById('transitionVolume'),
  transitionVolumeKnob: document.getElementById('transitionVolumeKnob'),
  transitionVolumeLabel: document.getElementById('transitionVolumeLabel'),
  transitionSound: document.getElementById('transitionSound'),
  transitionTest: document.getElementById('transitionTest'),

  tsNum: document.getElementById('tsNum'),
  tsDen: document.getElementById('tsDen'),
  resolution: document.getElementById('resolution'),
  sound: document.getElementById('sound'),
  soundTest: document.getElementById('soundTest'),
  theme: document.getElementById('theme'),
  appScale: document.getElementById('appScale'),

  // MIDI CC (Web MIDI)
  midiEnabled: document.getElementById('midiEnabled'),
  midiStatus: document.getElementById('midiStatus'),
  midiInput: document.getElementById('midiInput'),
  midiChannel: document.getElementById('midiChannel'),
  midiCcStart: document.getElementById('midiCcStart'),
  midiCcPause: document.getElementById('midiCcPause'),
  midiCcStop: document.getElementById('midiCcStop'),
  midiCcBpmUp: document.getElementById('midiCcBpmUp'),
  midiCcBpmDown: document.getElementById('midiCcBpmDown'),
  midiCcPrevEvent: document.getElementById('midiCcPrevEvent'),
  midiCcNextEvent: document.getElementById('midiCcNextEvent'),

  timerEnabled: document.getElementById('timerEnabled'),
  timerStatus: document.getElementById('timerStatus'),
  intervalStatus: document.getElementById('intervalStatus'),
  timerMode: document.getElementById('timerMode'), // legacy
  intervalEnabled: document.getElementById('intervalEnabled'),
  breakMin: document.getElementById('breakMin'),
  breakSec: document.getElementById('breakSec'),
  cycles: document.getElementById('cycles'),

  // incremento progressivo de BPM
  bpmIncEnabled: document.getElementById('bpmIncEnabled'),
  bpmIncStatus: document.getElementById('bpmIncStatus'),
  bpmIncMode: document.getElementById('bpmIncMode'),
  bpmIncStep: document.getElementById('bpmIncStep'),
  bpmIncEveryBars: document.getElementById('bpmIncEveryBars'),
  bpmIncEveryMin: document.getElementById('bpmIncEveryMin'),
  bpmIncEverySec: document.getElementById('bpmIncEverySec'),
  bpmIncEveryBarsWrap: document.getElementById('bpmIncEveryBarsWrap'),
  bpmIncEveryTimeWrap: document.getElementById('bpmIncEveryTimeWrap'),
  bpmIncQuickBtn: document.getElementById('bpmIncQuickBtn'),

  // atalho MIDI (no topo, ao lado dos atalhos)
  midiQuickBtn: document.getElementById('midiQuickBtn'),
  durationMin: document.getElementById('durationMin'),
  durationSec: document.getElementById('durationSec'),
    timerPreset3: document.getElementById('timerPreset3'),
  timerPreset5: document.getElementById('timerPreset5'),
  timerPreset10: document.getElementById('timerPreset10'),
  timerPreset20: document.getElementById('timerPreset20'),
timerInput: document.getElementById('timerInput'),
  timerNote: document.getElementById('timerNote'),

  // navegação de eventos (rotina em execução)
  prevEventBtn: document.getElementById('prevEventBtn'),
  nextEventBtn: document.getElementById('nextEventBtn'),

  startStop: document.getElementById('startStop'),
  startSplit: document.getElementById('startSplit'),
  mainPauseResume: document.getElementById('mainPauseResume'),
  mainStop: document.getElementById('mainStop'),
  tap: document.getElementById('tap'),
  toggleSettings: document.getElementById('toggleSettings'),

  patternGrid: document.getElementById('patternGrid'),
  patternText: document.getElementById('patternText'),
  copyPattern: document.getElementById('copyPattern'),
  resetPattern: document.getElementById('resetPattern'),
  meterMeta: document.getElementById('meterMeta'),

  // polirritmia (metrônomo extra)
  polyEnabled: document.getElementById('polyEnabled'),
  polyStatus: document.getElementById('polyStatus'),
  polyTsNum: document.getElementById('polyTsNum'),
  polyTsDen: document.getElementById('polyTsDen'),
  polyResolution: document.getElementById('polyResolution'),
  polyPatternGrid: document.getElementById('polyPatternGrid'),
  polyVolume: document.getElementById('polyVolume'),
  polyVolumeKnob: document.getElementById('polyVolumeKnob'),
  polyVolumeLabel: document.getElementById('polyVolumeLabel'),
  polySound: document.getElementById('polySound'),
  polyQuickBtn: document.getElementById('polyQuickBtn'),

  // treino personalizado (menu à direita)
  trainToggle: document.getElementById('trainToggle'),
  trainingPanel: document.getElementById('trainingPanel'),
  trainingDetails: document.getElementById('trainingDetails'),
  trainClose: document.getElementById('trainClose'),
  trainExport: document.getElementById('trainExport'),
  trainImport: document.getElementById('trainImport'),
  trainImportFile: document.getElementById('trainImportFile'),
  trainRoutineSelect: document.getElementById('trainRoutineSelect'),
  trainNewRoutine: document.getElementById('trainNewRoutine'),
  trainRenameRoutine: document.getElementById('trainRenameRoutine'),
  trainDuplicateRoutine: document.getElementById('trainDuplicateRoutine'),
  trainRoutineHistory: document.getElementById('trainRoutineHistory'),

  // modal (Histórico geral da rotina)
  routineHistoryOverlay: document.getElementById('routineHistoryOverlay'),
  routineHistoryModal: document.getElementById('routineHistoryModal'),
  routineHistoryClose: document.getElementById('routineHistoryClose'),
  routineHistoryOk: document.getElementById('routineHistoryOk'),
  routineHistoryTableWrap: document.getElementById('routineHistoryTableWrap'),
  routineHistoryEmpty: document.getElementById('routineHistoryEmpty'),
  routineHistRoutineName: document.getElementById('routineHistRoutineName'),
  routineHistFilter: document.getElementById('routineHistFilter'),
  routineHistSort: document.getElementById('routineHistSort'),

  // mini popup (gráfico simplificado dentro do histórico geral)
  routineHistMini: document.getElementById('routineHistMini'),
  routineHistMiniTitle: document.getElementById('routineHistMiniTitle'),
  routineHistMiniCanvas: document.getElementById('routineHistMiniCanvas'),
  routineHistMiniClose: document.getElementById('routineHistMiniClose'),
  routineHistMiniEmpty: document.getElementById('routineHistMiniEmpty'),


  trainDeleteRoutine: document.getElementById('trainDeleteRoutine'),
  trainStart: document.getElementById('trainStart'),
  trainStop: document.getElementById('trainStop'),
  trainPause: document.getElementById('trainPause'),
  trainAddTimer: document.getElementById('trainAddTimer'),
  trainAddInterval: document.getElementById('trainAddInterval'),
  trainAddEvent: document.getElementById('trainAddEvent'),

  // modal (Adicionar evento)
  eventModalOverlay: document.getElementById('eventModalOverlay'),
  eventModal: document.getElementById('eventModal'),
  eventModalClose: document.getElementById('eventModalClose'),
  eventModalCancel: document.getElementById('eventModalCancel'),
  eventModalConfirm: document.getElementById('eventModalConfirm'),
  eventType: document.getElementById('eventType'),
  eventName: document.getElementById('eventName'),
  eventTags: document.getElementById('eventTags'),
  eventDuration: document.getElementById('eventDuration'),
  eventBpmField: document.getElementById('eventBpmField'),
  eventBpm: document.getElementById('eventBpm'),
  eventWarmupBpmField: document.getElementById('eventWarmupBpmField'),
  eventWarmupBpmStart: document.getElementById('eventWarmupBpmStart'),
  eventWarmupBpmEnd: document.getElementById('eventWarmupBpmEnd'),
  eventWarmupCurveField: document.getElementById('eventWarmupCurveField'),
  eventWarmupCurve: document.getElementById('eventWarmupCurve'),
  eventMeterField: document.getElementById('eventMeterField'),
  eventResolutionField: document.getElementById('eventResolutionField'),
  eventPatternField: document.getElementById('eventPatternField'),
  eventMeterModeField: document.getElementById('eventMeterModeField'),
  eventMeterMode: document.getElementById('eventMeterMode'),
  eventCustomMetersField: document.getElementById('eventCustomMetersField'),
  eventCustomMetersList: document.getElementById('eventCustomMetersList'),
  eventCustomMetersAdd: document.getElementById('eventCustomMetersAdd'),
  eventTsNum: document.getElementById('eventTsNum'),
  eventTsDen: document.getElementById('eventTsDen'),
  eventResolution: document.getElementById('eventResolution'),
  eventPatternGrid: document.getElementById('eventPatternGrid'),
  eventPatternText: document.getElementById('eventPatternText'),
  eventMeterMeta: document.getElementById('eventMeterMeta'),
  eventColor: document.getElementById('eventColor'),

  

  // modal (Evolução do evento)
  eventHistoryOverlay: document.getElementById('eventHistoryOverlay'),
  eventHistoryModal: document.getElementById('eventHistoryModal'),
  eventHistoryTitle: document.getElementById('eventHistoryTitle'),
  eventHistoryClose: document.getElementById('eventHistoryClose'),
  eventHistoryOk: document.getElementById('eventHistoryOk'),
  eventHistoryCanvas: document.getElementById('eventHistoryCanvas'),
  eventHistoryEmpty: document.getElementById('eventHistoryEmpty'),
// modal (Renomear rotina)
  routineRenameOverlay: document.getElementById('routineRenameOverlay'),
  routineRenameModal: document.getElementById('routineRenameModal'),
  routineRenameTitle: document.getElementById('routineRenameTitle'),
  routineRenameClose: document.getElementById('routineRenameClose'),
  routineRenameCancel: document.getElementById('routineRenameCancel'),
  routineRenameConfirm: document.getElementById('routineRenameConfirm'),
// modal (Excluir rotina)
  routineDeleteOverlay: document.getElementById('routineDeleteOverlay'),
  routineDeleteModal: document.getElementById('routineDeleteModal'),
  routineDeleteTitle: document.getElementById('routineDeleteTitle'),
  routineDeleteText: document.getElementById('routineDeleteText'),
  routineDeleteClose: document.getElementById('routineDeleteClose'),
  routineDeleteCancel: document.getElementById('routineDeleteCancel'),
  routineDeleteConfirm: document.getElementById('routineDeleteConfirm'),

  routineRenameInput: document.getElementById('routineRenameInput'),

  trainEventsTable: document.getElementById('trainEventsTable'),
  trainEventsSummary: document.getElementById('trainEventsSummary'),
  trainNowLabel: document.getElementById('trainNowLabel'),
  trainNowMeta: document.getElementById('trainNowMeta')
};

function updateHeaderEventNav() {
  if (!el.prevEventBtn || !el.nextEventBtn) return;

  let rt = null;
  try { rt = trainingStore?.runtime || null; } catch (_) { rt = null; }
  const r = (() => { try { return activeRoutine(); } catch (_) { return null; } })();
  const len = Number(r?.events?.length || 0);
  const running = Boolean(rt && rt.running && len > 0);

  if (!running) {
    el.prevEventBtn.disabled = true;
    el.nextEventBtn.disabled = true;
    return;
  }

  const idx = Number(rt.eventIndex || 0);
  el.prevEventBtn.disabled = idx <= 0;
  el.nextEventBtn.disabled = idx >= (len - 1);
}


// ---------- Theme ----------
let currentTheme = 'cyber';

function applyTheme(theme) {
  const t = (theme || 'cyber').toString();
  currentTheme = t;
  document.documentElement.dataset.theme = t;
  if (el.theme) el.theme.value = t;
}

// ---------- App scale (zoom geral) ----------
// Observação: usa a propriedade CSS "zoom" (Chromium/Electron) para manter o layout simples,
// sem introduzir transforms/scroll extras.
function applyAppScale(percent) {
  const p = clamp(Number(percent) || 100, 50, 200);
  const z = (p / 100);
  document.documentElement.style.zoom = String(z);
  if (el.appScale) el.appScale.value = String(p);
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

// Polirritmia: playhead independente (grid do poly)
let polyStepButtons = [];
let polyVisualNonce = 0;
let polyActiveStepBtn = null;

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

function clearPolyPlayhead() {
  try {
    if (polyActiveStepBtn) polyActiveStepBtn.classList.remove('is-current', 'pulse', 'pulseBeat', 'pulseBar');
    polyActiveStepBtn = null;
    for (const b of polyStepButtons) {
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

// ---------- Polirritmia: visual playhead ----------
function triggerPolyPatternStepVisual(stepIndex, kindInt, nonce) {
  if (nonce !== polyVisualNonce) return;
  if (!isRunning) return;
  if (phase === 'break') return;
  if (!polyActive) return;

  const btn = polyStepButtons[stepIndex];
  if (!btn) return;

  const beatIndex = Math.floor(stepIndex / polyStepsPerBeat);
  const isBeatStart = (stepIndex % polyStepsPerBeat) === 0;
  const isBarStart = isBeatStart && beatIndex === 0;

  const hues = pulseHuesByTheme();

  let hue = isBarStart ? hues.strong : (isBeatStart ? hues.weak : (hues.sub + (beatIndex * 14)) % 360);
  if (kindInt === 2) hue = hues.strong;
  else if (kindInt === 1) hue = hues.weak;

  const alpha = kindInt === 0 ? 0.14 : (kindInt === 2 ? 0.30 : 0.22);

  if (polyActiveStepBtn && polyActiveStepBtn !== btn) {
    polyActiveStepBtn.classList.remove('is-current');
  }
  btn.classList.add('is-current');
  polyActiveStepBtn = btn;

  btn.style.setProperty('--play-hue', String(hue));
  btn.style.setProperty('--play-alpha', String(alpha));

  btn.classList.remove('pulse', 'pulseBeat', 'pulseBar');
  void btn.offsetWidth;
  btn.classList.add('pulse');
  if (isBeatStart) btn.classList.add('pulseBeat');
  if (isBarStart) btn.classList.add('pulseBar');

  window.setTimeout(() => {
    if (nonce !== polyVisualNonce) return;
    btn.classList.remove('pulse', 'pulseBeat', 'pulseBar');
  }, 220);
}

function schedulePolyPatternStepVisual(stepIndex, kindInt, time, nonce) {
  if (!audioCtx) return;
  const delay = Math.max(0, (time - audioCtx.currentTime) * 1000);
  window.setTimeout(() => triggerPolyPatternStepVisual(stepIndex, kindInt, nonce), delay);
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

  // MIDI (atalho no topo) — sincroniza com a chave nas configurações
  updateMidiQuickBtnState();

  // Incremento de BPM (status no card)
  updateBpmIncCardState();

  // Polirritmia (status no card)
  updatePolyCardState();
}

// ---------- MIDI quick button (canto superior direito) ----------
let midiQuickPingTimer = null;

function updateMidiQuickBtnState() {
  const btn = el.midiQuickBtn;
  if (!btn) return;

  const enabled = Boolean(el.midiEnabled?.checked);
  // Protege contra TDZ (caso alguma rotina chame antes do bloco MIDI inicializar)
  let connected = false;
  try { connected = Boolean(midiStore && midiStore.input); } catch (_) { connected = false; }

  btn.classList.toggle('isOn', enabled && connected);
  btn.classList.toggle('isErr', enabled && !connected);
  btn.setAttribute('aria-pressed', enabled ? 'true' : 'false');

  if (!enabled) btn.title = 'MIDI (desligado)';
  else if (!connected) btn.title = 'MIDI (ligado, desconectado)';
  else btn.title = 'MIDI (ligado)';
}

function midiQuickPing() {
  const btn = el.midiQuickBtn;
  if (!btn) return;
  const enabled = Boolean(el.midiEnabled?.checked);
  let connected = false;
  try { connected = Boolean(midiStore && midiStore.input); } catch (_) { connected = false; }
  if (!enabled || !connected) return;

  btn.classList.add('ping');
  if (midiQuickPingTimer) clearTimeout(midiQuickPingTimer);
  midiQuickPingTimer = setTimeout(() => btn.classList.remove('ping'), 240);
}

function updatePolyCardState() {
  const enabled = Boolean(el.polyEnabled?.checked);
  if (el.polyStatus) el.polyStatus.textContent = enabled ? 'POLIRRITMIA LIGADA' : 'POLIRRITMIA DESLIGADA';
  const section = el.polyEnabled?.closest('.polySection');
  if (section) section.classList.toggle('polyOff', !enabled);

  // atalho (ícone no topo) sincronizado
  if (el.polyQuickBtn) {
    el.polyQuickBtn.classList.toggle('isOn', enabled);
    el.polyQuickBtn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
  }

  // Regra: não permitir mudar tipo de compasso/resolução do poly após iniciar o metrônomo.
  const lockMeter = (transportState !== 'idle');
  const disableAll = !enabled;
  const disableMeter = disableAll || lockMeter;

  if (el.polyTsNum) el.polyTsNum.disabled = disableMeter;
  if (el.polyTsDen) el.polyTsDen.disabled = disableMeter;
  if (el.polyResolution) el.polyResolution.disabled = disableMeter;

  // Som/volume podem ser ajustados mesmo durante execução.
  if (el.polySound) el.polySound.disabled = disableAll;
}

// ---------- BPM Increment (progressivo) ----------
const BPM_INC_DEFAULT = Object.freeze({
  enabled: false,
  mode: 'bar',      // 'bar' | 'time'
  step: 5,          // quanto aumenta
  everyBars: 4,     // a cada N compassos
  everyMin: 0,      // minutos
  everySec: 30      // segundos (permite >= 1s)
});

let bpmIncState = { ...BPM_INC_DEFAULT };
let bpmIncRuntime = {
  barCount: 0,
  elapsedMs: 0,
  lastAudioT: null
};

// ---------- Aquecimento (rampa de BPM) ----------
let warmupRuntime = {
  active: false,
  startBpm: 120,
  endBpm: 140,
  curve: 'linear',
  startEpoch: 0,
  durationMs: 0,
  elapsedAtPauseMs: 0
};

function warmupEase(t, curve) {
  const x = Math.min(1, Math.max(0, Number(t) || 0));
  if (curve === 'exp') {
    const k = 3.0;
    const a = Math.exp(k * x) - 1;
    const b = Math.exp(k) - 1;
    return b === 0 ? x : (a / b);
  }
  return x;
}

function setBpmValueRuntime(v) {
  const next = Math.min(300, Math.max(20, Number(v) || 120));
  if (el.bpm) el.bpm.value = String(Math.round(next));
  if (el.bpmRange) el.bpmRange.value = String(Math.round(next));
  if (runtimeVarMeter?.enabled) runtimeVarMeter.bpm = Math.round(next);
}

function tickWarmupRamp() {
  if (!warmupRuntime.active) return;
  const dur = Math.max(1, Number(warmupRuntime.durationMs) || 1);
  const t = (Date.now() - (Number(warmupRuntime.startEpoch) || Date.now())) / dur;
  const u = warmupEase(t, warmupRuntime.curve);
  const a = Number(warmupRuntime.startBpm) || 120;
  const b = Number(warmupRuntime.endBpm) || a;
  const bpm = a + (b - a) * u;
  setBpmValueRuntime(bpm);
}

function bpmIncIntervalMs() {
  const min = clamp(Number(bpmIncState.everyMin) || 0, 0, 99);
  const sec = clamp(Number(bpmIncState.everySec) || 0, 0, 59);
  const total = (min * 60 + sec) * 1000;
  return Math.max(1000, total); // mínimo: 1 segundo
}

function resetBpmIncRuntime() {
  bpmIncRuntime.barCount = 0;
  bpmIncRuntime.elapsedMs = 0;
  bpmIncRuntime.lastAudioT = null;
}

function setBpmValue(v) {
  const next = clamp(Number(v) || 120, 20, 300);
  if (el.bpm) el.bpm.value = String(next);
  if (el.bpmRange) el.bpmRange.value = String(next);
  // Em modo variável, o scheduler usa runtimeVarMeter.bpm
  if (runtimeVarMeter?.enabled) runtimeVarMeter.bpm = next;
  persist();
}

function bumpBpmBy(delta) {
  const cur = clamp(Number(el.bpm?.value) || 120, 20, 300);
  setBpmValue(cur + (Number(delta) || 0));
}

function updateBpmIncModeUI() {
  const mode = (el.bpmIncMode?.value || 'bar');
  if (el.bpmIncEveryBarsWrap) el.bpmIncEveryBarsWrap.hidden = mode !== 'bar';
  if (el.bpmIncEveryTimeWrap) el.bpmIncEveryTimeWrap.hidden = mode !== 'time';
}

function updateBpmIncCardState() {
  const enabled = Boolean(el.bpmIncEnabled?.checked);
  const status = enabled ? 'BPM PROGRESSIVO LIGADO' : 'BPM PROGRESSIVO DESLIGADO';
  if (el.bpmIncStatus) el.bpmIncStatus.textContent = status;

  // atalho (ícone no topo) sincronizado
  if (el.bpmIncQuickBtn) {
    el.bpmIncQuickBtn.classList.toggle('isOn', enabled);
    el.bpmIncQuickBtn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
  }

  // esmaece/desabilita controles quando desligado
  const block = el.bpmIncEnabled?.closest('.pomodoroBlock');
  if (block) block.classList.toggle('bpmIncOff', !enabled);

  // Controles devem ficar editáveis sempre que a função estiver ligada.
  // O app mantém transportState como 'paused' em vários estados (inclusive parado),
  // então NÃO podemos travar o select/inputs por causa do transporte.
  const disable = !enabled;
  if (el.bpmIncMode) el.bpmIncMode.disabled = disable;
  if (el.bpmIncStep) el.bpmIncStep.disabled = disable;
  if (el.bpmIncEveryBars) el.bpmIncEveryBars.disabled = disable;
  if (el.bpmIncEveryMin) el.bpmIncEveryMin.disabled = disable;
  if (el.bpmIncEverySec) el.bpmIncEverySec.disabled = disable;
}

function readBpmIncFromUI() {
  const enabled = Boolean(el.bpmIncEnabled?.checked);
  const mode = (el.bpmIncMode?.value === 'time') ? 'time' : 'bar';
  const step = clamp(Math.round(Number(el.bpmIncStep?.value) || BPM_INC_DEFAULT.step), 1, 100);
  const everyBars = clamp(Math.round(Number(el.bpmIncEveryBars?.value) || BPM_INC_DEFAULT.everyBars), 1, 999);
  const everyMin = clamp(Math.round(Number(el.bpmIncEveryMin?.value) || 0), 0, 99);
  const everySec = clamp(Math.round(Number(el.bpmIncEverySec?.value) || 0), 0, 59);
  bpmIncState = { enabled, mode, step, everyBars, everyMin, everySec };
}

function wireBpmIncrementUI() {
  if (!el.bpmIncEnabled) return;

  const commit = () => {
    readBpmIncFromUI();
    updateBpmIncModeUI();
    updateBpmIncCardState();
    resetBpmIncRuntime();
    persist();
  };

  el.bpmIncEnabled.addEventListener('change', commit);

  // Atalho no topo: alterna o mesmo estado da chave
  el.bpmIncQuickBtn?.addEventListener('click', () => {
    if (!el.bpmIncEnabled) return;
    el.bpmIncEnabled.checked = !el.bpmIncEnabled.checked;
    el.bpmIncEnabled.dispatchEvent(new Event('change', { bubbles: true }));
  });
  el.bpmIncMode?.addEventListener('change', commit);
  el.bpmIncStep?.addEventListener('input', commit);
  el.bpmIncEveryBars?.addEventListener('input', commit);
  el.bpmIncEveryMin?.addEventListener('input', commit);
  el.bpmIncEverySec?.addEventListener('input', commit);

  updateBpmIncModeUI();
  updateBpmIncCardState();
  readBpmIncFromUI();
}

function maybeScheduleBpmIncOnBarStart(atAudioTime) {
  if (!audioCtx) return;
  if (warmupRuntime?.active) return;
  if (!bpmIncState.enabled) return;
  if (bpmIncState.mode !== 'bar') return;
  const every = clamp(Number(bpmIncState.everyBars) || 1, 1, 999);

  const nextBar = bpmIncRuntime.barCount + 1;
  bpmIncRuntime.barCount = nextBar;

  if (nextBar % every !== 0) return;

  const delay = Math.max(0, (atAudioTime - audioCtx.currentTime) * 1000);
  window.setTimeout(() => {
    if (!isRunning) return;
    if (phase === 'break') return;
    bumpBpmBy(bpmIncState.step);
  }, delay);
}

function tickBpmIncTimeMode() {
  if (!audioCtx) return;
  if (warmupRuntime?.active) return;
  if (!bpmIncState.enabled) return;
  if (bpmIncState.mode !== 'time') return;
  if (!isRunning) return;
  if (phase === 'break') return;

  const now = audioCtx.currentTime;
  if (bpmIncRuntime.lastAudioT == null) bpmIncRuntime.lastAudioT = now;
  const dt = Math.max(0, (now - bpmIncRuntime.lastAudioT) * 1000);
  bpmIncRuntime.lastAudioT = now;
  bpmIncRuntime.elapsedMs += dt;

  const everyMs = bpmIncIntervalMs();
  while (bpmIncRuntime.elapsedMs >= everyMs) {
    bpmIncRuntime.elapsedMs -= everyMs;
    bumpBpmBy(bpmIncState.step);
  }
}

// ---------- Audio scheduler (WebAudio) ----------
let audioCtx = null;
let masterGain = null;
let metronomeGain = null;
let transitionGain = null;
let polyGain = null;
let isRunning = false;

let currentStep = 0;
let nextNoteTime = 0;
let schedulerTimer = null;

let schedulerWorker = null;

// Buffers reutilizáveis (evita GC/jitter em hosting web)
let clickBuffer = null;

const lookaheadMs = 25;
let scheduleAheadTime = 0.25;

// Pattern encoding:
// 2 = forte, 1 = fraco, 0 = pausa
let pattern = [];
let stepsPerBeat = 2;
let beatsPerBar = 4;
let beatUnit = 4;

// ---------- Polirritmia (metrônomo extra) ----------
let polyEnabled = false;          // estado do checkbox (UI)
let polyActive = false;           // tocando de fato (pode estar armado)
let polyArmed = false;            // ao ligar durante a execução: inicia no próximo compasso
let polyPattern = [];
let polyStepsPerBeat = 2;
let polyBeatsPerBar = 4;
let polyBeatUnit = 4;
let polyCurrentStep = 0;
let polyNextNoteTime = Number.POSITIVE_INFINITY;
let polyStepIntervalSec = 0;
let polyBarEndTime = 0;

// Time signature denominator: agora livre (como o numerador), dentro de um limite seguro.
// O app usa esse valor para ajustar a duração da batida (BPM refere-se à semínima).
const TS_DEN_MIN = 1;
const TS_DEN_MAX = 64;

function ensureAudio() {
  if (audioCtx) return;
  audioCtx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });

  // Estrutura de volume profissional:
  // - metronomeGain: volume do clique do metrônomo
  // - transitionGain: volume dos sons de transição/fim
  // - masterGain: "bus" final (mantido em 1.0 para preservar headroom)
  masterGain = audioCtx.createGain();
  metronomeGain = audioCtx.createGain();
  transitionGain = audioCtx.createGain();
  polyGain = audioCtx.createGain();

  masterGain.gain.value = 1;
  metronomeGain.gain.value = Number(el.volume?.value ?? 0.7);
  transitionGain.gain.value = Number(el.transitionVolume?.value ?? 0.8);

  // Poly: volume independente do metrônomo principal
  polyGain.gain.value = Number(el.polyVolume?.value ?? 0.7);

  metronomeGain.connect(masterGain);
  transitionGain.connect(masterGain);
  polyGain.connect(masterGain);
  masterGain.connect(audioCtx.destination);

  // Pré-gera um "click" (noise burst) para reutilizar em cada batida.
  // Isso reduz travadinhas e falhas de timing no GitHub Pages.
  if (!clickBuffer) {
    const bufferSize = 256;
    clickBuffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
    const data = clickBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      // envelope interno: impacto mais forte no começo e rápido decaimento
      const env = 1 - (i / bufferSize);
      data[i] = (Math.random() * 2 - 1) * env * 0.9;
    }
  }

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
  if (audioCtx && metronomeGain) metronomeGain.gain.value = vv;
  updateKnobFromVolume();
  persist();
}

function updateKnobFromTransitionVolume() {
  const raw = Number(el.transitionVolume?.value);
  const v = clamp(Number.isFinite(raw) ? raw : 0.8, 0, 1);
  const angle = -135 + (v * 270);
  const fill = v * 270;
  if (el.transitionVolumeKnob) {
    el.transitionVolumeKnob.style.setProperty('--fill', `${fill}deg`);
    el.transitionVolumeKnob.style.setProperty('--angle', `${angle}deg`);
    el.transitionVolumeKnob.style.setProperty('--pct', String(v));
    el.transitionVolumeKnob.setAttribute('aria-valuenow', String(Math.round(v * 100)));
  }
  if (el.transitionVolumeLabel) el.transitionVolumeLabel.textContent = `${Math.round(v * 100)}%`;
}

function setTransitionVolumeValue(v) {
  const vv = clamp(Number(v) || 0, 0, 1);
  if (el.transitionVolume) el.transitionVolume.value = String(vv);
  if (audioCtx && transitionGain) transitionGain.gain.value = vv;
  updateKnobFromTransitionVolume();
  persist();
}

// ---------- Poly volume (knob) ----------
function updateKnobFromPolyVolume() {
  if (!el.polyVolume) return;
  const raw = Number(el.polyVolume.value);
  const v = clamp(Number.isFinite(raw) ? raw : 0.7, 0, 1);
  const angle = -135 + (v * 270);
  const fill = v * 270;
  if (el.polyVolumeKnob) {
    el.polyVolumeKnob.style.setProperty('--fill', `${fill}deg`);
    el.polyVolumeKnob.style.setProperty('--angle', `${angle}deg`);
    el.polyVolumeKnob.style.setProperty('--pct', String(v));
    el.polyVolumeKnob.setAttribute('aria-valuenow', String(Math.round(v * 100)));
  }
  if (el.polyVolumeLabel) el.polyVolumeLabel.textContent = `${Math.round(v * 100)}%`;
}

function setPolyVolumeValue(v) {
  if (!el.polyVolume) return;
  const vv = clamp(Number(v) || 0, 0, 1);
  el.polyVolume.value = String(vv);
  if (audioCtx && polyGain) polyGain.gain.value = vv;
  updateKnobFromPolyVolume();
  persist();
}

function initTransitionVolumeKnob() {
  if (!el.transitionVolume) return;

  updateKnobFromTransitionVolume();

  el.transitionVolume.addEventListener('input', () => {
    setTransitionVolumeValue(el.transitionVolume.value);
  });

  if (!el.transitionVolumeKnob) return;

  let dragging = false;

  const setFromPointer = (e) => {
    const rect = el.transitionVolumeKnob.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    const dx = e.clientX - cx;
    const dy = e.clientY - cy;

    let deg = (Math.atan2(dy, dx) * 180 / Math.PI) + 90;
    if (deg > 180) deg -= 360;
    if (deg < -180) deg += 360;
    const clamped = clamp(deg, -135, 135);
    const value = (clamped + 135) / 270;

    setTransitionVolumeValue(value);
  };

  el.transitionVolumeKnob.addEventListener('pointerdown', (e) => {
    dragging = true;
    el.transitionVolumeKnob.setPointerCapture?.(e.pointerId);
    setFromPointer(e);
  });

  window.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    setFromPointer(e);
  });
  window.addEventListener('pointerup', () => { dragging = false; });

  // Acessibilidade: setas no teclado
  el.transitionVolumeKnob.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 0.05 : 0.02;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      setTransitionVolumeValue(Number(el.transitionVolume.value) - step);
    }
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      setTransitionVolumeValue(Number(el.transitionVolume.value) + step);
    }
  });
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

function initPolyVolumeKnob() {
  if (!el.polyVolume) return;

  updateKnobFromPolyVolume();

  // compatibilidade: input range (mesmo escondido)
  el.polyVolume.addEventListener('input', () => {
    setPolyVolumeValue(el.polyVolume.value);
  });

  if (!el.polyVolumeKnob) return;

  let dragging = false;

  const setFromPointer = (e) => {
    const rect = el.polyVolumeKnob.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    const dx = e.clientX - cx;
    const dy = e.clientY - cy;

    let deg = (Math.atan2(dy, dx) * 180 / Math.PI) + 90;
    if (deg > 180) deg -= 360;
    if (deg < -180) deg += 360;
    const clamped = clamp(deg, -135, 135);
    const value = (clamped + 135) / 270;

    setPolyVolumeValue(value);
  };

  el.polyVolumeKnob.addEventListener('pointerdown', (e) => {
    dragging = true;
    el.polyVolumeKnob.setPointerCapture?.(e.pointerId);
    setFromPointer(e);
  });

  window.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    setFromPointer(e);
  });
  window.addEventListener('pointerup', () => { dragging = false; });

  el.polyVolumeKnob.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 0.05 : 0.02;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      setPolyVolumeValue(Number(el.polyVolume.value) - step);
    }
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      setPolyVolumeValue(Number(el.polyVolume.value) + step);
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

  if (!audioCtx || !masterGain) return;

  if (sound === 'click') {
    // Transiente curto (noise burst) - reutiliza buffer pré-gerado para máxima estabilidade
    if (!clickBuffer) {
      // fallback de segurança (deveria ser criado em ensureAudio)
      const bufferSize = 256;
      clickBuffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
      const data = clickBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        const env = 1 - (i / bufferSize);
        data[i] = (Math.random() * 2 - 1) * env * 0.9;
      }
    }

    const src = audioCtx.createBufferSource();
    src.buffer = clickBuffer;

    const gain = audioCtx.createGain();
    const base = kind === 2 ? 1.0 : 0.65;
    const g = base;

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(g, time + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.03);

    src.connect(gain);
    gain.connect(metronomeGain || masterGain);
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
  const g = base;

  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime(g, time + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.05);

  osc.connect(gain);
  gain.connect(metronomeGain || masterGain);

  osc.start(time);
  osc.stop(time + 0.06);
}

function clickSoundPoly(kind, time) {
  // kind: 2 forte, 1 fraco
  const sound = el.polySound?.value || 'classic';
  if (!audioCtx || !masterGain) return;
  if (!polyGain) return;

  if (sound === 'click') {
    if (!clickBuffer) {
      // fallback de segurança (deveria ser criado em ensureAudio)
      const bufferSize = 256;
      clickBuffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
      const data = clickBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        const env = 1 - (i / bufferSize);
        data[i] = (Math.random() * 2 - 1) * env * 0.9;
      }
    }

    const src = audioCtx.createBufferSource();
    src.buffer = clickBuffer;

    const gain = audioCtx.createGain();
    const base = kind === 2 ? 1.0 : 0.65;
    const g = base;

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(g, time + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.03);

    src.connect(gain);
    gain.connect(polyGain);
    src.start(time);
    src.stop(time + 0.05);
    return;
  }

  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();

  const strong = kind === 2;
  const freq = sound === 'wood'
    ? (strong ? 900 : 650)
    : (strong ? 1200 : 850);

  osc.type = sound === 'wood' ? 'triangle' : 'sine';
  osc.frequency.setValueAtTime(freq, time);

  const base = strong ? 1.0 : 0.6;
  const g = base;

  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime(g, time + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.05);

  osc.connect(gain);
  gain.connect(polyGain);

  osc.start(time);
  osc.stop(time + 0.06);
}

// ---------- Transitions (fim de timer / troca de fases) ----------
function playBeep({
  t,
  f0,
  f1,
  dur = 0.16,
  type = 'square',
  amp = 1.0
}) {
  try {
    ensureAudio();
    audioCtx.resume?.();
    if (!audioCtx || !transitionGain) return;

    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    if (Number.isFinite(f1) && f1 !== f0) {
      osc.frequency.linearRampToValueAtTime(f1, t + dur);
    }

    // Envelope curto, com ataque rápido e release suave
    // Volume final é controlado por transitionGain (UI). Aqui usamos apenas um fator relativo.
    const base = clamp(Number(amp) || 0, 0, 1.2);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, base), t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc.connect(g);
    g.connect(transitionGain);

    osc.start(t);
    osc.stop(t + dur + 0.02);
  } catch {
    // ignore
  }
}


function getTransitionStyle() {
  return (el.transitionSound?.value || 'sweep').toString();
}

function playNoiseTick(atTime, amp = 1.0) {
  try {
    ensureAudio();
    audioCtx.resume?.();
    if (!audioCtx || !transitionGain) return;

    const t = atTime;
    const bufferSize = 512;
    const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1) * 0.9;

    const src = audioCtx.createBufferSource();
    src.buffer = buffer;

    const g = audioCtx.createGain();
    const base = clamp(Number(amp) || 0, 0, 1.2);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, base), t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);

    src.connect(g);
    g.connect(transitionGain);

    src.start(t);
    src.stop(t + 0.06);
  } catch {
    // ignore
  }
}

function playBell(atTime, baseFreq = 880, amp = 1.0) {
  // Sino leve: 2 parciais (f e 2.01f) com decay maior
  try {
    ensureAudio();
    audioCtx.resume?.();
    if (!audioCtx || !transitionGain) return;

    const t = atTime;
    const g = audioCtx.createGain();
    const base = clamp(Number(amp) || 0, 0, 1.2);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.00025, base), t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);

    const o1 = audioCtx.createOscillator();
    const o2 = audioCtx.createOscillator();
    o1.type = 'sine';
    o2.type = 'sine';
    o1.frequency.setValueAtTime(baseFreq, t);
    o2.frequency.setValueAtTime(baseFreq * 2.01, t);

    o1.connect(g);
    o2.connect(g);
    g.connect(transitionGain);

    o1.start(t);
    o2.start(t);
    o1.stop(t + 0.38);
    o2.stop(t + 0.38);
  } catch {
    // ignore
  }
}


// ------------------------------------------------------------
// Transição (Realista): pequenos FX para timbres mais naturais
// ------------------------------------------------------------
function connectTransitionFX(srcNode, wet = 0.18) {
  // Mix seco + um "mini reverb" via delay com feedback e lowpass.
  // (Leve o suficiente para não embolar, mas dá sensação de espaço.)
  try {
    if (!audioCtx || !transitionGain || !srcNode) return;

    // Dry
    srcNode.connect(transitionGain);

    // Wet
    const w = clamp(Number(wet) || 0, 0, 0.6);
    if (w <= 0.0001) return;

    const delay = audioCtx.createDelay(0.25);
    delay.delayTime.setValueAtTime(0.045, audioCtx.currentTime);

    const fb = audioCtx.createGain();
    fb.gain.setValueAtTime(0.22, audioCtx.currentTime);

    const lp = audioCtx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(3200, audioCtx.currentTime);
    lp.Q.setValueAtTime(0.5, audioCtx.currentTime);

    const wetGain = audioCtx.createGain();
    wetGain.gain.setValueAtTime(w, audioCtx.currentTime);

    srcNode.connect(delay);
    delay.connect(lp);
    lp.connect(wetGain);
    wetGain.connect(transitionGain);

    // feedback loop
    lp.connect(fb);
    fb.connect(delay);
  } catch {
    // ignore
  }
}

function playBellReal(atTime, baseFreq = 988, amp = 1.0) {
  // Bell mais realista (parciais inarmônicas + decay longo + "hit" de ruído)
  try {
    ensureAudio();
    audioCtx.resume?.();
    if (!audioCtx || !transitionGain) return;

    const t = atTime;
    const base = clamp(Number(amp) || 0, 0, 1.25);

    const out = audioCtx.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(Math.max(0.00025, base), t + 0.006);
    out.gain.exponentialRampToValueAtTime(0.0001, t + 1.15);

    const partials = [
      { r: 1.00, g: 1.00 },
      { r: 2.03, g: 0.35 },
      { r: 2.74, g: 0.22 },
      { r: 5.40, g: 0.12 },
    ];

    partials.forEach((p) => {
      const o = audioCtx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(baseFreq * p.r, t);
      o.detune.setValueAtTime((Math.random() * 10 - 5), t);

      const g = audioCtx.createGain();
      g.gain.setValueAtTime(p.g, t);

      o.connect(g);
      g.connect(out);

      o.start(t);
      o.stop(t + 1.25);
    });

    // "hit" de ruído bem curto
    const nSize = 256;
    const nBuf = audioCtx.createBuffer(1, nSize, audioCtx.sampleRate);
    const nData = nBuf.getChannelData(0);
    for (let i = 0; i < nSize; i++) nData[i] = (Math.random() * 2 - 1) * (1 - i / nSize) * 0.7;

    const nSrc = audioCtx.createBufferSource();
    nSrc.buffer = nBuf;

    const hp = audioCtx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(550, t);

    const ng = audioCtx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.exponentialRampToValueAtTime(base * 0.35, t + 0.003);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);

    nSrc.connect(hp);
    hp.connect(ng);
    ng.connect(out);

    connectTransitionFX(out, 0.22);

    nSrc.start(t);
    nSrc.stop(t + 0.05);
  } catch {
    // ignore
  }
}

function playAlarmReal(atTime, amp = 1.0) {
  // Despertador mais natural (2 tons alternando + leve vibrato)
  try {
    ensureAudio();
    audioCtx.resume?.();
    if (!audioCtx || !transitionGain) return;

    const t0 = atTime;
    const a = clamp(Number(amp) || 0, 0, 1.25);

    const mk = (t, f) => {
      const osc = audioCtx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);

      // vibrato leve
      const lfo = audioCtx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(6.5, t);

      const lfoGain = audioCtx.createGain();
      lfoGain.gain.setValueAtTime(12, t); // cents-ish

      lfo.connect(lfoGain);
      lfoGain.connect(osc.detune);

      const g = audioCtx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.00025, a), t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);

      osc.connect(g);

      connectTransitionFX(g, 0.12);

      lfo.start(t);
      osc.start(t);
      osc.stop(t + 0.20);
      lfo.stop(t + 0.20);
    };

    mk(t0 + 0.00, 880);
    mk(t0 + 0.22, 660);
    mk(t0 + 0.44, 880);
    mk(t0 + 0.66, 660);
  } catch {
    // ignore
  }
}

function playElevatorReal(atTime, amp = 1.0) {
  // Ding de elevador realista (2 sinos curtos e musicais)
  playBellReal(atTime + 0.00, 988, amp);
  playBellReal(atTime + 0.18, 1319, amp);
}

function playKitchenTimerReal(atTime, amp = 1.0) {
  // "Timer de cozinha": 3 dings mais longos
  playBellReal(atTime + 0.00, 880, amp);
  playBellReal(atTime + 0.32, 880, amp);
  playBellReal(atTime + 0.64, 880, amp);
}

function playOfficeChimeReal(atTime, amp = 1.0) {
  // Chime suave (tipo notificação / elevador corporativo)
  playBellReal(atTime + 0.00, 784, amp);
  playBellReal(atTime + 0.22, 988, amp);
  playBellReal(atTime + 0.48, 1175, amp);
}
function playWoodBlock(atTime, freq = 700, amp = 1.0) {
  // Ataque curto + filtragem para "timbre" de bloco
  try {
    ensureAudio();
    audioCtx.resume?.();
    if (!audioCtx || !transitionGain) return;

    const t = atTime;

    const osc = audioCtx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);

    const bp = audioCtx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(freq, t);
    bp.Q.setValueAtTime(18, t);

    const g = audioCtx.createGain();
    const base = clamp(Number(amp) || 0, 0, 1.2);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, base), t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);

    osc.connect(bp);
    bp.connect(g);
    g.connect(transitionGain);

    osc.start(t);
    osc.stop(t + 0.11);
  } catch {
    // ignore
  }
}

function playPhaseTransitionSound(kind = 'generic', atTime = null) {
  // Sons de transição (diferentes do metrônomo) tocados:
  // - na troca Work <-> Break
  // - opcionalmente também ao final do timer (usa o mesmo estilo)
  // O usuário escolhe o estilo em "Transição".
  ensureAudio();
  const t = (atTime ?? (audioCtx?.currentTime ?? 0) + 0.01);
  const style = getTransitionStyle();

  // ✅ Transições usam o MESMO som do "fim" (igual em Work→Break e Break→Work)
  // Isso garante que o som seja idêntico ao som final do ciclo/timer.
  if (kind === 'workToBreak' || kind === 'breakToWork') {
    playTimerDoneSound(t);
    return;
  }


  const dir = (kind === 'workToBreak') ? 'down' : (kind === 'breakToWork') ? 'up' : 'neutral';

  // Helpers de pequenos padrões de beeps
  const triadAsc = (t0, base = 784, amp = 0.88) => {
    playBeep({ t: t0 + 0.00, f0: base,      f1: base,      dur: 0.11, type: 'sine', amp });
    playBeep({ t: t0 + 0.13, f0: base*1.25, f1: base*1.25, dur: 0.11, type: 'sine', amp });
    playBeep({ t: t0 + 0.26, f0: base*1.50, f1: base*1.50, dur: 0.13, type: 'sine', amp: amp + 0.05 });
  };

  const triadDesc = (t0, base = 784, amp = 0.88) => {
    playBeep({ t: t0 + 0.00, f0: base*1.50, f1: base*1.50, dur: 0.12, type: 'sine', amp });
    playBeep({ t: t0 + 0.14, f0: base*1.25, f1: base*1.25, dur: 0.11, type: 'sine', amp });
    playBeep({ t: t0 + 0.26, f0: base,      f1: base,      dur: 0.12, type: 'sine', amp: amp - 0.02 });
  };

  const doubleBeep = (t0, f = 920, amp = 0.92) => {
    playBeep({ t: t0 + 0.00, f0: f, f1: f, dur: 0.11, type: 'square', amp });
    playBeep({ t: t0 + 0.14, f0: f*0.78, f1: f*0.78, dur: 0.11, type: 'square', amp: amp - 0.03 });
  };

  const alarmClock = (t0, amp = 0.95) => {
    // "Despertador" — série rápida de beeps quadrados
    const fA = 1350, fB = 980;
    const gap = 0.11;
    for (let i = 0; i < 6; i++) {
      const f = (i % 2 === 0) ? fA : fB;
      playBeep({ t: t0 + i*gap, f0: f, f1: f, dur: 0.08, type: 'square', amp });
    }
  };

  const elevatorDing = (t0, amp = 0.92) => {
    // "Elevador" — chime curto em duas notas (bell)
    playBell(t0 + 0.00, 988, amp);
    playBell(t0 + 0.16, 1319, amp);
  };

  const buzzer = (t0, amp = 0.95) => {
    // buzz mais grave e "industrial"
    playBeep({ t: t0, f0: 170, f1: 170, dur: 0.28, type: 'sawtooth', amp });
  };

  const retroGame = (t0, amp = 0.92) => {
    // 3 beeps curtinhos em escada
    playBeep({ t: t0 + 0.00, f0: 880, f1: 880, dur: 0.07, type: 'square', amp });
    playBeep({ t: t0 + 0.09, f0: 1046, f1: 1046, dur: 0.07, type: 'square', amp });
    playBeep({ t: t0 + 0.18, f0: 1319, f1: 1319, dur: 0.08, type: 'square', amp: amp + 0.02 });
  };

  // Execução por estilo
  switch (style) {
    case 'sweep': {
      // sweep direcional (clássico)
      if (dir === 'down') return playBeep({ t, f0: 1100, f1: 650, dur: 0.18, type: 'square', amp: 0.95 });
      if (dir === 'up') return playBeep({ t, f0: 650, f1: 1100, dur: 0.18, type: 'square', amp: 0.95 });
      return playBeep({ t, f0: 980, f1: 980, dur: 0.15, type: 'square', amp: 0.9 });
    }

    case 'double': {
      if (dir === 'down') return doubleBeep(t, 940, 0.92);
      if (dir === 'up') return doubleBeep(t, 1040, 0.92);
      return doubleBeep(t, 980, 0.92);
    }

    case 'bell': {
      // sino simples (leve diferença por direção)
      if (dir === 'down') return playBell(t, 880, 0.95);
      if (dir === 'up') return playBell(t, 1046, 0.95);
      return playBell(t, 988, 0.95);
    }

    case 'wood': {
      if (dir === 'down') return playWoodBlock(t, 620, 0.95);
      if (dir === 'up') return playWoodBlock(t, 820, 0.95);
      return playWoodBlock(t, 720, 0.95);
    }

    case 'tick': {
      // ruído curtinho
      return playNoiseTick(t, 0.95);
    }

    case 'triad': {
      // agora também funciona nas transições (asc/desc)
      if (dir === 'down') return triadDesc(t, 784, 0.86);
      if (dir === 'up') return triadAsc(t, 784, 0.86);
      return triadAsc(t, 784, 0.86);
    }

    case 'alarm': {
      return alarmClock(t, 0.95);
    }

    case 'elevator': {
      return elevatorDing(t, 0.92);
    }

    case 'buzzer': {
      return buzzer(t, 0.95);
    }

    case 'retro': {
      return retroGame(t, 0.92);
    }

    default: {
      // fallback seguro
      return playBeep({ t, f0: 780, f1: 1180, dur: 0.16, type: 'triangle', amp: 0.95 });
    }
  }
}

function playTimerDoneSound(atTime = null) {
  // Som ao finalizar o timer (ou o último ciclo)
  // Mantém bem claro e diferente do metrônomo.
  ensureAudio();
  const t0 = (atTime ?? (audioCtx?.currentTime ?? 0) + 0.01);
  const style = getTransitionStyle();

  // --- Presets REALISTAS (sintetizados) ---
  if (style === 'alarm_real') {
    playAlarmReal(t0, 1.0);
    return;
  }

  if (style === 'elevator_real') {
    playElevatorReal(t0, 1.0);
    return;
  }

  if (style === 'kitchen_real') {
    playKitchenTimerReal(t0, 1.0);
    return;
  }

  if (style === 'chime_real') {
    playOfficeChimeReal(t0, 1.0);
    return;
  }



  if (style === 'bell') {
    // 3 sinos ascendentes
    playBell(t0 + 0.00, 784, 0.95);
    playBell(t0 + 0.18, 988, 0.95);
    playBell(t0 + 0.36, 1175, 1.0);
    return;
  }

  if (style === 'wood') {
    playWoodBlock(t0 + 0.00, 560, 1.0);
    playWoodBlock(t0 + 0.16, 680, 1.0);
    playWoodBlock(t0 + 0.32, 820, 1.0);
    return;
  }

  if (style === 'tick') {
    playNoiseTick(t0 + 0.00, 1.0);
    playNoiseTick(t0 + 0.13, 1.0);
    playNoiseTick(t0 + 0.26, 1.0);
    return;
  }

  if (style === 'triad') {
    // triad final (curto e musical)
    playBeep({ t: t0 + 0.00, f0: 784,  f1: 784,  dur: 0.14, type: 'sine', amp: 0.9 });
    playBeep({ t: t0 + 0.16, f0: 988,  f1: 988,  dur: 0.14, type: 'sine', amp: 0.9 });
    playBeep({ t: t0 + 0.32, f0: 1175, f1: 1175, dur: 0.16, type: 'sine', amp: 1.0 });
    return;
  }

  if (style === 'double') {
    // 2 duplas para "fim"
    playBeep({ t: t0 + 0.00, f0: 950, f1: 950, dur: 0.11, type: 'square', amp: 1.0 });
    playBeep({ t: t0 + 0.14, f0: 950, f1: 950, dur: 0.11, type: 'square', amp: 1.0 });
    playBeep({ t: t0 + 0.34, f0: 1250, f1: 1250, dur: 0.12, type: 'square', amp: 1.05 });
    playBeep({ t: t0 + 0.48, f0: 1250, f1: 1250, dur: 0.12, type: 'square', amp: 1.05 });
    return;
  }


  if (style === 'alarm') {
    // "despertador": sequência rápida e chamativa
    const gap = 0.10;
    const fA = 1500, fB = 1050;
    for (let i = 0; i < 7; i++) {
      const f = (i % 2 === 0) ? fA : fB;
      playBeep({ t: t0 + i*gap, f0: f, f1: f, dur: 0.075, type: 'square', amp: 1.0 });
    }
    return;
  }

  if (style === 'elevator') {
    // "elevador": ding em duas notas
    playBell(t0 + 0.00, 988, 0.95);
    playBell(t0 + 0.16, 1319, 0.95);
    return;
  }

  if (style === 'buzzer') {
    // buzz grave
    playBeep({ t: t0 + 0.00, f0: 170, f1: 170, dur: 0.32, type: 'sawtooth', amp: 1.05 });
    playBeep({ t: t0 + 0.36, f0: 170, f1: 170, dur: 0.32, type: 'sawtooth', amp: 1.05 });
    return;
  }

  if (style === 'retro') {
    // retro game: 4 beeps em escada
    playBeep({ t: t0 + 0.00, f0: 880,  f1: 880,  dur: 0.08, type: 'square', amp: 0.95 });
    playBeep({ t: t0 + 0.10, f0: 1046, f1: 1046, dur: 0.08, type: 'square', amp: 0.95 });
    playBeep({ t: t0 + 0.20, f0: 1319, f1: 1319, dur: 0.09, type: 'square', amp: 0.98 });
    playBeep({ t: t0 + 0.32, f0: 1567, f1: 1567, dur: 0.10, type: 'square', amp: 1.0 });
    return;
  }

  // sweep (padrão): 3 bipes curtos ascendentes
  playBeep({ t: t0 + 0.00, f0: 900,  f1: 1200, dur: 0.14, type: 'square', amp: 1.0 });
  playBeep({ t: t0 + 0.16, f0: 1050, f1: 1400, dur: 0.14, type: 'square', amp: 1.0 });
  playBeep({ t: t0 + 0.32, f0: 1200, f1: 1650, dur: 0.16, type: 'square', amp: 1.05 });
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

function schedulePolyStep(stepIndex, time) {
  if (!polyActive) return;
  if (!polyPattern.length) return;

  const kind = polyPattern[stepIndex] || 0;

  // Visual sempre (inclusive em pausas), igual ao principal
  schedulePolyPatternStepVisual(stepIndex, kind, time, polyVisualNonce);

  // Áudio apenas quando não for pausa
  if (kind === 0) return;
  clickSoundPoly(kind, time);
}

function nextPolyStep() {
  if (!polyPattern.length) return;
  polyNextNoteTime += polyStepIntervalSec;
  polyCurrentStep = (polyCurrentStep + 1) % polyPattern.length;
}

function mainBarDurationSec(bpmNow, tsNumNow, tsDenNow) {
  const bpmSafe = clamp(Number(bpmNow) || 120, 20, 300);
  const n = clamp(Number(tsNumNow) || 4, 1, 32);
  const d = clamp(Number(tsDenNow) || 4, TS_DEN_MIN, TS_DEN_MAX);
  return secondsPerBeatFor(bpmSafe, d) * n;
}

function polyArmIfNeeded() {
  // Checkbox é a intenção do usuário.
  polyEnabled = Boolean(el.polyEnabled?.checked);
  if (!polyEnabled) {
    polyActive = false;
    polyArmed = false;
    polyNextNoteTime = Number.POSITIVE_INFINITY;
    polyBarEndTime = 0;
    polyVisualNonce++;
    clearPolyPlayhead();
    return;
  }

  // Se já estiver ativo, segue.
  if (polyActive) return;

  // Se estiver tocando, entra no próximo compasso (armado).
  if (transportState !== 'idle') {
    polyArmed = true;
    polyNextNoteTime = Number.POSITIVE_INFINITY;
    polyBarEndTime = 0;
    polyVisualNonce++;
    clearPolyPlayhead();
    return;
  }

  // Parado: pode ficar ativo para iniciar junto no start.
  polyActive = true;
  polyArmed = false;
}

function polyHandleBarStart(barStartTime, bpmNow, tsNumNow, tsDenNow) {
  // Chamada sempre que o principal agenda a 1ª subdivisão do compasso.
  // - Se foi ligado durante execução, ativa aqui.
  // - Se está ligado desde o começo, apenas reancora para manter alinhado.
  if (!polyEnabled) return;
  if (!polyPattern.length) return;

  if (!polyActive && !polyArmed) return;

  // Ativa no compasso seguinte quando armado
  if (polyArmed) {
    polyActive = true;
    polyArmed = false;
    polyVisualNonce++;
    clearPolyPlayhead();
  }

  if (!polyActive) return;

  const barDur = mainBarDurationSec(bpmNow, tsNumNow, tsDenNow);
  polyStepIntervalSec = barDur / Math.max(1, polyPattern.length);
  polyCurrentStep = 0;
  polyNextNoteTime = barStartTime;
  polyBarEndTime = barStartTime + barDur;
}

// ---- Sequência de compassos (modo variável) durante execução ----
let runtimeVarMeter = {
  enabled: false,
  seq: [],
  seqPos: 0,
  step: 0,
  bpm: 120,
  visualSeqPos: 0
};

function clearRuntimeVarMeter() {
  runtimeVarMeter.enabled = false;
  runtimeVarMeter.seq = [];
  runtimeVarMeter.seqPos = 0;
  runtimeVarMeter.step = 0;
  runtimeVarMeter.visualSeqPos = 0;
}

function secondsPerBeatFor(bpm, beatUnitLocal) {
  const bpmSafe = clamp(Number(bpm) || 120, 20, 300);
  const unit = clamp(Number(beatUnitLocal) || 4, TS_DEN_MIN, TS_DEN_MAX);
  return (60 / bpmSafe) * (4 / unit);
}

function stepIntervalSecFor(bpm, beatUnitLocal, stepsPerBeatLocal) {
  const spb = clamp(Number(stepsPerBeatLocal) || 2, 1, 16);
  return secondsPerBeatFor(bpm, beatUnitLocal) / spb;
}

function runtimeApplyMeterToUI(ctx) {
  if (!ctx) return;

  beatsPerBar = clamp(Number(ctx.tsNum) || 4, 1, 32);
  beatUnit = clamp(Number(ctx.tsDen) || 4, TS_DEN_MIN, TS_DEN_MAX);
  stepsPerBeat = clamp(Number(ctx.resolution) || 2, 1, 16);

  const totalSteps = beatsPerBar * stepsPerBeat;
  pattern = Array.isArray(ctx.patternArr) ? ctx.patternArr.slice(0, totalSteps) : new Array(totalSteps).fill(0);

  if (el.tsNum) el.tsNum.value = String(beatsPerBar);
  if (el.tsDen) el.tsDen.value = String(beatUnit);
  if (el.resolution) el.resolution.value = String(stepsPerBeat);

  if (el.meterMeta) {
    const sub = stepsPerBeat === 1 ? '1 subdivisão' : `${stepsPerBeat} subdivisões`;
    el.meterMeta.textContent = `${beatsPerBar}/${beatUnit} • ${sub}`;
  }

  renderPatternGrid();
  updatePatternText();
}

function schedulePatternStepVisualVar(stepIndex, kindInt, time, nonce, ctx, seqPos) {
  if (!audioCtx) return;
  const delay = Math.max(0, (time - audioCtx.currentTime) * 1000);
  window.setTimeout(() => {
    if (nonce !== visualNonce) return;
    if (!isRunning) return;
    if (phase === 'break') return;
    if (!runtimeVarMeter.enabled) return;

    if (runtimeVarMeter.visualSeqPos !== seqPos) {
      runtimeApplyMeterToUI(ctx);
      runtimeVarMeter.visualSeqPos = seqPos;
    }
    triggerPatternStepVisual(stepIndex, kindInt, nonce);
  }, delay);
}

function scheduleStepVar(stepIndex, time, ctx, seqPos) {
  const kind = (ctx?.patternArr?.[stepIndex] ?? 0) || 0;
  schedulePatternStepVisualVar(stepIndex, kind, time, visualNonce, ctx, seqPos);
  if (kind === 0) return;
  clickSound(kind, time);
  scheduleFlash(kind, time);
}

function nextStep() {
  nextNoteTime += stepIntervalSec();
  currentStep = (currentStep + 1) % pattern.length;
}

function nextStepVar() {
  const ctx = runtimeVarMeter.seq[runtimeVarMeter.seqPos];
  const totalSteps = ctx?.patternArr?.length || (clamp(Number(ctx?.tsNum) || 4, 1, 32) * clamp(Number(ctx?.resolution) || 2, 1, 16));

  nextNoteTime += stepIntervalSecFor(runtimeVarMeter.bpm, ctx?.tsDen, ctx?.resolution);

  runtimeVarMeter.step++;
  if (runtimeVarMeter.step >= totalSteps) {
    runtimeVarMeter.step = 0;
    runtimeVarMeter.seqPos = (runtimeVarMeter.seqPos + 1) % runtimeVarMeter.seq.length;
  }
}

function schedulerTick() {
  if (!audioCtx) return;

  // Incremento de BPM por tempo (contagem só enquanto o scheduler estiver ativo)
  tickBpmIncTimeMode();

  if (runtimeVarMeter.enabled && Array.isArray(runtimeVarMeter.seq) && runtimeVarMeter.seq.length) {
    const horizon = audioCtx.currentTime + scheduleAheadTime;
    while (nextNoteTime < horizon) {
      const ctx = runtimeVarMeter.seq[runtimeVarMeter.seqPos];
      if (runtimeVarMeter.step === 0) {
        // Incremento por compasso: sempre na 1ª batida (step 0) do compasso
        maybeScheduleBpmIncOnBarStart(nextNoteTime);

        // Polirritmia: reancora no início do compasso do principal
        polyHandleBarStart(nextNoteTime, runtimeVarMeter.bpm, ctx.tsNum, ctx.tsDen);
      }
      scheduleStepVar(runtimeVarMeter.step, nextNoteTime, ctx, runtimeVarMeter.seqPos);
      nextStepVar();
    }

    // Polirritmia segue o compasso do principal (mesmo em compassos variáveis)
    while (polyActive && polyNextNoteTime < horizon && polyNextNoteTime < polyBarEndTime) {
      schedulePolyStep(polyCurrentStep, polyNextNoteTime);
      nextPolyStep();
    }
    return;
  }

  const horizon = audioCtx.currentTime + scheduleAheadTime;
  while (nextNoteTime < horizon) {
    if (currentStep === 0) {
      // Incremento por compasso: sempre na 1ª batida (step 0)
      maybeScheduleBpmIncOnBarStart(nextNoteTime);

      // Polirritmia: reancora no início do compasso do principal
      const bpmNow = clamp(Number(el.bpm?.value) || 120, 20, 300);
      polyHandleBarStart(nextNoteTime, bpmNow, beatsPerBar, beatUnit);
    }
    scheduleStep(currentStep, nextNoteTime);
    nextStep();
  }

  // Polirritmia (modo normal)
  while (polyActive && polyNextNoteTime < horizon && polyNextNoteTime < polyBarEndTime) {
    schedulePolyStep(polyCurrentStep, polyNextNoteTime);
    nextPolyStep();
  }
}


function startScheduler() {
  // Scheduler em Web Worker reduz jitter quando a thread principal está ocupada (UI, reflow, etc.)
  // Fallback automático para setInterval quando Worker não estiver disponível.
  stopScheduler();
  // NÃO limpar runtimeVarMeter aqui.
  // Ele pode ter sido configurado imediatamente antes de startMetronome()
  // (modo de compassos variáveis durante treino). Limpar aqui impediria
  // a troca de compassos em runtime.

  if (window.Worker) {
    const workerCode = `
      let t = null;
      self.onmessage = (e) => {
        const msg = e.data || {};
        if (msg.cmd === 'start') {
          const interval = Number(msg.interval) || 25;
          if (t) clearInterval(t);
          t = setInterval(() => self.postMessage({ type: 'tick' }), interval);
        }
        if (msg.cmd === 'stop') {
          if (t) clearInterval(t);
          t = null;
        }
      };
    `;
    const blob = new Blob([workerCode], { type: 'application/javascript' });
    const url = URL.createObjectURL(blob);
    schedulerWorker = new Worker(url);
    URL.revokeObjectURL(url);

    schedulerWorker.onmessage = () => schedulerTick();
    schedulerWorker.postMessage({ cmd: 'start', interval: lookaheadMs });
    return;
  }

  // Fallback
  schedulerTimer = window.setInterval(schedulerTick, lookaheadMs);
}

function stopScheduler() {
  if (schedulerWorker) {
    try {
      schedulerWorker.postMessage({ cmd: 'stop' });
      schedulerWorker.terminate();
    } catch (_) {}
    schedulerWorker = null;
  }
  if (schedulerTimer) window.clearInterval(schedulerTimer);
  schedulerTimer = null;
}


// Ajuste dinâmico: em background o browser pode throttlar timers;
// aumentamos o "ahead" para evitar buracos no áudio.
document.addEventListener('visibilitychange', () => {
  scheduleAheadTime = document.hidden ? 0.5 : 0.25;
});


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

// Tags: campo livre separado por vírgula (ex: "aquecimento, técnica")
function parseTags(raw) {
  const str = String(raw || '').trim();
  if (!str) return [];
  const parts = str
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);

  // Remove duplicadas (case-insensitive), preservando a primeira ocorrência
  const seen = new Set();
  const out = [];
  for (const t of parts) {
    const k = t.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(t);
  }
  return out;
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


  // Atualiza o texto do canto superior direito conforme fase/execução
  try { refreshHeaderNote(); } catch (_) {}
}


// ---------- Header note (canto superior direito) ----------
// Regras:
// - Só aparece quando estiver executando algo.
// - Se uma rotina de treino estiver rodando: mostra o nome do evento na cor do evento.
// - Sem rotina: se o metrônomo estiver rodando, mostra "Metrônomo" ou "Intervalo" (fase).
function setHeaderNote(text = '', color = '') {
  if (!el.timerNote) return;
  const t = (text ?? '').toString().trim();

  if (!t) {
    el.timerNote.textContent = '';
    el.timerNote.style.color = '';
    el.timerNote.style.removeProperty('--status-accent');
    el.timerNote.classList.remove('accented');
    el.timerNote.hidden = true;
    return;
  }

  el.timerNote.hidden = false;
  el.timerNote.textContent = t;
  const c = (color ?? '').toString().trim();
  if (c) {
    // Mantém o mesmo “pill style” do status, porém com acento na cor do evento
    el.timerNote.style.setProperty('--status-accent', c);
    el.timerNote.classList.add('accented');
  } else {
    el.timerNote.style.removeProperty('--status-accent');
    el.timerNote.classList.remove('accented');
  }
  // Para compatibilidade com temas/estilos antigos
  el.timerNote.style.color = c ? c : '';
}

function refreshHeaderNote() {
  if (!el.timerNote) return;

  // Protege contra TDZ caso algum fluxo chame cedo demais
  let rt = null;
  try { rt = trainingStore?.runtime || null; } catch (_) { rt = null; }

  const routineRunning = Boolean(rt && rt.running);

  if (routineRunning) {
    let ev = null;
    try {
      const r = activeRoutine();
      ev = r?.events?.[rt.eventIndex] || null;
    } catch (_) { ev = null; }

    const label = (ev?.name || (ev?.type === 'interval' ? 'Intervalo' : 'Treino')).toString().trim();
    setHeaderNote(label, ev?.color || '');
    // também atualiza o estado dos botões de navegação
    try { updateHeaderEventNav(); } catch (_) {}
    return;
  }

  if (isRunning) {
    setHeaderNote(phase === 'break' ? 'Intervalo' : 'Metrônomo', '');
    try { updateHeaderEventNav(); } catch (_) {}
    return;
  }

  setHeaderNote('', '');
  try { updateHeaderEventNav(); } catch (_) {}
  try { trainingRoutineHistorySyncRunningState(); } catch (_) {}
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
updateIntervalControlsAvailability();
    persist();
    try { refreshHeaderNote(); } catch (_) {}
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
setTimerInputValue('00:00');
  } else {
    if (intervalsOn && bms > 0) {
      const cyc = cyclesFromUI();
} else {
}
    setTimerInputValue(msToClock(ms));
  }

  updateIntervalControlsAvailability();
  try { refreshHeaderNote(); } catch (_) {}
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
updateIntervalControlsAvailability();
    try { refreshHeaderNote(); } catch (_) {}
    return;
  }

  const ms = durationMsFromUI();
  if (ms <= 0) {
    el.timerInput.value = '00:00';

    // Treino: se estiver executando uma rotina, avança automaticamente
    try { trainingHandleTimerFinished(); } catch (_) {}
    el.timerInput.readOnly = false;
updateIntervalControlsAvailability();
    try { refreshHeaderNote(); } catch (_) {}
    return;
  }

  const intervalsOn = Boolean(el.intervalEnabled?.checked);
  const bms = intervalsOn ? breakMsFromUI() : 0;

  // se não houver intervalo, usa o timer simples (mesma regra antiga)
  if (!intervalsOn || bms <= 0) {
    timerEndEpochMs = Date.now() + ms;
el.timerInput.value = msToClock(ms);

    if (timerDisplayId) clearInterval(timerDisplayId);
    timerDisplayId = setInterval(() => {
      const remaining = Math.max(0, timerEndEpochMs - Date.now());
      el.timerInput.value = msToClock(remaining);
      try { tickWarmupRamp(); } catch (_) {}

      if (remaining <= 0) {
        stopMetronome(true, 'timer');
      }
    }, 150);

    updateIntervalControlsAvailability();
    try { refreshHeaderNote(); } catch (_) {}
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
if (timerDisplayId) clearInterval(timerDisplayId);
  timerDisplayId = setInterval(() => {
    const remaining = Math.max(0, phaseEndEpochMs - Date.now());
    el.timerInput.value = msToClock(remaining);
    try { tickWarmupRamp(); } catch (_) {}

    if (remaining > 0) return;

    // transição de fase
    if (phase === 'work') {
      // para apenas o metrônomo (mantém "sessão" ativa)
      stopScheduler();

      
      clearPatternPlayhead();
      // som de transição (diferente do metrônomo)
      playPhaseTransitionSound('workToBreak');

      setPhaseUI('break');
      triggerFlash('break');
      phaseEndEpochMs = Date.now() + breakDurationMs;
      const done = (cyclesTotal - cyclesLeft) + 1;
try { refreshHeaderNote(); } catch (_) {}
return;
    }

    if (phase === 'break') {
      cyclesLeft = Math.max(0, cyclesLeft - 1);

      if (cyclesLeft <= 0) {
        stopMetronome(true, 'intervals');
        try { refreshHeaderNote(); } catch (_) {}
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
// som de transição (diferente do metrônomo)
      playPhaseTransitionSound('breakToWork');
    }
  }, 150);

  updateIntervalControlsAvailability();
  try { refreshHeaderNote(); } catch (_) {}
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
  beatUnit = clamp(Number(el.tsDen.value) || 4, TS_DEN_MIN, TS_DEN_MAX);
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
  return k === 2 ? PAT_GLYPH_STRONG : (k === 1 ? PAT_GLYPH_WEAK : PAT_GLYPH_REST);
}

function updatePatternText() {
  // UI: símbolos (■ forte, □ fraco, ‒ pausa)
  const s = pattern.map(k => (k === 2 ? PAT_GLYPH_STRONG : (k === 1 ? PAT_GLYPH_WEAK : PAT_GLYPH_REST))).join('');
  el.patternText.textContent = s || '—';
}

function applyPatternFromText(raw) {
  if (!raw) return;
  const s = String(raw).replace(/\s+/g, '');
  if (!s) return;

  const arr = Array.from(s).map(glyphToKind);

  // Ajusta para o tamanho atual do compasso
  for (let i = 0; i < pattern.length; i++) {
    pattern[i] = arr[i] ?? 0;
  }

  renderPatternGrid();
  updatePatternText();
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

// ---------- Polirritmia: Pattern/Grid ----------
function updatePolyMeterMeta() {
  // (meta opcional - por enquanto não exibimos texto dedicado)
}

function rebuildPolyPatternFromSettings(preservePattern = false, forceWhileRunning = false) {
  if (!el.polyTsNum || !el.polyTsDen || !el.polyResolution) return;

  // Regra: não permitir mudar o tipo de compasso/resolução do poly após iniciar o metrônomo.
  // Exceção: pode (re)construir o array de pattern caso esteja vazio, sem alterar controles.
  if (transportState !== 'idle' && !forceWhileRunning) return;

  polyBeatsPerBar = clamp(Number(el.polyTsNum.value) || 4, 1, 32);
  polyBeatUnit = clamp(Number(el.polyTsDen.value) || 4, TS_DEN_MIN, TS_DEN_MAX);
  polyStepsPerBeat = clamp(Number(el.polyResolution.value) || 2, 1, 16);

  const totalSteps = polyBeatsPerBar * polyStepsPerBeat;
  if (!preservePattern || polyPattern.length !== totalSteps) {
    polyPattern = new Array(totalSteps).fill(0);
    // padrão: clique em todas as batidas; forte no 1
    for (let b = 0; b < polyBeatsPerBar; b++) {
      const idx = b * polyStepsPerBeat;
      polyPattern[idx] = (b === 0) ? 2 : 1;
    }
  }

  renderPolyPatternGrid();
  persist();
}

function renderPolyPatternGrid() {
  if (!el.polyPatternGrid) return;
  el.polyPatternGrid.innerHTML = '';

  // Re-render invalida referências antigas
  polyVisualNonce++;
  clearPolyPlayhead();

  polyStepButtons = [];

  const totalSteps = polyPattern.length;
  el.polyPatternGrid.style.gridTemplateColumns = `repeat(${totalSteps}, minmax(0, 1fr))`;

  for (let i = 0; i < totalSteps; i++) {
    const btn = document.createElement('button');
    btn.className = 'step';
    btn.type = 'button';
    btn.dataset.index = String(i);

    const isBeatStart = (i % polyStepsPerBeat) === 0;
    if (isBeatStart) btn.classList.add('beatStart');

    setStepVisual(btn, polyPattern[i], isBeatStart);

    btn.addEventListener('click', () => {
      if (!el.polyEnabled?.checked) return;
      const idx = Number(btn.dataset.index);
      polyPattern[idx] = cycleKind(polyPattern[idx]);
      setStepVisual(btn, polyPattern[idx], (idx % polyStepsPerBeat) === 0);
      persist();
    });

    btn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (!el.polyEnabled?.checked) return;
      const idx = Number(btn.dataset.index);
      polyPattern[idx] = 0;
      setStepVisual(btn, polyPattern[idx], (idx % polyStepsPerBeat) === 0);
      persist();
    });

    el.polyPatternGrid.appendChild(btn);
    polyStepButtons.push(btn);
  }
}

// ---------- Controls ----------
// Estado do transporte (idle | active | paused)
let transportState = 'idle';
let mainPausedRemainingMs = 0;

function setTransportUI() {
  const isActive = transportState === 'active';
  const isPaused = transportState === 'paused';

  // Status pill
  let label = 'Parado';
  if (isPaused) label = 'Pausado';
  else if (isActive) label = (phase === 'break' ? 'Intervalo' : 'Tocando');

  el.statusPill.textContent = label;
  el.statusPill.classList.toggle('running', isActive);
  el.statusPill.classList.toggle('break', isActive && phase === 'break');
  el.statusPill.classList.toggle('paused', isPaused);

  // Botão único vs dividido
  if (el.startStop) el.startStop.hidden = isActive || isPaused;
  if (el.startSplit) el.startSplit.hidden = !(isActive || isPaused);

  // Texto dos botões
  if (el.startStop) el.startStop.textContent = 'INICIAR';
  if (el.mainPauseResume) el.mainPauseResume.textContent = isPaused ? 'RETOMAR' : 'PAUSAR';

  document.body.classList.toggle('isRunning', isActive);

  // bloqueia alterações críticas durante execução/pausa para evitar confusão
  const lock = isActive || isPaused;
  el.tsNum.disabled = lock;
  el.tsDen.disabled = lock;
  el.resolution.disabled = lock;
  el.sound.disabled = lock;

  // Polirritmia: também trava mudanças críticas durante execução/pausa
  if (el.polyTsNum) el.polyTsNum.disabled = lock || !Boolean(el.polyEnabled?.checked);
  if (el.polyTsDen) el.polyTsDen.disabled = lock || !Boolean(el.polyEnabled?.checked);
  if (el.polyResolution) el.polyResolution.disabled = lock || !Boolean(el.polyEnabled?.checked);
  if (el.polySound) el.polySound.disabled = lock || !Boolean(el.polyEnabled?.checked);

  // durante execução/pausa, timer fica travado
  setTimerUIEnabled(!lock);
}

function startMetronome() {
  ensureAudio();
  audioCtx.resume?.();

  if (!pattern.length) rebuildPatternFromSettings(false);

  // Se estiver em modo variável (sequência), aplica o primeiro compasso antes de iniciar
  if (runtimeVarMeter?.enabled && Array.isArray(runtimeVarMeter.seq) && runtimeVarMeter.seq.length) {
    runtimeVarMeter.bpm = clamp(Number(el.bpm?.value) || 120, 20, 300);
    runtimeVarMeter.seqPos = 0;
    runtimeVarMeter.step = 0;
    runtimeVarMeter.visualSeqPos = 0;
    runtimeApplyMeterToUI(runtimeVarMeter.seq[0]);
  }

  // Polirritmia: garante pattern/config carregadas antes de iniciar
  polyEnabled = Boolean(el.polyEnabled?.checked);
  if (!polyPattern.length) rebuildPolyPatternFromSettings(false);
  polyActive = polyEnabled;
  polyArmed = false;
  polyNextNoteTime = Number.POSITIVE_INFINITY;
  polyBarEndTime = 0;
  polyVisualNonce++;
  clearPolyPlayhead();

  currentStep = 0;
  nextNoteTime = audioCtx.currentTime + 0.06;

  // Polirritmia: o alinhamento real é feito no scheduler no início do compasso (step 0)
  polyCurrentStep = 0;

  isRunning = true;
  transportState = 'active';
  setTransportUI();
  triggerFlash('start');

  // Incremento de BPM: começa a contagem do zero
  try { readBpmIncFromUI(); } catch (_) {}
  try { resetBpmIncRuntime(); } catch (_) {}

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
  transportState = 'idle';
  mainPausedRemainingMs = 0;
  setTransportUI();
  
  // limpa playhead/pulsos do grid
  visualNonce++;
  clearPatternPlayhead();
  polyVisualNonce++;
  clearPolyPlayhead();
  polyActive = false;
  polyArmed = false;
  polyNextNoteTime = Number.POSITIVE_INFINITY;
  polyBarEndTime = 0;
  try { resetBpmIncRuntime(); } catch (_) {}
  try { warmupRuntime.active = false; } catch (_) {}
if (!fromTimer) triggerFlash('stop');

  // garante que o display volte a ser editável após parada manual
  // (exceto quando estiver pausando uma rotina de treino, onde o timer deve ficar congelado)
  const trainingPaused = Boolean(trainingStore?.runtime?.running && trainingStore?.runtime?.paused);
  if (!trainingPaused) el.timerInput.readOnly = false;

  if (fromTimer) {
    // som final (diferente do metrônomo)
    playTimerDoneSound();

    // Mensagem breve de conclusão (depois some para respeitar a regra do cabeçalho)
    const doneMsg = (reason === 'intervals') ? 'Ciclo concluído.' : 'Fim do timer.';
    try { setHeaderNote(doneMsg, ''); } catch (_) {}
    if (reason !== 'intervals') triggerFlash('done');
    setTimeout(() => { try { refreshHeaderNote(); } catch (_) {} }, 1500);

el.timerInput.value = '00:00';

    // Treino: se estiver executando uma rotina, avança automaticamente
    try { trainingHandleTimerFinished(); } catch (_) {}
  } else {
}
  try { refreshHeaderNote(); } catch (_) {}
  persist();
  if (!fromTimer) updateTimerHint();
  try { refreshHeaderNote(); } catch (_) {}
}

// ---------- Transporte: start/pause/stop (botão dividido) ----------
function hasLoadedTrainingRoutine() {
  const r = activeRoutine();
  return Boolean(r && Array.isArray(r.events) && r.events.length > 0);
}

function startMainAction() {
  // Se existir rotina selecionada com eventos, inicia a rotina;
  // caso contrário, opera no modo manual (timer/intervalos do usuário).
  if (hasLoadedTrainingRoutine()) {
    transportState = 'active';
    mainPausedRemainingMs = 0;
    setTransportUI();
    trainingStartRoutine(0);
    return;
  }

  startMetronome();
}

function hardStopNormal(reason = 'manual') {
  // Para tudo, mesmo se estiver pausado (isRunning pode estar false)
  try { stopScheduler(); } catch (_) {}
  try { stopTimerDisplay(); } catch (_) {}
  isRunning = false;
  transportState = 'idle';
  mainPausedRemainingMs = 0;
  visualNonce++;
  clearPatternPlayhead();
  setTransportUI();

  el.timerInput.readOnly = false;
updateTimerHint();
  try { refreshHeaderNote(); } catch (_) {}
  persist();
}

function pauseNormalSession() {
  // Pausa o que estiver acontecendo no modo manual (timer/intervalos/metrônomo)
  const timed = isTimerEnabled();
  let remaining = 0;

  if (intervalModeActive && phase !== 'idle') {
    remaining = Math.max(0, (phaseEndEpochMs || 0) - Date.now());
  } else if (timerEndEpochMs) {
    remaining = Math.max(0, (timerEndEpochMs || 0) - Date.now());
  }

  mainPausedRemainingMs = remaining;

  if (timerDisplayId) {
    clearInterval(timerDisplayId);
    timerDisplayId = null;
  }

  // Pausa o áudio (sem resetar o modo do timer)
  if (isRunning) {
    isRunning = false;
    stopScheduler();
    visualNonce++;
    clearPatternPlayhead();
  }

  if (timed) {
    el.timerInput.readOnly = true;
    // Se o timer está ativo, congela o valor; se não, mantém o que estiver exibindo
    if (intervalModeActive || timerEndEpochMs) el.timerInput.value = msToClock(remaining);
  }

  transportState = 'paused';
  setTransportUI();
  persist();
}

function startManualTimerLoopSimple() {
  if (timerDisplayId) clearInterval(timerDisplayId);
  timerDisplayId = setInterval(() => {
    const remaining = Math.max(0, timerEndEpochMs - Date.now());
    el.timerInput.value = msToClock(remaining);
    if (remaining <= 0) stopMetronome(true, 'timer');
  }, 150);
}

function startManualTimerLoopInterval() {
  if (timerDisplayId) clearInterval(timerDisplayId);
  timerDisplayId = setInterval(() => {
    const remaining = Math.max(0, phaseEndEpochMs - Date.now());
    el.timerInput.value = msToClock(remaining);
    try { tickWarmupRamp(); } catch (_) {}

    if (remaining > 0) return;

    if (phase === 'work') {
      // entra no intervalo
      stopScheduler();
      clearPatternPlayhead();
      playPhaseTransitionSound('workToBreak');
      setPhaseUI('break');
      triggerFlash('break');
      phaseEndEpochMs = Date.now() + breakDurationMs;
      const done = (cyclesTotal - cyclesLeft) + 1;
return;
    }

    if (phase === 'break') {
      cyclesLeft = Math.max(0, cyclesLeft - 1);

      if (cyclesLeft <= 0) {
        stopMetronome(true, 'intervals');
        return;
      }

      // próximo ciclo
      const nextCycle = (cyclesTotal - cyclesLeft) + 1;
      setPhaseUI('work');
      triggerFlash('work');
      currentStep = 0;
      nextNoteTime = audioCtx.currentTime + 0.06;
      startScheduler();
      isRunning = true;
      phaseEndEpochMs = Date.now() + workDurationMs;
playPhaseTransitionSound('breakToWork');
    }
  }, 150);
}

function resumeNormalSession() {
  transportState = 'active';
  setTransportUI();

  // Retoma áudio apenas se não estiver em fase de intervalo
  if (intervalModeActive && phase === 'break') {
    // Mantém metrônomo parado, mas retoma o loop do timer
    phaseEndEpochMs = Date.now() + Math.max(0, mainPausedRemainingMs);
    startManualTimerLoopInterval();
    persist();
    return;
  }

  // retoma metrônomo
  ensureAudio();
  audioCtx.resume?.();
  nextNoteTime = audioCtx.currentTime + 0.06;
  startScheduler();
  isRunning = true;

  // retoma timers
  const timed = isTimerEnabled();
  if (timed) {
    el.timerInput.readOnly = true;

    if (intervalModeActive && phase !== 'idle') {
      phaseEndEpochMs = Date.now() + Math.max(0, mainPausedRemainingMs);
      startManualTimerLoopInterval();
    } else if (timerEndEpochMs) {
      timerEndEpochMs = Date.now() + Math.max(0, mainPausedRemainingMs);
      startManualTimerLoopSimple();
    }
  }

  mainPausedRemainingMs = 0;
  persist();
}

function toggleMainPauseResume() {
  // Pausa/retoma tanto rotina quanto modo manual
  const rt = trainingStore?.runtime;
  if (rt?.running) {
    if (rt.paused) {
      transportState = 'active';
      setTransportUI();
      trainingResumeRoutine();
    } else {
      trainingPauseRoutine();
      transportState = 'paused';
      setTransportUI();
    }
    return;
  }

  if (transportState === 'active') pauseNormalSession();
  else if (transportState === 'paused') resumeNormalSession();
}

function stopMainAction() {
  const rt = trainingStore?.runtime;
  if (rt?.running) {
    trainingStopRoutine('manual');
    transportState = 'idle';
    mainPausedRemainingMs = 0;
    setTransportUI();
    try { refreshHeaderNote(); } catch (_) {}
    return;
  }
  hardStopNormal('manual');
}

function toggleStartStop() {
  // O botão "INICIAR" só aparece quando estiver idle.
  // Ao iniciar, ele se divide em PAUSAR/RETOMAR e PARAR.
  if (transportState !== 'idle') return;
  startMainAction();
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

// =========================================================
// MIDI CC Mode (Web MIDI API)
// - Controla: iniciar, pausar/retomar, parar, BPM +/-, evento anterior/próximo
// - Dispara somente quando valor do CC >= 64 (ignora release)
// =========================================================


// =========================================================
// MIDI (Web MIDI)
// - Suporta CC e NOTE
// - MIDI Learn por função
// // - Passo de BPM configurável para BPM +/-
// - Indicador de atividade + reconexão automática
// =========================================================

const MIDI_DEFAULT_CONFIG = Object.freeze({
  enabled: false,
  inputId: '',
  channel: 0,       // 0 = qualquer, 1..16 = canal específico
  bpmStep: 1,       // incremento usado em BPM +/-
  learnChannel: false,
  strict: false,    // "aceitar apenas comandos mapeados" (já é ignorar o resto, mas mantém a intenção)
  map: {
    playToggle:{ type: 'cc',   num: 20 },
    stop:     { type: 'cc',   num: 22 },
    bpmUp:    { type: 'cc',   num: 23 },
    bpmDown:  { type: 'cc',   num: 24 },
    prevEvent:{ type: 'cc',   num: 25 },
    nextEvent:{ type: 'cc',   num: 26 },
    tapTempo: { type: 'cc',   num: 64 }
  }
});


const midiStore = {
  config: null,
  access: null,
  input: null,

  ccMap: new Map(),       // ccNumber -> [actions]
  noteMap: new Map(),     // noteNumber -> [actions]

  lastByCc: new Map(),    // ccNumber -> lastValue
  lastByNote: new Map(),  // noteNumber -> lastVel
  lastTrigByCc: new Map(),
  lastTrigByNote: new Map(),

  learning: null,         // { action: string } | null
  activityTimer: null,
  tapTimes: []
};

function midiCloneDefaults() {
  // deep clone para map
  return JSON.parse(JSON.stringify(MIDI_DEFAULT_CONFIG));
}

function midiNormalizeConfig(raw) {
  const d = midiCloneDefaults();
  if (!raw || typeof raw !== 'object') return d;

  d.enabled = Boolean(raw.enabled);
  if (typeof raw.inputId === 'string') d.inputId = raw.inputId;

  const ch = Number(raw.channel);
  d.channel = Number.isFinite(ch) ? clamp(Math.round(ch), 0, 16) : d.channel;

  const step = Number(raw.bpmStep);
  d.bpmStep = Number.isFinite(step) ? clamp(Math.round(step), 1, 1000) : d.bpmStep;

  d.learnChannel = Boolean(raw.learnChannel);
  d.strict = Boolean(raw.strict);

  // Back-compat: versões antigas tinham "cc: { action: number }"
  if (raw.cc && typeof raw.cc === 'object' && !raw.map) {
    const cc = raw.cc;
    // Migração: versões antigas usavam start/pause separados
    if (cc && typeof cc === 'object' && cc.playToggle == null) cc.playToggle = (cc.start != null ? cc.start : cc.pause);
    Object.keys(d.map).forEach((k) => {
      const v = Number(cc[k]);
      if (Number.isFinite(v)) d.map[k] = { type: 'cc', num: clamp(Math.round(v), 0, 127) };
    });
    return d;
  }

  let m = raw.map && typeof raw.map === 'object' ? { ...raw.map } : {};
  // Migração: versões anteriores tinham start/pause separados
  if (!m.playToggle) {
    const src = m.start || m.pause;
    if (src && typeof src === 'object') {
      const type = (src.type === 'note') ? 'note' : 'cc';
      const num = clamp(Math.round(Number(src.num) || 0), 0, 127);
      m.playToggle = { type, num };
    }
  }

  for (const k of Object.keys(d.map)) {
    const entry = m[k];
    if (!entry || typeof entry !== 'object') continue;
    const type = (entry.type === 'note') ? 'note' : 'cc';
    const num = clamp(Math.round(Number(entry.num) || 0), 0, 127);
    d.map[k] = { type, num };
  }

  return d;
}

function midiSetStatus(text, kind) {
  if (!el.midiStatus) return;
  el.midiStatus.textContent = String(text || '');
  el.midiStatus.classList.remove('ok', 'err');
  if (kind) el.midiStatus.classList.add(kind);

  // mantém o atalho do topo sincronizado (ligado/desligado/erro)
  updateMidiQuickBtnState();
}

function midiFlashActivity() {
  const led = document.getElementById('midiActivity');
  if (!led) return;
  led.classList.add('on');
  if (midiStore.activityTimer) clearTimeout(midiStore.activityTimer);
  midiStore.activityTimer = setTimeout(() => led.classList.remove('on'), 120);
}

function midiRebuildMaps() {
  midiStore.ccMap.clear();
  midiStore.noteMap.clear();

  const map = midiStore.config?.map || {};
  Object.entries(map).forEach(([action, entry]) => {
    if (!entry || typeof entry !== 'object') return;
    const type = entry.type === 'note' ? 'note' : 'cc';
    const num = clamp(Math.round(Number(entry.num) || 0), 0, 127);

    const target = type === 'note' ? midiStore.noteMap : midiStore.ccMap;
    const arr = target.get(num) || [];
    arr.push(action);
    target.set(num, arr);
  });
}

function getMidiPersistBlob() {
  return midiStore.config ? {
    enabled: Boolean(midiStore.config.enabled),
    inputId: String(midiStore.config.inputId || ''),
    channel: clamp(Number(midiStore.config.channel) || 0, 0, 16),
    bpmStep: clamp(Number(midiStore.config.bpmStep) || 1, 1, 1000),
    learnChannel: Boolean(midiStore.config.learnChannel),
    strict: Boolean(midiStore.config.strict),
    map: JSON.parse(JSON.stringify(midiStore.config.map || {}))
  } : midiCloneDefaults();
}

function loadMidiPersistBlob(blob) {
  midiStore.config = midiNormalizeConfig(blob);
  midiRebuildMaps();
}

function midiGetMapRows() {
  return Array.from(document.querySelectorAll('#midiMapBody .midiRow[data-action]'));
}

function midiApplyConfigToUI() {
  if (!el.midiEnabled) return;
  const c = midiStore.config || midiCloneDefaults();

  el.midiEnabled.checked = Boolean(c.enabled);

  if (el.midiChannel) el.midiChannel.value = String(clamp(Number(c.channel) || 0, 0, 16));

  const bpmStepSel = document.getElementById('midiBpmStep');
  if (bpmStepSel) bpmStepSel.value = String(clamp(Number(c.bpmStep) || 1, 1, 1000));

  const learnCh = document.getElementById('midiLearnChannel');
  if (learnCh) learnCh.checked = Boolean(c.learnChannel);

  const strict = document.getElementById('midiStrict');
  if (strict) strict.checked = Boolean(c.strict);

  // Preenche tabela
  const rows = midiGetMapRows();
  rows.forEach((row) => {
    const action = row.getAttribute('data-action');
    const entry = c.map?.[action];
    if (!entry) return;

    const selType = row.querySelector('.midiType');
    const inpNum = row.querySelector('.midiNum');
    if (selType) selType.value = (entry.type === 'note') ? 'note' : 'cc';
    if (inpNum) inpNum.value = String(clamp(Number(entry.num) || 0, 0, 127));
  });

  midiSetStatus(c.enabled ? 'MIDI: aguardando dispositivo…' : 'MIDI: desligado');
  updateMidiQuickBtnState();
}

function midiReadConfigFromUI() {
  if (!el.midiEnabled) return;

  const c = midiStore.config || midiCloneDefaults();
  c.enabled = Boolean(el.midiEnabled.checked);

  if (el.midiInput) c.inputId = String(el.midiInput.value || '');
  if (el.midiChannel) c.channel = clamp(Number(el.midiChannel.value) || 0, 0, 16);

  const bpmStepSel = document.getElementById('midiBpmStep');
  if (bpmStepSel) c.bpmStep = clamp(Number(bpmStepSel.value) || 1, 1, 1000);

  const learnCh = document.getElementById('midiLearnChannel');
  if (learnCh) c.learnChannel = Boolean(learnCh.checked);

  const strict = document.getElementById('midiStrict');
  if (strict) c.strict = Boolean(strict.checked);

  // Lê tabela
  const map = { ...(c.map || {}) };
  midiGetMapRows().forEach((row) => {
    const action = row.getAttribute('data-action');
    if (!action) return;

    const selType = row.querySelector('.midiType');
    const inpNum = row.querySelector('.midiNum');

    const type = (selType && selType.value === 'note') ? 'note' : 'cc';
    const num = clamp(Math.round(Number(inpNum?.value) || 0), 0, 127);
    map[action] = { type, num };
  });

  c.map = map;
  midiStore.config = c;
  midiRebuildMaps();
}

async function midiEnsureAccess() {
  if (midiStore.access) return midiStore.access;

  if (!navigator.requestMIDIAccess) {
    midiSetStatus('MIDI: não suportado neste navegador', 'err');
    return null;
  }

  try {
    const access = await navigator.requestMIDIAccess({ sysex: false });
    midiStore.access = access;

    access.onstatechange = () => {
      midiUpdateDeviceSelect();
      if (midiStore.config?.enabled) midiConnectSelectedInput();
    };

    midiUpdateDeviceSelect();
    return access;
  } catch (err) {
    midiSetStatus('MIDI: bloqueado (use https/localhost)', 'err');
    return null;
  }
}

function midiUpdateDeviceSelect() {
  if (!el.midiInput) return;
  const sel = el.midiInput;

  const prev = sel.value;
  sel.innerHTML = '';

  const optNone = document.createElement('option');
  optNone.value = '';
  optNone.textContent = '—';
  sel.appendChild(optNone);

  const access = midiStore.access;
  if (!access) {
    sel.value = '';
    return;
  }

  const inputs = Array.from(access.inputs.values());
  inputs.forEach((inp) => {
    const opt = document.createElement('option');
    opt.value = inp.id;
    opt.textContent = inp.name || `MIDI ${inp.id}`;
    sel.appendChild(opt);
  });

  const want = midiStore.config?.inputId || '';
  const exists = want && inputs.some(i => i.id === want);
  if (exists) sel.value = want;
  else if (prev && inputs.some(i => i.id === prev)) sel.value = prev;
  else sel.value = inputs[0]?.id || '';
}

function midiDisconnectInput() {
  if (midiStore.input) {
    try { midiStore.input.onmidimessage = null; } catch {}
  }
  midiStore.input = null;
  updateMidiQuickBtnState();
}

function midiConnectSelectedInput() {
  const access = midiStore.access;
  if (!access) return;

  midiDisconnectInput();

  const id = el.midiInput ? String(el.midiInput.value || '') : (midiStore.config?.inputId || '');
  if (midiStore.config) midiStore.config.inputId = id;

  if (!id) {
    midiSetStatus('MIDI: selecione um dispositivo', 'err');
    updateMidiQuickBtnState();
    return;
  }

  const input = access.inputs.get(id);
  if (!input) {
    midiSetStatus('MIDI: dispositivo não encontrado', 'err');
    updateMidiQuickBtnState();
    return;
  }

  midiStore.input = input;

  input.onmidimessage = (ev) => {
    try { midiHandleMessage(ev); } catch {}
  };

  const name = input.name || 'MIDI';
  midiSetStatus(`MIDI: conectado (${name})`, 'ok');
  updateMidiQuickBtnState();
}

function midiShouldTriggerCC(ccNumber, value) {
  const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();

  const lastVal = midiStore.lastByCc.get(ccNumber) ?? 0;
  midiStore.lastByCc.set(ccNumber, value);

  const lastTrig = midiStore.lastTrigByCc.get(ccNumber) ?? 0;

  // press quando >=64
  if (value < 64) return false;

  // edge (quando existe release)
  if (lastVal < 64) {
    midiStore.lastTrigByCc.set(ccNumber, now);
    return true;
  }

  // fallback para controladores toggle/sempre-127
  const DEBOUNCE_MS = 200;
  if ((now - lastTrig) >= DEBOUNCE_MS) {
    midiStore.lastTrigByCc.set(ccNumber, now);
    return true;
  }

  return false;
}

function midiShouldTriggerNote(noteNumber, velocity, isNoteOn) {
  const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();

  const lastVel = midiStore.lastByNote.get(noteNumber) ?? 0;
  midiStore.lastByNote.set(noteNumber, velocity);

  const lastTrig = midiStore.lastTrigByNote.get(noteNumber) ?? 0;

  // Dispara só no Note On com velocity > 0
  if (!isNoteOn || velocity <= 0) return false;

  // edge (note off / vel 0)
  if (lastVel <= 0) {
    midiStore.lastTrigByNote.set(noteNumber, now);
    return true;
  }

  const DEBOUNCE_MS = 200;
  if ((now - lastTrig) >= DEBOUNCE_MS) {
    midiStore.lastTrigByNote.set(noteNumber, now);
    return true;
  }

  return false;
}

function adjustBpm(delta) {
  const step = clamp(Number(midiStore.config?.bpmStep) || 1, 1, 1000);
  const cur = clamp(Number(el.bpm?.value) || 120, 20, 300);
  const next = clamp(cur + (Number(delta) || 0) * step, 20, 300);
  el.bpm.value = String(next);
  if (el.bpmRange) el.bpmRange.value = String(next);
  persist();
}

function midiTapTempo() {
  const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();

  midiStore.tapTimes.push(now);
  // mantém só os últimos 8 taps
  if (midiStore.tapTimes.length > 8) midiStore.tapTimes.shift();

  if (midiStore.tapTimes.length < 2) return;

  const intervals = [];
  for (let i = 1; i < midiStore.tapTimes.length; i++) {
    intervals.push(midiStore.tapTimes[i] - midiStore.tapTimes[i - 1]);
  }

  // Remove intervalos absurdos (pausas grandes)
  const filtered = intervals.filter(ms => ms >= 150 && ms <= 3000);
  if (filtered.length === 0) return;

  // mediana para ser mais estável
  const sorted = [...filtered].sort((a,b)=>a-b);
  const mid = Math.floor(sorted.length / 2);
  const med = sorted.length % 2 ? sorted[mid] : (sorted[mid-1] + sorted[mid]) / 2;

  const bpm = clamp(Math.round(60000 / med), 20, 300);
  el.bpm.value = String(bpm);
  if (el.bpmRange) el.bpmRange.value = String(bpm);
  persist();
}

function midiTriggerAction(action) {
  switch (action) {
    case 'playToggle':
      if (transportState === 'idle') toggleStartStop();
      else toggleMainPauseResume();
      break;
    case 'stop':
      stopMainAction();
      break;
    case 'bpmUp':
      adjustBpm(+1);
      break;
    case 'bpmDown':
      adjustBpm(-1);
      break;
    case 'prevEvent':
      trainingPrevEvent();
      break;
    case 'nextEvent':
      trainingNextEventManual();
      break;
    case 'tapTempo':
      midiTapTempo();
      break;
    default:
      break;
  }
}

function midiCancelLearn() {
  midiStore.learning = null;
  midiGetMapRows().forEach(r => r.classList.remove('learning'));
}

function midiStartLearn(action) {
  midiCancelLearn();
  midiStore.learning = { action: String(action) };
  const row = document.querySelector(`#midiMapBody .midiRow[data-action="${action}"]`);
  if (row) row.classList.add('learning');
  midiSetStatus('MIDI Learn: mova o controle…', 'ok');
}

function midiApplyLearn(type, num, ch) {
  const cfg = midiStore.config || midiCloneDefaults();
  const action = midiStore.learning?.action;
  if (!action) return;

  cfg.map = { ...(cfg.map || {}) };
  cfg.map[action] = { type, num };

  if (cfg.learnChannel && Number.isFinite(ch)) {
    cfg.channel = clamp(Math.round(ch), 0, 16);
    if (el.midiChannel) el.midiChannel.value = String(cfg.channel);
  }

  midiStore.config = cfg;
  midiRebuildMaps();

  // atualiza UI da linha
  const row = document.querySelector(`#midiMapBody .midiRow[data-action="${action}"]`);
  if (row) {
    const selType = row.querySelector('.midiType');
    const inpNum = row.querySelector('.midiNum');
    if (selType) selType.value = type;
    if (inpNum) inpNum.value = String(num);
    row.classList.remove('learning');
  }

  midiStore.learning = null;
  persist();
}

function midiHandleMessage(ev) {
  const data = ev?.data;
  if (!data || data.length < 3) return;

  midiFlashActivity();
  midiQuickPing();

  const status = data[0] & 0xFF;
  const type = status & 0xF0;
  const ch = (status & 0x0F) + 1;

  const cfg = midiStore.config || midiCloneDefaults();

  // MIDI Learn captura mesmo quando canal não bate
  if (midiStore.learning) {
    if (type === 0xB0) {
      const cc = data[1] & 0x7F;
      const val = data[2] & 0x7F;
      if (val > 0) midiApplyLearn('cc', cc, ch);
      return;
    }
    if (type === 0x90 || type === 0x80) {
      const note = data[1] & 0x7F;
      const vel = data[2] & 0x7F;
      const isOn = (type === 0x90) && vel > 0;
      if (isOn) midiApplyLearn('note', note, ch);
      return;
    }
  }

  // Filtro de canal global
  if (cfg.channel && ch !== cfg.channel) return;

  // CC
  if (type === 0xB0) {
    const cc = data[1] & 0x7F;
    const val = data[2] & 0x7F;

    const actions = midiStore.ccMap.get(cc);
    if (!actions || actions.length === 0) return;
    if (!midiShouldTriggerCC(cc, val)) return;
    actions.forEach((a) => midiTriggerAction(a));
    return;
  }

  // NOTE
  if (type === 0x90 || type === 0x80) {
    const note = data[1] & 0x7F;
    const vel = data[2] & 0x7F;
    const isOn = (type === 0x90) && vel > 0;

    const actions = midiStore.noteMap.get(note);
    if (!actions || actions.length === 0) return;

    if (!midiShouldTriggerNote(note, vel, isOn)) return;
    actions.forEach((a) => midiTriggerAction(a));
  }
}


function midiWireUp() {
  // Se o usuário abriu um build antigo (sem UI), não quebra nada
  if (!el.midiEnabled || !el.midiInput || !el.midiChannel) return;

  // Atalho no topo: alterna o mesmo estado da chave de MIDI
  el.midiQuickBtn?.addEventListener('click', () => {
    if (!el.midiEnabled) return;
    el.midiEnabled.checked = !el.midiEnabled.checked;
    el.midiEnabled.dispatchEvent(new Event('change', { bubbles: true }));
  });

  // Config padrão (caso não exista no storage)
  if (!midiStore.config) loadMidiPersistBlob(null);

  const refreshAndPersist = async () => {
    midiReadConfigFromUI();
    persist();

    updateMidiQuickBtnState();

    if (!midiStore.config.enabled) {
      midiDisconnectInput();
      midiCancelLearn();
      midiSetStatus('MIDI: desligado');
      updateMidiQuickBtnState();
      return;
    }

    const ok = await midiEnsureAccess();
    if (!ok) return;

    midiUpdateDeviceSelect();
    midiConnectSelectedInput();
    updateMidiQuickBtnState();
  };

  el.midiEnabled.addEventListener('change', refreshAndPersist);

  el.midiInput.addEventListener('change', () => {
    midiReadConfigFromUI();
    persist();
    if (midiStore.config.enabled) midiConnectSelectedInput();
  });

  el.midiChannel.addEventListener('change', () => {
    midiReadConfigFromUI();
    persist();
  });

  const bpmStepSel = document.getElementById('midiBpmStep');
  if (bpmStepSel) {
    const onStepChange = () => {
      midiReadConfigFromUI();
      persist();
    };
    bpmStepSel.addEventListener('input', onStepChange);
    bpmStepSel.addEventListener('change', onStepChange);
  }

const learnCh = document.getElementById('midiLearnChannel');
  if (learnCh) learnCh.addEventListener('change', () => {
    midiReadConfigFromUI();
    persist();
  });

  const strict = document.getElementById('midiStrict');
  if (strict) strict.addEventListener('change', () => {
    midiReadConfigFromUI();
    persist();
  });

  // listeners da tabela
  midiGetMapRows().forEach((row) => {
    const action = row.getAttribute('data-action');
    const selType = row.querySelector('.midiType');
    const inpNum = row.querySelector('.midiNum');
    const btnLearn = row.querySelector('.midiLearnBtn');

    const onChange = () => {
      midiReadConfigFromUI();
      midiRebuildMaps();
      persist();
    };

    if (selType) selType.addEventListener('change', onChange);
    if (inpNum) inpNum.addEventListener('change', onChange);

    if (btnLearn) btnLearn.addEventListener('click', () => {
      if (midiStore.learning?.action === action) {
        midiCancelLearn();
        midiSetStatus(midiStore.config?.enabled ? 'MIDI: conectado' : 'MIDI: desligado');
        return;
      }
      midiStartLearn(action);
    });
  });

  // Primeira tentativa de conexão (se já estava ligado)
  (async () => {
    midiApplyConfigToUI();
    if (!midiStore.config.enabled) return;

    const ok = await midiEnsureAccess();
    if (!ok) return;

    midiUpdateDeviceSelect();
    if (midiStore.config.inputId) el.midiInput.value = midiStore.config.inputId;
    midiConnectSelectedInput();
  })();
}


// ---------- Persistence glue ----------
function currentUIState() {
  return {
    bpm: clamp(Number(el.bpm.value) || 120, 20, 300),
    volume: clamp(Number(el.volume.value) || 0.7, 0, 1),
    transitionVolume: clamp(Number(el.transitionVolume?.value) || 0.8, 0, 1),
    transitionSound: (el.transitionSound?.value || 'sweep'),
    tsNum: clamp(Number(el.tsNum.value) || 4, 1, 32),
    tsDen: clamp(Number(el.tsDen.value) || 4, TS_DEN_MIN, TS_DEN_MAX),
    resolution: clamp(Number(el.resolution.value) || 2, 1, 16),
    sound: el.sound.value,
    theme: el.theme?.value || 'cyber',
    appScale: clamp(Number(el.appScale?.value) || 100, 50, 200),
    timerEnabled: isTimerEnabled(),
    timerMode: isTimerEnabled() ? 'timed' : 'infinite',
    intervalEnabled: Boolean(el.intervalEnabled?.checked),
    breakMin: clamp(Number(el.breakMin?.value) || 0, 0, 60),
    breakSec: clamp(Number(el.breakSec?.value) || 0, 0, 59),
    cycles: clamp(Number(el.cycles?.value) || 1, 1, 99),
    bpmInc: {
      enabled: Boolean(el.bpmIncEnabled?.checked),
      mode: (el.bpmIncMode?.value === 'time') ? 'time' : 'bar',
      step: clamp(Math.round(Number(el.bpmIncStep?.value) || BPM_INC_DEFAULT.step), 1, 100),
      everyBars: clamp(Math.round(Number(el.bpmIncEveryBars?.value) || BPM_INC_DEFAULT.everyBars), 1, 999),
      everyMin: clamp(Math.round(Number(el.bpmIncEveryMin?.value) || 0), 0, 99),
      everySec: clamp(Math.round(Number(el.bpmIncEverySec?.value) || 0), 0, 59)
    },
    poly: {
      enabled: Boolean(el.polyEnabled?.checked),
      tsNum: clamp(Number(el.polyTsNum?.value) || 4, 1, 32),
      tsDen: clamp(Number(el.polyTsDen?.value) || 4, TS_DEN_MIN, TS_DEN_MAX),
      resolution: clamp(Number(el.polyResolution?.value) || 2, 1, 16),
      pattern: polyPattern,
      volume: clamp(Number(el.polyVolume?.value) || 0.7, 0, 1),
      sound: (el.polySound?.value || 'classic')
    },
    durationMin: clamp(Number(el.durationMin.value) || 0, 0, 60),
    durationSec: clamp(Number(el.durationSec.value) || 0, 0, 59),    pattern,
    midi: getMidiPersistBlob(),
    training: getTrainingPersistBlob()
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
  if (typeof s.transitionVolume === 'number' && el.transitionVolume) {
    el.transitionVolume.value = String(clamp(s.transitionVolume, 0, 1));
  }
  if (typeof s.transitionSound === 'string' && el.transitionSound) {
    el.transitionSound.value = s.transitionSound;
  }
  if (typeof s.tsNum === 'number') el.tsNum.value = String(clamp(s.tsNum, 1, 32));
  if (typeof s.tsDen === 'number') el.tsDen.value = String(clamp(s.tsDen, TS_DEN_MIN, TS_DEN_MAX));
  if (typeof s.resolution === 'number') el.resolution.value = String(clamp(s.resolution, 1, 16));
  if (typeof s.sound === 'string') el.sound.value = s.sound;
  if (typeof s.theme === 'string') applyTheme(s.theme);
  if (typeof s.appScale === 'number' || typeof s.appScale === 'string') applyAppScale(s.appScale);
  if (typeof s.timerEnabled === 'boolean') {
    setTimerEnabled(s.timerEnabled);
  } else if (typeof s.timerMode === 'string') {
    setTimerEnabled(s.timerMode !== 'infinite');
  }
  if (typeof s.intervalEnabled === 'boolean' && el.intervalEnabled) el.intervalEnabled.checked = s.intervalEnabled;
  if (typeof s.breakMin === 'number' && el.breakMin) el.breakMin.value = String(clamp(s.breakMin, 0, 60));
  if (typeof s.breakSec === 'number' && el.breakSec) el.breakSec.value = String(clamp(s.breakSec, 0, 59));
  if (typeof s.cycles === 'number' && el.cycles) el.cycles.value = String(clamp(s.cycles, 1, 99));

  if (s.bpmInc) {
    const bi = s.bpmInc;
    if (typeof bi.enabled === 'boolean' && el.bpmIncEnabled) el.bpmIncEnabled.checked = bi.enabled;
    if (typeof bi.mode === 'string' && el.bpmIncMode) el.bpmIncMode.value = (bi.mode === 'time') ? 'time' : 'bar';
    if (typeof bi.step === 'number' && el.bpmIncStep) el.bpmIncStep.value = String(clamp(bi.step, 1, 100));
    if (typeof bi.everyBars === 'number' && el.bpmIncEveryBars) el.bpmIncEveryBars.value = String(clamp(bi.everyBars, 1, 999));
    if (typeof bi.everyMin === 'number' && el.bpmIncEveryMin) el.bpmIncEveryMin.value = String(clamp(bi.everyMin, 0, 99));
    if (typeof bi.everySec === 'number' && el.bpmIncEverySec) el.bpmIncEverySec.value = String(clamp(bi.everySec, 0, 59));
  }

  if (s.poly) {
    const p = s.poly;
    if (typeof p.enabled === 'boolean' && el.polyEnabled) el.polyEnabled.checked = p.enabled;
    if (typeof p.tsNum === 'number' && el.polyTsNum) el.polyTsNum.value = String(clamp(p.tsNum, 1, 32));
    if (typeof p.tsDen === 'number' && el.polyTsDen) el.polyTsDen.value = String(clamp(p.tsDen, TS_DEN_MIN, TS_DEN_MAX));
    if (typeof p.resolution === 'number' && el.polyResolution) el.polyResolution.value = String(clamp(p.resolution, 1, 16));
    if (typeof p.sound === 'string' && el.polySound) el.polySound.value = p.sound;
    if (typeof p.volume === 'number' && el.polyVolume) el.polyVolume.value = String(clamp(p.volume, 0, 1));
    if (Array.isArray(p.pattern)) polyPattern = p.pattern.slice();
  }
  if (typeof s.durationMin === 'number') el.durationMin.value = String(clamp(s.durationMin, 0, 60));
  if (typeof s.durationSec === 'number') el.durationSec.value = String(clamp(s.durationSec, 0, 59));

  // pattern será aplicado após rebuild
  if (Array.isArray(s.pattern)) pattern = s.pattern.slice();

  // treino personalizado
  if (s.midi) loadMidiPersistBlob(s.midi);
  if (s.training) loadTrainingPersistBlob(s.training);
}


// =========================================================
// Treino personalizado (rotinas por eventos + histórico)
// =========================================================

const TRAINING_DEFAULT_COLOR_TIMER = '#00E5FF';
const TRAINING_DEFAULT_COLOR_INTERVAL = '#FFB020';

function uid() {
  try { return crypto.randomUUID(); } catch {
    return 'id_' + Math.random().toString(16).slice(2) + '_' + Date.now().toString(16);
  }
}

function normalizeColor(hex, fallback) {
  const s = String(hex || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s;
  return fallback || '#00E5FF';
}

function parseMMSS(raw) {
  const s = String(raw || '').trim();
  const m = s.match(/^(\d{1,2})\s*:\s*(\d{1,2})$/);
  if (!m) return null;
  const min = clamp(Number(m[1]) || 0, 0, 60);
  const sec = clamp(Number(m[2]) || 0, 0, 59);
  return (min * 60 + sec) * 1000;
}
function formatMMSS(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '00:00';
  return msToClock(ms);
}

function nowIso() {
  return new Date().toISOString();
}

function formatDateBR(isoOrEpoch) {
  try {
    const d = (typeof isoOrEpoch === 'number') ? new Date(isoOrEpoch) : new Date(String(isoOrEpoch || ''));
    if (Number.isNaN(d.getTime())) return '';
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = String(d.getFullYear());
    return `${dd}/${mm}/${yyyy}`;
  } catch {
    return '';
  }
}

function trainingNormalizeCell(raw) {
  if (raw && typeof raw === 'object') {
    const v = String(raw.v ?? '').slice(0, 40);
    const d = raw.d ? String(raw.d) : '';
    return { v, d };
  }
  return { v: String(raw ?? '').slice(0, 40), d: '' };
}

const trainingStore = {
  panelOpen: false,
  routines: [],
  history: {}, // { [eventId]: [{ at, startBpm, endBpm }] }
  // histórico "tabela editável" por evento: { [eventId]: [[col0..col9]] }
  eventTables: {},
  activeRoutineId: null,

  // estado de UI (não persistido): { [eventId]: boolean }
  ui: {
    tableOpen: {}
  },

  runtime: {
    running: false,
    routineId: null,
    eventIndex: -1,
    eventStartBpm: null,
    breakTimerId: null,
    breakEndEpoch: 0,
    paused: false,
    pauseRemainingMs: 0,
    pauseWasMetronomeRunning: false,
    // Guarda o BPM efetivo no momento da pausa (inclui incrementos/ajustes em runtime).
    // Isso evita perder o BPM progressivo ao pausar/retomar um evento.
    pauseBpmValue: null
  }
};

function getTrainingPersistBlob() {
  return {
    panelOpen: Boolean(trainingStore.panelOpen),
    routines: Array.isArray(trainingStore.routines) ? trainingStore.routines : [],
    history: trainingStore.history || {},
    eventTables: trainingStore.eventTables || {},
    activeRoutineId: trainingStore.activeRoutineId || null
  };
}

function loadTrainingPersistBlob(blob) {
  try {
    const b = blob || {};
    if (Array.isArray(b.routines)) trainingStore.routines = b.routines;
    if (b.history && typeof b.history === 'object') trainingStore.history = b.history;
    if (b.eventTables && typeof b.eventTables === 'object') trainingStore.eventTables = b.eventTables;
    if (typeof b.activeRoutineId === 'string') trainingStore.activeRoutineId = b.activeRoutineId;
    trainingStore.panelOpen = Boolean(b.panelOpen);
  } catch (_) {
    // ignore
  }
}

function trainingGetEventTable(eventId) {
  const id = String(eventId || '');
  const empty = Array.from({ length: 10 }, () => ({ v: '', d: '' }));
  if (!id) return [empty];

  if (!trainingStore.eventTables) trainingStore.eventTables = {};
  const raw = trainingStore.eventTables[id];
  const rawRow = Array.isArray(raw?.[0]) ? raw[0].slice(0, 10) : [];
  const row = rawRow.map(trainingNormalizeCell);
  while (row.length < 10) row.push({ v: '', d: '' });

  const table = [row];
  trainingStore.eventTables[id] = table;
  return table;
}

function trainingSetEventTableCell(eventId, colIndex, value) {
  const id = String(eventId || '');
  if (!id) return;
  const table = trainingGetEventTable(id);
  const c = clamp(Number(colIndex) || 0, 0, 9);
  const v = String(value ?? '').slice(0, 40);

  const cell = table[0][c] = trainingNormalizeCell(table[0][c]);
  cell.v = v;

  // Data: se célula ficou preenchida e ainda não tinha data, cria; se limpou, remove
  const has = String(v).trim().length > 0;
  if (has && !cell.d) cell.d = nowIso();
  if (!has) cell.d = '';

  trainingPersistOnly();
  try { trainingNotifyHistoryTableChanged(id); } catch (_) {}
}




function trainingEventHistoryPoints(eventId) {
  const table = trainingGetEventTable(eventId);
  const row = Array.isArray(table?.[0]) ? table[0] : [];
  const points = [];
  for (const cell of row) {
    const c = trainingNormalizeCell(cell);
    const bpm = Number(String(c.v || '').replace(',', '.'));
    if (!Number.isFinite(bpm)) continue;
    const at = String(c.d || '').trim();
    if (!at) continue;
    points.push({ at, bpm });
  }
  points.sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0));
  return points;
}

function trainingOpenEventHistory(eventIndex) {
  if (!el.eventHistoryOverlay || !el.eventHistoryCanvas) return;
  const r = activeRoutine();
  const ev = r?.events?.[eventIndex];
  if (!ev) return;

  const eventId = String(ev.id || '');
  const points = eventId ? trainingEventHistoryPoints(eventId) : [];

  if (el.eventHistoryTitle) {
    el.eventHistoryTitle.textContent = `Evolução — ${String(ev.name || 'Evento')}`;
    el.eventHistoryTitle.style.color = String(ev.color || '').trim() || '';
  }

  if (el.eventHistoryEmpty) el.eventHistoryEmpty.hidden = points.length > 0;

  // IMPORTANTE: primeiro exibe o modal para o canvas ter clientWidth/clientHeight corretos.
  el.eventHistoryOverlay.hidden = false;

  const color = String(ev.color || '').trim() || null;

  // Desenha após o layout estabilizar (evita re-escalar o canvas em cadeia a cada abertura).
  const drawLater = () => {
    // se o modal tiver sido fechado antes do frame, não desenha
    if (el.eventHistoryOverlay.hidden) return;

    if (points.length === 0) {
      const ctx = el.eventHistoryCanvas.getContext('2d');
      if (ctx) ctx.clearRect(0, 0, el.eventHistoryCanvas.width, el.eventHistoryCanvas.height);
      return;
    }
    drawEventHistoryChart(el.eventHistoryCanvas, points, color);
  };

  requestAnimationFrame(() => requestAnimationFrame(drawLater));

  setTimeout(() => el.eventHistoryClose?.focus?.(), 0);
}

function trainingOpenEventHistoryForEvent(ev, routineName) {
  if (!el.eventHistoryOverlay || !el.eventHistoryCanvas) return;
  if (!ev) return;

  const name = String(ev.name || 'Evento');
  const rtName = routineName ? String(routineName) : '';
  const title = rtName ? `Evolução — ${name} (${rtName})` : `Evolução — ${name}`;

  const eventId = String(ev.id || '');
  const points = eventId ? trainingEventHistoryPoints(eventId) : [];

  if (el.eventHistoryTitle) {
    el.eventHistoryTitle.textContent = title;
    el.eventHistoryTitle.style.color = String(ev.color || '').trim() || '';
  }

  if (el.eventHistoryEmpty) el.eventHistoryEmpty.hidden = points.length > 0;

  // IMPORTANTE: primeiro exibe o modal para o canvas ter clientWidth/clientHeight corretos.
  el.eventHistoryOverlay.hidden = false;

  const color = String(ev.color || '').trim() || null;

  const drawLater = () => {
    if (el.eventHistoryOverlay.hidden) return;

    if (points.length === 0) {
      const ctx = el.eventHistoryCanvas.getContext('2d');
      if (ctx) ctx.clearRect(0, 0, el.eventHistoryCanvas.width, el.eventHistoryCanvas.height);
      return;
    }
    drawEventHistoryChart(el.eventHistoryCanvas, points, color);
  };

  requestAnimationFrame(() => requestAnimationFrame(drawLater));
  setTimeout(() => el.eventHistoryClose?.focus?.(), 0);
}

function drawEventHistoryChart(canvas, points, accentColor) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const rect = canvas.getBoundingClientRect();
  let cssW = rect?.width || 0;
  let cssH = rect?.height || 0;

  // Fallbacks: client sizes -> computed style -> último valor salvo -> default
  if (!cssW) cssW = canvas.clientWidth || 0;
  if (!cssH) cssH = canvas.clientHeight || 0;

  if (!cssW || !cssH) {
    const cs = getComputedStyle(canvas);
    if (!cssW) cssW = parseFloat(cs.width) || 0;
    if (!cssH) cssH = parseFloat(cs.height) || 0;
  }

  if (!cssW) cssW = parseFloat(canvas.dataset.cssW || '') || 860;
  if (!cssH) cssH = parseFloat(canvas.dataset.cssH || '') || 340;

  cssW = Math.max(320, cssW);
  cssH = Math.max(240, cssH);

  canvas.dataset.cssW = String(cssW);
  canvas.dataset.cssH = String(cssH);

  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const w = Math.floor(cssW * dpr);
  const h = Math.floor(cssH * dpr);
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const styles = getComputedStyle(document.documentElement);
  const grid = 'rgba(255,255,255,0.06)';
  const text = styles.getPropertyValue('--text')?.trim() || 'rgba(255,255,255,0.9)';
  const muted = styles.getPropertyValue('--muted')?.trim() || 'rgba(255,255,255,0.6)';
  const accent = accentColor || styles.getPropertyValue('--accent')?.trim() || 'rgba(0,255,255,0.9)';

  // Fonte FIXA (independente da quantidade de pontos) — prioriza legibilidade.
  // Valores em CSS px (multiplicados pelo DPR) para manter tamanho estável.
  const FONT_Y = 22;       // labels do eixo Y
  const FONT_POINT = 20;   // BPM perto do ponto
  const FONT_DATE = 18;    // datas no eixo X
  const FONT_TITLE = 20;   // "BPM" no topo

  // Padding maior para acomodar textos maiores
  const padL = 88 * dpr;
  const padR = 28 * dpr;
  const padT = 26 * dpr;
  const padB = 92 * dpr;
  const plotW = Math.max(1, w - padL - padR);
  const plotH = Math.max(1, h - padT - padB);

  const bpmVals = points.map(p => p.bpm);
  let minB = Math.min(...bpmVals);
  let maxB = Math.max(...bpmVals);
  if (minB === maxB) {
    minB = Math.max(0, minB - 10);
    maxB = maxB + 10;
  }
  const span = Math.max(1e-6, maxB - minB);
  const yFor = (bpm) => padT + (1 - (bpm - minB) / span) * plotH;

  const n = points.length;
  const xFor = (i) => padL + (n === 1 ? plotW / 2 : (i / (n - 1)) * plotW);

  // Grid horizontal
  ctx.save();
  ctx.strokeStyle = grid;
  ctx.lineWidth = 1;
  for (let k = 0; k <= 4; k++) {
    const y = padT + (k / 4) * plotH;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(w - padR, y);
    ctx.stroke();
  }
  ctx.restore();

  // Labels Y (maiores, mais legíveis)
  ctx.save();
  ctx.fillStyle = muted;
  ctx.font = `${FONT_Y * dpr}px system-ui, -apple-system, Segoe UI, Roboto, Arial`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  const yMarks = [
    { v: maxB, y: yFor(maxB) },
    { v: (minB + maxB) / 2, y: yFor((minB + maxB) / 2) },
    { v: minB, y: yFor(minB) }
  ];
  for (const m of yMarks) ctx.fillText(`${Math.round(m.v)}`, padL - 10 * dpr, m.y);
  ctx.restore();

  // Linha
  ctx.save();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2 * dpr;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const x = xFor(i);
    const y = yFor(points[i].bpm);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();

  // Pontos + labels (BPM ao lado do ponto / Data embaixo alinhada ao ponto)
  const fmt = (iso) => {
    try {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
      return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' });
    } catch {
      return iso.slice(0, 10);
    }
  };

  // Pontos
  ctx.save();
  ctx.fillStyle = accent;
  const pr = 3.6 * dpr;
  for (let i = 0; i < n; i++) {
    const x = xFor(i);
    const y = yFor(points[i].bpm);
    ctx.beginPath();
    ctx.arc(x, y, pr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Labels BPM (perto do ponto)
  ctx.save();
  ctx.fillStyle = text;
  ctx.font = `${FONT_POINT * dpr}px system-ui, -apple-system, Segoe UI, Roboto, Arial`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  for (let i = 0; i < n; i++) {
    const x = xFor(i);
    const y = yFor(points[i].bpm);
    const label = String(Math.round(points[i].bpm));
    ctx.fillText(label, x, y - 12 * dpr);
  }
  ctx.restore();

  // Labels Data (embaixo alinhado ao ponto)
  ctx.save();
  ctx.fillStyle = muted;
  ctx.font = `${FONT_DATE * dpr}px system-ui, -apple-system, Segoe UI, Roboto, Arial`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const yDateBase = padT + plotH + 18 * dpr;
  const yDateStep = (FONT_DATE * 1.25) * dpr;

  // pequeno tick vertical para alinhar visualmente com o ponto
  ctx.save();
  ctx.strokeStyle = grid;
  ctx.lineWidth = 1;
  for (let i = 0; i < n; i++) {
    const x = xFor(i);
    ctx.beginPath();
    ctx.moveTo(x, padT + plotH);
    ctx.lineTo(x, padT + plotH + 10 * dpr);
    ctx.stroke();
  }
  ctx.restore();

  for (let i = 0; i < n; i++) {
    const x = xFor(i);
    const yDate = yDateBase + (i % 2) * yDateStep; // alterna 2 linhas para não embolar
    ctx.fillText(fmt(points[i].at), x, yDate);
  }
  ctx.restore();

  ctx.save();
  ctx.fillStyle = text;
  ctx.font = `${FONT_TITLE * dpr}px system-ui, -apple-system, Segoe UI, Roboto, Arial`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('BPM', padL, 6 * dpr);
  ctx.restore();
}

function trainingSetHistoryCellVisual(inp) {
  try {
    const has = String(inp?.value ?? '').trim().length > 0;
    inp.classList.toggle('filled', has);
  } catch {}
}

// Notifica atualizações no histórico (tabela 1x10) para que modais/painéis abertos atualizem em tempo real
function trainingNotifyHistoryTableChanged(evId) {
  const id = String(evId || '');
  if (!id) return;

  // Atualiza a tabela do modal de histórico geral (se estiver aberta) sem re-render completo
  try { trainingUpdateRoutineHistoryRow(id); } catch (_) {}

  // Emite evento caso outras partes do app queiram escutar
  try {
    document.dispatchEvent(new CustomEvent('trainingHistoryTableChanged', { detail: { evId: id } }));
  } catch (_) {}
}

// Atualiza apenas a linha (inputs) de um evento dentro do modal "Histórico geral" quando os dados mudam
function trainingUpdateRoutineHistoryRow(evId) {
  if (!routineHistoryModalOpen) return;
  if (!el.routineHistoryTableWrap) return;

  const id = String(evId || '');
  if (!id) return;

  const t = trainingGetEventTable(id);
  const inputs = el.routineHistoryTableWrap.querySelectorAll('input.routineHistCell');

  inputs.forEach(inp => {
    try {
      if (!(inp instanceof HTMLInputElement)) return;
      if (String(inp.dataset.evId || '') !== id) return;

      const col = Number(inp.dataset.col);
      if (!Number.isFinite(col) || col < 0 || col > 9) return;

      const cell = t?.[0]?.[col] || { v: '', d: '' };
      const nextVal = String(cell.v ?? '');
      const nextTitle = cell.d ? formatDateBR(cell.d) : '';

      // Evita sobrescrever se o usuário estiver editando aquela célula
      if (document.activeElement === inp) return;

      if (inp.value !== nextVal) inp.value = nextVal;
      if ((inp.title || '') !== (nextTitle || '')) inp.title = nextTitle || '';
      trainingSetHistoryCellVisual(inp);
    } catch (_) {}
  });

  // Se o mini gráfico estiver aberto para este evento, redesenha em tempo real
  if (routineHistMiniOpen && routineHistMiniTarget && routineHistMiniTarget.evId === id) {
    try { trainingRedrawRoutineHistoryMiniChart(); } catch (_) {}
  }
}

function trainingAutofillHistorySlot(eventId, bpmValue) {
  const id = String(eventId || '');
  if (!id) return false;
  const table = trainingGetEventTable(id);
  const row = table?.[0];
  if (!Array.isArray(row)) return false;

  // Próximo slot vazio (da esquerda para a direita)
  const idx = row.findIndex(c => String((c?.v ?? '')).trim() === '');
  if (idx < 0) return false; // cheio: não sobrescreve

  row[idx] = { v: String(bpmValue ?? '').slice(0, 40), d: nowIso() };
  trainingPersistOnly();
  try { trainingNotifyHistoryTableChanged(id); } catch (_) {}
  return true;
}

function ensureDefaultRoutine() {
  if (Array.isArray(trainingStore.routines) && trainingStore.routines.length) return;

  const routineId = uid();
  const e1 = {
    id: uid(),
    type: 'timer',
    name: 'Exercício 1',
    durationMs: 5 * 60 * 1000,
    bpmFixed: 120,
    tsNum: 4,
    tsDen: 4,
    color: TRAINING_DEFAULT_COLOR_TIMER
  };
  const e2 = {
    id: uid(),
    type: 'interval',
    name: 'Intervalo',
    durationMs: 60 * 1000,
    bpmFixed: null,
    tsNum: 4,
    tsDen: 4,
    color: TRAINING_DEFAULT_COLOR_INTERVAL
  };

  trainingStore.routines = [{
    id: routineId,
    name: 'Playlist padrão',
    events: [e1, e2]
  }];
  trainingStore.activeRoutineId = routineId;
}

function activeRoutine() {
  return trainingStore.routines.find(r => r.id === trainingStore.activeRoutineId) || trainingStore.routines[0] || null;
}

function setPanelOpen(open) {
  trainingStore.panelOpen = Boolean(open);

  // Mantém compatibilidade com o painel antigo (classe .open)
  if (el.trainingPanel) el.trainingPanel.classList.toggle('open', trainingStore.panelOpen);

  // Novo comportamento: Treino como <details> (igual Configurações)
  if (el.trainingDetails) el.trainingDetails.open = trainingStore.panelOpen;

  if (el.trainToggle) {
    el.trainToggle.setAttribute('aria-expanded', trainingStore.panelOpen ? 'true' : 'false');
    el.trainToggle.classList.toggle('active', trainingStore.panelOpen);
  }

  persist();
}

function setTrainingStatus(label, meta) {
  if (el.trainNowLabel) el.trainNowLabel.textContent = label || '—';
  if (el.trainNowMeta) el.trainNowMeta.textContent = meta || '—';
}

function trainingPersistOnly() {
  // chama persist() sem alterar outras coisas
  persist();
}

function trainingRender() {
  if (!el.trainingPanel) return;

  ensureDefaultRoutine();
  const r = activeRoutine();

  // Selector de rotina
  if (el.trainRoutineSelect) {
    el.trainRoutineSelect.innerHTML = '';
    const _sortedRoutines = [...trainingStore.routines].sort((a,b)=>String(a?.name||'').localeCompare(String(b?.name||''),'pt-BR',{numeric:true,sensitivity:'base'}) || String(a?.id||'').localeCompare(String(b?.id||'')));
    for (const routine of _sortedRoutines) {
      const opt = document.createElement('option');
      opt.value = routine.id;
      opt.textContent = routine.name || 'Playlist';
      if (routine.id === trainingStore.activeRoutineId) opt.selected = true;
      el.trainRoutineSelect.appendChild(opt);
    }
  }

  // Render tabela
  if (!el.trainEventsTable) return;
  el.trainEventsTable.innerHTML = '';

  if (!r) {
    if (el.trainEventsSummary) el.trainEventsSummary.textContent = '';
    setTrainingStatus('Sem playlist', 'Crie uma playlist para começar.');
    return;
  }

  const runtime = trainingStore.runtime;
  const isRunningRoutine = Boolean(runtime.running);
  const isPausedRoutine = Boolean(runtime.paused);

  if (el.trainStart) el.trainStart.disabled = isRunningRoutine;
  if (el.trainStop) el.trainStop.disabled = !isRunningRoutine;
  if (el.trainPause) {
    el.trainPause.disabled = !isRunningRoutine;
    el.trainPause.textContent = isPausedRoutine ? 'Retomar' : 'Pausar';
  }

  // Barra de rotinas (ícones ao lado do seletor)
  const disableRoutineEdits = isRunningRoutine;
  if (el.trainRoutineSelect) el.trainRoutineSelect.disabled = disableRoutineEdits;
  if (el.trainNewRoutine) el.trainNewRoutine.disabled = disableRoutineEdits;
  if (el.trainRenameRoutine) el.trainRenameRoutine.disabled = disableRoutineEdits;
  if (el.trainDeleteRoutine) el.trainDeleteRoutine.disabled = disableRoutineEdits || trainingStore.routines.length <= 1;
  if (el.trainExport) el.trainExport.disabled = disableRoutineEdits;
  if (el.trainImport) el.trainImport.disabled = disableRoutineEdits;

  const events = Array.isArray(r.events) ? r.events : [];

  // Rodapé (resumo): quantidade e duração total
  if (el.trainEventsSummary) {
    const count = events.length;
    const totalMs = events.reduce((acc, ev) => acc + (Number(ev?.durationMs) || 0), 0);
    el.trainEventsSummary.textContent = `Eventos: ${count} • Duração total: ${formatMMSS(totalMs)}`;
  }
  if (!events.length) {
    const empty = document.createElement('div');
    empty.className = 'note';
    empty.textContent = 'Nenhum evento. Clique em “Adicionar evento”.';
    el.trainEventsTable.appendChild(empty);
    return;
  }

  events.forEach((ev, idx) => {
    const row = document.createElement('div');
    row.className = 'trainEventRow';
    // Drag & drop (reordenar): implementado via Pointer Events no container.
    // Evita conflito com inputs/botões e não usa HTML5 draggable.
    row.draggable = false;
    row.dataset.index = String(idx);

    row.dataset.id = ev.id;
    row.dataset.active = (isRunningRoutine && runtime.eventIndex === idx) ? 'true' : 'false';
    const isActiveNow = (isRunningRoutine && runtime.eventIndex === idx);
    row.classList.toggle('is-active', isActiveNow);
    row.classList.toggle('is-paused', isActiveNow && isPausedRoutine);
;
    const evColor = normalizeColor(ev.color, ev.type === 'interval' ? TRAINING_DEFAULT_COLOR_INTERVAL : TRAINING_DEFAULT_COLOR_TIMER);
    row.style.setProperty('--eventColor', evColor);
    row.style.borderLeft = `6px solid ${evColor}`;
    row.style.borderRight = `6px solid ${evColor}`;
    const top = document.createElement('div');
    top.className = 'trainEventTop';

    const header = document.createElement('div');
    header.className = 'trainEventHeader';

    const idxEl = document.createElement('div');
    idxEl.className = 'trainIdx';
    idxEl.textContent = String(idx + 1);

    const name = document.createElement('input');
    name.className = 'trainNameInput';
    name.type = 'text';
    name.value = ev.name || '';
    name.placeholder = ev.type === 'interval' ? 'Intervalo' : (ev.type === 'warmup' ? 'Aquecimento' : 'Timer');
    name.disabled = isRunningRoutine;
    name.addEventListener('input', () => {
      ev.name = name.value.slice(0, 50);
      trainingPersistOnly();
    });

    const dur = document.createElement('input');
    dur.className = 'trainDurInput';
    dur.type = 'text';
    dur.inputMode = 'numeric';
    dur.value = formatMMSS(Number(ev.durationMs) || 0);
    dur.disabled = isRunningRoutine;
    dur.addEventListener('change', () => {
      const ms = parseMMSS(dur.value);
      if (ms == null) {
        dur.value = formatMMSS(Number(ev.durationMs) || 0);
        return;
      }
      ev.durationMs = ms;
      dur.value = formatMMSS(ms);
      trainingPersistOnly();
    });

    const bpm = document.createElement('input');
    bpm.className = 'trainBpmInput';

    // Para eventos do tipo Intervalo: a barra deve mostrar apenas Nome e Tempo.
    // Mantemos a grade/colunas através de placeholders invisíveis (espaço vazio).
    const isIntervalRow = (ev.type === 'interval');

    if (ev.type === 'warmup') {
      const a = clamp(Number(ev.warmupStartBpm) || Number(ev.bpmFixed) || 120, 20, 300);
      const b = clamp(Number(ev.warmupEndBpm) || a, 20, 300);
      bpm.type = 'text';
      bpm.value = `${a} → ${b}`;
      bpm.placeholder = '—';
      bpm.disabled = true;
    } else {
      bpm.type = 'number';
      bpm.min = '20';
      bpm.max = '300';
      bpm.step = '1';
      bpm.value = (ev.type === 'timer' && Number.isFinite(Number(ev.bpmFixed))) ? String(clamp(Number(ev.bpmFixed), 20, 300)) : '';
      bpm.placeholder = ev.type === 'timer' ? 'BPM' : '—';
      bpm.disabled = isRunningRoutine || ev.type !== 'timer';
      bpm.addEventListener('change', () => {
        const v = clamp(Number(bpm.value) || 0, 0, 300);
        ev.bpmFixed = v ? v : null;
        trainingPersistOnly();
      });
    }

    // Compasso (na barra):
    // - Timer: input editável (quando não está rodando)
    // - Aquecimento: exibimos o compasso e, ao lado, o tipo de curva (ícone)
    let tsEl;
    if (ev.type === 'warmup') {
      const meterText = (String(ev.meterMode || '') === 'variable')
        ? 'custom'
        : `${clamp(Number(ev.tsNum) || 4, 1, 32)}/${clamp(Number(ev.tsDen) || 4, TS_DEN_MIN, TS_DEN_MAX)}`;
      const curveKind = (String(ev.warmupCurve || 'linear') === 'exp') ? 'exp' : 'linear';

      const split = document.createElement('div');
      split.className = 'trainTsSplit';

      const meterPill = document.createElement('div');
      meterPill.className = 'trainTsPill trainTsMeter';
      meterPill.textContent = meterText;

      const curvePill = document.createElement('div');
      curvePill.className = 'trainTsPill trainTsCurve';
      curvePill.title = curveKind === 'exp' ? 'Curva: Exponencial' : 'Curva: Linear';
      curvePill.appendChild(createWarmupCurveIcon(curveKind));

      split.append(meterPill, curvePill);
      tsEl = split;
    } else {
      const ts = document.createElement('input');
      ts.className = 'trainTsInput';
      ts.type = 'text';
      ts.value = (ev.type === 'timer')
        ? ((String(ev.meterMode || '') === 'variable') ? 'custom' : `${clamp(Number(ev.tsNum) || 4, 1, 32)}/${clamp(Number(ev.tsDen) || 4, TS_DEN_MIN, TS_DEN_MAX)}`)
        : '—';
      ts.disabled = isRunningRoutine || ev.type !== 'timer' || String(ev.meterMode || '') === 'variable';
      ts.addEventListener('change', () => {
        const m = String(ts.value || '').trim().match(/^(\d{1,3})\s*\/\s*(\d{1,3})$/);
        if (!m) {
          ts.value = `${clamp(Number(ev.tsNum) || 4, 1, 32)}/${clamp(Number(ev.tsDen) || 4, TS_DEN_MIN, TS_DEN_MAX)}`;
          return;
        }
        ev.tsNum = clamp(Number(m[1]) || 4, 1, 32);
        ev.tsDen = clamp(Number(m[2]) || 4, TS_DEN_MIN, TS_DEN_MAX);
        ts.value = `${ev.tsNum}/${ev.tsDen}`;
        trainingPersistOnly();
      });
      tsEl = ts;
    }


    const pattern = document.createElement('input');
    pattern.className = 'trainPatternInput';
    pattern.type = 'text';
    // Padrão do compasso na barra:
    // - Timer: mostra o padrão (ou 'custom' quando compasso variável)
    // - Aquecimento: também mostra o padrão (igual ao Timer)
    // - Intervalo: não aplica (fica vazio via placeholders/spacers)
    const patternValue = ((ev.type === 'timer') || (ev.type === 'warmup'))
      ? ((String(ev.meterMode || '') === 'variable')
          ? 'custom'
          : (patternTextToGlyphs(String(ev.patternText || '').trim()) || '—'))
      : '—';
    pattern.value = patternValue;
    // "custom" deve manter tamanho normal; apenas os glifos crescem.
    if (String(patternValue).toLowerCase() === 'custom') pattern.classList.add('is-custom');
    pattern.placeholder = 'Padrão';
    pattern.disabled = true;
    pattern.readOnly = true;

    // Placeholders invisíveis para manter o layout (BPM / Compasso / Padrão)
    const spacerBpm = document.createElement('div');
    spacerBpm.className = 'trainEventSpacer';
    spacerBpm.setAttribute('aria-hidden', 'true');
    const spacerTs = document.createElement('div');
    spacerTs.className = 'trainEventSpacer';
    spacerTs.setAttribute('aria-hidden', 'true');
    const spacerPattern = document.createElement('div');
    spacerPattern.className = 'trainEventSpacer';
    spacerPattern.setAttribute('aria-hidden', 'true');

    // Ações (Tocar daqui / Editar / Excluir)
    const playBtn = document.createElement('button');
    playBtn.className = 'trainRowIconBtn trainPlayBtn';
    playBtn.type = 'button';
    playBtn.title = 'Tocar daqui';
    playBtn.innerHTML = TRAIN_ICON_PLAYFROM;
    // Permite "pular" mesmo durante execução: reinicia a rotina a partir deste evento.
    playBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      trainingStartRoutine(idx);
    });

    const chartBtn = document.createElement('button');
    chartBtn.className = 'trainRowIconBtn trainChartBtn';
    chartBtn.type = 'button';
    chartBtn.title = 'Evolução (histórico do evento)';
    chartBtn.innerHTML = TRAIN_ICON_CHART;
    chartBtn.disabled = (ev.type !== 'timer');
    if (chartBtn.disabled) chartBtn.title = (ev.type === 'warmup') ? 'Sem histórico no aquecimento' : 'Histórico disponível apenas em eventos de metrônomo';
    chartBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      trainingOpenEventHistory(idx);
    });
    // Duplicar evento (cria uma cópia logo abaixo)
    const dupBtn = document.createElement('button');
    dupBtn.className = 'trainRowIconBtn trainDupBtn';
    dupBtn.type = 'button';
    dupBtn.title = 'Duplicar evento';
    dupBtn.disabled = isRunningRoutine;
    dupBtn.innerHTML = TRAIN_ICON_DUP;
    dupBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (isRunningRoutine) return;

      const baseName = (String(ev?.name || '').trim() || (ev.type === 'interval' ? 'Intervalo' : (ev.type === 'warmup' ? 'Aquecimento' : 'Timer')));
      const copyNameBase = `${baseName} (cópia)`;

      const existingNames = new Set((r.events || []).map(x => String(x?.name || '')));
      let finalName = copyNameBase;
      if (existingNames.has(finalName)) {
        let n = 2;
        while (existingNames.has(`${baseName} (cópia ${n})`)) n++;
        finalName = `${baseName} (cópia ${n})`;
      }

      const copy = JSON.parse(JSON.stringify(ev));
      copy.id = uid();
      copy.name = finalName;

      // Não copia históricos/tabelas (são por id, então o novo evento começa limpo)
      r.events.splice(idx + 1, 0, copy);
      trainingPersistOnly();
      trainingRender();
    });


    // Ações (Editar / Excluir)
    const editBtn = document.createElement('button');
    editBtn.className = 'trainRowIconBtn trainEditBtn';
    editBtn.type = 'button';
    editBtn.title = 'Editar';
    editBtn.disabled = isRunningRoutine;
    editBtn.innerHTML = TRAIN_ICON_EDIT;
    editBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (isRunningRoutine) return;
      trainingOpenEditEventModal(ev, idx);
    });

    const delBtn = document.createElement('button');
    delBtn.className = 'trainRowIconBtn trainDeleteBtn';
    delBtn.type = 'button';
    delBtn.title = 'Excluir';
    delBtn.disabled = isRunningRoutine;
    delBtn.innerHTML = TRAIN_ICON_DELETE;
    delBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (isRunningRoutine) return;
      // limpa dados auxiliares do evento
      try { delete trainingStore.history?.[ev.id]; } catch {}
      try { delete trainingStore.eventTables?.[ev.id]; } catch {}
      try { delete trainingStore.ui?.tableOpen?.[ev.id]; } catch {}
      r.events.splice(idx, 1);
      trainingPersistOnly();
      trainingRender();
    });

    if (isIntervalRow) {
      top.append(idxEl, name, dur, spacerBpm, spacerTs, spacerPattern, playBtn, chartBtn, dupBtn, editBtn, delBtn);
    } else {
      top.append(idxEl, name, dur, bpm, tsEl, pattern, playBtn, chartBtn, dupBtn, editBtn, delBtn);
    }
    header.appendChild(top);

    row.appendChild(header);


    // Histórico/tabela editável e menu de contexto: apenas eventos tipo metrônomo (timer)
    if (ev.type === 'timer') {
    // ---------- Tabela editável (histórico do evento) ----------
    // Botão central "\/" abaixo da barra do evento, abrindo uma tabela colapsável 1x10.
    const toggleWrap = document.createElement('div');
    toggleWrap.className = 'trainTableToggleWrap';

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'trainTableToggleBtn';
    toggleBtn.title = 'Histórico do evento';
    toggleBtn.setAttribute('aria-label', 'Histórico do evento');
    toggleBtn.innerHTML = TRAIN_ICON_CHEVRON_DOWN;

    const openNow = Boolean(trainingStore.ui?.tableOpen?.[ev.id]);
    row.dataset.tableOpen = openNow ? 'true' : 'false';
    toggleBtn.setAttribute('aria-expanded', openNow ? 'true' : 'false');
    toggleBtn.disabled = false;

    toggleBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!trainingStore.ui) trainingStore.ui = { tableOpen: {} };
      if (!trainingStore.ui.tableOpen) trainingStore.ui.tableOpen = {};
      const cur = Boolean(trainingStore.ui.tableOpen[ev.id]);
      trainingStore.ui.tableOpen[ev.id] = !cur;
      row.dataset.tableOpen = (!cur) ? 'true' : 'false';
      toggleBtn.setAttribute('aria-expanded', (!cur) ? 'true' : 'false');
    });

    toggleWrap.appendChild(toggleBtn);
    header.appendChild(toggleWrap);

    const tableWrap = document.createElement('div');
    tableWrap.className = 'trainEventTableWrap';
    const tableInner = document.createElement('div');
    tableInner.className = 'trainEventTableInner';

    const t = trainingGetEventTable(ev.id);
    const tb = document.createElement('table');
    tb.className = 'trainEventTable';
    const tbody2 = document.createElement('tbody');
    const tr2 = document.createElement('tr');

    for (let c = 0; c < 10; c++) {
      const td = document.createElement('td');
      const inp = document.createElement('input');
      inp.className = 'trainEventCell';
      inp.dataset.eventId = String(ev.id || '');
      inp.dataset.col = String(c);
      inp.type = 'text';
      inp.autocomplete = 'off';
      inp.spellcheck = false;
      const cell = t?.[0]?.[c] || { v: '', d: '' };
      inp.value = String(cell.v ?? '');
      inp.title = cell.d ? formatDateBR(cell.d) : '';
      trainingSetHistoryCellVisual(inp);
      inp.placeholder = '';
      inp.disabled = isRunningRoutine; // evita alteração durante execução
      inp.addEventListener('input', () => {
        trainingSetEventTableCell(ev.id, c, inp.value);
        // Atualiza tooltip (data) imediatamente
        const t2 = trainingGetEventTable(ev.id);
        const cell2 = t2?.[0]?.[c] || { v: '', d: '' };
        inp.title = cell2.d ? formatDateBR(cell2.d) : '';
        trainingSetHistoryCellVisual(inp);
      });
      td.appendChild(inp);
      tr2.appendChild(td);
    }

    tbody2.appendChild(tr2);
    tb.appendChild(tbody2);
    tableInner.appendChild(tb);
    tableWrap.appendChild(tableInner);
    row.appendChild(tableWrap);

    // Menu de contexto (para manter funções sem poluir a barra)
    row.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (isRunningRoutine) return;

      trainingShowCtxMenu(e.clientX, e.clientY, [
        { label: 'Iniciar daqui', disabled: false, action: () => trainingStartRoutine(idx) },
        { label: 'Mover para cima', disabled: idx === 0, action: () => {
          const arr = r.events;
          arr.splice(idx - 1, 0, arr.splice(idx, 1)[0]);
          trainingPersistOnly();
          trainingRender();
        }},
        { label: 'Mover para baixo', disabled: idx === events.length - 1, action: () => {
          const arr = r.events;
          arr.splice(idx + 1, 0, arr.splice(idx, 1)[0]);
          trainingPersistOnly();
          trainingRender();
        }},
        { label: 'Histórico', disabled: ev.type !== 'timer', action: () => {
          const open = row.dataset.historyOpen === 'true';
          row.dataset.historyOpen = open ? 'false' : 'true';
        }},
        { label: 'Duplicar', disabled: false, action: () => {
          const copy = JSON.parse(JSON.stringify(ev));
          copy.id = uid();
          copy.name = (copy.name || (copy.type === 'interval' ? 'Intervalo' : (copy.type === 'warmup' ? 'Aquecimento' : 'Timer'))) + ' (cópia)';
          r.events.splice(idx + 1, 0, copy);
          trainingPersistOnly();
          trainingRender();
        }},
        { label: 'Excluir', danger: true, disabled: false, action: () => {
          // limpa dados auxiliares do evento
          try { delete trainingStore.history?.[ev.id]; } catch {}
          try { delete trainingStore.eventTables?.[ev.id]; } catch {}
          try { delete trainingStore.ui?.tableOpen?.[ev.id]; } catch {}
          r.events.splice(idx, 1);
          trainingPersistOnly();
          trainingRender();
        }},
      ]);
    });

    }



    // Histórico (colapsável)
    const hist = document.createElement('div');
    hist.className = 'trainHistory';

    if (ev.type === 'timer') {
      const title = document.createElement('div');
      title.className = 'trainHistoryTitle';
      const left = document.createElement('span');
      left.textContent = 'Histórico de BPM';
      const right = document.createElement('span');
      const entries = (trainingStore.history?.[ev.id] || []).slice().sort((a, b) => (b.at || 0) - (a.at || 0));
      right.textContent = entries.length ? `${entries.length} registro(s)` : 'Sem registros';
      title.append(left, right);

      const table = document.createElement('table');
      table.className = 'trainHistTable';
      const thead = document.createElement('thead');
      thead.innerHTML = '<tr><th>Data</th><th>Início</th><th>Fim</th><th>Δ</th></tr>';
      const tbody = document.createElement('tbody');

      const recent = entries.slice(0, 10);
      recent.forEach((h, i) => {
        const tr = document.createElement('tr');
        const dt = new Date(h.at || Date.now());
        const dateStr = dt.toLocaleString('pt-BR');
        const start = Number(h.startBpm) || 0;
        const end = Number(h.endBpm) || 0;

        const prevEnd = i + 1 < recent.length ? (Number(recent[i + 1]?.endBpm) || 0) : null;
        const delta = (prevEnd != null && prevEnd > 0) ? (end - prevEnd) : null;

        const td1 = document.createElement('td'); td1.textContent = dateStr;
        const td2 = document.createElement('td'); td2.textContent = start ? String(start) : '—';
        const td3 = document.createElement('td'); td3.textContent = end ? String(end) : '—';
        const td4 = document.createElement('td');
        if (delta == null) td4.textContent = '—';
        else {
          td4.textContent = (delta >= 0 ? '+' : '') + String(delta);
          td4.className = delta >= 0 ? 'trainDeltaUp' : 'trainDeltaDown';
        }

        tr.append(td1, td2, td3, td4);
        tbody.appendChild(tr);
      });

      table.appendChild(thead);
      table.appendChild(tbody);

      hist.appendChild(title);
      hist.appendChild(table);
      row.appendChild(hist);
    }

    el.trainEventsTable.appendChild(row);
  });

  // Status
  if (isRunningRoutine) {
    const ev = events[runtime.eventIndex];
    setTrainingStatus('Executando', `${runtime.eventIndex + 1}/${events.length} • ${ev?.name || 'Evento'} (${ev?.type === 'interval' ? 'Intervalo' : 'Timer'})`);
  } else {
    setTrainingStatus('Pronto para executar', 'Crie seus eventos e clique em “Executar rotina”.');
  }

  // Atualiza habilitação dos botões Próximo/Anterior no header
  try { updateHeaderEventNav(); } catch (_) {}
}



// ---------- Modal: Adicionar evento (Treino) ----------
let trainingModalOpen = false;
let trainingEditingIndex = null; // null = adicionar, number = editar
// Usado para evitar efeitos colaterais quando estamos apenas populando o modal via código
// (ex.: disparar change para sincronizar "niceSelect" sem sobrescrever campos do evento).
let trainingModalPopulating = false;


// ---------- Modal: Renomear rotina (Treino) ----------
let routineRenameModalOpen = false;
let routineDeleteModalOpen = false;


function trainingOpenRenameRoutineModal() {
  ensureDefaultRoutine();
  const isRunning = Boolean(trainingStore.runtime?.running);
  if (isRunning) return;

  const r = activeRoutine();
  if (!r || !el.routineRenameOverlay) return;

  routineRenameModalOpen = true;
  el.routineRenameOverlay.hidden = false;

  const current = String(r.name || '').trim() || 'Playlist';
  if (el.routineRenameInput) {
    el.routineRenameInput.value = current;
    // foco no próximo tick para garantir que o modal já esteja visível
    setTimeout(() => {
      try {
        el.routineRenameInput.focus();
        el.routineRenameInput.select();
      } catch {}
    }, 0);
  }
}

function trainingCloseRenameRoutineModal() {
  routineRenameModalOpen = false;
  if (el.routineRenameOverlay) el.routineRenameOverlay.hidden = true;
}

function trainingConfirmRenameRoutineModal() {
  ensureDefaultRoutine();
  const isRunning = Boolean(trainingStore.runtime?.running);
  if (isRunning) return;

  const r = activeRoutine();
  if (!r) return;

  const next = String(el.routineRenameInput?.value || '').trim();
  if (!next) {
    trainingCloseRenameRoutineModal();
    return;
  }

  r.name = next.slice(0, 60);
  trainingPersistOnly();
  trainingRender();
  trainingCloseRenameRoutineModal();
}

function trainingWireRenameRoutineModalEvents() {
  if (!el.routineRenameOverlay) return;

  el.routineRenameClose?.addEventListener('click', trainingCloseRenameRoutineModal);
  el.routineRenameCancel?.addEventListener('click', trainingCloseRenameRoutineModal);
  el.routineRenameConfirm?.addEventListener('click', trainingConfirmRenameRoutineModal);

  // Clique fora fecha
  el.routineRenameOverlay.addEventListener('mousedown', (e) => {
    if (e.target === el.routineRenameOverlay) trainingCloseRenameRoutineModal();
  });

  // Enter confirma (no input)
  el.routineRenameInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      trainingConfirmRenameRoutineModal();
    }
  });
}

function trainingWireDeleteRoutineModalEvents() {
  if (!el.routineDeleteOverlay) return;

  el.routineDeleteClose?.addEventListener('click', trainingCloseDeleteRoutineModal);
  el.routineDeleteCancel?.addEventListener('click', trainingCloseDeleteRoutineModal);
  el.routineDeleteConfirm?.addEventListener('click', trainingConfirmDeleteRoutineModal);

  // Clique fora fecha
  el.routineDeleteOverlay.addEventListener('mousedown', (e) => {
    if (e.target === el.routineDeleteOverlay) trainingCloseDeleteRoutineModal();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !el.routineDeleteOverlay.hidden) trainingCloseDeleteRoutineModal();
  });
}


// Pattern editor do modal (independente do pattern principal)
let trainingModalPattern = [];
let trainingModalBeatsPerBar = 4;
let trainingModalStepsPerBeat = 2;
// ---- Modal: compasso fixo vs variável (sequência em loop) ----
let trainingModalMeterMode = 'fixed';
let trainingModalCustomMeters = []; // [{ tsNum, tsDen, resolution, patternArr }]
let customMeterDrag = null;

function meterPatternToText(arr) {
  try {
    const s = (arr || []).map(k => (k === 2 ? PAT_GLYPH_STRONG : (k === 1 ? PAT_GLYPH_WEAK : PAT_GLYPH_REST))).join('');
    return s || '—';
  } catch {
    return '—';
  }
}

function meterPatternFromText(raw, totalSteps) {
  const s = String(raw || '').replace(/\s+/g, '');
  const arr = Array.from(s).map(glyphToKind);
  const out = new Array(totalSteps).fill(0);
  for (let i = 0; i < totalSteps; i++) out[i] = arr[i] ?? 0;
  return out;
}

function makeDefaultMeter(tsNum, tsDen, resolution, preserveArr = null) {
  const beats = clamp(Number(tsNum) || 4, 1, 32);
  const den = clamp(Number(tsDen) || 4, TS_DEN_MIN, TS_DEN_MAX);
  const steps = clamp(Number(resolution) || 2, 1, 16);
  const totalSteps = beats * steps;

  let pat = null;
  if (Array.isArray(preserveArr)) {
    pat = new Array(totalSteps).fill(0);
    for (let i = 0; i < totalSteps; i++) pat[i] = preserveArr[i] ?? 0;
  } else {
    pat = new Array(totalSteps).fill(0);
    // padrão inicial: clique em todas as batidas; forte no 1
    for (let b = 0; b < beats; b++) {
      const idx = b * steps;
      pat[idx] = (b === 0) ? 2 : 1;
    }
  }

  return { tsNum: beats, tsDen: den, resolution: steps, patternArr: pat };
}

function trainingModalEnsureCustomMetersFromFixed() {
  if (trainingModalCustomMeters.length) return;

  const beats = clamp(Number(el.eventTsNum?.value) || 4, 1, 32);
  const den = clamp(Number(el.eventTsDen?.value) || 4, TS_DEN_MIN, TS_DEN_MAX);
  const steps = clamp(Number(el.eventResolution?.value) || 2, 1, 16);

  // tenta aproveitar o pattern do editor fixo do modal
  const totalSteps = beats * steps;
  const baseArr = Array.isArray(trainingModalPattern) ? trainingModalPattern.slice(0, totalSteps) : null;
  trainingModalCustomMeters = [makeDefaultMeter(beats, den, steps, baseArr)];
}

function trainingModalSetMeterMode(mode) {
  trainingModalMeterMode = (mode === 'variable') ? 'variable' : 'fixed';

  const isTimer = ['timer','warmup'].includes(el.eventType?.value || 'timer');

  // intervalos não usam compasso
  if (!isTimer) {
    if (el.eventMeterModeField) el.eventMeterModeField.style.display = 'none';
    if (el.eventCustomMetersField) el.eventCustomMetersField.style.display = 'none';
    return;
  }

  if (el.eventMeterModeField) el.eventMeterModeField.style.display = '';
  if (el.eventMeterMode) el.eventMeterMode.value = trainingModalMeterMode;

  const showVariable = trainingModalMeterMode === 'variable';

  // Fixo: mantém UI atual (ts/resolução/padrão)
  if (el.eventMeterField) el.eventMeterField.style.display = showVariable ? 'none' : '';
  if (el.eventResolutionField) el.eventResolutionField.style.display = showVariable ? 'none' : '';
  if (el.eventPatternField) el.eventPatternField.style.display = showVariable ? 'none' : '';

  // Variável: mostra lista
  if (el.eventCustomMetersField) el.eventCustomMetersField.style.display = showVariable ? '' : 'none';

  if (showVariable) {
    trainingModalEnsureCustomMetersFromFixed();
    trainingModalRenderCustomMeters();
    trainingWireCustomMetersDragReorder();
  }
}

function trainingModalRenderCustomMeters() {
  if (!el.eventCustomMetersList) return;
  el.eventCustomMetersList.innerHTML = '';

  const list = trainingModalCustomMeters;
  if (!Array.isArray(list) || list.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'trainEmpty';
    empty.textContent = 'Nenhum compasso. Clique em “+ Adicionar compasso”.';
    el.eventCustomMetersList.appendChild(empty);
    return;
  }

  list.forEach((m, idx) => {
    const meter = makeDefaultMeter(m.tsNum, m.tsDen, m.resolution, m.patternArr);

    // sincroniza objeto com clamp/preserve
    list[idx] = meter;

    const row = document.createElement('div');
    row.className = 'customMeterRow';
    row.dataset.index = String(idx);

    const top = document.createElement('div');
    top.className = 'customMeterTop';

    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = 'btn soft miniIcon customMeterHandle';
    handle.title = 'Arrastar para reordenar';
    handle.innerHTML = '≡';

    const tsWrap = document.createElement('div');
    tsWrap.className = 'customMeterTsWrap';

    const n = document.createElement('input');
    n.type = 'number';
    n.min = '1';
    n.max = '32';
    n.value = String(meter.tsNum);
    n.className = 'customMeterTsNum';

    const sep = document.createElement('span');
    sep.className = 'sep';
    sep.textContent = '/';

    const d = document.createElement('input');
    d.type = 'number';
    d.min = String(TS_DEN_MIN);
    d.max = String(TS_DEN_MAX);
    d.value = String(meter.tsDen);
    d.className = 'customMeterTsDen';

    tsWrap.append(n, sep, d);

    const res = document.createElement('select');
    res.className = 'customMeterResolution';
    res.innerHTML = `
      <option value="1">1</option>
      <option value="2">2</option>
      <option value="3">3</option>
      <option value="4">4</option>
      <option value="6">6</option>
    `;
    res.value = String(clamp(Number(meter.resolution) || 2, 1, 16));

    const meta = document.createElement('div');
    meta.className = 'customMeterMeta';
    meta.textContent = `${meter.tsNum}/${meter.tsDen} • ${meter.resolution === 1 ? '1 subdivisão' : `${meter.resolution} subdivisões`}`;

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'btn soft miniIcon customMeterDelete';
    del.title = 'Remover compasso';
    del.textContent = '🗑';

    top.append(handle, tsWrap, res, meta, del);

    const patternBox = document.createElement('div');
    patternBox.className = 'customMeterPatternBox';

    const note = document.createElement('div');
    note.className = 'note';
    const patText = document.createElement('span');
    patText.className = 'customMeterPatternText';
    patText.textContent = meterPatternToText(meter.patternArr);
    note.innerHTML = 'Padrão: ';
    note.appendChild(patText);

    const wrap = document.createElement('div');
    wrap.className = 'patternWrap patternWrapSmall';

    const grid = document.createElement('div');
    grid.className = 'patternGrid patternGridSmall';
    grid.setAttribute('aria-label', `Editor de célula rítmica do compasso ${idx + 1}`);

    wrap.appendChild(grid);
    patternBox.append(note, wrap);

    row.append(top, patternBox);
    el.eventCustomMetersList.appendChild(row);

    const rerenderRow = () => {
      // atualiza meta + grid + texto
      meta.textContent = `${meter.tsNum}/${meter.tsDen} • ${meter.resolution === 1 ? '1 subdivisão' : `${meter.resolution} subdivisões`}`;
      patText.textContent = meterPatternToText(meter.patternArr);
      renderMeterGrid(grid, meter, () => {
        patText.textContent = meterPatternToText(meter.patternArr);
      });
    };

    const rebuildPreserving = () => {
      const prev = meter.patternArr;
      const beats = clamp(Number(n.value) || meter.tsNum, 1, 32);
      const den = clamp(Number(d.value) || meter.tsDen, TS_DEN_MIN, TS_DEN_MAX);
      const steps = clamp(Number(res.value) || meter.resolution, 1, 16);
      const rebuilt = makeDefaultMeter(beats, den, steps, prev);
      list[idx] = rebuilt;
      Object.assign(meter, rebuilt);
      rerenderRow();
    };

    n.addEventListener('change', rebuildPreserving);
    d.addEventListener('change', rebuildPreserving);
    res.addEventListener('change', rebuildPreserving);

    del.addEventListener('click', () => {
      if (list.length <= 1) return;
      list.splice(idx, 1);
      trainingModalRenderCustomMeters();
    });

    // build grid now
    rerenderRow();
  });
}

function renderMeterGrid(container, meter, onChange) {
  if (!container) return;
  container.innerHTML = '';

  const totalSteps = meter.tsNum * meter.resolution;
  container.style.gridTemplateColumns = `repeat(${totalSteps}, minmax(0, 1fr))`;

  // garante tamanho correto
  if (!Array.isArray(meter.patternArr) || meter.patternArr.length !== totalSteps) {
    meter.patternArr = makeDefaultMeter(meter.tsNum, meter.tsDen, meter.resolution, meter.patternArr).patternArr;
  }

  for (let i = 0; i < totalSteps; i++) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'patternBtn';
    btn.dataset.idx = String(i);
    btn.textContent = kindLabel(meter.patternArr[i] || 0);

    btn.addEventListener('click', (e) => {
      e.preventDefault();
      meter.patternArr[i] = cycleKind(meter.patternArr[i] || 0);
      btn.textContent = kindLabel(meter.patternArr[i] || 0);
      onChange?.();
    });

    btn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      meter.patternArr[i] = 0;
      btn.textContent = kindLabel(0);
      onChange?.();
    });

    container.appendChild(btn);
  }
}

function trainingWireCustomMetersDragReorder() {
  if (!el.eventCustomMetersList) return;
  // evita duplicar listeners em re-render
  if (el.eventCustomMetersList.dataset.dragWire === 'true') return;
  el.eventCustomMetersList.dataset.dragWire = 'true';

  const container = el.eventCustomMetersList;

  const cleanup = (cancelled = false) => {
    if (!customMeterDrag) return;
    const { row, placeholder, pointerId, prevUserSelect, fromIndex, moved } = customMeterDrag;

    try { row.releasePointerCapture(pointerId); } catch {}

    row.classList.remove('dragging');
    row.style.position = '';
    row.style.left = '';
    row.style.top = '';
    row.style.width = '';
    row.style.zIndex = '';
    row.style.pointerEvents = '';

    container.style.userSelect = prevUserSelect || '';

    if (placeholder && placeholder.isConnected) {
      placeholder.replaceWith(row);
    }

    const toIndex = Array.from(container.querySelectorAll('.customMeterRow')).indexOf(row);
    customMeterDrag = null;

    if (cancelled || !moved || toIndex < 0 || fromIndex < 0 || toIndex === fromIndex) return;

    const arr = trainingModalCustomMeters;
    if (!Array.isArray(arr) || fromIndex >= arr.length) return;

    const [item] = arr.splice(fromIndex, 1);
    arr.splice(toIndex, 0, item);

    trainingModalRenderCustomMeters();
  };

  container.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return; // só botão esquerdo

    const handle = e.target?.closest?.('.customMeterHandle');
    if (!handle) return;

    const row = handle?.closest?.('.customMeterRow');
    if (!row || !container.contains(row)) return;

    const fromIndex = Number(row.dataset.index);
    if (!Number.isFinite(fromIndex)) return;

    e.preventDefault();

    const rowRect = row.getBoundingClientRect();
    const contRect = container.getBoundingClientRect();

    const placeholder = document.createElement('div');
    placeholder.className = 'customMeterDragPlaceholder';
    placeholder.style.height = `${rowRect.height}px`;

    row.after(placeholder);

    if (getComputedStyle(container).position === 'static') {
      container.style.position = 'relative';
    }

    row.classList.add('dragging');
    row.style.position = 'absolute';
    row.style.width = `${rowRect.width}px`;
    row.style.left = `${rowRect.left - contRect.left}px`;
    row.style.top = `${rowRect.top - contRect.top}px`;
    row.style.zIndex = '1000';
    row.style.pointerEvents = 'none';

    const prevUserSelect = container.style.userSelect;
    container.style.userSelect = 'none';

    customMeterDrag = {
      row,
      placeholder,
      fromIndex,
      pointerId: e.pointerId,
      offsetY: e.clientY - rowRect.top,
      startTop: rowRect.top - contRect.top,
      moved: false,
      prevUserSelect,
    };

    row.setPointerCapture(e.pointerId);
  });

  container.addEventListener('pointermove', (e) => {
    if (!customMeterDrag) return;
    if (e.pointerId !== customMeterDrag.pointerId) return;

    e.preventDefault();

    const { row, placeholder, offsetY, startTop } = customMeterDrag;
    const contRect = container.getBoundingClientRect();
    const y = e.clientY - contRect.top - offsetY;

    if (!customMeterDrag.moved && Math.abs(y - startTop) > 4) customMeterDrag.moved = true;

    row.style.top = `${y}px`;

    const otherRows = Array.from(container.querySelectorAll('.customMeterRow')).filter(n => n !== row);
    let inserted = false;
    for (const rEl of otherRows) {
      const rRect = rEl.getBoundingClientRect();
      const mid = rRect.top + (rRect.height / 2);
      if (e.clientY < mid) {
        container.insertBefore(placeholder, rEl);
        inserted = true;
        break;
      }
    }
    if (!inserted) container.appendChild(placeholder);
  });

  container.addEventListener('pointerup', (e) => {
    if (!customMeterDrag) return;
    if (e.pointerId !== customMeterDrag.pointerId) return;
    cleanup(false);
  });

  container.addEventListener('pointercancel', (e) => {
    if (!customMeterDrag) return;
    if (e.pointerId !== customMeterDrag.pointerId) return;
    cleanup(true);
  });

  window.addEventListener('blur', () => cleanup(true));
}


function trainingModalUpdatePatternText() {
  if (!el.eventPatternText) return;
  const s = trainingModalPattern.map(k => (k === 2 ? 'F' : (k === 1 ? 'f' : '-'))).join('');
  el.eventPatternText.textContent = s || '—';
}

function trainingModalRenderPatternGrid() {
  if (!el.eventPatternGrid) return;
  el.eventPatternGrid.innerHTML = '';

  const totalSteps = trainingModalPattern.length;
  el.eventPatternGrid.style.gridTemplateColumns = `repeat(${totalSteps}, minmax(0, 1fr))`;

  for (let i = 0; i < totalSteps; i++) {
    const btn = document.createElement('button');
    btn.className = 'step';
    btn.type = 'button';
    btn.dataset.index = String(i);
    btn.dataset.idx = String(i + 1);

    const isBeatStart = (i % trainingModalStepsPerBeat) === 0;
    if (isBeatStart) btn.classList.add('beatStart');

    setStepVisual(btn, trainingModalPattern[i], isBeatStart);

    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.index);
      trainingModalPattern[idx] = cycleKind(trainingModalPattern[idx]);
      setStepVisual(btn, trainingModalPattern[idx], (idx % trainingModalStepsPerBeat) === 0);
      trainingModalUpdatePatternText();
    });

    btn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const idx = Number(btn.dataset.index);
      trainingModalPattern[idx] = 0;
      setStepVisual(btn, trainingModalPattern[idx], (idx % trainingModalStepsPerBeat) === 0);
      trainingModalUpdatePatternText();
    });

    el.eventPatternGrid.appendChild(btn);
  }
}

function trainingModalRebuildPatternFromFields(preservePattern = false) {
  trainingModalBeatsPerBar = clamp(Number(el.eventTsNum?.value) || 4, 1, 32);
  const beatUnit = clamp(Number(el.eventTsDen?.value) || 4, TS_DEN_MIN, TS_DEN_MAX);
  trainingModalStepsPerBeat = clamp(Number(el.eventResolution?.value) || 2, 1, 16);

  if (el.eventMeterMeta) {
    const sub = trainingModalStepsPerBeat === 1 ? '1 subdivisão' : `${trainingModalStepsPerBeat} subdivisões`;
    el.eventMeterMeta.textContent = `${trainingModalBeatsPerBar}/${beatUnit} • ${sub}`;
  }

  const totalSteps = trainingModalBeatsPerBar * trainingModalStepsPerBeat;
  if (!preservePattern || trainingModalPattern.length !== totalSteps) {
    trainingModalPattern = new Array(totalSteps).fill(0);
    // padrão inicial: clique em todas as batidas; forte no 1
    for (let b = 0; b < trainingModalBeatsPerBar; b++) {
      const idx = b * trainingModalStepsPerBeat;
      trainingModalPattern[idx] = (b === 0) ? 2 : 1;
    }
  }

  trainingModalRenderPatternGrid();
  trainingModalUpdatePatternText();
}

function trainingModalApplyPatternFromText(raw) {
  const s = String(raw || '').replace(/\s+/g, '');
  if (!s) return;
  const map = (c) => (c === 'F' ? 2 : (c === 'f' ? 1 : 0));
  const arr = Array.from(s).map(map);
  for (let i = 0; i < trainingModalPattern.length; i++) {
    trainingModalPattern[i] = arr[i] ?? 0;
  }
  trainingModalRenderPatternGrid();
  trainingModalUpdatePatternText();
}

function trainingSetModalOpen(open) {
  trainingModalOpen = Boolean(open);
  if (!el.eventModalOverlay) return;
  el.eventModalOverlay.hidden = !trainingModalOpen;
  document.body.classList.toggle('modalOpen', trainingModalOpen);
}

function trainingUpdateModalHeader() {
  if (el.eventModalTitle) {
    el.eventModalTitle.textContent = (trainingEditingIndex == null) ? 'Adicionar evento' : 'Editar evento';
  }
  if (el.eventModalConfirm) {
    el.eventModalConfirm.textContent = (trainingEditingIndex == null) ? 'Confirmar' : 'Salvar';
  }
}

function trainingSyncModalFieldsForType(type) {
  const isTimerLike = (type === 'timer' || type === 'warmup');
  const isWarmup = type === 'warmup';

  // BPM: no aquecimento usamos rampa (N → M)
  if (el.eventBpmField) el.eventBpmField.style.display = (isTimerLike && !isWarmup) ? '' : 'none';
  if (el.eventBpm) el.eventBpm.disabled = !(isTimerLike && !isWarmup);

  if (el.eventWarmupBpmField) el.eventWarmupBpmField.style.display = isWarmup ? '' : 'none';
  if (el.eventWarmupCurveField) el.eventWarmupCurveField.style.display = isWarmup ? '' : 'none';
  if (el.eventWarmupBpmStart) el.eventWarmupBpmStart.disabled = !isWarmup;
  if (el.eventWarmupBpmEnd) el.eventWarmupBpmEnd.disabled = !isWarmup;
  if (el.eventWarmupCurve) el.eventWarmupCurve.disabled = !isWarmup;

  // Intervalo: não usa compasso (nem modo)
  if (!isTimerLike) {
    if (el.eventMeterModeField) el.eventMeterModeField.style.display = 'none';
    if (el.eventMeterField) el.eventMeterField.style.display = 'none';
    if (el.eventResolutionField) el.eventResolutionField.style.display = 'none';
    if (el.eventPatternField) el.eventPatternField.style.display = 'none';
    if (el.eventCustomMetersField) el.eventCustomMetersField.style.display = 'none';

    if (el.eventTsNum) el.eventTsNum.disabled = true;
    if (el.eventTsDen) el.eventTsDen.disabled = true;
    if (el.eventResolution) el.eventResolution.disabled = true;
    if (el.eventMeterMode) el.eventMeterMode.disabled = true;
    return;
  }

  // Timer/Aquecimento: habilita
  if (el.eventMeterModeField) el.eventMeterModeField.style.display = '';
  if (el.eventMeterMode) el.eventMeterMode.disabled = false;

  // aplica visibilidade conforme modo atual
  trainingModalSetMeterMode(el.eventMeterMode?.value || trainingModalMeterMode);

  if (el.eventTsNum) el.eventTsNum.disabled = false;
  if (el.eventTsDen) el.eventTsDen.disabled = false;
  if (el.eventResolution) el.eventResolution.disabled = false;
}


function trainingOpenAddEventModal(defaultType = 'timer') {
  if (!el.eventModalOverlay) return;

  trainingEditingIndex = null;
  trainingUpdateModalHeader();

  const type = (defaultType === 'interval') ? 'interval' : ((defaultType === 'warmup') ? 'warmup' : 'timer');
  // Importante: vários selects usam "niceSelect" (wrapper custom).
  // Quando definimos .value via JS, precisamos disparar 'change' para o label sincronizar.
  const setSelect = (sel, val, fire = false) => {
    if (!sel) return;
    sel.value = val;
    if (fire) sel.dispatchEvent(new Event('change', { bubbles: true }));
  };

  setSelect(el.eventType, type);

  // defaults a partir do estado atual do app
  const dur = type === 'interval' ? breakMsFromUI() : durationMsFromUI();
  if (el.eventDuration) el.eventDuration.value = formatMMSS(dur);

  if (el.eventName) {
    el.eventName.value = '';
    el.eventName.placeholder = type === 'interval' ? 'Ex: Descanso' : 'Ex: Aquecimento';
  }

  if (el.eventBpm) el.eventBpm.value = String(clamp(Number(el.bpm?.value) || 120, 20, 300));
  if (el.eventWarmupBpmStart) el.eventWarmupBpmStart.value = String(clamp(Number(el.bpm?.value) || 120, 20, 300));
  if (el.eventWarmupBpmEnd) el.eventWarmupBpmEnd.value = String(clamp((Number(el.bpm?.value) || 120) + 20, 20, 300));
  setSelect(el.eventWarmupCurve, 'linear');
  if (el.eventTsNum) el.eventTsNum.value = String(clamp(Number(el.tsNum?.value) || 4, 1, 32));
  if (el.eventTsDen) el.eventTsDen.value = String(clamp(Number(el.tsDen?.value) || 4, TS_DEN_MIN, TS_DEN_MAX));
  setSelect(el.eventResolution, String(clamp(Number(el.resolution?.value) || 2, 1, 16)));

  // compasso: modo padrão = fixo (sequência só quando o usuário escolher)
  trainingModalCustomMeters = [];
  trainingModalMeterMode = 'fixed';
  setSelect(el.eventMeterMode, 'fixed');


  // Pattern do evento (somente quando tipo = metrônomo/aquecimento)
  if (type === 'timer' || type === 'warmup') {
    trainingModalRebuildPatternFromFields(false);
    // tentar carregar o padrão atual do app
    trainingModalApplyPatternFromText((el.patternText?.textContent || '').trim());
  }

  if (el.eventColor) {
    el.eventColor.value = type === 'interval' ? TRAINING_DEFAULT_COLOR_INTERVAL : TRAINING_DEFAULT_COLOR_TIMER;
  }

  // Sincroniza UI do tipo (visibilidade/habilitação) e labels dos selects customizados
  trainingModalPopulating = true;
  el.eventType?.dispatchEvent(new Event('change', { bubbles: true }));
  el.eventMeterMode?.dispatchEvent(new Event('change', { bubbles: true }));
  el.eventResolution?.dispatchEvent(new Event('change', { bubbles: true }));
  el.eventWarmupCurve?.dispatchEvent(new Event('change', { bubbles: true }));
  trainingModalPopulating = false;

  trainingSetModalOpen(true);

  // focus
  setTimeout(() => {
    (el.eventName || el.eventDuration || el.eventType)?.focus?.();
  }, 0);
}

function trainingOpenEditEventModal(ev, index) {
  if (!el.eventModalOverlay) return;
  ensureDefaultRoutine();

  trainingEditingIndex = Number(index);
  trainingUpdateModalHeader();

  const type = (ev?.type === 'interval') ? 'interval' : ((ev?.type === 'warmup') ? 'warmup' : 'timer');
  // Helper local: mantém selects (incluindo niceSelect) com value consistente
  const setSelect = (sel, val) => {
    if (!sel) return;
    sel.value = val;
  };

  setSelect(el.eventType, type);

  if (el.eventName) {
    el.eventName.value = String(ev?.name || '').slice(0, 50);
    el.eventName.placeholder = type === 'interval' ? 'Ex: Descanso' : 'Ex: Aquecimento';
  }

  // Tags (não aparecem na barra do evento; apenas no editor)
  if (el.eventTags) {
    const tags = Array.isArray(ev?.tags) ? ev.tags : [];
    el.eventTags.value = tags.length ? tags.join(', ') : '';
  }

  if (el.eventDuration) el.eventDuration.value = formatMMSS(Number(ev?.durationMs) || 0);

  if (el.eventBpm) el.eventBpm.value = String(clamp(Number(ev?.bpmFixed) || (Number(el.bpm?.value) || 120), 20, 300));
  if (el.eventWarmupBpmStart) el.eventWarmupBpmStart.value = String(clamp(Number(ev?.warmupStartBpm) || Number(ev?.bpmFixed) || (Number(el.bpm?.value) || 120), 20, 300));
  if (el.eventWarmupBpmEnd) el.eventWarmupBpmEnd.value = String(clamp(Number(ev?.warmupEndBpm) || clamp((Number(ev?.warmupStartBpm) || Number(ev?.bpmFixed) || (Number(el.bpm?.value) || 120)) + 20, 20, 300), 20, 300));
  setSelect(el.eventWarmupCurve, (String(ev?.warmupCurve || 'linear') === 'exp') ? 'exp' : 'linear');
  if (el.eventTsNum) el.eventTsNum.value = String(clamp(Number(ev?.tsNum) || 4, 1, 32));
  if (el.eventTsDen) el.eventTsDen.value = String(clamp(Number(ev?.tsDen) || 4, TS_DEN_MIN, TS_DEN_MAX));
  setSelect(el.eventResolution, String(clamp(Number(ev?.resolution) || 2, 1, 16)));

  // compasso: carrega modo (fixo/variável)
  trainingModalMeterMode = (String(ev?.meterMode || '') === 'variable') ? 'variable' : 'fixed';
  setSelect(el.eventMeterMode, trainingModalMeterMode);

  trainingModalCustomMeters = [];
  if (trainingModalMeterMode === 'variable' && Array.isArray(ev?.meters) && ev.meters.length) {
    trainingModalCustomMeters = ev.meters.map(mm => {
      const beats = clamp(Number(mm?.tsNum) || 4, 1, 32);
      const den = clamp(Number(mm?.tsDen) || 4, TS_DEN_MIN, TS_DEN_MAX);
      const steps = clamp(Number(mm?.resolution) || 2, 1, 16);
      const total = beats * steps;
      const patArr = meterPatternFromText(String(mm?.patternText || ''), total);
      return { tsNum: beats, tsDen: den, resolution: steps, patternArr: patArr };
    });
  }


  if (type === 'timer' || type === 'warmup') {
    trainingModalRebuildPatternFromFields(false);
    trainingModalApplyPatternFromText(String(ev?.patternText || '').trim());
  }

  if (el.eventColor) {
    el.eventColor.value = String(ev?.color || (type === 'interval' ? TRAINING_DEFAULT_COLOR_INTERVAL : TRAINING_DEFAULT_COLOR_TIMER));
  }

  // Sincroniza labels dos selects customizados (niceSelect) sem disparar lógicas que possam
  // sobrescrever campos do evento (ex.: patternText) durante a abertura.
  trainingModalPopulating = true;
  el.eventType?.dispatchEvent(new Event('change', { bubbles: true }));
  el.eventMeterMode?.dispatchEvent(new Event('change', { bubbles: true }));
  el.eventResolution?.dispatchEvent(new Event('change', { bubbles: true }));
  el.eventWarmupCurve?.dispatchEvent(new Event('change', { bubbles: true }));
  trainingModalPopulating = false;

  trainingSetModalOpen(true);

  setTimeout(() => (el.eventName || el.eventDuration || el.eventType)?.focus?.(), 0);
}

function trainingCloseAddEventModal() {
  trainingEditingIndex = null;
  trainingUpdateModalHeader();
  trainingSetModalOpen(false);
}

function trainingConfirmAddEventModal() {
  ensureDefaultRoutine();
  const r = activeRoutine();
  if (!r) return;

  const type = (el.eventType?.value === 'interval') ? 'interval' : ((el.eventType?.value === 'warmup') ? 'warmup' : 'timer');
  const name = String(el.eventName?.value || '').trim() || (type === 'interval' ? 'Intervalo' : 'Timer');

  const tags = parseTags(el.eventTags?.value);

  const durMs = parseClockToMs(el.eventDuration?.value) || (type === 'interval' ? breakMsFromUI() : durationMsFromUI());
  const durationMs = clamp(Number(durMs) || 0, 0, 60 * 60 * 1000);

  const bpmFixed = (type === 'timer') ? clamp(Number(el.eventBpm?.value) || 120, 20, 300) : null;

  const warmupStartBpm = (type === 'warmup') ? clamp(Number(el.eventWarmupBpmStart?.value) || (Number(el.bpm?.value) || 120), 20, 300) : null;
  const warmupEndBpm = (type === 'warmup') ? clamp(Number(el.eventWarmupBpmEnd?.value) || warmupStartBpm || 120, 20, 300) : null;
  const warmupCurve = (type === 'warmup') ? ((el.eventWarmupCurve?.value === 'exp') ? 'exp' : 'linear') : null;


  const meterMode = ((type === 'timer' || type === 'warmup') && el.eventMeterMode?.value === 'variable') ? 'variable' : 'fixed';

  let tsNum = null;
  let tsDen = null;
  let resolution = null;
  let patternText = '';
  let meters = null;

  if ((type === 'timer' || type === 'warmup') && meterMode === 'fixed') {
    tsNum = clamp(Number(el.eventTsNum?.value) || 4, 1, 32);
    tsDen = clamp(Number(el.eventTsDen?.value) || 4, TS_DEN_MIN, TS_DEN_MAX);
    resolution = clamp(Number(el.eventResolution?.value) || 2, 1, 16);
    patternText = glyphTextToLegacy(String(el.eventPatternText?.textContent || '')).replace(/\s+/g, '');
  }

  if ((type === 'timer' || type === 'warmup') && meterMode === 'variable') {
    trainingModalEnsureCustomMetersFromFixed();
    meters = (trainingModalCustomMeters || []).map(mm => {
      const m = makeDefaultMeter(mm.tsNum, mm.tsDen, mm.resolution, mm.patternArr);
      const total = m.tsNum * m.resolution;
      const text = glyphTextToLegacy(meterPatternToText(m.patternArr)).replace(/\s+/g, '');
      return {
        tsNum: m.tsNum,
        tsDen: m.tsDen,
        resolution: m.resolution,
        patternText: text,
        totalSteps: total
      };
    });

    const first = meters[0];
    tsNum = first?.tsNum ?? 4;
    tsDen = first?.tsDen ?? 4;
    resolution = first?.resolution ?? 2;
    patternText = first?.patternText ?? '';
  }

  const color = String(el.eventColor?.value || (type === 'interval' ? TRAINING_DEFAULT_COLOR_INTERVAL : TRAINING_DEFAULT_COLOR_TIMER));

  r.events = Array.isArray(r.events) ? r.events : [];

  // Se estiver editando, atualiza o evento existente mantendo o ID
  if (trainingEditingIndex != null && r.events[trainingEditingIndex]) {
    const prev = r.events[trainingEditingIndex];
    r.events[trainingEditingIndex] = {
      ...prev,
      type,
      name,
      tags,
      durationMs,
      bpmFixed,
      warmupStartBpm,
      warmupEndBpm,
      warmupCurve,
      tsNum,
      tsDen,
      resolution,
      patternText,
      meterMode,
      meters,
      color
    };
  } else {
    const ev = {
      id: uid(),
      type,
      name,
      tags,
      durationMs,
      bpmFixed,
      warmupStartBpm,
      warmupEndBpm,
      warmupCurve,
      tsNum,
      tsDen,
      resolution,
      patternText,
      meterMode,
      meters,
      color
    };
    r.events.push(ev);
  }

  trainingPersistOnly();
  trainingRender();
  trainingCloseAddEventModal();
}

function trainingWireModalEvents() {
  if (!el.eventModalOverlay) return;

  el.eventModalClose?.addEventListener('click', trainingCloseAddEventModal);
  el.eventModalCancel?.addEventListener('click', trainingCloseAddEventModal);
  el.eventModalConfirm?.addEventListener('click', trainingConfirmAddEventModal);

  el.eventModalOverlay.addEventListener('mousedown', (e) => {
    if (e.target === el.eventModalOverlay) trainingCloseAddEventModal();
  });

  el.eventType?.addEventListener('change', () => {
    const t = el.eventType.value;
    trainingSyncModalFieldsForType(t);

    // Durante a abertura do modal, disparamos "change" apenas para sincronizar o niceSelect.
    // Não podemos sobrescrever fields do evento (ex.: patternText) nesse momento.
    if (trainingModalPopulating) return;

    // ao voltar para Metrônomo/Aquecimento, reconstruir o grid do padrão
    if (t === 'timer' || t === 'warmup') {
      trainingModalRebuildPatternFromFields(false);
      trainingModalApplyPatternFromText((el.patternText?.textContent || '').trim());
    }
  });

  
  // Modo de compasso (fixo / variável)
  el.eventMeterMode?.addEventListener('change', () => {
    trainingModalSetMeterMode(el.eventMeterMode.value);
  });

  // + Adicionar compasso (modo variável)
  el.eventCustomMetersAdd?.addEventListener('click', () => {
    trainingModalEnsureCustomMetersFromFixed();
    const last = trainingModalCustomMeters[trainingModalCustomMeters.length - 1] || makeDefaultMeter(4, 4, 2, null);
    const copy = makeDefaultMeter(last.tsNum, last.tsDen, last.resolution, last.patternArr);
    trainingModalCustomMeters.push(copy);
    trainingModalRenderCustomMeters();
  });

// Rebuild pattern do modal quando compasso/resolução mudarem (somente Metrônomo)
  const modalRebuildIfTimer = () => {
    if (!['timer','warmup'].includes(el.eventType?.value)) return;
    trainingModalRebuildPatternFromFields(false);
  };
  el.eventTsNum?.addEventListener('change', modalRebuildIfTimer);
  // Denominador agora é input numérico: "input" atualiza em tempo real; "change" cobre blur.
  el.eventTsDen?.addEventListener('input', modalRebuildIfTimer);
  el.eventTsDen?.addEventListener('change', modalRebuildIfTimer);
  el.eventResolution?.addEventListener('change', modalRebuildIfTimer);
}

function trainingWireEventHistoryModalEvents() {
  if (!el.eventHistoryOverlay) return;

  const close = () => {
    el.eventHistoryOverlay.hidden = true;
  };

  el.eventHistoryClose?.addEventListener('click', close);
  el.eventHistoryOk?.addEventListener('click', close);

  el.eventHistoryOverlay.addEventListener('click', (e) => {
    if (e.target === el.eventHistoryOverlay) close();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !el.eventHistoryOverlay.hidden) close();
  });
}

// ---------- Bloqueio de scroll do app quando qualquer modal estiver aberto ----------
let modalWheelGuardInstalled = false;

function installModalWheelGuard() {
  if (modalWheelGuardInstalled) return;
  modalWheelGuardInstalled = true;

  const isScrollable = (node) => {
    if (!(node instanceof Element)) return false;
    const st = getComputedStyle(node);
    const oy = st.overflowY;
    const ox = st.overflowX;
    const canY = (oy === 'auto' || oy === 'scroll') && node.scrollHeight > node.clientHeight + 1;
    const canX = (ox === 'auto' || ox === 'scroll') && node.scrollWidth > node.clientWidth + 1;
    return canY || canX;
  };

  const handler = (e) => {
    const overlay = document.querySelector('.modalOverlay:not([hidden])');
    if (!overlay) return;
    const card = overlay.querySelector('.modalCard');
    const t = e.target;

    // Se o wheel acontecer dentro de algum container scrollável do modal, deixa.
    if (card && t instanceof Element && card.contains(t)) {
      let cur = t;
      while (cur && cur !== card) {
        if (isScrollable(cur)) return;
        cur = cur.parentElement;
      }
      if (isScrollable(card)) return;
    }

    // Caso contrário, bloqueia para não "vazar" para a janela principal atrás.
    e.preventDefault();
    e.stopPropagation();
  };

  document.addEventListener('wheel', handler, { capture: true, passive: false });
  document.addEventListener('touchmove', handler, { capture: true, passive: false });
}


// ---------- Modal: Histórico geral da rotina (Treino) ----------
let routineHistoryModalOpen = false;
let routineHistoryFilter = null; // routineId | 'all' | null (usa rotina ativa)
let routineHistorySortMode = 'original'; // 'original' | 'alpha'


// mini popup: gráfico de progresso (simplificado, sem datas)
let routineHistMiniOpen = false;
let routineHistMiniTarget = null; // { evId, evName, color, routineName } | null

function trainingExtractBpmValuesFromTable(evId) {
  const t = trainingGetEventTable(evId);
  const out = [];
  for (let c = 0; c < 10; c++) {
    const cell = t?.[0]?.[c] || { v: '' };
    const raw = String(cell.v ?? '').trim().replace(',', '.');
    if (!raw) continue;
    const n = Number(raw);
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

function drawMiniBpmSparkline(canvas, values, color) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Fundo sutil
  ctx.fillStyle = 'rgba(255,255,255,0.015)';
  ctx.fillRect(0, 0, w, h);

  if (!Array.isArray(values) || values.length === 0) return;

  const padL = 18, padR = 14, padT = 14, padB = 18;
  const innerW = Math.max(1, w - padL - padR);
  const innerH = Math.max(1, h - padT - padB);

  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) { min -= 1; max += 1; }

  // Grades horizontais discretas
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 1;
  for (let i = 1; i <= 3; i++) {
    const y = padT + (innerH * i / 4);
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + innerW, y);
    ctx.stroke();
  }

  const lineColor = (String(color || '').trim()) || 'rgba(255,255,255,0.9)';

  const xAt = (i) => padL + (values.length === 1 ? innerW * 0.5 : innerW * (i / (values.length - 1)));
  const yAt = (v) => padT + ((max - v) / (max - min)) * innerH;

  // Linha
  ctx.strokeStyle = lineColor;
  ctx.lineWidth = 2;
  ctx.beginPath();
  values.forEach((v, i) => {
    const x = xAt(i);
    const y = yAt(v);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  // Pontos + rótulos BPM (sem datas)
  ctx.fillStyle = lineColor;
  values.forEach((v, i) => {
    const x = xAt(i);
    const y = yAt(v);

    ctx.beginPath();
    ctx.arc(x, y, 3.2, 0, Math.PI * 2);
    ctx.fill();

    const label = String(Math.round(v));
    ctx.font = '11px system-ui, -apple-system, Segoe UI, Roboto, Arial';
    ctx.textBaseline = 'bottom';
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    // Mantém o label dentro do canvas
    const lx = Math.min(padL + innerW - 18, Math.max(padL + 2, x + 6));
    const ly = Math.max(padT + 12, y - 6);
    ctx.fillText(label, lx, ly);
    ctx.fillStyle = lineColor;
  });
}

function trainingCloseRoutineHistoryMiniChart() {
  routineHistMiniOpen = false;
  routineHistMiniTarget = null;
  if (el.routineHistMini) el.routineHistMini.hidden = true;
}

function trainingRedrawRoutineHistoryMiniChart() {
  if (!routineHistMiniOpen || !routineHistMiniTarget) return;
  const { evId, color } = routineHistMiniTarget;

  const values = trainingExtractBpmValuesFromTable(evId);
  if (el.routineHistMiniEmpty) el.routineHistMiniEmpty.hidden = values.length > 0;

  try {
    const ctx = el.routineHistMiniCanvas?.getContext?.('2d');
    if (ctx && el.routineHistMiniCanvas) ctx.clearRect(0, 0, el.routineHistMiniCanvas.width, el.routineHistMiniCanvas.height);
  } catch (_) {}

  drawMiniBpmSparkline(el.routineHistMiniCanvas, values, color);
}

function trainingPositionRoutineHistoryMiniChart(anchorEl) {
  if (!el.routineHistMini || !el.routineHistoryModal || !anchorEl) return;

  const modalRect = el.routineHistoryModal.getBoundingClientRect();
  const a = anchorEl.getBoundingClientRect();

  // Mostra para medir
  el.routineHistMini.hidden = false;

  const bw = el.routineHistMini.offsetWidth || 360;
  const bh = el.routineHistMini.offsetHeight || 200;

  // Preferência: abrir à direita do botão, alinhando pelo topo
  let left = (a.right - modalRect.left) + 12;
  let top  = (a.top - modalRect.top) - 8;

  // Se passar do limite direito, abre para a esquerda
  if (left + bw > modalRect.width - 12) {
    left = (a.left - modalRect.left) - bw - 12;
  }

  // Clamp geral dentro do modal
  left = Math.max(12, Math.min(left, modalRect.width - bw - 12));
  top  = Math.max(54, Math.min(top, modalRect.height - bh - 12));

  el.routineHistMini.style.left = `${left}px`;
  el.routineHistMini.style.top = `${top}px`;
}

function trainingOpenRoutineHistoryMiniChart(anchorEl, ev, routineName) {
  if (!ev || !el.routineHistMini || !el.routineHistMiniCanvas) return;

  const evId = ev.id;
  const evName = String(ev.name || 'Metrônomo');
  const evColor = String(ev.color || '').trim();
  const rn = String(routineName || '').trim();

  routineHistMiniOpen = true;
  routineHistMiniTarget = { evId, evName, color: evColor, routineName: rn };

  if (el.routineHistMiniTitle) {
    el.routineHistMiniTitle.textContent = rn ? `${evName} · ${rn}` : evName;
    el.routineHistMiniTitle.style.color = evColor || '';
  }

  el.routineHistMini.hidden = false;
  // Posiciona e desenha
  requestAnimationFrame(() => {
    trainingPositionRoutineHistoryMiniChart(anchorEl);
    trainingRedrawRoutineHistoryMiniChart();
  });
}

function trainingToggleRoutineHistoryMiniChart(anchorEl, ev, routineName) {
  const evId = ev?.id;
  if (routineHistMiniOpen && routineHistMiniTarget && routineHistMiniTarget.evId === evId) {
    trainingCloseRoutineHistoryMiniChart();
    return;
  }
  trainingOpenRoutineHistoryMiniChart(anchorEl, ev, routineName);
}


function trainingCloseRoutineHistoryModal() {
  routineHistoryModalOpen = false;
  if (el.routineHistoryOverlay) el.routineHistoryOverlay.hidden = true;
  trainingCloseRoutineHistoryMiniChart();
}

function trainingRenderRoutineHistoryModal() {
  if (!routineHistoryModalOpen) return;
  if (!el.routineHistoryTableWrap || !el.routineHistoryEmpty) return;

  ensureDefaultRoutine();

  const routines = Array.isArray(trainingStore.routines) ? trainingStore.routines : [];
  const ar = activeRoutine();
  const activeId = String(trainingStore.activeRoutineId || ar?.id || '');

  // Defaults
  if (routineHistoryFilter == null || routineHistoryFilter === '') {
    routineHistoryFilter = activeId || null;
  }

  // Popula filtro de rotinas
  if (el.routineHistFilter) {
    const _sortedRoutines = [...routines].sort((a,b)=>String(a?.name||'').localeCompare(String(b?.name||''),'pt-BR',{numeric:true,sensitivity:'base'}) || String(a?.id||'').localeCompare(String(b?.id||'')));
    const desiredValues = ['all', ..._sortedRoutines.map(r => String(r.id || ''))];
    const currentValues = Array.from(el.routineHistFilter.options || []).map(o => String(o.value));

    const mustRebuild = currentValues.join('|') !== desiredValues.join('|');
    if (mustRebuild) {
      el.routineHistFilter.innerHTML = '';
      const optAll = document.createElement('option');
      optAll.value = 'all';
      optAll.textContent = 'Todas';
      el.routineHistFilter.appendChild(optAll);

      _sortedRoutines.forEach(r => {
        const opt = document.createElement('option');
        opt.value = String(r.id || '');
        opt.textContent = String(r.name || 'Playlist');
        el.routineHistFilter.appendChild(opt);
      });
    }

    const target = routineHistoryFilter === 'all'
      ? 'all'
      : (String(routineHistoryFilter || activeId || ''));

    // Se não existir (ex.: rotina deletada), volta para ativa
    const exists = Array.from(el.routineHistFilter.options || []).some(o => String(o.value) === target);
    el.routineHistFilter.value = exists ? target : (activeId || 'all');
    routineHistoryFilter = el.routineHistFilter.value;
  }

  // Popula ordenação
  if (el.routineHistSort) {
    el.routineHistSort.value = (routineHistorySortMode === 'alpha') ? 'alpha' : 'original';
  }

  const isRunning = Boolean(trainingStore.runtime?.running);

  const showAll = (routineHistoryFilter === 'all');
  const selectedId = showAll ? null : String(routineHistoryFilter || activeId || '');

  // Constrói linhas (rotina -> eventos)
  let rows = [];
  for (const r of routines) {
    if (!r) continue;
    if (!showAll && String(r.id || '') !== selectedId) continue;

    const evs = Array.isArray(r.events) ? r.events : [];
    for (const ev of evs) {
      if (!ev || ev.type !== 'timer') continue;
      rows.push({ routine: r, ev });
    }
  }

  // Ordem (original vs A–Z)
  if (routineHistorySortMode === 'alpha') {
    rows.sort((a, b) => {
      const an = String(a?.ev?.name || '').trim();
      const bn = String(b?.ev?.name || '').trim();
      return an.localeCompare(bn, 'pt-BR', { sensitivity: 'base' });
    });
  }

  // Cabeçalho discreto
  let headerName = '—';
  if (showAll) headerName = 'Todas';
  else {
    const rr = routines.find(x => String(x?.id || '') === selectedId) || ar;
    headerName = rr?.name ? String(rr.name) : '—';
  }
  if (el.routineHistRoutineName) el.routineHistRoutineName.textContent = `Playlist: ${headerName}`;

  // Limpa container
  el.routineHistoryTableWrap.innerHTML = '';

  if (!rows.length) {
    el.routineHistoryEmpty.hidden = false;
    return;
  }
  el.routineHistoryEmpty.hidden = true;

  const table = document.createElement('table');
  table.className = 'routineHistTable';

  const thead = document.createElement('thead');
  const trh = document.createElement('tr');

  const th0 = document.createElement('th');
  th0.textContent = 'Evento';
  trh.appendChild(th0);

  for (let c = 0; c < 10; c++) {
    const th = document.createElement('th');
    th.textContent = String(c + 1);
    trh.appendChild(th);
  }

  const thChart = document.createElement('th');
  thChart.textContent = '';
  trh.appendChild(thChart);

  thead.appendChild(trh);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');

  for (const row of rows) {
    const ev = row.ev;
    const r = row.routine;

    const tr = document.createElement('tr');

    // Identificadores para atualização em tempo real
    tr.dataset.evId = String(ev.id || '');
    tr.dataset.routineId = String(r.id || '');

    const tdName = document.createElement('td');
    tdName.className = 'routineHistName';

    const evName = String(ev.name || 'Metrônomo');
    tdName.textContent = evName;

    // 2) cor igual ao evento na lista
    const evColor = String(ev.color || '').trim();
    if (evColor) tdName.style.color = evColor;

    // 4) tooltip com nome da rotina
    const rName = String(r?.name || 'Playlist');
    tdName.title = rName;

    tr.appendChild(tdName);

    const t = trainingGetEventTable(ev.id);

    for (let c = 0; c < 10; c++) {
      const td = document.createElement('td');
      td.className = 'routineHistCellTd';

      const inp = document.createElement('input');
      inp.className = 'trainEventCell routineHistCell';
      inp.type = 'text';
      inp.autocomplete = 'off';
      inp.spellcheck = false;

      // Identificadores para atualização em tempo real
      inp.dataset.evId = String(ev.id || '');
      inp.dataset.col = String(c);
      inp.dataset.routineId = String(r.id || '');

      const cell = t?.[0]?.[c] || { v: '', d: '' };
      inp.value = String(cell.v ?? '');
      inp.title = cell.d ? formatDateBR(cell.d) : '';
      trainingSetHistoryCellVisual(inp);

      inp.disabled = isRunning;

      inp.addEventListener('input', () => {
        trainingSetEventTableCell(ev.id, c, inp.value);

        // Atualiza tooltip/data imediatamente
        const t2 = trainingGetEventTable(ev.id);
        const cell2 = t2?.[0]?.[c] || { v: '', d: '' };
        inp.title = cell2.d ? formatDateBR(cell2.d) : '';
        trainingSetHistoryCellVisual(inp);

        // Reflete no input da tabela do evento (na lista), se existir (rotina ativa)
        const mainInp = document.querySelector(`.trainEventCell[data-event-id="${String(ev.id)}"][data-col="${String(c)}"]`);
        if (mainInp) {
          mainInp.value = inp.value;
          mainInp.title = inp.title || '';
          trainingSetHistoryCellVisual(mainInp);
        }
        // Se o mini gráfico estiver aberto para este evento, redesenha em tempo real
        if (routineHistMiniOpen && routineHistMiniTarget && routineHistMiniTarget.evId === ev.id) {
          trainingRedrawRoutineHistoryMiniChart();
        }
      });

      td.appendChild(inp);
      tr.appendChild(td);
    }

    // 5) botão de gráfico por evento
    const tdChart = document.createElement('td');
    tdChart.className = 'routineHistChartTd';

    const btn = document.createElement('button');
    btn.className = 'trainRowIconBtn trainChartBtn';
    btn.type = 'button';
    btn.title = 'Gráfico de progresso';
    btn.innerHTML = TRAIN_ICON_CHART;
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      // Abre o gráfico dentro do mesmo popup (histórico geral)
      trainingToggleRoutineHistoryMiniChart(btn, ev, rName);
    });

    tdChart.appendChild(btn);
    tr.appendChild(tdChart);

    tbody.appendChild(tr);
  }

  table.appendChild(tbody);

  // Wrap com rolagem (vertical e horizontal)
  const wrap = document.createElement('div');
  wrap.className = 'routineHistTableScroll';
  wrap.appendChild(table);

  el.routineHistoryTableWrap.appendChild(wrap);
}


function trainingOpenRoutineHistoryModal() {
  if (!el.routineHistoryOverlay) return;
  ensureDefaultRoutine();
  routineHistoryModalOpen = true;
  el.routineHistoryOverlay.hidden = false;
  trainingRenderRoutineHistoryModal();
}

function trainingRoutineHistorySyncRunningState() {
  if (!routineHistoryModalOpen) return;
  const isRunning = Boolean(trainingStore.runtime?.running);
  try {
    const inputs = el.routineHistoryTableWrap?.querySelectorAll('input.routineHistCell');
    inputs?.forEach(inp => { inp.disabled = isRunning; });
  } catch {}
}

function trainingWireRoutineHistoryModalEvents() {
  if (!el.routineHistoryOverlay) return;

  el.routineHistoryClose?.addEventListener('click', trainingCloseRoutineHistoryModal);
  el.routineHistoryOk?.addEventListener('click', trainingCloseRoutineHistoryModal);

  el.routineHistFilter?.addEventListener('change', () => {
    const v = String(el.routineHistFilter.value || '').trim();
    routineHistoryFilter = v || null;
    trainingRenderRoutineHistoryModal();
  });

  el.routineHistSort?.addEventListener('change', () => {
    const v = String(el.routineHistSort.value || '').trim();
    routineHistorySortMode = (v === 'alpha') ? 'alpha' : 'original';
    trainingRenderRoutineHistoryModal();
  });
  // Fechar mini gráfico
  el.routineHistMiniClose?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    trainingCloseRoutineHistoryMiniChart();
  });

  el.routineHistoryOverlay.addEventListener('click', (e) => {
    if (e.target === el.routineHistoryOverlay) trainingCloseRoutineHistoryModal();
  });

  // Clicar em qualquer lugar dentro do modal (fora do mini gráfico) fecha o mini gráfico
  el.routineHistoryModal?.addEventListener('mousedown', (e) => {
    if (!routineHistMiniOpen) return;
    const t = e.target;
    if (t instanceof Element) {
      if (el.routineHistMini && el.routineHistMini.contains(t)) return;
      if (t.closest('.trainChartBtn')) return;
    }
    trainingCloseRoutineHistoryMiniChart();
  }, { capture: true });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (el.routineHistoryOverlay.hidden) return;
    // Se o mini gráfico estiver aberto, ESC fecha ele primeiro.
    if (routineHistMiniOpen) {
      trainingCloseRoutineHistoryMiniChart();
      return;
    }
    trainingCloseRoutineHistoryModal();
  });
}


function trainingAddEvent(type) {
  ensureDefaultRoutine();
  const r = activeRoutine();
  if (!r) return;
  const base = {
    id: uid(),
    type,
    name: type === 'interval' ? 'Intervalo' : 'Timer',
    durationMs: type === 'interval' ? breakMsFromUI() : durationMsFromUI(),
    bpmFixed: type === 'timer' ? clamp(Number(el.bpm.value) || 120, 20, 300) : null,
    tsNum: clamp(Number(el.tsNum.value) || 4, 1, 32),
    tsDen: clamp(Number(el.tsDen.value) || 4, TS_DEN_MIN, TS_DEN_MAX),
    resolution: clamp(Number(el.resolution.value) || 2, 1, 16),
    patternText: el.patternText?.textContent || '',
    color: type === 'interval' ? TRAINING_DEFAULT_COLOR_INTERVAL : TRAINING_DEFAULT_COLOR_TIMER
  };
  r.events = Array.isArray(r.events) ? r.events : [];
  r.events.push(base);
  trainingPersistOnly();
  trainingRender();
}

function trainingCreateRoutine() {
  const id = uid();
  trainingStore.routines.push({
    id,
    name: `Playlist ${trainingStore.routines.length + 1}`,
    events: []
  });
  trainingStore.activeRoutineId = id;
  trainingPersistOnly();
  trainingRender();
}

function trainingRenameActiveRoutine() {
  // Em Electron, prompt() não é suportado. Usamos modal custom.
  trainingOpenRenameRoutineModal();
}

function trainingDuplicateActiveRoutine() {
  ensureDefaultRoutine();
  const r = activeRoutine();
  if (!r) return;

  // Nome base
  const base = `${r.name || 'Playlist'} (cópia)`;

  // Gera um nome único (evita duplicatas)
  const exists = (name) => trainingStore.routines.some(rr => String(rr?.name || '').trim().toLowerCase() === String(name || '').trim().toLowerCase());
  let name = base;
  let i = 2;
  while (exists(name)) {
    name = `${base} ${i}`;
    i++;
  }

  // Duplica eventos com novos IDs (para não colidir com histórico/tabelas)
  const oldEvents = Array.isArray(r.events) ? r.events : [];
  const idMap = new Map();
  const newEvents = oldEvents.map(ev => {
    const copy = JSON.parse(JSON.stringify(ev || {}));
    const oldId = copy.id;
    copy.id = uid();
    if (oldId) idMap.set(oldId, copy.id);
    return copy;
  });

  // Copia histórico e tabela por evento (se existirem), remapeando IDs
  const newHistory = (trainingStore.history && typeof trainingStore.history === 'object') ? trainingStore.history : (trainingStore.history = {});
  const newTables = (trainingStore.eventTables && typeof trainingStore.eventTables === 'object') ? trainingStore.eventTables : (trainingStore.eventTables = {});

  // Estado de UI (não persistido): abre/fecha tabela por evento
  const ui = (trainingStore.ui && typeof trainingStore.ui === 'object') ? trainingStore.ui : (trainingStore.ui = { tableOpen: {} });
  const tableOpen = (ui.tableOpen && typeof ui.tableOpen === 'object') ? ui.tableOpen : (ui.tableOpen = {});

  for (const [oldId, newId] of idMap.entries()) {
    try {
      if (trainingStore.history?.[oldId]) newHistory[newId] = JSON.parse(JSON.stringify(trainingStore.history[oldId]));
    } catch {}
    try {
      if (trainingStore.eventTables?.[oldId]) newTables[newId] = JSON.parse(JSON.stringify(trainingStore.eventTables[oldId]));
    } catch {}
    try {
      if (tableOpen?.[oldId] != null) tableOpen[newId] = Boolean(tableOpen[oldId]);
    } catch {}
  }

  const id = uid();
  const newRoutine = {
    id,
    name,
    events: newEvents
  };

  // Insere logo após a rotina atual (se possível)
  const curIdx = trainingStore.routines.findIndex(rr => rr.id === r.id);
  if (curIdx >= 0) trainingStore.routines.splice(curIdx + 1, 0, newRoutine);
  else trainingStore.routines.push(newRoutine);

  trainingStore.activeRoutineId = id;
  trainingPersistOnly();
  trainingRender();
}

function trainingDeleteActiveRoutineNow() {
  if (!trainingStore.routines.length) return;
  const idx = trainingStore.routines.findIndex(r => r.id === trainingStore.activeRoutineId);
  if (idx >= 0) trainingStore.routines.splice(idx, 1);
  if (!trainingStore.routines.length) {
    trainingStore.activeRoutineId = null;
    ensureDefaultRoutine();
  } else {
    trainingStore.activeRoutineId = trainingStore.routines[Math.max(0, idx - 1)]?.id || trainingStore.routines[0].id;
  }
  trainingPersistOnly();
  trainingRender();
}

function trainingOpenDeleteRoutineModal() {
  ensureDefaultRoutine();
  const isRunning = Boolean(trainingStore.runtime?.running);
  if (isRunning) return;

  const r = activeRoutine();
  if (!r || !el.routineDeleteOverlay) return;

  routineDeleteModalOpen = true;
  el.routineDeleteOverlay.hidden = false;

  const name = String(r.name || '').trim() || 'Playlist';
  if (el.routineDeleteText) {
    el.routineDeleteText.textContent = `Tem certeza que deseja excluir a playlist “${name}”? Esta ação não pode ser desfeita.`;
  }

  setTimeout(() => {
    try { el.routineDeleteCancel?.focus(); } catch {}
  }, 0);
}

function trainingCloseDeleteRoutineModal() {
  routineDeleteModalOpen = false;
  if (el.routineDeleteOverlay) el.routineDeleteOverlay.hidden = true;
}

function trainingConfirmDeleteRoutineModal() {
  const isRunning = Boolean(trainingStore.runtime?.running);
  if (isRunning) return;
  trainingCloseDeleteRoutineModal();
  trainingDeleteActiveRoutineNow();
}

function trainingDeleteActiveRoutine() {
  // Agora exige confirmação
  trainingOpenDeleteRoutineModal();
}

function trainingExportJson() {
  const payload = {
    version: 3,
    exportedAt: nowIso(),
    app: 'Metrônomo Timer',
    routines: trainingStore.routines,
    // histórico por evento (legado: lista de entradas)
    history: trainingStore.history,
    // histórico (tabela 1x10 por evento, com data por célula)
    eventTables: trainingStore.eventTables,
    midi: getMidiPersistBlob(),
    activeRoutineId: trainingStore.activeRoutineId
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `treino_metronomo_${new Date().toISOString().slice(0,10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

function trainingImportJsonFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const raw = String(reader.result || '');
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') throw new Error('JSON inválido');
      if (!Array.isArray(parsed.routines)) throw new Error('Arquivo não contém playlists.');
      trainingStore.routines = parsed.routines;
      trainingStore.history = parsed.history && typeof parsed.history === 'object' ? parsed.history : {};
      trainingStore.eventTables = parsed.eventTables && typeof parsed.eventTables === 'object' ? parsed.eventTables : (trainingStore.eventTables || {});
      trainingStore.activeRoutineId = typeof parsed.activeRoutineId === 'string' ? parsed.activeRoutineId : (parsed.routines[0]?.id || null);

      // MIDI (opção B): se o arquivo tiver mapeamentos/config MIDI, aplica aqui também
      if (parsed.midi && typeof parsed.midi === 'object') {
        try {
          loadMidiPersistBlob(parsed.midi);
          midiApplyConfigToUI();
          midiConnectSelectedInput();
        } catch (_) {
          // ignore
        }
      }

      trainingPersistOnly();
      trainingRender();
      setTrainingStatus('Importado', 'Playlists e histórico carregados com sucesso.');
    } catch (e) {
      setTrainingStatus('Falha ao importar', e?.message || 'Não foi possível ler o arquivo.');
    }
  };
  reader.readAsText(file);
}

// ---------- Runner ----------
function trainingStopAllTimers() {
  const rt = trainingStore.runtime;
  if (rt.breakTimerId) clearInterval(rt.breakTimerId);
  rt.breakTimerId = null;
  rt.breakEndEpoch = 0;
}

function trainingStopRoutine(reason = 'manual') {
  const rt = trainingStore.runtime;
  trainingStopAllTimers();
  rt.running = false;
  rt.routineId = null;
  rt.eventIndex = -1;
  rt.eventStartBpm = null;
  rt.paused = false;
  rt.pauseRemainingMs = 0;
  rt.pauseWasMetronomeRunning = false;
  rt.pauseBpmValue = null;
  rt.pauseBpmValue = null;

  // garante parada do metrônomo caso esteja tocando
  if (isRunning) stopMetronome(false, reason);

  // garante UI do transporte de volta ao estado idle
  transportState = 'idle';
  mainPausedRemainingMs = 0;
  setTransportUI();

  trainingRender();
  setTrainingStatus('Parado', 'Playlist interrompida.');
  try { refreshHeaderNote(); } catch (_) {}
}

function trainingStartRoutine(startIndex = 0) {
  const r = activeRoutine();
  if (!r) return;
  const events = Array.isArray(r.events) ? r.events : [];

  // Rodapé (resumo): quantidade e duração total
  if (el.trainEventsSummary) {
    const count = events.length;
    const totalMs = events.reduce((acc, ev) => acc + (Number(ev?.durationMs) || 0), 0);
    el.trainEventsSummary.textContent = `Eventos: ${count} • Duração total: ${formatMMSS(totalMs)}`;
  }
  if (!events.length) {
    setTrainingStatus('Sem eventos', 'Clique em “Adicionar evento” para montar sua playlist.');
    return;
  }

  const startAt = clamp(Number(startIndex) || 0, 0, events.length - 1);
  const rt = trainingStore.runtime;
  trainingStopAllTimers();
  // garante que não há timer/metrônomo pendente antes de iniciar a rotina
  try { stopTimerDisplay(); } catch (_) {}
  try { stopMetronome(false, 'manual'); } catch (_) {}
  rt.running = true;
  rt.routineId = r.id;
  rt.eventIndex = startAt;
  rt.paused = false;
  rt.pauseRemainingMs = 0;
  rt.pauseWasMetronomeRunning = false;
  rt.eventStartBpm = null;
  rt.pauseBpmValue = null;
  rt.pauseBpmValue = null;

  // Ao iniciar uma rotina, o transporte fica "ativo" mesmo que o primeiro evento seja um intervalo
  transportState = 'active';
  mainPausedRemainingMs = 0;
  setTransportUI();

  trainingRender();
  trainingRunCurrentEvent();
}


function trainingPauseRoutine() {
  const rt = trainingStore.runtime;
  const r = activeRoutine();
  if (!rt.running || rt.paused || !r) return;

  const ev = r.events?.[rt.eventIndex];
  if (!ev) return;

  rt.paused = true;
  rt.pauseWasMetronomeRunning = Boolean(isRunning);
  // Mantém o BPM efetivo (incluindo incrementos) ao pausar/retomar.
  rt.pauseBpmValue = clamp(Number(el.bpm?.value) || 120, 20, 300);

  // Aquecimento: guarda progresso da rampa
  if (warmupRuntime?.active) {
    try {
      warmupRuntime.elapsedAtPauseMs = Math.max(0, Date.now() - (Number(warmupRuntime.startEpoch) || Date.now()));
    } catch (_) {}
  }

  // captura o restante do tempo
  if (ev.type === 'interval') {
    const left = Math.max(0, (rt.breakEndEpoch || 0) - Date.now());
    rt.pauseRemainingMs = left;
    if (rt.breakTimerId) clearInterval(rt.breakTimerId);
    rt.breakTimerId = null;
  } else {
    // Timer simples (intervalo desabilitado durante rotinas)
    const left = Math.max(0, (timerEndEpochMs || 0) - Date.now());
    rt.pauseRemainingMs = left;
    if (timerDisplayId) clearInterval(timerDisplayId);
    timerDisplayId = null;
    timerEndEpochMs = 0;
  }

  // pausa o som (não dispara fim de timer)
  if (isRunning) {
    // pausa apenas o metrônomo, sem resetar o display (o usuário quer ver o tempo congelado)
    isRunning = false;
    stopScheduler();
    // Em modo "por tempo", evita salto de dt ao retomar (audioCtx continua rodando na pausa).
    bpmIncRuntime.lastAudioT = null;
    visualNonce++;
    clearPatternPlayhead();
  }

  // congela o display exatamente no valor pausado
  el.timerInput.readOnly = true;
  el.timerInput.value = formatMMSS(rt.pauseRemainingMs);
  el.timerNote.textContent = `${ev.name || (ev.type === 'interval' ? 'Intervalo' : 'Timer')} (pausado)`;

  setTrainingStatus('Pausado', `${rt.eventIndex + 1}/${r.events.length} • ${ev.name || (ev.type === 'interval' ? 'Intervalo' : 'Timer')} • ${formatMMSS(rt.pauseRemainingMs)}`);
  trainingRender();
}

function trainingResumeRoutine() {
  const rt = trainingStore.runtime;
  const r = activeRoutine();
  if (!rt.running || !rt.paused || !r) return;

  const ev = r.events?.[rt.eventIndex];
  if (!ev) return;

  rt.paused = false;

  // UI volta para "ativo" ao retomar
  transportState = 'active';
  setTransportUI();

  // retoma o estado visual
  trainingRender();

  if (ev.type === 'interval') {
    const ms = clamp(Number(rt.pauseRemainingMs) || 0, 0, 60 * 60 * 1000);
    trainingStopAllTimers();
    rt.breakEndEpoch = Date.now() + ms;

    el.timerInput.readOnly = true;
    el.timerInput.value = formatMMSS(ms);
    el.timerNote.textContent = ev.name ? `Intervalo: ${ev.name}` : 'Intervalo';

    rt.breakTimerId = setInterval(() => {
      const left = rt.breakEndEpoch - Date.now();
      if (left <= 0) {
        clearInterval(rt.breakTimerId);
        rt.breakTimerId = null;
        el.timerInput.readOnly = false;
        el.timerInput.value = '00:00';
        playTimerDoneSound();
        triggerFlash('done');
        trainingNextEvent();
      } else {
        el.timerInput.value = formatMMSS(left);
      }
    }, 150);

    setTrainingStatus('Executando (Intervalo)', `${rt.eventIndex + 1}/${r.events.length} • ${ev.name || 'Intervalo'} • ${formatMMSS(ms)}`);
  } else {
    // Retoma timer simples (sem intervalo)
    const ms = clamp(Number(rt.pauseRemainingMs) || 0, 0, 60 * 60 * 1000);
    if (ms <= 0) {
      // se acabou durante pausa, avança
      trainingHandleTimerFinished();
      return;
    }

    // volta o BPM/TS do evento no UI antes de retomar o metrônomo
    if (ev.type === 'warmup') {
      const a = clamp(Number(ev.warmupStartBpm) || 120, 20, 300);
      const b = clamp(Number(ev.warmupEndBpm) || a, 20, 300);
      const curve = (String(ev.warmupCurve || 'linear') === 'exp') ? 'exp' : 'linear';
      // A rampa é definida para o TEMPO TOTAL do evento (ev.durationMs), não apenas o restante.
      const totalMs = clamp(Number(ev.durationMs) || ms, 0, 60 * 60 * 1000);
      const elapsed = clamp(Number(warmupRuntime?.elapsedAtPauseMs) || (totalMs - ms), 0, totalMs);
      try {
        warmupRuntime.active = true;
        warmupRuntime.startBpm = a;
        warmupRuntime.endBpm = b;
        warmupRuntime.curve = curve;
        warmupRuntime.startEpoch = Date.now() - elapsed;
        warmupRuntime.durationMs = totalMs;
      } catch (_) {}
      // Ajusta o BPM imediatamente para o ponto atual da rampa
      try {
        const u = warmupEase(elapsed / Math.max(1, totalMs), curve);
        setBpmValueRuntime(a + (b - a) * u);
      } catch (_) {
        setBpmValueRuntime(a);
      }
    } else if (rt.pauseBpmValue != null) {
      // Ao retomar, preserva o BPM efetivo (incluindo incrementos aplicados durante o evento).
      setBpmValueRuntime(rt.pauseBpmValue);
    } else if (Number(ev.bpmFixed)) {
      el.bpm.value = String(clamp(Number(ev.bpmFixed) || 120, 20, 300));
      if (el.bpmRange) el.bpmRange.value = String(clamp(Number(ev.bpmFixed) || 120, 20, 300));
    }
    if (Number(ev.tsNum) && Number(ev.tsDen)) {
      el.tsNum.value = String(clamp(Number(ev.tsNum) || 4, 1, 32));
      el.tsDen.value = String(clamp(Number(ev.tsDen) || 4, TS_DEN_MIN, TS_DEN_MAX));
      rebuildPatternFromSettings(true);
    }

    setTrainingStatus(ev.type === 'warmup' ? 'Executando (Aquecimento)' : 'Executando (Timer)', `${rt.eventIndex + 1}/${r.events.length} • ${ev.name || (ev.type === 'warmup' ? 'Aquecimento' : 'Timer')} • ${formatMMSS(ms)}`);

    // retoma metrônomo e countdown
    stopMetronome(false, 'manual');
    startMetronome();
    // Evita salto no modo "por tempo" ao retomar (audioCtx continua avançando durante a pausa)
    // e garante que a próxima medição de dt comece do zero.
    bpmIncRuntime.lastAudioT = null;

    timerEndEpochMs = Date.now() + ms;
    el.timerInput.readOnly = true;
    // Exibe o nome do evento em execução no canto superior direito
    el.timerNote.textContent = ev.name || 'Treino';
    el.timerInput.value = msToClock(ms);

    if (timerDisplayId) clearInterval(timerDisplayId);
    timerDisplayId = setInterval(() => {
      const remaining = Math.max(0, timerEndEpochMs - Date.now());
      el.timerInput.value = msToClock(remaining);
      try { tickWarmupRamp(); } catch (_) {}
      if (remaining <= 0) {
        stopMetronome(true, 'timer');
        // stopMetronome chamará trainingHandleTimerFinished()
      }
    }, 150);
  }

  trainingPersistOnly();
}


function trainingRunCurrentEvent() {
  const r = activeRoutine();
  const rt = trainingStore.runtime;
  if (!rt.running || !r) return;

  const ev = r.events?.[rt.eventIndex];
  // Por segurança, desativa rampa ao trocar de evento; eventos warmup reativam abaixo
  try { warmupRuntime.active = false; } catch (_) {}
  if (!ev) {
    rt.running = false;
    trainingRender();
    setTrainingStatus('Concluído', 'Playlist finalizada.');
    return;
  }

  // visual: destaca evento ativo
  trainingRender();

  // IMPORTANTE: durante rotinas, o transporte precisa permanecer "ativo"
  // mesmo em eventos de intervalo (que não usam o metrônomo).
  // Sem isso, ao finalizar um evento de metrônomo e avançar para um intervalo,
  // o botão INICIAR volta a aparecer (porque stopMetronome() seta o transporte para idle).
  transportState = 'active';
  mainPausedRemainingMs = 0;
  setTransportUI();

  // aplica campos base (sem quebrar modo manual)
  if (ev.type === 'timer' || ev.type === 'warmup') {
    // Timer + metrônomo
    setTimerEnabled(true);
    if (el.intervalEnabled) el.intervalEnabled.checked = false;
    updateIntervalControlsAvailability();
    updateTimerHint();
  try { refreshHeaderNote(); } catch (_) {}

    const ms = clamp(Number(ev.durationMs) || 0, 0, 60 * 60 * 1000);
    const totalSec = Math.floor(ms / 1000);
    const min = clamp(Math.floor(totalSec / 60), 0, 60);
    const sec = clamp(totalSec % 60, 0, 59);
    el.durationMin.value = String(min);
    el.durationSec.value = String(sec);

    if (ev.type === 'warmup') {
      const a = clamp(Number(ev.warmupStartBpm) || 120, 20, 300);
      const b = clamp(Number(ev.warmupEndBpm) || a, 20, 300);
      const curve = (String(ev.warmupCurve || 'linear') === 'exp') ? 'exp' : 'linear';
      try { warmupRuntime.active = true; warmupRuntime.startBpm = a; warmupRuntime.endBpm = b; warmupRuntime.curve = curve; warmupRuntime.startEpoch = Date.now(); warmupRuntime.durationMs = ms; warmupRuntime.elapsedAtPauseMs = 0; } catch (_) {}
      setBpmValueRuntime(a);
    } else if (Number.isFinite(Number(ev.bpmFixed)) && Number(ev.bpmFixed) > 0) {
      const v = String(clamp(Number(ev.bpmFixed), 20, 300));
      el.bpm.value = v;
      if (el.bpmRange) el.bpmRange.value = v;
    }

    // compasso: fixo ou variável (sequência)
    clearRuntimeVarMeter();

    const useVariableMeter = (String(ev?.meterMode || '') === 'variable') && Array.isArray(ev?.meters) && ev.meters.length;
    if (useVariableMeter) {
      runtimeVarMeter.enabled = true;
      runtimeVarMeter.bpm = clamp(Number(el.bpm.value) || 120, 20, 300);
      runtimeVarMeter.seqPos = 0;
      runtimeVarMeter.step = 0;
      runtimeVarMeter.visualSeqPos = 0;

      runtimeVarMeter.seq = ev.meters.map(mm => {
        const beats = clamp(Number(mm?.tsNum) || 4, 1, 32);
        const den = clamp(Number(mm?.tsDen) || 4, TS_DEN_MIN, TS_DEN_MAX);
        const steps = clamp(Number(mm?.resolution) || 2, 1, 16);
        const total = beats * steps;
        const patArr = meterPatternFromText(String(mm?.patternText || ''), total);
        return { tsNum: beats, tsDen: den, resolution: steps, patternArr: patArr, patternText: String(mm?.patternText || '') };
      });

      // aplica o primeiro compasso na UI imediatamente (grid/visualização correta)
      runtimeApplyMeterToUI(runtimeVarMeter.seq[0]);
    } else {
      if (Number.isFinite(Number(ev.tsNum))) el.tsNum.value = String(clamp(Number(ev.tsNum), 1, 32));
      if (Number.isFinite(Number(ev.tsDen))) el.tsDen.value = String(clamp(Number(ev.tsDen), TS_DEN_MIN, TS_DEN_MAX));
      if (Number.isFinite(Number(ev.resolution))) el.resolution.value = String(clamp(Number(ev.resolution), 1, 16));
      rebuildPatternFromSettings(false);
      if (ev.patternText) applyPatternFromText(ev.patternText);
    }

    rt.eventStartBpm = clamp(Number(el.bpm.value) || 120, 20, 300);

    setTrainingStatus(ev.type === 'warmup' ? 'Executando (Aquecimento)' : 'Executando (Timer)', `${rt.eventIndex + 1}/${r.events.length} • ${ev.name || (ev.type === 'warmup' ? 'Aquecimento' : 'Timer')} • ${formatMMSS(ms)}`);

    // garante que o input do timer reflita a duração
    el.timerInput.value = formatMMSS(ms);

    if (!isRunning) startMetronome();
    else {
      // se estiver rodando manualmente, garante coerência
      // (evita iniciar um timer de rotina com o metrônomo já rodando em outra sessão)
      stopMetronome(false, 'manual');
      startMetronome();
    }

    // Exibe o nome do evento em execução no canto superior direito (na cor do evento)
    try { setHeaderNote(ev.name || 'Treino', ev.color || ''); } catch (_) {}
  } else {
    // Intervalo (sem metrônomo)
    clearRuntimeVarMeter();
    if (isRunning) stopMetronome(false, 'manual');
    setTimerEnabled(true);
    if (el.intervalEnabled) el.intervalEnabled.checked = false;
    updateIntervalControlsAvailability();
    updateTimerHint();
  try { refreshHeaderNote(); } catch (_) {}

    const ms = clamp(Number(ev.durationMs) || 0, 0, 60 * 60 * 1000);
    setTrainingStatus('Executando (Intervalo)', `${rt.eventIndex + 1}/${r.events.length} • ${ev.name || 'Intervalo'} • ${formatMMSS(ms)}`);

    // countdown local (sem scheduler)
    trainingStopAllTimers();
    rt.breakEndEpoch = Date.now() + ms;

    el.timerInput.readOnly = true;
    el.timerInput.value = formatMMSS(ms);
    try { setHeaderNote(ev.name || 'Intervalo', ev.color || ''); } catch (_) {}

    rt.breakTimerId = setInterval(() => {
      const left = rt.breakEndEpoch - Date.now();
      if (left <= 0) {
        clearInterval(rt.breakTimerId);
        rt.breakTimerId = null;
        el.timerInput.value = '00:00';

    // Treino: se estiver executando uma rotina, avança automaticamente
    try { trainingHandleTimerFinished(); } catch (_) {}
        el.timerInput.readOnly = false;
        playTimerDoneSound();
        triggerFlash('done');
        trainingNextEvent();
      } else {
        el.timerInput.value = formatMMSS(left);
      }
    }, 150);
  }

  trainingPersistOnly();
}

function trainingNextEvent() {
  const r = activeRoutine();
  const rt = trainingStore.runtime;
  if (!rt.running || !r) return;

  rt.eventIndex += 1;
  rt.eventStartBpm = null;

  if (rt.eventIndex >= (r.events?.length || 0)) {
    rt.running = false;
    trainingRender();
    setTrainingStatus('Concluído', 'Rotina finalizada.');

    // finalizou: volta para estado idle e botão INICIAR
    transportState = 'idle';
    mainPausedRemainingMs = 0;
    setTransportUI();
    try { refreshHeaderNote(); } catch (_) {}
    return;
  }
  trainingRunCurrentEvent();
}

// Navegação manual (botões no header)
// Regras:
// - Só atua quando a rotina está em execução.
// - Garante limpeza de timers/metrônomo antes de pular.
// - Não ultrapassa limites (botões ficam desabilitados no início/fim).
function trainingGotoEvent(targetIndex) {
  const r = activeRoutine();
  const rt = trainingStore.runtime;
  if (!rt.running || !r) return;

  const events = Array.isArray(r.events) ? r.events : [];

  // Rodapé (resumo): quantidade e duração total
  if (el.trainEventsSummary) {
    const count = events.length;
    const totalMs = events.reduce((acc, ev) => acc + (Number(ev?.durationMs) || 0), 0);
    el.trainEventsSummary.textContent = `Eventos: ${count} • Duração total: ${formatMMSS(totalMs)}`;
  }
  if (!events.length) return;

  const idx = clamp(Number(targetIndex) || 0, 0, events.length - 1);

  // interrompe qualquer contagem/intervalo em andamento
  trainingStopAllTimers();
  try { stopTimerDisplay(); } catch (_) {}
  try { stopMetronome(false, 'manual'); } catch (_) {}

  // limpa estado de pausa (pulo sempre executa o novo evento)
  rt.paused = false;
  rt.pauseRemainingMs = 0;
  rt.pauseWasMetronomeRunning = false;
  rt.pauseBpmValue = null;

  rt.eventIndex = idx;
  rt.eventStartBpm = null;

  // mantém transporte como ativo
  transportState = 'active';
  mainPausedRemainingMs = 0;
  setTransportUI();

  trainingRender();
  trainingRunCurrentEvent();
}

function trainingNextEventManual() {
  const r = activeRoutine();
  const rt = trainingStore.runtime;
  if (!rt.running || !r) return;
  const len = Number(r.events?.length || 0);
  if (!len) return;
  const next = Number(rt.eventIndex || 0) + 1;
  if (next >= len) return;
  trainingGotoEvent(next);
}

function trainingPrevEvent() {
  const r = activeRoutine();
  const rt = trainingStore.runtime;
  if (!rt.running || !r) return;
  const len = Number(r.events?.length || 0);
  if (!len) return;
  const prev = Number(rt.eventIndex || 0) - 1;
  if (prev < 0) return;
  trainingGotoEvent(prev);
}

function trainingHandleTimerFinished() {
  // Chamado automaticamente quando um evento de Timer termina (fromTimer=true)
  const r = activeRoutine();
  const rt = trainingStore.runtime;
  if (!rt.running || !r) return;

  const ev = r.events?.[rt.eventIndex];
  if (!ev || (ev.type !== 'timer' && ev.type !== 'warmup')) return;

  const finalBpm = clamp(Number(el.bpm.value) || 120, 20, 300);

  // Aquecimento: não registra histórico e não altera BPM fixo do evento
  if (ev.type === 'warmup') {
    try { warmupRuntime.active = false; } catch (_) {}
    trainingPersistOnly();
    trainingRender();
    setTimeout(() => trainingNextEvent(), 300);
    return;
  }


  // regra solicitada: ao terminar um evento de timer, o BPM do evento vira o BPM atual
  ev.bpmFixed = finalBpm;

  // Auto-preenchimento do histórico (tabela 1x10): próximo slot vazio, com data por célula
  try { trainingAutofillHistorySlot(ev.id, finalBpm); } catch (_) {}

  // histórico (legado: mantém compatibilidade e export)
  if (!trainingStore.history) trainingStore.history = {};
  if (!Array.isArray(trainingStore.history[ev.id])) trainingStore.history[ev.id] = [];
  trainingStore.history[ev.id].push({
    at: Date.now(),
    startBpm: Number(rt.eventStartBpm) || finalBpm,
    endBpm: finalBpm
  });

  trainingPersistOnly();
  trainingRender();

  // avança automaticamente
  setTimeout(() => trainingNextEvent(), 300);
}


// ---------- Drag & drop (Treino): reordenar eventos ----------
let trainingDrag = null;

function trainingWireDragReorder() {
  if (!el.trainEventsTable) return;
  // evita duplicar listeners em re-render
  if (el.trainEventsTable.dataset.dragWire === 'true') return;
  el.trainEventsTable.dataset.dragWire = 'true';

  const container = el.trainEventsTable;
  const disallowSelector = 'input, textarea, select, button, a, label';

  const cleanup = (cancelled = false) => {
    if (!trainingDrag) return;
    const { row, placeholder, pointerId, prevUserSelect, fromIndex, moved } = trainingDrag;

    try { row.releasePointerCapture(pointerId); } catch {}

    row.classList.remove('dragging');
    row.style.position = '';
    row.style.left = '';
    row.style.top = '';
    row.style.width = '';
    row.style.zIndex = '';
    row.style.pointerEvents = '';

    container.style.userSelect = prevUserSelect || '';

    if (placeholder && placeholder.isConnected) {
      placeholder.replaceWith(row);
    }

    // calcula destino após soltar (DOM já está na ordem final)
    const toIndex = Array.from(container.querySelectorAll('.trainEventRow')).indexOf(row);

    trainingDrag = null;

    // Se não moveu de fato, não reordena nada
    if (cancelled || !moved || toIndex < 0 || fromIndex < 0 || toIndex === fromIndex) return;

    const r = activeRoutine();
    if (!r || !Array.isArray(r.events)) return;

    const arr = r.events;
    if (fromIndex >= arr.length) return;

    const [item] = arr.splice(fromIndex, 1);
    arr.splice(toIndex, 0, item);

    trainingPersistOnly();
    trainingRender();
  };

  container.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return; // só botão esquerdo
    if (trainingStore.runtime?.running) return;

    const target = e.target;
    if (target?.closest?.(disallowSelector)) return;

    const row = target?.closest?.('.trainEventRow');
    if (!row || !container.contains(row)) return;

    const fromIndex = Number(row.dataset.index);
    if (!Number.isFinite(fromIndex)) return;

    e.preventDefault();

    const rowRect = row.getBoundingClientRect();
    const contRect = container.getBoundingClientRect();

    const placeholder = document.createElement('div');
    placeholder.className = 'trainDragPlaceholder';
    placeholder.style.height = `${rowRect.height}px`;

    row.after(placeholder);

    // garante container como contexto do absolute
    if (getComputedStyle(container).position === 'static') {
      container.style.position = 'relative';
    }

    row.classList.add('dragging');
    row.style.position = 'absolute';
    row.style.width = `${rowRect.width}px`;
    row.style.left = `${rowRect.left - contRect.left}px`;
    row.style.top = `${rowRect.top - contRect.top}px`;
    row.style.zIndex = '1000';
    row.style.pointerEvents = 'none';

    const prevUserSelect = container.style.userSelect;
    container.style.userSelect = 'none';

    trainingDrag = {
      row,
      placeholder,
      fromIndex,
      pointerId: e.pointerId,
      offsetY: e.clientY - rowRect.top,
      startTop: rowRect.top - contRect.top,
      moved: false,
      prevUserSelect,
    };

    row.setPointerCapture(e.pointerId);
  });

  container.addEventListener('pointermove', (e) => {
    if (!trainingDrag) return;
    if (e.pointerId !== trainingDrag.pointerId) return;

    e.preventDefault();

    const { row, placeholder, offsetY, startTop } = trainingDrag;
    const contRect = container.getBoundingClientRect();

    const y = e.clientY - contRect.top - offsetY;

    // threshold pequeno para considerar "drag"
    if (!trainingDrag.moved && Math.abs(y - startTop) > 4) trainingDrag.moved = true;

    row.style.top = `${y}px`;

    // define posição do placeholder na lista
    const otherRows = Array.from(container.querySelectorAll('.trainEventRow')).filter(n => n !== row);

    let inserted = false;
    for (const rEl of otherRows) {
      const rRect = rEl.getBoundingClientRect();
      const mid = rRect.top + (rRect.height / 2);
      if (e.clientY < mid) {
        container.insertBefore(placeholder, rEl);
        inserted = true;
        break;
      }
    }
    if (!inserted) container.appendChild(placeholder);
  });

  container.addEventListener('pointerup', (e) => {
    if (!trainingDrag) return;
    if (e.pointerId !== trainingDrag.pointerId) return;
    cleanup(false);
  });

  container.addEventListener('pointercancel', (e) => {
    if (!trainingDrag) return;
    if (e.pointerId !== trainingDrag.pointerId) return;
    cleanup(true);
  });

  window.addEventListener('blur', () => cleanup(true));
}


function trainingWireUp() {
  if (!el.trainingPanel) return;

  ensureDefaultRoutine();
  if (!trainingStore.activeRoutineId && trainingStore.routines[0]) trainingStore.activeRoutineId = trainingStore.routines[0].id;

  // estado inicial do painel
  setPanelOpen(Boolean(trainingStore.panelOpen));

  // Drag & drop para reordenar eventos
  trainingWireDragReorder();

  el.trainToggle?.addEventListener('click', () => setPanelOpen(!trainingStore.panelOpen));
  el.trainClose?.addEventListener('click', () => setPanelOpen(false));

  // Se o usuário abrir/fechar manualmente o <details>, sincroniza o estado persistido
  el.trainingDetails?.addEventListener('toggle', () => {
    trainingStore.panelOpen = Boolean(el.trainingDetails.open);
    if (el.trainingPanel) el.trainingPanel.classList.toggle('open', trainingStore.panelOpen);
    persist();
  });

  el.trainRoutineSelect?.addEventListener('change', () => {
    trainingStore.activeRoutineId = el.trainRoutineSelect.value;
    trainingPersistOnly();
    trainingRender();
    trainingRenderRoutineHistoryModal();
  });

  el.trainNewRoutine?.addEventListener('click', trainingCreateRoutine);
  el.trainRenameRoutine?.addEventListener('click', trainingRenameActiveRoutine);
  el.trainDuplicateRoutine?.addEventListener('click', trainingDuplicateActiveRoutine);
  el.trainDeleteRoutine?.addEventListener('click', trainingDeleteActiveRoutine);
  el.trainRoutineHistory?.addEventListener('click', trainingOpenRoutineHistoryModal);
  // Botão único: Adicionar evento (abre modal)
  el.trainAddEvent?.addEventListener('click', () => trainingOpenAddEventModal('timer'));

  // Compatibilidade (caso existam botões antigos em algum HTML legado)
  el.trainAddTimer?.addEventListener('click', () => trainingOpenAddEventModal('timer'));
  el.trainAddInterval?.addEventListener('click', () => trainingOpenAddEventModal('interval'));

  el.trainStart?.addEventListener('click', trainingStartRoutine);
  el.trainStop?.addEventListener('click', () => trainingStopRoutine('manual'));

  el.trainPause?.addEventListener('click', () => {
    const rt = trainingStore.runtime;
    if (!rt.running) return;
    if (rt.paused) trainingResumeRoutine();
    else trainingPauseRoutine();
  });

  el.trainExport?.addEventListener('click', trainingExportJson);
  el.trainImport?.addEventListener('click', () => el.trainImportFile?.click());
  el.trainImportFile?.addEventListener('change', (e) => {
    const f = e?.target?.files?.[0];
    trainingImportJsonFile(f);
    if (el.trainImportFile) el.trainImportFile.value = '';
  });
  // Atalho: ESC fecha modal (se aberto) ou painel
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (routineRenameModalOpen) {
      trainingCloseRenameRoutineModal();
      return;
    }
    if (trainingModalOpen) {
      trainingCloseAddEventModal();
      return;
    }
    if (trainingStore.panelOpen) setPanelOpen(false);
  });

  trainingRender();
}


function persist() {
  saveState(currentUIState());
}

// ---------- Wire up ----------

/* ---------- Modern selects (custom dropdown) ---------- */
function installNiceSelects() {
  const ENH_ATTR = 'data-nice-select';
  const OPEN_CLASS = 'ns-open';

  function build(select) {
    if (!select || select.nodeType !== 1) return;
    if (select.hasAttribute(ENH_ATTR)) return;
    if (select.closest('.niceSelectWrap')) return;

    select.setAttribute(ENH_ATTR, '1');

    const wrap = document.createElement('div');
    wrap.className = 'niceSelectWrap';

    // allow per-select sizing/styling via id/class hooks
    if (select.id) wrap.classList.add('nsid-' + select.id);
    select.classList.forEach(c => wrap.classList.add('nscls-' + c));


    const cs = window.getComputedStyle(select);
    const h = select.getBoundingClientRect().height || parseFloat(cs.height) || 44;
    const r = parseFloat(cs.borderRadius) || 14;
    wrap.style.setProperty('--ns-h', `${h}px`);
    wrap.style.setProperty('--ns-r', `${r}px`);

    select.parentNode.insertBefore(wrap, select);
    wrap.appendChild(select);

    select.classList.add('niceSelectNative');

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'niceSelectBtn';
    btn.setAttribute('aria-haspopup', 'listbox');
    btn.setAttribute('aria-expanded', 'false');

    const label = document.createElement('span');
    label.className = 'niceSelectLabel';
    btn.appendChild(label);

    const caret = document.createElement('span');
    caret.className = 'niceSelectCaret';
    btn.appendChild(caret);

    const menu = document.createElement('div');
    menu.className = 'niceSelectMenu';
    menu.setAttribute('role', 'listbox');
    menu.tabIndex = -1;

    wrap.appendChild(btn);
    wrap.appendChild(menu);

    function getSelectedText() {
      const opt = select.options[select.selectedIndex];
      return opt ? (opt.textContent || '').trim() : '';
    }

    function syncLabel() {
      label.textContent = getSelectedText() || '—';
      btn.toggleAttribute('disabled', !!select.disabled);
    }

    function clearMenu() {
      while (menu.firstChild) menu.removeChild(menu.firstChild);
    }

    function rebuildMenu() {
      clearMenu();
      const frag = document.createDocumentFragment();
      const selVal = select.value;

      for (let i = 0; i < select.options.length; i++) {
        const o = select.options[i];
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'niceSelectItem';
        item.setAttribute('role', 'option');
        item.dataset.value = o.value;
        item.textContent = (o.textContent || '').trim();
        if (o.disabled) item.disabled = true;
        if (o.value === selVal) item.setAttribute('aria-selected', 'true');
        item.addEventListener('click', () => {
          if (o.disabled) return;
          select.value = o.value;
          select.dispatchEvent(new Event('input', { bubbles: true }));
          select.dispatchEvent(new Event('change', { bubbles: true }));
          close();
        });
        frag.appendChild(item);
      }
      menu.appendChild(frag);
      syncLabel();
    }

    // When selects live inside containers with overflow hidden (collapsible panels),
    // an absolutely-positioned menu can be clipped. To avoid that, we "portal" the
    // dropdown menu to <body> while open and position it with fixed coords.
    let portalActive = false;
    const portalListeners = {
      onScroll: null,
      onResize: null,
    };

    function positionPortal(preferUp = false) {
      const rect = btn.getBoundingClientRect();
      const pad = 10;
      const maxH = 320;
      let left = rect.left;
      let width = rect.width;
      // Clamp to viewport
      if (left + width > window.innerWidth - pad) left = Math.max(pad, window.innerWidth - pad - width);
      if (left < pad) left = pad;

      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      const wantUp = preferUp || ((spaceBelow < 260) && (spaceAbove > spaceBelow));
      const available = wantUp ? Math.max(80, spaceAbove - pad * 2) : Math.max(80, spaceBelow - pad * 2);
      const height = Math.min(maxH, available);

      let top = rect.bottom + 8;
      if (wantUp) top = Math.max(pad, rect.top - height - 8);

      menu.style.position = 'fixed';
      menu.style.left = `${Math.round(left)}px`;
      menu.style.top = `${Math.round(top)}px`;
      menu.style.width = `${Math.round(width)}px`;
      menu.style.maxHeight = `${Math.round(height)}px`;
      menu.style.zIndex = '20000';
    }

    function open() {
      if (select.disabled) return;
      document.querySelectorAll('.niceSelectWrap.' + OPEN_CLASS).forEach(w => {
        if (w !== wrap) w.classList.remove(OPEN_CLASS);
      });
      wrap.classList.add(OPEN_CLASS);
      btn.setAttribute('aria-expanded', 'true');

      // Portal dropdown menu to body to prevent clipping by overflow:hidden parents
      try {
        if (menu.parentNode !== document.body) document.body.appendChild(menu);
        portalActive = true;
        menu.classList.add('ns-portal');
        // keep btn focus ring behavior via wrap class; menu visibility is controlled here
        menu.style.display = 'block';
        positionPortal();

        // Reposition on scroll/resize while open
        portalListeners.onResize = () => { if (portalActive) positionPortal(); };
        portalListeners.onScroll = () => { if (portalActive) positionPortal(); };
        window.addEventListener('resize', portalListeners.onResize, { passive: true });
        window.addEventListener('scroll', portalListeners.onScroll, true);
      } catch {}

      const current = menu.querySelector('.niceSelectItem[aria-selected="true"]');
      if (current) {
        const mt = current.offsetTop;
        const mb = mt + current.offsetHeight;
        const vt = menu.scrollTop;
        const vb = vt + menu.clientHeight;
        if (mt < vt) menu.scrollTop = mt;
        else if (mb > vb) menu.scrollTop = mb - menu.clientHeight;
      }
    }

    function close() {
      wrap.classList.remove(OPEN_CLASS);
      btn.setAttribute('aria-expanded', 'false');

      // Unportal menu back into the wrap
      try {
        portalActive = false;
        if (portalListeners.onResize) window.removeEventListener('resize', portalListeners.onResize);
        if (portalListeners.onScroll) window.removeEventListener('scroll', portalListeners.onScroll, true);
        portalListeners.onResize = null;
        portalListeners.onScroll = null;

        menu.style.display = 'none';
        menu.classList.remove('ns-portal');
        // restore original DOM placement for CSS variables etc.
        if (menu.parentNode === document.body) wrap.appendChild(menu);
        // clear positioning so CSS can apply if needed
        menu.style.position = '';
        menu.style.left = '';
        menu.style.top = '';
        menu.style.width = '';
        menu.style.maxHeight = '';
        menu.style.zIndex = '';
      } catch {}
    }

    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (wrap.classList.contains(OPEN_CLASS)) close();
      else open();
    });

    btn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (wrap.classList.contains(OPEN_CLASS)) close(); else open();
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        open();
        const items = Array.from(menu.querySelectorAll('.niceSelectItem:not(:disabled)'));
        if (!items.length) return;
        const currentIdx = items.findIndex(it => it.getAttribute('aria-selected') === 'true');
        const dir = (e.key === 'ArrowDown') ? 1 : -1;
        const nextIdx = Math.max(0, Math.min(items.length - 1, (currentIdx >= 0 ? currentIdx + dir : 0)));
        items.forEach(it => it.removeAttribute('aria-selected'));
        items[nextIdx].setAttribute('aria-selected', 'true');
        items[nextIdx].scrollIntoView({ block: 'nearest' });
        return;
      }
      if (e.key === 'Escape') {
        if (wrap.classList.contains(OPEN_CLASS)) {
          e.preventDefault();
          close();
        }
      }
    });

    const onDocDown = (e) => {
      if (!wrap.classList.contains(OPEN_CLASS)) return;
      // If the menu is portaled to body, it's not inside wrap.
      if (!(wrap.contains(e.target) || menu.contains(e.target))) close();
    };
    document.addEventListener('mousedown', onDocDown, true);

    select.addEventListener('change', () => {
      const selVal = select.value;
      menu.querySelectorAll('.niceSelectItem').forEach(it => {
        if (it.dataset.value === selVal) it.setAttribute('aria-selected', 'true');
        else it.removeAttribute('aria-selected');
      });
      syncLabel();
    });

    // Mantém o botão do "nice select" sincronizado quando o SELECT é
    // habilitado/desabilitado via JS (select.disabled = true/false).
    // Sem isso, o botão pode ficar permanentemente desabilitado, mesmo com
    // o select reativado — o que bloqueia a troca de modo (ex.: Compasso/Tempo).
    const moDisabled = new MutationObserver(() => syncLabel());
    moDisabled.observe(select, { attributes: true, attributeFilter: ['disabled'] });

    const mo = new MutationObserver(() => rebuildMenu());
    mo.observe(select, { childList: true, subtree: true });

    rebuildMenu();
  }

  function scan(root = document) {
    root.querySelectorAll('select').forEach(build);
  }

  scan(document);

  const bodyObs = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.tagName === 'SELECT') build(node);
        else scan(node);
      }
    }
  });
  bodyObs.observe(document.body, { childList: true, subtree: true });
}
/* ---------- /Modern selects ---------- */

(function init() {
  // Load persisted state
  const saved = loadState();
  if (saved) applyUIState(saved);
  // Ensure a theme is always applied
  applyTheme(saved?.theme || el.theme?.value || 'cyber');
  // Ensure a scale is always applied
  applyAppScale(saved?.appScale ?? el.appScale?.value ?? 100);

  // Modern selects (custom dropdown)
  installNiceSelects();

  // Incremento progressivo de BPM
  wireBpmIncrementUI();

  // Build pattern/grid
  rebuildPatternFromSettings(true);
  // Polirritmia: pattern/grid
  rebuildPolyPatternFromSettings(true);
  // Volume (knob)
  initVolumeKnob();
  // Volume (knob) do Poly
  initPolyVolumeKnob();
  // Volume do som de transição (knob)
  initTransitionVolumeKnob();

  // Treino personalizado
  trainingWireUp();
  trainingWireModalEvents();
  trainingWireEventHistoryModalEvents();
  trainingWireRoutineHistoryModalEvents();
  trainingWireRenameRoutineModalEvents();
  trainingWireDeleteRoutineModalEvents();

  // Impede que o scroll do mouse mova a janela principal por trás de um modal
  installModalWheelGuard();

  // Som de transição (seletor)
  el.transitionSound?.addEventListener('change', () => persist());
  // Botão para testar o som de transição
  // Importante: tocar apenas 1 som (o mesmo som usado nas transições e no final do timer)
  el.transitionTest?.addEventListener('click', () => {
    try {
      ensureAudio();
      audioCtx?.resume?.();
      const t = (audioCtx?.currentTime ?? 0) + 0.01;
      // As transições usam o mesmo "cue" do final do timer (som selecionado em Transição)
      playTimerDoneSound(t);
    } catch {}
  });

  // Botão para testar o som do metrônomo (som selecionado em "Som")
  // Importante: não altera estado de execução, apenas toca um "forte" + um "fraco".
  el.soundTest?.addEventListener('click', () => {
    try {
      ensureAudio();
      audioCtx?.resume?.();
      const t0 = (audioCtx?.currentTime ?? 0) + 0.01;
      clickSound(2, t0);
      clickSound(1, t0 + 0.12);
    } catch {}
  });

// FX cleanup (remove class after animation)
  fxEl.flash?.addEventListener('animationend', () => fxEl.flash.classList.remove('on'));

  // Rebuild pattern on meter/resolution changes
  el.tsNum?.addEventListener('change', () => rebuildPatternFromSettings(false));
  // Denominador agora é input numérico: "input" atualiza em tempo real; "change" cobre blur.
  el.tsDen?.addEventListener('input', () => rebuildPatternFromSettings(false));
  el.tsDen?.addEventListener('change', () => rebuildPatternFromSettings(false));
  el.resolution?.addEventListener('change', () => rebuildPatternFromSettings(false));

  // Polirritmia: rebuild pattern on meter/resolution changes
  el.polyEnabled?.addEventListener('change', () => {
    polyArmIfNeeded();
    // se o pattern ainda não existir, pode construir o array sem alterar os controles
    if (polyEnabled && !polyPattern.length) rebuildPolyPatternFromSettings(false, true);
    updatePolyCardState();
    persist();
  });

  // Atalho no topo (ícone): alterna o mesmo estado do toggle da polirritmia
  el.polyQuickBtn?.addEventListener('click', () => {
    if (!el.polyEnabled) return;
    el.polyEnabled.checked = !el.polyEnabled.checked;
    el.polyEnabled.dispatchEvent(new Event('change', { bubbles: true }));
  });

  el.polyTsNum?.addEventListener('change', () => rebuildPolyPatternFromSettings(false));
  el.polyTsDen?.addEventListener('input', () => rebuildPolyPatternFromSettings(false));
  el.polyTsDen?.addEventListener('change', () => rebuildPolyPatternFromSettings(false));
  el.polyResolution?.addEventListener('change', () => rebuildPolyPatternFromSettings(false));
  el.polySound?.addEventListener('change', () => persist());

  el.polyTsNum?.addEventListener('change', () => rebuildPolyPatternFromSettings(false));
  el.polyTsDen?.addEventListener('input', () => rebuildPolyPatternFromSettings(false));
  el.polyTsDen?.addEventListener('change', () => rebuildPolyPatternFromSettings(false));
  el.polyResolution?.addEventListener('change', () => rebuildPolyPatternFromSettings(false));
  el.polySound?.addEventListener('change', () => persist());

  el.sound?.addEventListener('change', () => persist());
  el.appScale?.addEventListener('change', () => {
    applyAppScale(el.appScale.value);
    persist();
  });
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

  el.bpm?.addEventListener('input', () => syncBpmUI(el.bpm.value));
  el.bpmRange?.addEventListener('input', () => syncBpmUI(el.bpmRange.value));


  // Timer: digitação no display grande + seletores
  const commitTimerInput = () => {
    const ms = parseClockToMs(el.timerInput.value);
    if (ms === null) {
      // se não conseguir interpretar, volta para o valor atual do seletor
      updateTimerHint();
  try { refreshHeaderNote(); } catch (_) {}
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
  try { refreshHeaderNote(); } catch (_) {}
  };
  // Timer on/off (toggle)
  el.timerEnabled?.addEventListener('change', () => {
    // Ao desligar o timer, desliga intervalos (pois ficam inativos)
    if (!isTimerEnabled() && el.intervalEnabled) el.intervalEnabled.checked = false;
    updateToggleStatuses();
    updateTimerHint();
  try { refreshHeaderNote(); } catch (_) {}
  });

  el.durationMin.addEventListener('input', updateTimerHint);
  el.durationSec.addEventListener('input', updateTimerHint);

  el.intervalEnabled?.addEventListener('change', () => {
    updateToggleStatuses();
    updateTimerHint();
  try { refreshHeaderNote(); } catch (_) {}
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
  try { refreshHeaderNote(); } catch (_) {}


  // Buttons
  el.startStop.addEventListener('click', toggleStartStop);
  el.mainPauseResume?.addEventListener('click', toggleMainPauseResume);
  el.mainStop?.addEventListener('click', stopMainAction);
  el.tap.addEventListener('click', tapTempo);

  // Navegação manual entre eventos (apenas quando a rotina está em execução)
  el.prevEventBtn?.addEventListener('click', () => trainingPrevEvent());
  el.nextEventBtn?.addEventListener('click', () => trainingNextEventManual());

  // MIDI CC (Configurações)
  midiWireUp();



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
  try { refreshHeaderNote(); } catch (_) {}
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
  try { refreshHeaderNote(); } catch (_) {}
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

  // Estado inicial do transporte
  transportState = 'idle';
  mainPausedRemainingMs = 0;
  setTransportUI();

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



// ---------- Menu de contexto (Treino) ----------
let trainingCtxMenuEl = null;

function trainingEnsureCtxMenu() {
  if (trainingCtxMenuEl) return trainingCtxMenuEl;

  const menu = document.createElement('div');
  menu.id = 'trainingCtxMenu';
  menu.className = 'ctxMenu';
  menu.hidden = true;

  document.body.appendChild(menu);

  // Fecha ao clicar fora
  document.addEventListener('pointerdown', (e) => {
    if (menu.hidden) return;
    const t = e.target;
    if (t instanceof Node && menu.contains(t)) return;
    trainingHideCtxMenu();
  });

  // Fecha no ESC
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') trainingHideCtxMenu();
  });

  trainingCtxMenuEl = menu;
  return menu;
}

function trainingHideCtxMenu() {
  const menu = trainingEnsureCtxMenu();
  menu.hidden = true;
  menu.innerHTML = '';
}

function trainingShowCtxMenu(x, y, items) {
  const menu = trainingEnsureCtxMenu();
  menu.innerHTML = '';

  (items || []).forEach(it => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ctxItem' + (it?.danger ? ' danger' : '');
    btn.textContent = String(it?.label || '');
    btn.disabled = Boolean(it?.disabled);
    btn.addEventListener('click', () => {
      trainingHideCtxMenu();
      try { it?.action?.(); } catch (_) {}
    });
    menu.appendChild(btn);
  });

  // Posiciona mantendo na tela
  menu.hidden = false;

  const pad = 10;
  menu.style.left = '0px';
  menu.style.top = '0px';

  // Primeiro, coloca no ponto
  menu.style.left = `${x}px`;
  menu.style.top = `${y}px`;

  // Ajusta para não sair da tela
  const rect = menu.getBoundingClientRect();
  const maxX = window.innerWidth - rect.width - pad;
  const maxY = window.innerHeight - rect.height - pad;

  menu.style.left = `${Math.max(pad, Math.min(x, maxX))}px`;
  menu.style.top = `${Math.max(pad, Math.min(y, maxY))}px`;
}



// Fecha o menu ao clicar fora
