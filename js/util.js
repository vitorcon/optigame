// util.js — matemática vetorial e de ângulos
// Convenções globais do jogo:
//   - Unidades internas: metros, segundos, radianos, newtons, kg
//   - Ângulos "bússola": 0 = norte (tela: para cima), crescem em sentido horário
//   - Tela/canvas: x cresce para a direita, y cresce para BAIXO
//   - Direção do vento = de onde o vento VEM (convenção náutica)

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;   // graus -> rad
const RAD = 180 / Math.PI;   // rad -> graus
const KN = 0.514444;         // nós -> m/s
const MS2KN = 1 / KN;        // m/s -> nós

function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function lerp(a, b, t) { return a + (b - a) * t; }
function smoothstep(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }

// normaliza ângulo para (-PI, PI]
function normAng(a) {
  a = a % TAU;
  if (a > Math.PI) a -= TAU;
  if (a <= -Math.PI) a += TAU;
  return a;
}

// diferença angular assinada a-b em (-PI, PI]
function angDiff(a, b) { return normAng(a - b); }

// vetor unitário de um ângulo-bússola (0=cima na tela)
function compassVec(a) { return { x: Math.sin(a), y: -Math.cos(a) }; }

// ângulo-bússola de um vetor de tela
function vecCompass(v) { return Math.atan2(v.x, -v.y); }

function vAdd(a, b) { return { x: a.x + b.x, y: a.y + b.y }; }
function vSub(a, b) { return { x: a.x - b.x, y: a.y - b.y }; }
function vScale(a, s) { return { x: a.x * s, y: a.y * s }; }
function vLen(a) { return Math.hypot(a.x, a.y); }
function vDot(a, b) { return a.x * b.x + a.y * b.y; }
// componente "cruz" 2D (z do produto vetorial)
function vCross(a, b) { return a.x * b.y - a.y * b.x; }
function vDist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

// aproxima "cur" de "target" com constante de tempo tau (suavização exponencial)
function approach(cur, target, dt, tau) {
  const k = 1 - Math.exp(-dt / Math.max(tau, 1e-6));
  return cur + (target - cur) * k;
}

// gerador pseudo-aleatório com semente (mulberry32) para regatas reproduzíveis
function makeRng(seed) {
  let s = seed >>> 0;
  return function () {
    s |= 0; s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randRange(rng, a, b) { return a + rng() * (b - a); }

// formata segundos como M:SS
function fmtTime(t) {
  const s = Math.max(0, Math.round(t));
  const m = Math.floor(s / 60);
  return m + ':' + String(s % 60).padStart(2, '0');
}

// graus-bússola bonitinhos (0-359)
function fmtDeg(rad) {
  let d = Math.round(rad * RAD) % 360;
  if (d < 0) d += 360;
  return String(d).padStart(3, '0') + '°';
}
