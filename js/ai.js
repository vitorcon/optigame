// ai.js — adversários controlados pelo computador
//
// Cada IA tem "habilidade" própria (regulagem, leitura de shift, largada).
// Estratégia:
//   - largada: escolhe um ponto na linha, controla tempo x distância, acelera
//     nos segundos finais
//   - contravento: navega no TWA de melhor VMG, vira nas refugadas
//     (header além de um limiar), respeita laylines, foge de vento sujo
//   - popa: TWA largo de melhor VMG, jibe nas lifts, bolina erguida
//   - cumpre (imperfeitamente) as regras 10/11/12: BP se afasta de BE etc.
//   - faz as voltas de punição quando penalizada

class AIController {
  constructor(boat, skill, rng) {
    this.boat = boat;
    this.skill = skill;           // 0.6 (fraco) .. 0.97 (craque)
    this.rng = rng;
    this.mode = 'prestart';
    this.lineFrac = 0.15 + 0.7 * rng();   // posição preferida na linha
    this.tackTimer = 0;            // trava anti-vira-vira
    this.dirtyTimer = 0;
    this.shiftMemory = 0;          // média móvel da direção p/ detectar shift
    this.reactDelay = lerp(14, 4, skill); // s p/ reagir a um shift
    this.upwindTwa = lerp(50, 44, skill) * DEG;
    this.downTwa = lerp(140, 155, skill) * DEG;
    this.holdPoint = null;
    this.penaltyDir = 1;
    this._dodgeT = 0;              // temporizador do desvio comprometido
    this._dodgeSide = 1;
    this._penClearT = 0;
    this._recovering = false;
    this._commitTurn = 0;
    this._tackTarget = null;
    // contraburro: viés fixo por barco (evita pular de volta a cada frame);
    // barco fraco anda com 1 volta a mais ou a menos que o ideal
    this.cbBias = Math.round((rng() - 0.5) * (1 - skill) * 4);
  }

  /** decide controles do barco; chamado a cada frame */
  update(dt, game) {
    const b = this.boat, race = game.race, wind = game.wind;
    if (b.capsized) return;

    // média móvel lenta da direção do vento — base p/ detectar oscilações
    const wd = b.localWindDir;
    this.shiftMemory = this.shiftMemory === 0 ? wd
      : this.shiftMemory + angDiff(wd, this.shiftMemory) * clamp(dt / this.reactDelay, 0, 1);

    // regulagem espicha/esteira/burro: ótimo com erro proporcional à habilidade
    const opt = Boat.optimalTrim(b.tws, Math.abs(b.twa));
    const err = (1 - this.skill) * 0.5;
    b.sprit = approach(b.sprit, clamp(opt.sprit + (this.rng() - 0.5) * err, 0, 1), dt, 3);
    b.outhaul = approach(b.outhaul, clamp(opt.outhaul + (this.rng() - 0.5) * err, 0, 1), dt, 3);
    b.vang = approach(b.vang, clamp(opt.vang + (this.rng() - 0.5) * err, 0, 1), dt, 3);
    b.cbTurns = clamp(opt.cb + this.cbBias, 0, 5);
    // bolina: baixada no contravento, erguida na popa (movimento suave)
    b.board = approach(b.board, Math.abs(b.twa) > 120 * DEG ? 0.2 : 1.0, dt, 1.5);
    // escora: acompanha a banda — barco em pé é barco veloz. Resposta RÁPIDA
    // (criança escora em fração de segundo) + piso no contravento com brisa
    // p/ não ser pego pela rajada sentado dentro
    let hikeWant = clamp(b.heelRatio * 1.15 - 0.05, 0.12, 1);
    if (Math.abs(b.twa) < 100 * DEG && b.tws > 4) hikeWant = Math.max(hikeWant, 0.6);
    b.hike = approach(b.hike, hikeWant, dt, lerp(0.8, 0.3, this.skill));

    let targetHeading = b.heading;

    if (b.race.penaltyTurns === 0) this._penClearT = 0;
    if (b.race.penaltyTurns > 0) {
      // regra 44.2: primeiro se afasta dos outros, depois faz as voltas
      let nearest = 1e9;
      for (const o of game.boats) {
        if (o !== b) nearest = Math.min(nearest, vDist(b.pos, o.pos));
      }
      this._penClearT = (this._penClearT || 0);
      if (nearest < OPTI.LOA * 3.5 && this._penClearT < 7) {
        this._penClearT += dt;
        // abre p/ longe do barco mais próximo
        let nb = null, nd = 1e9;
        for (const o of game.boats) {
          if (o === b) continue;
          const d = vDist(b.pos, o.pos);
          if (d < nd) { nd = d; nb = o; }
        }
        let away = nb ? vecCompass(vSub(b.pos, nb.pos)) : b.heading;
        // não fugir direto contra o vento
        const twaAway = angDiff(b.localWindDir, away);
        if (Math.abs(twaAway) < 50 * DEG) {
          away = normAng(b.localWindDir - Math.sign(twaAway || 1) * 90 * DEG);
        }
        this._steerTo(away, dt, 1);
        this._autoSheet(dt, 1);
      } else {
        targetHeading = normAng(b.heading + this.penaltyDir * 100 * DEG);
        this._steerTo(targetHeading, dt, 1.6);
        this._autoSheet(dt, 0.9);
      }
      return;
    }

    // preso na proa do vento: arribar até ~65° do vento, ganhar seguimento
    // e só então retomar o rumo (com histerese p/ não oscilar)
    if (this._recovering) {
      // só libera com seguimento DE VERDADE (ou já indo p/ um rumo largo)
      // (soltar mais cedo — testado a 1,15 m/s com proa aberta — reativa o
      // loop de viradas que morrem: mediana de largada 69→97 s)
      if (b.speed > 1.6 || Math.abs(b.twa) > 100 * DEG) this._recovering = false;
    } else if (b.speed < 0.5 && Math.abs(b.twa) < 70 * DEG && !this._hovering) {
      // pairando na linha o barco está parado DE PROPÓSITO — a recuperação
      // o sequestrava p/ twa 68° e ele derivava p/ longe do lugar dele
      // (com a escota solta, o windage sozinho desencalha a proa)
      this._recovering = true;
    }
    this._hovering = false;
    if (this._recovering) {
      this._tackTarget = null; // manobra abortada
      // cai p/ o lado onde a proa já está, com HISTERESE curta: acima do
      // ruído (~±5°), mas baixa o bastante p/ que uma virada que morreu
      // DEPOIS de cruzar o vento caia no bordo NOVO (senão desfaz a virada
      // e entra em loop de tentativas no vento forte)
      if (Math.abs(b.twa) > 8 * DEG) this._recoverSide = Math.sign(b.twa);
      if (!this._recoverSide) this._recoverSide = b.sailSide || 1;
      const tgt = normAng(b.localWindDir - this._recoverSide * 68 * DEG);
      this._steerTo(tgt, dt, 1.2);
      // aproado: escota solta (caçar com o vento na proa só segura o barco)
      if (Math.abs(b.twa) < 30 * DEG) b.sheet = approach(b.sheet, 0.9, dt, 0.5);
      else this._autoSheet(dt, 1.2);
      return;
    }

    // manobra em andamento (virada/jibe): segue até completar
    if (this._tackTarget !== null && this._tackTarget !== undefined) {
      if (Math.abs(angDiff(this._tackTarget, b.heading)) < 10 * DEG) {
        this._tackTarget = null;
      } else {
        this._steerTo(this._tackTarget, dt, 1.3);
        this._autoSheet(dt, 1.3);
        return;
      }
    }

    if (race.phase === 'prestart') {
      this._prestart(dt, game);
      return;
    }

    // largou o tiro mas ainda não cruzou a linha: cruza pelo ponto mais perto
    if (!b.race.started && !b.race.ocs && !b.race.finished) {
      // só "desce primeiro" se estiver DE FATO acima da linha; colado por
      // baixo tem que atravessar (com -2 aqui, a linha virava barreira:
      // o barco chegava a 3 m, o alvo pulava p/ baixo, e ele desistia)
      const off = race.lineDist(b.pos) > 1.2 ? -20 : 10;
      const f = clamp(race.lineFrac(b.pos), 0.15, 0.85);
      const cross = vAdd(race.linePoint(f),
                         vScale(compassVec(race.windAtStart), off));
      let tgt = this._sailableHeadingTo(cross, b.localWindDir);
      this._ignoreSlowDodge = true;
      tgt = this._avoidBoats(tgt, game, dt);
      this._ignoreSlowDodge = false;
      this._steerTo(tgt, dt, 1);
      this._autoSheet(dt, 1);
      return;
    }

    if (b.race.ocs && !b.race.started) {
      // voltar p/ aquém da linha
      const back = race.lineMidpoint();
      const behind = vAdd(back, vScale(compassVec(normAng(race.windAtStart + Math.PI)), 18));
      targetHeading = this._headingTo(behind);
      this._steerTo(targetHeading, dt, 1);
      this._autoSheet(dt, 1);
      return;
    }

    if (b.race.finished) {
      // sai da área de chegada e depois paira (não some do mapa)
      const mid = vScale(vAdd(race.finishA, race.finishB), 0.5);
      if (vDist(b.pos, mid) < 70) {
        this._steerTo(normAng(race.meanWindDir() + Math.PI * 0.75), dt, 0.5);
        this._autoSheet(dt, 0.6);
      } else {
        this._steerTo(normAng(race.meanWindDir() + Math.PI / 2), dt, 0.4);
        b.sheet = approach(b.sheet, 0.95, dt, 1);
      }
      return;
    }

    // ---- regata ----
    const legInfo = race.legTarget(b);
    const toMark = legInfo.point;
    const bearing = this._headingTo(toMark);
    const distMark = vDist(b.pos, toMark);
    const twd = wd; // direção local do vento

    if (legInfo.type === 'upwind') {
      targetHeading = this._upwind(bearing, distMark, twd, dt, game);
    } else if (legInfo.type === 'downwind') {
      targetHeading = this._downwind(bearing, distMark, twd, dt, game);
    } else {
      targetHeading = bearing; // través/largo: direto
    }

    // ---- desvio por regras de rota (10/11/12/13, simplificado) ----
    targetHeading = this._avoidBoats(targetHeading, game, dt);

    this._steerTo(targetHeading, dt, 1);
    this._autoSheet(dt, 1);
  }

  // ------------------------------------------------------------------
  _headingTo(p) {
    return vecCompass(vSub(p, this.boat.pos));
  }

  // rumo até o ponto; se cair na zona morta, cinge no bordo que FECHA a
  // distância lateral até o alvo (evita a frota inteira derivar p/ um lado).
  // Histerese de bordo: com o alvo quase alinhado ao vento (lat≈0) o sinal
  // alternava a cada frame, o alvo pulava de +45° p/ −45° e o barco morria
  // aproado — era isso que travava a frota abaixo da linha na largada
  _sailableHeadingTo(point, twd) {
    const b = this.boat;
    const bearing = this._headingTo(point);
    const twaTo = angDiff(twd, bearing);
    if (Math.abs(twaTo) >= this.upwindTwa) { this._appSide = 0; return bearing; }
    const up = compassVec(twd);
    const right = { x: -up.y, y: up.x };
    const lat = vDot(vSub(point, b.pos), right);
    const want = lat > 0 ? 1 : -1;
    if (!this._appSide || (want !== this._appSide && Math.abs(lat) > 6)) {
      this._appSide = want;
    }
    // sem velocidade não adianta cingir fino: a 45° com barco lento o helm
    // de barlavento vence o leme e o barco orça sozinho até o irons — abre
    // ~14° até ganhar seguimento
    const open = this.upwindTwa + (b.speed < 1.15 ? 14 * DEG : 0);
    return normAng(twd + this._appSide * open);
  }

  _steerTo(target, dt, gain) {
    const b = this.boat;
    let err = angDiff(target, b.heading);

    // manobra comprometida (evita ficar trocando de sentido no meio da volta)
    if (this._commitTurn) {
      if (Math.abs(err) < 22 * DEG) this._commitTurn = 0;
      else if (Math.sign(err) !== this._commitTurn) err += this._commitTurn * TAU;
    } else if (Math.abs(err) > 30 * DEG) {
      // a volta pelo caminho curto passa pelo olho do vento?
      const toWind = angDiff(b.localWindDir, b.heading);
      const passesWind = err > 0 ? (toWind > -8 * DEG && toWind < err)
                                 : (toWind < 8 * DEG && toWind > err);
      // sem velocidade p/ virar por davante: NÃO roda 360 por sotavento —
      // primeiro acelera num rumo aberto DESTE bordo, depois vira com força
      if (passesWind && Math.abs(toWind) > 25 * DEG && b.speed < 1.05) {
        const accel = normAng(b.localWindDir - Math.sign(toWind) * 70 * DEG);
        err = angDiff(accel, b.heading);
      } else if (Math.abs(err) > 150 * DEG) {
        // meia-volta ambígua: escolhe girar afastando a proa do vento
        this._commitTurn = toWind > 0 ? -1 : 1;
        if (Math.sign(err) !== this._commitTurn) err += this._commitTurn * TAU;
      }
    }

    let want = clamp(err * 1.5 * gain - b.yawRate * 0.85, -1, 1);
    // andando DE RÉ o leme responde invertido (senão a IA se estabiliza
    // sozinha aproada ao vento, andando p/ trás indefinidamente)
    if (b.speed < -0.1) want = -want;
    b.rudder = approach(b.rudder, want, dt, 0.12);
  }

  // escota automática: retranca no aparente menos ~22° de ataque;
  // despotencializa soltando quando aderna demais
  _autoSheet(dt, gain) {
    const b = this.boat;
    const awaAbs = Math.abs(b.awa);
    const alphaOpt = lerp(28, 20, this.skill) * DEG;
    let boomWant = clamp(awaAbs - alphaOpt, 6 * DEG, 90 * DEG);
    // vento forte: solta p/ manter o barco em pé (habilidade = solta menos)
    const over = b.heelRatio - lerp(0.85, 1.02, this.skill);
    if (over > 0) boomWant = clamp(boomWant + over * 70 * DEG, 6 * DEG, 90 * DEG);
    const sheetWant = clamp(boomWant / (90 * DEG), 0.05, 1);
    b.sheet = approach(b.sheet, sheetWant, dt, lerp(0.9, 0.35, this.skill) * gain);
  }

  // ---- largada: controle de tempo x distância ----
  _prestart(dt, game) {
    const b = this.boat, race = game.race;
    const t = race.timeToStart; // s até o tiro (positivo antes)
    const twd = race.meanWindDir();
    const lineP = race.linePoint(this.lineFrac);
    const downwind = compassVec(normAng(twd + Math.PI));

    // passou da linha antes do tiro (coastou por cima): volta já!
    if (race.lineDist(b.pos) > 1 && t > 4) {
      const tgt = normAng(twd + Math.PI + (this.lineFrac > 0.5 ? 35 : -35) * DEG);
      this._steerTo(tgt, dt, 1.2);
      this._autoSheet(dt, 1);
      return;
    }
    // colado na linha antes da hora: NÃO foge p/ sotavento (perderia a
    // posição) — paira quase aproado, escota solta, segurando o lugar.
    // A saída da pairada é o "gatilho": craque arma antes (sai da pairada
    // com mais antecedência e cruza a linha no tiro já acelerado).
    // Só vale PERTO DO SEU ponto: pairar em qualquer lugar deixava barcos
    // estacionados na ponta errada da linha por minutos
    const go = lerp(4, 6, this.skill);
    if (race.lineDist(b.pos) > -OPTI.LOA * 1.6 && t > go) {
      if (vDist(b.pos, lineP) < 18) {
        this._hovering = true;
        const side = Math.sign(b.twa || 1);
        this._steerTo(normAng(twd + side * 55 * DEG), dt, 0.8);
        b.sheet = approach(b.sheet, 0.95, dt, 0.45);
      } else {
        // longe do lugar: desce da linha reposicionando p/ o lado do ponto
        const up = compassVec(twd);
        const right = { x: -up.y, y: up.x };
        const side = Math.sign(vDot(vSub(lineP, b.pos), right) || 1);
        this._steerTo(normAng(twd + side * 125 * DEG), dt, 1);
        this._autoSheet(dt, 1);
      }
      return;
    }

    // tempo p/ chegar na linha: o caminho cingido é diagonal — a velocidade
    // ÚTIL (VMC) é bem menor que a do barco; folga extra p/ tráfego/aceleração
    const dist = vDist(b.pos, lineP);
    const vmc = 0.85 + 0.25 * this.skill;
    const tNeed = dist / vmc + lerp(9, 4, this.skill);

    let target;
    if (t > tNeed + 4) {
      // matar tempo SEMPRE em movimento: vaivém de través na própria "raia"
      // abaixo da linha (barco parado no bolo = enrosco e punição)
      const depth = 10 + this.lineFrac * 8 + (1 - this.skill) * 6;
      const anchor = vAdd(lineP, vScale(downwind, depth));
      const up = compassVec(twd);
      const right = { x: -up.y, y: up.x };
      if (!this._patrolDir) this._patrolDir = this.rng() < 0.5 ? 1 : -1;
      const lat = vDot(vSub(b.pos, anchor), right);
      // varredura proporcional à linha: ±26 m fixos numa linha de 44 m
      // jogavam o barco p/ muito além do pin/comitê (frac -0,6..1,7)
      const span = clamp(vDist(race.pin, race.committee) * 0.16, 6, 26);
      if (lat > span) this._patrolDir = -1;
      else if (lat < -span) this._patrolDir = 1;
      // correção de profundidade: perto demais da linha → abre mais do vento
      const depthErr = vDot(vSub(b.pos, anchor), up);
      const open = 100 + clamp(depthErr * 3, -25, 30);
      target = normAng(twd + this._patrolDir * open * DEG);
      this._steerTo(target, dt, 0.9);
      // meio despotencializado: anda, mas não dispara. A folga é uma TAXA
      // contra o alvo do autoSheet (+0,12/frame saturava a escota em 100%
      // solta e o barco parava de vez, caindo em recuperação)
      this._autoSheet(dt, 1);
      b.sheet = clamp(b.sheet + 0.30 * dt, 0, 0.95);
    } else {
      // APROXIMAÇÃO: cingir p/ o ponto na linha a POTÊNCIA TOTAL. Freio só
      // se for chegar muito cedo — a pairada na linha absorve a sobra de
      // tempo. Qualquer freada custa ~5 s de re-aceleração: era o freio
      // "esperto" (ETA com velocidade cheia num caminho diagonal) que fazia
      // a frota inteira largar 60-90 s atrasada.
      target = this._sailableHeadingTo(lineP, twd);
      this._steerTo(target, dt, 1);
      const req = dist / Math.max(t, 0.5);       // m/s médios necessários
      if (t > 12 && req < vmc * 0.55) b.sheet = approach(b.sheet, 0.75, dt, 0.5);
      else this._autoSheet(dt, 1.2);
    }
    // desvio de outros barcos mesmo na pré-largada
    const avoid = this._avoidBoats(b.heading, game, dt);
    if (Math.abs(angDiff(avoid, b.heading)) > 5 * DEG) this._steerTo(avoid, dt, 1.2);
  }

  // ---- perna de contravento ----
  _upwind(bearing, distMark, twd, dt, game) {
    const b = this.boat, race = game.race;
    this.tackTimer -= dt;
    const twaOpt = this.upwindTwa;
    const stbdHdg = normAng(twd - twaOpt); // amurado a boreste (vento por BE)
    const portHdg = normAng(twd + twaOpt);
    const onStbd = b.tack === 'starboard';
    const curHdg = onStbd ? stbdHdg : portHdg;
    const othHdg = onStbd ? portHdg : stbdHdg;

    // laylines: ângulo até a marca em relação ao vento.
    // brgWind > +twaOpt: a marca já é buscável cingindo amurado a BOMBORDO
    // (quem está a boreste deve virar); simétrico p/ o outro lado.
    const brgWind = angDiff(bearing, twd); // >0: marca à direita do eixo do vento
    // passou da marca sem contorná-la (ficou p/ trás/sotavento): as laylines
    // não fazem sentido — volta direto (sem isso o barco escorregava 30 m
    // por fora da marca e cingia p/ SEMPRE mar afora, DNF garantido)
    if (Math.abs(brgWind) > 110 * DEG) return bearing;
    const layFromStbd = brgWind > twaOpt * 0.92;
    const layFromPort = brgWind < -twaOpt * 0.92;

    // shift: positivo = vento girou p/ a direita da média
    const shift = angDiff(b.localWindDir, this.shiftMemory);
    // amurado a boreste, refugada = vento girando p/ a esquerda (shift<0)
    const headerThresh = lerp(9, 5, this.skill) * DEG;
    const headed = onStbd ? shift < -headerThresh : shift > headerThresh;

    // vento sujo persistente → virar
    if (b.dirtyAirTurb > 0.25) this.dirtyTimer += dt; else this.dirtyTimer = 0;

    let wantTack = false;
    if (onStbd && layFromStbd) wantTack = true;
    if (!onStbd && layFromPort) wantTack = true;
    // refugada: vira, a menos que a virada me jogue além da outra layline
    if (headed && !((onStbd && layFromPort) || (!onStbd && layFromStbd))) wantTack = true;
    if (this.dirtyTimer > 4 + 6 * (1 - this.skill)) { wantTack = true; this.dirtyTimer = 0; }
    // perto da marca: aproxima pela layline de boreste (chega com direito de rota)
    if (distMark < 60 && !onStbd && brgWind < -twaOpt * 0.7) wantTack = true;

    if (wantTack && this.tackTimer <= 0 && b.speed > 0.9) {
      this.tackTimer = lerp(18, 9, this.skill) + this.rng() * 6;
      this.dirtyTimer = 0;
      this._tackTarget = othHdg;   // compromete a virada até completar
      return othHdg;
    }
    return curHdg;
  }

  // ---- perna de popa ----
  _downwind(bearing, distMark, twd, dt, game) {
    const b = this.boat;
    this.tackTimer -= dt;
    const twaOpt = this.downTwa;
    const stbdHdg = normAng(twd - twaOpt);
    const portHdg = normAng(twd + twaOpt);
    const onStbd = b.tack === 'starboard';
    const curHdg = onStbd ? stbdHdg : portHdg;
    const othHdg = onStbd ? portHdg : stbdHdg;
    // escolhe o bordo que aponta mais perto da marca
    const eCur = Math.abs(angDiff(bearing, curHdg));
    const eOth = Math.abs(angDiff(bearing, othHdg));
    if (eOth + 12 * DEG < eCur && this.tackTimer <= 0) {
      this.tackTimer = lerp(16, 8, this.skill) + this.rng() * 5;
      this._tackTarget = othHdg;   // compromete o jibe
      return othHdg;
    }
    // reta final: mira a marca
    if (distMark < 45) return bearing;
    return curHdg;
  }

  // ---- prevenção de colisão conforme regras de rota ----
  // compromete-se com um lado de desvio por ~1 s p/ não ficar ziguezagueando
  _avoidBoats(target, game, dt) {
    const b = this.boat;
    let result = target;
    let worst = null, worstD = 1e9, worstTcpa = 0;
    for (const o of game.boats) {
      if (o === b || o.capsized) continue;
      // ainda não larguei: barcos lentos são só obstáculos, não ameaças
      if (this._ignoreSlowDodge && o.speed < 1.3) continue;
      const rel = vSub(o.pos, b.pos);
      const d = vLen(rel);
      if (d > OPTI.LOA * 8) continue;
      // tempo de máxima aproximação (horizonte de 10 s: decide CEDO)
      const rv = vSub(o.vel, b.vel);
      const rv2 = vDot(rv, rv);
      const tcpa = rv2 > 0.01 ? clamp(-vDot(rel, rv) / rv2, 0, 10) : 0;
      const pB = vAdd(b.pos, vScale(b.vel, tcpa));
      const pO = vAdd(o.pos, vScale(o.vel, tcpa));
      const dcpa = vDist(pB, pO);
      if (dcpa > OPTI.LOA * 1.8) continue;
      if (!Race.mustKeepClear(b, o)) continue;
      if (d < worstD) { worstD = d; worst = o; worstTcpa = tcpa; }
    }
    if (this._dodgeT > 0) this._dodgeT -= dt;
    if (!worst) return result;

    // BP contra BE no contravento: se não dá p/ cruzar com folga, a manobra
    // de velejador é CAMBAR p/ boreste (vira com direitos) — só arriba p/
    // passar por popa quando estiver sem velocidade p/ virar
    const upwindCross = b.tack === 'port' && worst.tack === 'starboard' &&
      Math.abs(b.twa) < 70 * DEG && Math.abs(worst.twa) < 70 * DEG;
    if (upwindCross && b.speed > 1.2 && worstTcpa > 2.5 &&
        this._tackTarget === null) {
      this.tackTimer = Math.max(this.tackTimer, 4); // não desvira logo em seguida
      this._tackTarget = normAng(b.localWindDir - Math.abs(b.twa));
      return this._tackTarget;
    }

    if (this._dodgeT <= 0) {
      // escolhe o lado uma vez: arribar por trás do outro barco (preferência)
      const bearingToO = vecCompass(vSub(worst.pos, b.pos));
      this._dodgeSide = Math.sign(angDiff(bearingToO, b.heading)) || 1;
      this._dodgeT = 1.0;
    }
    const dodge = clamp((OPTI.LOA * 5 - worstD) / (OPTI.LOA * 5), 0, 1);
    result = normAng(target - this._dodgeSide * dodge * 55 * DEG);
    // NUNCA desviar p/ dentro da zona morta: quem se desvia ARRIBA
    // (passa por popa), não orça até parar no vento
    const rTwa = angDiff(b.localWindDir, result);
    if (Math.abs(rTwa) < this.upwindTwa * 0.9) {
      const s = Math.sign(b.twa || 1);
      result = normAng(b.localWindDir - s * (this.upwindTwa + dodge * 30 * DEG));
    }
    return result;
  }
}
