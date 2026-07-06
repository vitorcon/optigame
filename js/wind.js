// wind.js — campo de vento vivo: oscilações, shifts persistentes, rajadas e vento sujo
//
// O vento é um campo W(x, y, t):
//   direção(t) = média + oscilação senoidal dupla + ruído OU (Ornstein-Uhlenbeck)
//                + shift persistente opcional
//   velocidade(x,y,t) = base * (1 + soma das células de rajada/calmaria)
// Células de rajada nascem a barlavento, derivam a ~80% da velocidade do vento
// e aparecem como manchas escuras na água (calmarias = manchas claras).

class WindField {
  /**
   * @param {object} opts
   *   baseDir    direção média de onde vem o vento (rad, bússola)
   *   baseSpeed  velocidade média (m/s)
   *   oscAmp     amplitude da oscilação principal (rad)
   *   oscPeriod  período da oscilação principal (s)
   *   persistentShift  deriva total da média ao longo da regata (rad, pode ser 0)
   *   raceDuration     duração estimada p/ distribuir o shift persistente (s)
   *   area       {x0,y0,x1,y1} retângulo onde manter células de rajada
   *   rng        gerador aleatório com semente
   */
  constructor(opts) {
    this.baseDir = opts.baseDir;
    this.baseSpeed = opts.baseSpeed;
    this.oscAmp = opts.oscAmp !== undefined ? opts.oscAmp : 10 * DEG;
    this.oscPeriod = opts.oscPeriod || 300;
    this.persistentShift = opts.persistentShift || 0;
    this.raceDuration = opts.raceDuration || 1200;
    this.area = opts.area;
    this.rng = opts.rng || makeRng(12345);

    this.t = 0;
    this.phase1 = this.rng() * TAU;
    this.phase2 = this.rng() * TAU;
    // ruído OU na direção (sigma ~3°, correlação ~40 s)
    this.noise = 0;
    this.noiseSigma = 3 * DEG;
    this.noiseTau = 40;
    // ruído OU na intensidade global (respiração do vento)
    this.speedNoise = 0;

    // células de rajada
    this.cells = [];
    const n = 14;
    for (let i = 0; i < n; i++) this.cells.push(this._spawnCell(true));
  }

  _spawnCell(anywhere) {
    const a = this.area, r = this.rng;
    const cell = {
      r: randRange(r, 35, 110),                    // raio (m)
      dU: r() < 0.62 ? randRange(r, 0.12, 0.38)    // rajada (+12% a +38%)
                     : randRange(r, -0.35, -0.12), // calmaria
      dDir: randRange(r, -9, 9) * DEG,             // rajadas trazem pequeno shift
      life: randRange(r, 60, 200),
      age: 0,
    };
    if (anywhere) {
      cell.x = randRange(r, a.x0, a.x1);
      cell.y = randRange(r, a.y0, a.y1);
    } else {
      // nasce fora da área, do lado de barlavento
      const upwind = compassVec(this.meanDir());
      const cx = (a.x0 + a.x1) / 2, cy = (a.y0 + a.y1) / 2;
      const span = Math.max(a.x1 - a.x0, a.y1 - a.y0);
      const perp = { x: -upwind.y, y: upwind.x };
      const off = randRange(r, -0.6, 0.6) * span;
      cell.x = cx + upwind.x * span * 0.65 + perp.x * off;
      cell.y = cy + upwind.y * span * 0.65 + perp.y * off;
      cell.age = 0;
    }
    return cell;
  }

  // direção média de onde vem o vento no instante atual (sem rajadas locais)
  meanDir() {
    const t = this.t;
    const osc = this.oscAmp * Math.sin(TAU * t / this.oscPeriod + this.phase1)
              + this.oscAmp * 0.4 * Math.sin(TAU * t / (this.oscPeriod * 0.37) + this.phase2);
    const persist = this.persistentShift * clamp(t / this.raceDuration, 0, 1);
    return normAng(this.baseDir + osc + persist + this.noise);
  }

  meanSpeed() {
    return Math.max(0.5, this.baseSpeed * (1 + this.speedNoise));
  }

  update(dt) {
    this.t += dt;
    // ruído OU (direção e intensidade)
    const g = () => (this.rng() + this.rng() + this.rng() - 1.5) * 2; // ~N(0,1) barato
    this.noise += (-this.noise / this.noiseTau) * dt
      + this.noiseSigma * Math.sqrt(2 * dt / this.noiseTau) * g();
    this.speedNoise += (-this.speedNoise / 60) * dt + 0.06 * Math.sqrt(2 * dt / 60) * g();
    this.speedNoise = clamp(this.speedNoise, -0.25, 0.3);

    // deriva das células a sotavento a ~80% do vento
    const flow = compassVec(normAng(this.meanDir() + Math.PI));
    const drift = this.meanSpeed() * 0.8;
    const a = this.area;
    const margin = 250;
    for (let i = 0; i < this.cells.length; i++) {
      const c = this.cells[i];
      c.x += flow.x * drift * dt;
      c.y += flow.y * drift * dt;
      c.age += dt;
      const out = c.x < a.x0 - margin || c.x > a.x1 + margin ||
                  c.y < a.y0 - margin || c.y > a.y1 + margin;
      if (out || c.age > c.life) this.cells[i] = this._spawnCell(false);
    }
  }

  // vento verdadeiro no ponto (sem sombras de barcos): {dir, speed, vec}
  sample(x, y) {
    let dU = 0, dDir = 0;
    for (const c of this.cells) {
      const d2 = (x - c.x) * (x - c.x) + (y - c.y) * (y - c.y);
      const r2 = c.r * c.r;
      if (d2 < r2 * 4) {
        // envelope suave + fade in/out no ciclo de vida
        const w = Math.exp(-d2 / (2 * r2 * 0.55));
        const env = smoothstep(Math.min(c.age / 15, (c.life - c.age) / 15));
        dU += c.dU * w * env;
        dDir += c.dDir * w * env;
      }
    }
    const dir = normAng(this.meanDir() + dDir);
    const speed = Math.max(0.4, this.meanSpeed() * (1 + dU));
    const flow = compassVec(normAng(dir + Math.PI));
    return { dir, speed, vec: vScale(flow, speed) };
  }

  /**
   * Vento sujo: reduz o vento no ponto (x,y) pela sombra dos outros barcos.
   * A sombra se estende a sotavento do VENTO APARENTE de cada barco,
   * ~6 comprimentos de casco, com até ~45% de perda perto do barco.
   * Retorna {factor, turb} — multiplicador de velocidade e turbulência (0..1).
   */
  static dirtyAir(x, y, boats, exclude) {
    let factor = 1, turb = 0;
    for (const b of boats) {
      if (b === exclude || b.capsized) continue;
      // direção para onde o vento aparente do barco b sopra
      const awFlow = b.apparentFlowDir !== undefined ? b.apparentFlowDir : null;
      if (awFlow === null) continue;
      const u = compassVec(awFlow);
      const dx = x - b.pos.x, dy = y - b.pos.y;
      const along = dx * u.x + dy * u.y;           // distância a sotavento de b
      const L = OPTI.LOA;
      const maxLen = 7 * L;
      if (along < L * 0.4 || along > maxLen) continue;
      const across = Math.abs(dx * -u.y + dy * u.x);
      const halfW = L * (0.7 + 1.0 * along / maxLen);
      if (across > halfW) continue;
      const fAlong = 1 - along / maxLen;
      const fAcross = 1 - smoothstep(across / halfW);
      const s = 0.45 * fAlong * fAcross;
      factor *= (1 - s);
      turb = Math.max(turb, s * 1.4);
    }
    return { factor, turb: clamp(turb, 0, 1) };
  }
}
