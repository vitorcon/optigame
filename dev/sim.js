// dev/sim.js — simulação headless p/ testar física, IA e regras sem navegador
// Uso: node dev/sim.js [minutos] [nósDeVento] [nBarcos]

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { console, performance: { now: () => Date.now() }, Math, JSON, Date };
vm.createContext(ctx);
for (const f of ['util.js', 'wind.js', 'boat.js', 'ai.js', 'race.js']) {
  const src = fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8');
  vm.runInContext(src, ctx, { filename: f });
}

const MIN = +(process.argv[2] || 14);
const WINDKN = +(process.argv[3] || 10);
const NBOATS = +(process.argv[4] || 6);
const SEED = +(process.argv[5] || 42);
const PRESTART = +(process.argv[6] || 60);

vm.runInContext(`
const rng = makeRng(${SEED});
const boats = [];
for (let i = 0; i < ${NBOATS}; i++) {
  const b = new Boat({ name: 'B' + i, hue: i * 40, crewMass: 34 + rng() * 16 });
  b.ai = new AIController(b, 0.62 + rng() * 0.34, makeRng(${SEED} + i + 1));
  b.ai.lineFrac = Math.min(0.9, Math.max(0.1, (i + 0.7 + rng() * 0.5) / (${NBOATS} + 0.5)));
  boats.push(b);
}
const beat = 300;
const wind = new WindField({
  baseDir: (rng() - 0.5) * 30 * DEG, baseSpeed: ${WINDKN} * KN,
  oscAmp: 11 * DEG, oscPeriod: 260, persistentShift: (rng() - 0.5) * 12 * DEG,
  raceDuration: 900, area: { x0: -beat * 1.2, y0: -beat * 1.6, x1: beat * 1.2, y1: 250 }, rng,
});
for (let i = 0; i < 200; i++) wind.update(0.5);
const race = new Race({ courseType: 'wl', beatLength: beat, laps: 2, boats, wind,
  prestartSecs: ${PRESTART}, flagMode: 'P', rng });
const game = { boats, wind, race, player: null };

const h = 1 / 60;
const totalSteps = Math.round(${MIN} * 60 / h);
let collisions = 0;
for (let s = 0; s < totalSteps; s++) {
  wind.update(h);
  for (const b of boats) b.ai.update(h, game);
  const prev = boats.map(b => ({ x: b.pos.x, y: b.pos.y }));
  for (const b of boats) {
    const snap = JSON.stringify({ n: b.name, x: b.pos.x, y: b.pos.y, vx: b.vel.x, vy: b.vel.y,
      hd: b.heading, heel: b.heel, sheet: b.sheet, sailSide: b.sailSide, rud: b.rudder,
      caps: b.capsized, awa: b.awa, aws: b.aws, board: b.board, yaw: b.yawRate });
    b.update(h, wind, boats);
    const bad = !isFinite(b.pos.x + b.pos.y + b.heading + b.vel.x + b.vel.y + b.yawRate + b.heel);
    if (bad) {
      console.log('!!! NaN em t=' + race.clock.toFixed(2) + ' ANTES:', snap);
      console.log('!!! DEPOIS:', JSON.stringify({ x: b.pos.x, y: b.pos.y, vx: b.vel.x, vy: b.vel.y,
        hd: b.heading, heel: b.heel, awa: b.awa, aws: b.aws, yaw: b.yawRate, twa: b.twa,
        boom: b.boomAngle, trimEff: b.trimEff, heelRatio: b.heelRatio }));
      const w = wind.sample(b.pos.x || 0, b.pos.y || 0);
      console.log('!!! vento:', JSON.stringify(w));
      process.exit(1);
    }
  }
  race.update(h, prev);

  // debug: cruzamentos da linha
  for (let i = 0; i < boats.length; i++) {
    const b = boats[i];
    const d = race.lineDist(b.pos);
    if (b.__ld !== undefined && Math.sign(d) !== Math.sign(b.__ld) && race.clock > 0) {
      console.log('  >> ' + b.name + ' cruzou linha em t=' + Math.round(race.clock) +
        ' frac=' + race.lineFrac(b.pos).toFixed(2) + ' dir=' + (d > 0 ? 'sobe' : 'desce') +
        ' started=' + b.race.started);
    }
    b.__ld = d;
  }
  if (s % Math.round(20 / h) === 0 && race.clock > 0 && !boats[1].race.started) {
    const b = boats[1], ai = b.ai;
    console.log('B1dbg t=' + Math.round(race.clock) +
      ' spd=' + (b.speed * MS2KN).toFixed(1) + ' twa=' + Math.round(b.twa * RAD) +
      ' ld=' + Math.round(race.lineDist(b.pos)) + ' fr=' + race.lineFrac(b.pos).toFixed(2) +
      ' rec=' + ai._recovering + ' dodge=' + ai._dodgeT.toFixed(1) +
      ' tt=' + (ai._tackTarget === null ? '-' : Math.round(ai._tackTarget * RAD)) +
      ' ct=' + ai._commitTurn + ' pen=' + b.race.penaltyTurns +
      ' sheet=' + b.sheet.toFixed(2) + ' luff=' + b.luffing + ' irons=' + b.inIrons +
      ' caps=' + b.capsized + ' heel=' + Math.round(b.heel * RAD) +
      ' ratio=' + b.heelRatio.toFixed(2) + ' hike=' + b.hike.toFixed(2));
  }
  if (s % Math.round(30 / h) === 0) {
    const t = race.clock;
    const line = boats.map(b =>
      b.name + '[' + (b.race.finished ? 'FIN' : 'L' + b.race.leg) +
      (b.race.started ? '' : '·ns') +
      ' ' + (b.speed * MS2KN).toFixed(1) + 'kn twa' + Math.round(b.twa * RAD) +
      ' ld' + Math.round(race.lineDist(b.pos)) +
      ' fr' + race.lineFrac(b.pos).toFixed(1) +
      (b.race.penaltyTurns ? ' PEN' + b.race.penaltyTurns : '') +
      (b.capsized ? ' CAPS' : '') + ']').join(' ');
    console.log('t=' + Math.round(t) + 's  ' + line);
  }
  if (race.phase === 'done') { console.log('REGATA ENCERRADA em t=' + Math.round(race.clock) + 's'); break; }
}
console.log('CONTATOS penalizados: ' + (race.contactCount || 0));
console.log('--- resultado ---');
for (const s of race.scores()) {
  console.log(s.boat.name, s.code || s.pts + ' pts', 'finishT=' + Math.round(s.boat.race.finishTime || -1));
}
`, ctx);
