// dev/stats.js — estatística de largada/chegada em várias sementes
// Uso: node dev/stats.js [nSementes] [nós] [nBarcos] [prestartSecs]

const { execFileSync } = require('child_process');
const path = require('path');

const N = +(process.argv[2] || 8);
const KN = +(process.argv[3] || 12);
const NB = +(process.argv[4] || 6);
const PRE = +(process.argv[5] || 60);

let allStarts = [], totalFin = 0, totalBoats = 0, neverStarted = 0, totalContacts = 0;
for (let s = 1; s <= N; s++) {
  const seed = s * 1337 + 3;
  const out = execFileSync('node', [path.join(__dirname, 'sim.js'), '30', String(KN), String(NB), String(seed), String(PRE)],
    { encoding: 'utf8', maxBuffer: 64e6 });
  // primeira largada válida de cada barco
  const started = new Map();
  for (const m of out.matchAll(/>> (B\d+) cruzou linha em t=(\d+) .*dir=sobe started=true/g)) {
    if (!started.has(m[1])) started.set(m[1], +m[2]);
  }
  const fins = (out.match(/^B\d+ \d+ pts/gm) || []).length;
  const contacts = +(out.match(/CONTATOS penalizados: (\d+)/) || [0, 0])[1];
  const starts = [...started.values()].sort((a, b) => a - b);
  allStarts.push(...starts);
  totalFin += fins; totalBoats += NB;
  totalContacts = (totalContacts || 0) + contacts;
  neverStarted += NB - started.size;
  console.log('seed ' + seed + ': largadas [' + starts.join(', ') + ']  chegaram ' + fins + '/' + NB +
    '  contatos ' + contacts +
    (started.size < NB ? '  NUNCA LARGARAM: ' + (NB - started.size) : ''));
}
allStarts.sort((a, b) => a - b);
const pct = p => allStarts[Math.min(allStarts.length - 1, Math.floor(p * allStarts.length))] || '-';
console.log('---');
console.log('largada mediana=' + pct(0.5) + 's  p80=' + pct(0.8) + 's  pior=' + pct(0.99) + 's' +
  '  nunca largaram=' + neverStarted + '  chegadas=' + totalFin + '/' + totalBoats +
  '  contatos=' + totalContacts);
