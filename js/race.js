// race.js — percurso, largada, motor de regras (RRS simplificadas) e pontuação
//
// Regras implementadas (auto-arbitragem, sem protesto):
//   R10 bordos opostos: bombordo se mantém afastado de boreste
//   R11 mesmo bordo com safo: barlavento se mantém afastado de sotavento
//   R12 mesmo bordo sem safo: quem vem por popa se mantém afastado
//   R13 virando por davante: quem passou da proa ao vento não tem direitos
//   R18 zona da marca (3 comprimentos): barco de fora dá espaço ao de dentro
//       (não vale entre bordos opostos no contravento)
//   R31 tocar a marca: punição de 1 volta (360°)
//   Infração de rota: punição de 2 voltas (720°) — regra 44
//   R29/30: OCS com bandeira X (recall individual); opção de bandeira U (UFD)
//   Pontuação: sistema linear (low point), letras = inscritos + 1

class Race {
  /**
   * @param {object} o  {courseType:'wl'|'trap', beatLength, laps, boats, wind,
   *                     prestartSecs, flagMode:'P'|'U', rng}
   */
  constructor(o) {
    this.boats = o.boats;
    this.wind = o.wind;
    this.courseType = o.courseType || 'wl';
    this.beatLength = o.beatLength || 300;
    this.laps = o.laps || 1;
    this.prestartSecs = o.prestartSecs || 180;
    this.flagMode = o.flagMode || 'P';
    this.rng = o.rng;

    this.phase = 'prestart';        // prestart | racing | done
    this.clock = -this.prestartSecs; // <0 antes do tiro
    this.messages = [];             // {text, t, kind}
    this.sounds = [];               // eventos p/ o áudio ('horn','horn2','long')
    this.xFlag = false;             // recall individual ativo
    this.xFlagT = 0;
    this.finishCount = 0;
    this.firstFinishT = null;
    this.generalRecallArmed = false;

    this.windAtStart = this.wind.meanDir();
    this._buildCourse();
    this._placeBoats();
    this._pairCooldown = new Map();
    this._signalsFired = new Set();
  }

  meanWindDir() { return this.wind.meanDir(); }
  get timeToStart() { return -this.clock; }

  // ---------- geometria do percurso ----------
  _buildCourse() {
    const wdir = this.windAtStart;
    const up = compassVec(wdir);                 // aponta p/ barlavento
    const down = vScale(up, -1);
    const right = { x: -up.y, y: up.x };         // 90° à direita olhando p/ barlavento

    const n = this.boats.length;
    const lineLen = Math.max(44, 2.8 * OPTI.LOA * n);
    const center = { x: 0, y: 0 };

    // linha de largada: CR (barco do comitê) na ponta de boreste
    this.pin = vAdd(center, vScale(right, -lineLen / 2));
    this.committee = vAdd(center, vScale(right, lineLen / 2));
    this.lineDir = right;
    this.lineNormal = up;                        // lado do percurso

    // marcas
    const B = this.beatLength;
    this.marks = [];
    if (this.courseType === 'trap') {
      // trapézio do anexo da instrução de regata, montado POR BOMBORDO
      // (anti-horário): largada → bóia 1 a barlavento → través p/ a
      // ESQUERDA (olhando p/ barlavento) até a bóia 2, um pouco a sotavento
      // → popa até o gate 3 (o anexo mostra bóia única, mas gate vale) →
      // contravento curto até a chegada, logo a sotavento da bóia 2
      const m1 = vAdd(center, vScale(up, B));
      const reachDir = compassVec(normAng(wdir + Math.PI + 62 * DEG));
      const m2 = vAdd(m1, vScale(reachDir, B * 0.66));
      const gateC = vAdd(m2, vScale(down, B * 0.82));
      this.marks = [
        { name: '1', pos: m1, type: 'mark' },
        { name: '2', pos: m2, type: 'mark' },
        { name: '3S', pos: vAdd(gateC, vScale(right, 15)), type: 'gate' },
        { name: '3P', pos: vAdd(gateC, vScale(right, -15)), type: 'gate' },
      ];
      // chegada: linha curta a sotavento da bóia 2
      const finC = vAdd(m2, vScale(down, 34));
      this.finishA = vAdd(finC, vScale(right, -12));
      this.finishB = vAdd(finC, vScale(right, 12));
      this.legs = [];
      for (let lap = 0; lap < this.laps; lap++) {
        this.legs.push({ type: 'upwind', target: 'M1' });
        this.legs.push({ type: 'reach', target: 'M2' });
        this.legs.push({ type: 'downwind', target: 'GATE' });
      }
      this.legs.push({ type: 'upwind', target: 'FINISH' });
    } else {
      // barla-sota: largada → M1 → gate → (laps) → chegada na linha
      const m1 = vAdd(center, vScale(up, B));
      const gateC = vAdd(center, vScale(up, 55));
      this.marks = [
        { name: '1', pos: m1, type: 'mark' },
        { name: 'GS', pos: vAdd(gateC, vScale(right, 15)), type: 'gate' },
        { name: 'GP', pos: vAdd(gateC, vScale(right, -15)), type: 'gate' },
      ];
      this.finishA = this.pin;
      this.finishB = this.committee;
      this.legs = [];
      for (let lap = 0; lap < this.laps; lap++) {
        this.legs.push({ type: 'upwind', target: 'M1' });
        this.legs.push({ type: 'downwind', target: lap === this.laps - 1 ? 'FINISH' : 'GATE' });
      }
    }
  }

  _placeBoats() {
    // barcos espalhados a sotavento da linha
    const down = compassVec(normAng(this.windAtStart + Math.PI));
    const n = this.boats.length;
    for (let i = 0; i < n; i++) {
      const b = this.boats[i];
      const f = (i + 0.5) / n;
      const p = vAdd(this.linePoint(f), vScale(down, 35 + (i % 3) * 14));
      b.pos = { x: p.x + (this.rng() - 0.5) * 8, y: p.y + (this.rng() - 0.5) * 8 };
      const side = this.rng() < 0.5 ? 1 : -1;
      b.heading = normAng(this.windAtStart + side * 70 * DEG);
      b.sailSide = side;    // vento pelo lado oposto → retranca a sotavento
      b.vel = { x: 0, y: 0 };
      b.sheet = 0.7;
      b.race = {
        leg: 0, finished: false, finishTime: 0, finishPos: 0,
        started: false, ocs: false, ufd: false, penaltyTurns: 0, penaltyRotation: 0,
        lastMarkTouch: -99, dsq: false, dnf: false,
        distToNext: 0, standing: 0, lastLineSide: -1,
      };
      b.capsized = false;
      b.heel = 0;
    }
  }

  // ponto na linha de largada: f=0 pin, f=1 comitê
  linePoint(f) {
    return vAdd(this.pin, vScale(vSub(this.committee, this.pin), f));
  }
  lineMidpoint() { return this.linePoint(0.5); }

  // distância assinada à linha de largada (+ = lado do percurso)
  lineDist(p) {
    const rel = vSub(p, this.pin);
    return vDot(rel, this.lineNormal);
  }
  // projeção 0..1 ao longo da linha (p/ saber se está entre as pontas)
  lineFrac(p) {
    const ab = vSub(this.committee, this.pin);
    return vDot(vSub(p, this.pin), ab) / vDot(ab, ab);
  }

  markByName(name) { return this.marks.find(m => m.name === name); }
  gateMarks() { return this.marks.filter(m => m.type === 'gate'); }

  // alvo da perna atual de um barco: {point, type, markName}
  legTarget(b) {
    const leg = this.legs[Math.min(b.race.leg, this.legs.length - 1)];
    let point;
    if (leg.target === 'M1') point = this.markByName('1').pos;
    else if (leg.target === 'M2') point = this.markByName('2').pos;
    else if (leg.target === 'M3') point = this.markByName('3').pos;
    else if (leg.target === 'GATE') {
      const g = this.gateMarks();
      point = vScale(vAdd(g[0].pos, g[1].pos), 0.5);
    } else { // FINISH
      point = vScale(vAdd(this.finishA, this.finishB), 0.5);
    }
    return { point, type: leg.type, target: leg.target };
  }

  msg(text, kind) {
    this.messages.push({ text, t: 4.5, kind: kind || 'info' });
    if (this.messages.length > 4) this.messages.shift();
  }

  // ---------- sinais de largada (RRS 26: 5-4-1-0, comprimido se configurado) ----------
  _signal(key, fn) {
    if (!this._signalsFired.has(key)) { this._signalsFired.add(key); fn(); }
  }

  _updateStartSequence() {
    const T = this.prestartSecs, t = this.clock;
    const warnAt = -T, prepAt = -T + 60, oneAt = -60;
    if (t >= warnAt) this._signal('warn', () => {
      this.sounds.push('horn');
      this.msg('Sinal de atenção — bandeira da classe içada', 'flag');
    });
    if (t >= prepAt && T > 90) this._signal('prep', () => {
      this.sounds.push('horn');
      this.msg('Sinal de preparação — bandeira ' + this.flagMode + ' içada', 'flag');
    });
    if (t >= oneAt) this._signal('one', () => {
      this.sounds.push('long');
      this.msg('Um minuto! Bandeira de preparação arriada', 'flag');
    });
    if (t >= 0) this._signal('start', () => {
      this.sounds.push('horn');
      this._checkOCS();
    });
  }

  _checkOCS() {
    let anyOCS = false;
    for (const b of this.boats) {
      const over = this.lineDist(b.pos) > -1.1 && this.lineFrac(b.pos) > -0.05 && this.lineFrac(b.pos) < 1.05;
      if (over) {
        if (this.flagMode === 'U') {
          b.race.ufd = true; b.race.dsq = true;
          this.msg(b.name + ': UFD — desclassificado (bandeira U)', 'bad');
        } else {
          b.race.ocs = true;
          anyOCS = true;
        }
      }
    }
    if (anyOCS) {
      this.xFlag = true; this.xFlagT = 240;
      this.sounds.push('horn');
      this.msg('Bandeira X — barco(s) queimaram a largada!', 'bad');
    } else {
      this.msg('LARGADA!', 'good');
    }
    this.phase = 'racing';
  }

  // ---------- regras de rota ----------
  // true se "a" deve se manter afastada de "b"
  static mustKeepClear(a, b) {
    if (a.race && a.race.penaltyTurns > 0) return true;       // R22 (fazendo punição)
    if (b.race && b.race.penaltyTurns > 0) return false;
    if (a.justTackedTimer > 0) return true;                    // R13
    if (b.justTackedTimer > 0) return false;
    const at = a.tack, bt = b.tack;
    if (at !== bt) return at === 'port';                       // R10
    // mesmo bordo: safo ou não? (projeção na direção do rumo de b)
    const hd = compassVec(b.heading);
    const along = vDot(vSub(a.pos, b.pos), hd);
    if (along < -OPTI.LOA) return true;                        // R12: a vem por popa
    if (along > OPTI.LOA) return false;
    // com safo: barlavento se mantém afastado (R11)
    const windFrom = compassVec(a.localWindDir);
    const aWindward = vDot(vSub(a.pos, b.pos), windFrom) > 0;
    return aWindward;
  }

  // regra 18 na zona: retorna o barco COM direito a espaço, ou null
  _zonePriority(a, b) {
    const legA = this.legs[Math.min(a.race.leg, this.legs.length - 1)];
    const legB = this.legs[Math.min(b.race.leg, this.legs.length - 1)];
    if (legA !== legB) return null;
    if (legA.type === 'upwind' && a.tack !== b.tack) return null; // R18 não vale
    const tgt = this.legTarget(a).point;
    const da = vDist(a.pos, tgt), db = vDist(b.pos, tgt);
    if (Math.min(da, db) > OPTI.ZONE) return null;
    return da < db ? a : b; // barco de dentro (mais perto da marca)
  }

  _applyContactRules(a, b, now) {
    const key = a.name < b.name ? a.name + '|' + b.name : b.name + '|' + a.name;
    const last = this._pairCooldown.get(key) || -99;
    if (now - last < 14) return;
    // dois barcos praticamente parados "encostados" (bolo de largada):
    // empurra sem punir — punição em série só gera caos irreal
    if (a.speed < 0.6 && b.speed < 0.6) return;
    // entre IAs, só arbitra contato com ambos em seguimento de verdade;
    // toque de "estacionamento" vira só o empurrão físico
    if (!a.isPlayer && !b.isPlayer && (a.speed < 1.2 || b.speed < 1.2)) return;
    this._pairCooldown.set(key, now);

    // regra 18 tem prioridade na zona
    let culprit = null, ruleTxt = '';
    const inside = this._zonePriority(a, b);
    if (inside) {
      culprit = inside === a ? b : a;
      ruleTxt = 'R18 — não deu espaço na marca';
    } else if (Race.mustKeepClear(a, b)) {
      culprit = a;
      ruleTxt = a.justTackedTimer > 0 ? 'R13 — virou sem direitos' :
        (a.tack !== b.tack ? 'R10 — bombordo não se manteve afastado'
                           : 'R11/R12 — não se manteve afastado');
    } else if (Race.mustKeepClear(b, a)) {
      culprit = b;
      ruleTxt = b.justTackedTimer > 0 ? 'R13 — virou sem direitos' :
        (a.tack !== b.tack ? 'R10 — bombordo não se manteve afastado'
                           : 'R11/R12 — não se manteve afastado');
    }
    // barco sem seguimento não tem como se manter afastado — só o empurrão
    if (culprit && culprit.speed < 0.55) culprit = null;
    if (culprit && !culprit.race.finished && culprit.race.penaltyTurns < 2) {
      this.contactCount = (this.contactCount || 0) + 1;
      culprit.race.penaltyTurns = 2;
      culprit.race.penaltyRotation = 0;
      const who = culprit.isPlayer ? 'VOCÊ' : culprit.name;
      this.msg('Contato! ' + who + ': punição de 720° (' + ruleTxt + ')',
               culprit.isPlayer ? 'bad' : 'info');
    }
  }

  _collisions(now) {
    const R = OPTI.LOA * 0.46;
    for (let i = 0; i < this.boats.length; i++) {
      for (let j = i + 1; j < this.boats.length; j++) {
        const a = this.boats[i], c = this.boats[j];
        if (a.capsized || c.capsized) continue;
        const d = vDist(a.pos, c.pos);
        if (d < R * 2) {
          // separa e amortece
          const nrm = d > 0.01 ? vScale(vSub(c.pos, a.pos), 1 / d) : { x: 1, y: 0 };
          const push = (R * 2 - d) / 2 + 0.05;
          a.pos = vSub(a.pos, vScale(nrm, push));
          c.pos = vAdd(c.pos, vScale(nrm, push));
          // anula só a velocidade de aproximação (deixa deslizarem tangencialmente)
          const relVN = vDot(vSub(c.vel, a.vel), nrm);
          if (relVN < 0) {
            a.vel = vAdd(a.vel, vScale(nrm, relVN / 2));
            c.vel = vSub(c.vel, vScale(nrm, relVN / 2));
          }
          this._applyContactRules(a, c, now);
        }
      }
    }
  }

  _markTouches(now) {
    const buoyR = 0.5;
    for (const b of this.boats) {
      if (b.capsized || b.race.finished) continue;
      for (const m of this.marks) {
        if (vDist(b.pos, m.pos) < buoyR + OPTI.LOA * 0.42) {
          if (now - b.race.lastMarkTouch > 10 && b.race.penaltyTurns === 0) {
            b.race.lastMarkTouch = now;
            b.race.penaltyTurns = 1;
            b.race.penaltyRotation = 0;
            this.msg((b.isPlayer ? 'VOCÊ tocou' : b.name + ' tocou') +
                     ' a marca — punição de 360° (R31)', b.isPlayer ? 'bad' : 'info');
          }
          // barco quica na boia
          const nrm = vScale(vSub(b.pos, m.pos), 1 / Math.max(vDist(b.pos, m.pos), 0.1));
          b.pos = vAdd(m.pos, vScale(nrm, buoyR + OPTI.LOA * 0.42 + 0.05));
        }
      }
    }
  }

  _penaltyProgress(dt) {
    for (const b of this.boats) {
      if (b.race.penaltyTurns <= 0 || b.capsized) continue;
      b.race.penaltyRotation += Math.abs(b.yawRate) * dt;
      const need = b.race.penaltyTurns * TAU * 0.92;
      if (b.race.penaltyRotation >= need) {
        const n = b.race.penaltyTurns;
        b.race.penaltyTurns = 0;
        b.race.penaltyRotation = 0;
        this.msg((b.isPlayer ? 'Punição cumprida (' : b.name + ' cumpriu a punição (') +
                 n * 360 + '°)', b.isPlayer ? 'good' : 'info');
      }
    }
  }

  // ---------- progresso no percurso ----------
  _crossedSegment(prev, cur, A, B) {
    // o segmento prev→cur cruzou o segmento A→B?
    const d1 = vCross(vSub(B, A), vSub(prev, A));
    const d2 = vCross(vSub(B, A), vSub(cur, A));
    if (d1 * d2 > 0) return false;
    const d3 = vCross(vSub(cur, prev), vSub(A, prev));
    const d4 = vCross(vSub(cur, prev), vSub(B, prev));
    return d3 * d4 <= 0;
  }

  _updateProgress(b, prevPos, now) {
    const r = b.race;
    if (r.finished || r.dsq) return;

    // largada: precisa cruzar a linha p/ o lado do percurso após o tiro
    if (!r.started) {
      if (this.phase !== 'racing') return;
      if (r.ocs) {
        // precisa voltar inteiramente p/ aquém da linha
        if (this.lineDist(b.pos) < -1.3) {
          r.ocs = false;
          this.msg((b.isPlayer ? 'Você retornou' : b.name + ' retornou') +
                   ' — pode largar', b.isPlayer ? 'good' : 'info');
        }
        return;
      }
      if (this._crossedSegment(prevPos, b.pos, this.pin, this.committee) &&
          this.lineDist(b.pos) > 0) {
        r.started = true;
        r.leg = 0;
      }
      return;
    }

    const leg = this.legs[Math.min(r.leg, this.legs.length - 1)];
    const tgt = this.legTarget(b);
    r.distToNext = vDist(b.pos, tgt.point);

    let advanced = false;
    if (leg.target === 'FINISH') {
      if (this._crossedSegment(prevPos, b.pos, this.finishA, this.finishB)) {
        // chegada válida só vinda do lado do percurso e sem punição pendente
        if (b.race.penaltyTurns > 0) {
          this.msg((b.isPlayer ? 'VOCÊ chegou' : b.name + ' chegou') +
                   ' com punição pendente — DSQ', b.isPlayer ? 'bad' : 'info');
          r.dsq = true; r.finished = true; r.finishTime = this.clock;
          return;
        }
        r.finished = true;
        r.finishTime = this.clock;
        this.finishCount++;
        r.finishPos = this.finishCount;
        if (this.firstFinishT === null) this.firstFinishT = this.clock;
        this.msg((b.isPlayer ? 'VOCÊ CHEGOU' : b.name + ' chegou') +
                 ' em ' + r.finishPos + 'º!', b.isPlayer ? 'good' : 'info');
        return;
      }
    } else if (leg.target === 'GATE') {
      const g = this.gateMarks();
      if (this._crossedSegment(prevPos, b.pos, g[0].pos, g[1].pos)) advanced = true;
    } else {
      // marca: cruzar o plano perpendicular à perna, passando perto da marca
      const m = this.markByName(leg.target.slice(1)); // 'M1'→'1', 'M3'→'3'
      const d = vDist(b.pos, m.pos);
      if (d < 34) {
        // direção de chegada da perna
        const from = r.leg === 0 ? this.lineMidpoint() : this.legTarget({ race: { leg: r.leg - 1 } }) .point;
        const legDir = vScale(vSub(m.pos, from), 1 / Math.max(vDist(m.pos, from), 1));
        const beyond = vDot(vSub(b.pos, m.pos), legDir) > 0;
        if (beyond) advanced = true;
      }
    }
    if (advanced) {
      r.leg++;
      if (b.isPlayer) {
        const nxt = this.legs[Math.min(r.leg, this.legs.length - 1)];
        const names = { M1: 'bóia 1', M2: 'bóia 2', M3: 'bóia 3',
                        GATE: 'gate de sotavento', FINISH: 'CHEGADA' };
        this.msg('Próxima: ' + (names[nxt.target] || nxt.target) +
                 (nxt.type === 'upwind' ? ' (contravento)' : nxt.type === 'downwind' ? ' (popa)' : ' (través)'), 'good');
      }
    }
  }

  // classificação ao vivo (perna + distância à próxima marca)
  _updateStandings() {
    const ranked = [...this.boats].sort((a, b) => {
      if (a.race.finished !== b.race.finished) return a.race.finished ? -1 : 1;
      if (a.race.finished && b.race.finished) return a.race.finishPos - b.race.finishPos;
      const la = a.race.started ? a.race.leg : -1;   // não largou = lanterna
      const lb = b.race.started ? b.race.leg : -1;
      if (la !== lb) return lb - la;
      return a.race.distToNext - b.race.distToNext;
    });
    ranked.forEach((b, i) => { b.race.standing = i + 1; });
  }

  // ---------- passo principal ----------
  update(dt, prevPositions) {
    this.clock += dt;
    if (this.phase === 'prestart') this._updateStartSequence();
    if (this.xFlag) { this.xFlagT -= dt; if (this.xFlagT <= 0 || this.boats.every(b => !b.race.ocs)) this.xFlag = false; }

    const now = this.clock;
    this._collisions(now);
    this._markTouches(now);
    this._penaltyProgress(dt);
    for (let i = 0; i < this.boats.length; i++) {
      this._updateProgress(this.boats[i], prevPositions[i], now);
    }
    this._updateStandings();

    for (const m of this.messages) m.t -= dt;
    this.messages = this.messages.filter(m => m.t > 0);

    // limite de tempo: 9 min depois do primeiro (ou 45 min no total)
    if (this.firstFinishT !== null && this.clock > this.firstFinishT + 540 ||
        this.clock > 2700) {
      for (const b of this.boats) {
        if (!b.race.finished) { b.race.dnf = true; b.race.finished = true; }
      }
    }
    if (this.boats.every(b => b.race.finished) && this.phase === 'racing') {
      this.phase = 'done';
    }
  }

  // pontuação da regata (low point); letras = N+1
  scores() {
    const N = this.boats.length;
    return this.boats.map(b => {
      const r = b.race;
      let pts, code = '';
      if (r.ufd) { pts = N + 1; code = 'UFD'; }
      else if (r.dsq) { pts = N + 1; code = 'DSQ'; }
      else if (r.dnf) { pts = N + 1; code = 'DNF'; }
      else if (r.ocs) { pts = N + 1; code = 'OCS'; }
      else if (!r.started) { pts = N + 1; code = 'DNS'; }
      else if (!r.finished) { pts = Math.max(1, r.standing); } // em prova: vale a posição atual
      else { pts = r.finishPos; }
      return { boat: b, pts, code };
    });
  }

  // bandeiras ativas p/ o HUD
  flags() {
    const t = this.clock, T = this.prestartSecs;
    const f = [];
    if (this.phase === 'prestart') {
      if (t >= -T) f.push('CLASSE');
      if (t >= -T + 60 && t < -60 && T > 90) f.push(this.flagMode);
    }
    if (this.xFlag) f.push('X');
    return f;
  }
}
