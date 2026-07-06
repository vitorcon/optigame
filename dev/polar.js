// dev/polar.js — velocidade de equilíbrio por TWA e vento (regulagem ótima)
// Uso: node dev/polar.js
// Alvos (pesquisa IODA/North): 10kn: cingido 2.5-3.0, popa 2.5-3.5;
// 15-20kn: cingido 3.0-3.6, popa 3.5-5.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { console, Math, JSON };
vm.createContext(ctx);
for (const f of ['util.js', 'wind.js', 'boat.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), ctx, { filename: f });
}

vm.runInContext(`
for (const kn of [6, 10, 14, 18]) {
  const rng = makeRng(1);
  const wind = new WindField({ baseDir: 0, baseSpeed: kn * KN, oscAmp: 0, oscPeriod: 300,
    area: { x0: -9e3, y0: -9e3, x1: 9e3, y1: 9e3 }, rng });
  wind.cells = [];
  const row = [];
  for (const twa of [45, 60, 90, 120, 150, 175]) {
    const b = new Boat({ name: 'P', crewMass: 42 });
    b.heading = normAng(-twa * DEG); // vento de 0 → twa desejado
    b.sailSide = -1;
    b.vel = vScale(compassVec(b.heading), 0.8);
    const h = 1 / 60;
    for (let s = 0; s < Math.round(90 / h); s++) {
      // trim ótimo + escota automática + escora reativa (como IA craque)
      const o = Boat.optimalTrim(b.tws, Math.abs(b.twa));
      b.sprit = o.sprit; b.outhaul = o.outhaul; b.vang = o.vang; b.cbTurns = o.cb;
      b.board = Math.abs(b.twa) > 120 * DEG ? 0.2 : 1;
      b.hike = clamp(b.heelRatio * 1.15, 0.15, 1);
      let boomWant = clamp(Math.abs(b.awa) - 22 * DEG, 6 * DEG, 90 * DEG);
      if (b.heelRatio > 1.0) boomWant = clamp(boomWant + (b.heelRatio - 1.0) * 70 * DEG, 6 * DEG, 90 * DEG);
      b.sheet = approach(b.sheet, clamp(boomWant / (90 * DEG), 0.05, 1), h, 0.3);
      // trava o rumo
      b.heading = normAng(-twa * DEG); b.yawRate = 0; b.rudder = 0;
      b.update(h, wind, [b]);
      if (b.capsized) { b.capsized = false; b.capsizeTimer = 0; }
    }
    row.push(twa + '°:' + (b.speed * MS2KN).toFixed(2));
  }
  console.log(kn + ' nós  ' + row.join('  '));
}
`, ctx);
