// dev/steer.js — teste de resposta do leme: orçadinha de toque curto
// não pode virar o barco por davante sem querer.
// Uso: node dev/steer.js

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { console, Math, JSON };
vm.createContext(ctx);
for (const f of ['util.js', 'wind.js', 'boat.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), ctx, { filename: f });
}

vm.runInContext(`
const rng = makeRng(1);
const wind = new WindField({ baseDir: 0, baseSpeed: 10 * KN, oscAmp: 0, oscPeriod: 300,
  area: { x0: -500, y0: -500, x1: 500, y1: 500 }, rng });
wind.cells = []; // vento limpo p/ teste determinístico

// barco cingido amurado a boreste (twa +45), já com seguimento
const b = new Boat({ name: 'T', crewMass: 42 });
b.heading = -45 * DEG; b.sailSide = -1;
b.vel = vScale(compassVec(b.heading), 1.5);
b.sheet = 0.15; b.sprit = 0.65; b.outhaul = 0.5; b.vang = 0.3; b.hike = 1;

const h = 1 / 90;
const run = (secs, rud) => {
  for (let s = 0; s < Math.round(secs / h); s++) {
    b.rudder = rud;
    b.update(h, wind, [b]);
  }
};

run(8, 0); // estabiliza
console.log('estável:  twa=' + Math.round(b.twa * RAD) + '° spd=' + (b.speed * MS2KN).toFixed(1) + 'kn');

// toque curto de orçada: 0,35 de leme por 0,4 s (como o toque do jogo)
// amurado a boreste (vento por BE, twa +44): orçar = guinar p/ boreste = leme +
const twa0 = Math.abs(b.twa * RAD);
run(0.4, 0.35);
const twaSolta = Math.abs(b.twa * RAD);
run(3, 0);                // solta o leme
const twa3s = Math.abs(b.twa * RAD);
console.log('toque 0.4s: twa ' + Math.round(twa0) + '° -> ' + Math.round(twaSolta) +
  '° | 3s depois: ' + Math.round(twa3s) + '° (não pode passar de ~5-15° de mudança nem cruzar 0)');

// leme a fundo: virada por davante intencional
const t0h = b.heading;
let crossed = 0;
for (let s = 0; s < Math.round(6 / h); s++) {
  b.rudder = 1;            // leme a fundo p/ barlavento: virada por davante
  b.update(h, wind, [b]);
  if (crossed === 0 && b.twa < 0) crossed = s * h; // cruzou o olho do vento
}
console.log('leme a fundo: cruzou o vento em ' + crossed.toFixed(1) + 's, girou ' +
  Math.round(Math.abs(angDiff(b.heading, t0h)) * RAD) + '° em 6s, spd=' +
  (b.speed * MS2KN).toFixed(1) + 'kn');
`, ctx);
