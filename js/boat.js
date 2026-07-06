// boat.js — física do Optimist
//
// Modelo de forças (não é "trilho"): a cada passo calculamos
//   vento aparente = vento verdadeiro - velocidade do barco (vetores)
//   sustentação e arrasto da vela em função do ângulo de ataque
//   decomposição em força propulsora (avante) e força lateral (adernagem/deriva)
//   arrasto do casco anisotrópico (bolina segura o través) + "muro" da
//   velocidade de casco (Fr ~ 0.4) + arrasto de leme
//   adernagem quase-estática: momento da vela vs. escora do velejador
//
// Regulagens (0..1):
//   sheet  — escota: define o ângulo máximo da retranca (0 = caçada no meio, 1 = solta 90°)
//   sprit  — tensão do esprit (amantilho): controla a torção/abertura da valuma alta.
//            Solta demais = topo abre e perde força; caçada demais = valuma fechada,
//            vinco diagonal, mais potência e mais adernagem.
//   depth  — profundidade da vela (burro + esteira): vela cheia (1) = potência p/
//            vento fraco e popa; vela plana (0) = menos adernagem p/ vento forte.
//   cbTurns — contraburro (0..5 voltas, só inteiras): segura a retranca no mastro
//            p/ o burro caçado não tensionar a testa quando você só quer fechar
//            a valuma. Poucas voltas p/ o burro atual = testa repuxada (vinco
//            vertical, draft avante); voltas demais = testa frouxa (rugas).

// ---------- Constantes do Optimist (regras da classe IODA) ----------
const OPTI = {
  LOA: 2.31,          // comprimento (m)
  BEAM: 1.13,         // boca (m)
  HULL_MASS: 35,      // casco mínimo (kg)
  RIG_MASS: 10,       // mastro+retranca+esprit+vela+bolina+leme (kg)
  SAIL_AREA: 3.3,     // área vélica (m²)
  HULL_SPEED: 1.90,   // ~3.7 nós (1.25*sqrt(LWL))
  CE_HEIGHT: 1.15,    // altura do centro de esforço da vela (m)
  ZONE: 3 * 2.31,     // zona da marca = 3 comprimentos (regra 18)
};

const RHO_AIR = 1.225;

class Boat {
  constructor(opts) {
    this.name = opts.name;
    this.isPlayer = !!opts.isPlayer;
    this.hue = opts.hue !== undefined ? opts.hue : 0;
    this.sailNum = opts.sailNum || 'BRA 1';
    this.crewMass = opts.crewMass || 42;   // velejador (30-50 kg)

    // estado físico
    this.pos = { x: opts.x || 0, y: opts.y || 0 };
    this.vel = { x: 0, y: 0 };
    this.heading = opts.heading || 0;      // bússola, rad
    this.yawRate = 0;
    this.heel = 0;                          // rad, sempre >= 0 (lado é sailSide)
    this.sailSide = opts.sailSide || 1;    // +1 retranca a boreste, -1 a bombordo
    this.speed = 0;                         // módulo avante (m/s), cacheado p/ HUD

    // controles
    this.rudder = 0;        // -1 (todo bombordo) .. +1 (todo boreste)
    this.sheet = 0.5;       // escota: 0 = caçada no meio, 1 = solta 90°
    this.sprit = 0.6;       // espicha: 1 = caçada (valuma alta fechada)
    this.outhaul = 0.4;     // esteira: 1 = caçada (pé plano), 0 = solta (pé fundo)
    this.vang = 0.4;        // burro: 1 = caçado (valuma presa c/ escota aberta)
    this.cbTurns = 2;       // contraburro: voltas (0 = todo solto .. 5 = máximo)
    this.board = 1;         // bolina: 1 = toda baixada, 0 = erguida
    this.hike = 0.5;        // escora: 0 = peso a sotavento, 0.5 = na borda, 1 = máx
    this.depth = 0.6;       // derivado: barriga total da vela (p/ render)
    this.twist = 0.3;       // derivado: abertura da valuma (p/ render/tela R)
    this.leech = 0.5;       // derivado: tensão efetiva da valuma
    this.luffPull = 0;      // derivado: desequilíbrio burro × contraburro na testa
                            // (+ = testa repuxada, - = testa frouxa)

    // derivados p/ render e táticas
    this.awa = 0;           // ângulo do vento aparente na proa, assinado (rad)
    this.aws = 0;
    this.twa = 0;           // ângulo do vento verdadeiro na proa, assinado
    this.tws = 0;
    this.localWindDir = 0;
    this.apparentFlowDir = 0; // p/ onde sopra o aparente (sombra de vento)
    this.boomAngle = 0;     // ângulo real da retranca (rad, assinado: + = boreste)
    this.luffing = false;
    this.stalled = false;
    this.dirtyAirTurb = 0;
    this.trimEff = 1;       // qualidade da regulagem esprit+profundidade (0..1)
    this.heelRatio = 0;     // momento adernador / momento máximo de escora

    // eventos
    this.capsized = false;
    this.capsizeTimer = 0;
    this.inIrons = false;
    this.justTackedTimer = 0;  // >0 por ~2 s após completar virada (regra 13)
    this.gybeFlash = 0;        // animação do jibe
    this.wasHeadToWind = false;

    // regata (preenchido por race.js)
    this.race = {
      leg: 0, lapsDone: 0, finished: false, finishTime: 0, finishPos: 0,
      started: false, ocs: false, penaltyTurns: 0, penaltyRotation: 0,
      penaltyNeedTack: false, penaltyNeedGybe: false,
      lastMarkTouch: -99, dsq: false, score: 0,
      distToNext: 0, standing: 0,
    };

    this.ai = null; // controlador de IA (null = jogador)
  }

  get totalMass() { return OPTI.HULL_MASS + OPTI.RIG_MASS + this.crewMass; }

  headingVec() { return compassVec(this.heading); }

  // tack atual: 'starboard' se o vento vem por boreste (retranca a bombordo)
  get tack() { return this.twa >= 0 ? 'starboard' : 'port'; }

  // ---------- curvas aerodinâmicas da vela ----------
  // CL: 0 na vela panejando, pico ~CLmax em ~28°, estol, ~0 em 90°
  _cl(alpha, clMax, alphaStall) {
    if (alpha <= 0) return 0;
    if (alpha < alphaStall) return clMax * Math.sin((Math.PI / 2) * alpha / alphaStall);
    // pós-estol: quebra para 85% e decai como sin(2a)
    const s = Math.sin(2 * alpha) / Math.sin(2 * alphaStall);
    return Math.max(0, clMax * 0.85 * s);
  }
  _cd(alpha, cd0) {
    if (alpha <= 0) return cd0 + 0.08; // vela panejando: arrasto de flogging
    const s = Math.sin(alpha);
    return cd0 + 1.35 * s * s;
  }

  // regulagem ótima de esprit e profundidade p/ o vento e mareação atuais
  // (retorna {sprit, depth}; usado no medidor do HUD e pela IA)
  static optimalTrim(tws, twaAbs) {
    const knots = tws * MS2KN;
    const downwind = smoothstep((twaAbs * RAD - 90) / 60); // 0 upwind, 1 popa
    // profundidade-alvo do pé: fraco = cheia; forte = plana; popa mais cheia
    let depth;
    if (knots < 6) depth = 0.80;
    else if (knots < 10) depth = lerp(0.80, 0.55, (knots - 6) / 4);
    else if (knots < 15) depth = lerp(0.55, 0.30, (knots - 10) / 5);
    else depth = lerp(0.30, 0.18, clamp((knots - 15) / 8, 0, 1));
    depth = clamp(depth + downwind * 0.25, 0, 1);
    const outhaul = 1 - depth; // esteira caçada = pé plano
    // espicha: fraco = um pouco solta (twist ajuda o fluxo), médio = caçada (sem
    // vinco), forte no contravento = solta de novo (despeja a valuma alta);
    // popa = caçada
    let sprit;
    if (knots < 6) sprit = 0.45;
    else if (knots < 12) sprit = lerp(0.45, 0.70, (knots - 6) / 6);
    else sprit = lerp(0.70, 0.35, clamp((knots - 12) / 8, 0, 1));
    sprit = lerp(sprit, 0.75, downwind);
    // burro: no contravento a escota já fecha a valuma (burro leve; máximo só
    // p/ despotencializar no vento forte); na popa é ele que segura a retranca
    let vang;
    if (knots < 8) vang = 0.20;
    else vang = lerp(0.20, 0.85, clamp((knots - 8) / 8, 0, 1));
    vang = lerp(vang, clamp(0.55 + knots * 0.015, 0.55, 0.85), downwind);
    // contraburro: voltas suficientes p/ o burro atual não repuxar a testa
    const cb = clamp(Math.round(vang * 5), 0, 5);
    return { sprit, outhaul, vang, cb };
  }

  /**
   * Um passo de física.
   * @param dt     passo (s)
   * @param wind   WindField
   * @param boats  todos os barcos (p/ vento sujo)
   */
  update(dt, wind, boats) {
    // ---- vento local (com sombra dos outros barcos) ----
    const w = wind.sample(this.pos.x, this.pos.y);
    const dirty = WindField.dirtyAir(this.pos.x, this.pos.y, boats, this);
    const twSpeed = w.speed * dirty.factor;
    this.dirtyAirTurb = dirty.turb;
    this.localWindDir = w.dir;
    this.tws = twSpeed;
    const twVec = vScale(w.vec, dirty.factor);

    // ---- vento aparente ----
    const awVec = vSub(twVec, this.vel);
    this.aws = vLen(awVec);
    const awFromDir = normAng(vecCompass(awVec) + Math.PI); // de onde vem
    this.apparentFlowDir = vecCompass(awVec);
    this.awa = angDiff(awFromDir, this.heading);            // + = vento por boreste
    this.twa = angDiff(w.dir, this.heading);

    // ---- virada em roda (jibe): a retranca troca de lado quando o aparente
    // cruza a popa ----
    const awaAbs = Math.abs(this.awa);
    const windSide = this.awa >= 0 ? 1 : -1;    // lado de onde vem o vento
    const leewardSide = -windSide;
    if (this.sailSide !== leewardSide) {
      if (awaAbs < 80 * DEG) {
        // vento à frente do través: a vela simplesmente sopra p/ sotavento
        // (virada por davante ou vela que estava "aback")
        this.sailSide = leewardSide;
      } else if (awaAbs > 155 * DEG) {
        this.sailSide = leewardSide;            // JIBE!
        this.gybeFlash = 1;
        // chicotada de adernagem proporcional ao vento
        this.heel += clamp(this.tws * 0.045, 0.05, 0.5);
      }
    }

    // ---- regra 13: detectar passagem por davante (proa no olho do vento) ----
    if (awaAbs < 12 * DEG && this.speed > 0.2) this.wasHeadToWind = true;
    if (this.wasHeadToWind && Math.abs(this.twa) > 38 * DEG) {
      this.wasHeadToWind = false;
      this.justTackedTimer = 1.5;
    }
    if (this.justTackedTimer > 0) this.justTackedTimer -= dt;

    // ---- capotagem: barco parado de borco ----
    if (this.capsized) {
      this.capsizeTimer -= dt;
      this.vel = vScale(this.vel, Math.exp(-dt * 1.5));
      this.pos = vAdd(this.pos, vScale(this.vel, dt));
      this.speed = vLen(this.vel);
      this.yawRate = 0;
      if (this.capsizeTimer <= 0) {
        this.capsized = false;
        this.heel = 0.15;
        // desvira aproado ao través do vento
        this.heading = normAng(this.localWindDir + windSide * Math.PI / 2);
      }
      return;
    }

    // ---- ângulo da retranca e ângulo de ataque ----
    // A escota limita a abertura; a vela "quer" alinhar com o aparente.
    const maxBoom = lerp(8 * DEG, 90 * DEG, this.sheet); // caçado máx ~8°
    const desiredBoom = clamp(awaAbs, 0, maxBoom);       // abre até lavar
    this.boomAngle = this.sailSide * (this.sailSide === leewardSide ? desiredBoom : maxBoom);
    let alpha = awaAbs - Math.abs(this.boomAngle);       // ângulo de ataque
    if (this.sailSide !== leewardSide) {
      // vela "aback" (lado de barlavento): by the lee ainda gera força;
      // de orça, a vela fica pressionada contra o mastro — sem sustentação útil
      alpha = awaAbs > 90 * DEG ? awaAbs - maxBoom : 0;
    }

    // ---- forma da vela a partir das regulagens ----
    // barriga: esteira solta = pé fundo (potência)
    const camber = clamp(1 - 0.82 * this.outhaul, 0.12, 1);
    this.depth = camber;
    // tensão efetiva da valuma: no contravento a ESCOTA caçada fecha a valuma;
    // com escota aberta (popa/largo) quem segura é o BURRO
    const sheetLeech = (1 - this.sheet) * clamp(1 - awaAbs / (110 * DEG), 0, 1);
    this.leech = clamp(Math.max(this.vang, sheetLeech * 1.1), 0, 1);
    // twist: topo abre com espicha solta, meio abre com valuma solta
    this.twist = clamp(0.55 * (1 - this.sprit) + 0.45 * (1 - this.leech), 0, 1);
    // vinco diagonal: espicha solta sob pressão (perde fluxo, arrasta)
    const crease = Math.max(0, 0.5 - this.sprit) * clamp(this.aws / 6, 0, 1);
    // testa: o burro caçado puxa a retranca p/ baixo e repuxa a testa; o
    // contraburro segura a retranca no mastro e cancela esse repuxo
    this.luffPull = this.vang - this.cbTurns / 5;

    // afinação fina em torno do ótimo (mantém "regulagem certa = veloz")
    const opt = Boat.optimalTrim(this.tws, awaAbs);
    const dS = this.sprit - opt.sprit, dO = this.outhaul - opt.outhaul,
          dV = this.vang - opt.vang, dL = this.luffPull;
    this.trimEff = clamp(1 - 0.30 * dS * dS - 0.42 * dO * dO - 0.22 * dV * dV -
                         0.18 * dL * dL, 0.55, 1);

    // potência: barriga dá CL; twist despeja (mais banda do que potência)
    const clMax = (1.12 + 0.52 * camber) * (1 - 0.30 * this.twist) * this.trimEff;
    const cd0 = 0.055 + 0.05 * camber + 0.06 * crease;
    const alphaStall = (25 + 6 * camber) * DEG;

    // turbulência do vento sujo degrada o fluxo
    const turbPenalty = 1 - 0.25 * this.dirtyAirTurb;

    this.luffing = alpha < 4 * DEG && awaAbs < 140 * DEG;
    this.stalled = alpha > alphaStall * 1.25 && awaAbs < 120 * DEG;

    const q = 0.5 * RHO_AIR * OPTI.SAIL_AREA * this.aws * this.aws;
    const CL = this._cl(alpha, clMax, alphaStall) * turbPenalty;
    const CD = this._cd(alpha, cd0);
    const Lf = q * CL, Df = q * CD;

    // decomposição no referencial do barco (beta = |AWA|)
    const sb = Math.sin(awaAbs), cb = Math.cos(awaAbs);
    let fFwd = Lf * sb - Df * cb;           // propulsão
    let fLat = -windSide * (Lf * cb + Df * sb); // empurra p/ sotavento

    // adernagem reduz a projeção útil da vela
    fFwd *= Math.pow(Math.max(Math.cos(this.heel), 0.05), 1.3);

    // ---- adernagem quase-estática ----
    // twist despeja a parte ALTA da vela: o braço do centro de esforço cai
    const ceArm = OPTI.CE_HEIGHT * (1 - 0.22 * this.twist);
    const heelMoment = Math.abs(fLat) * ceArm * Math.cos(this.heel);
    // escora: braço do velejador depende da posição (hike):
    //   0 = peso a sotavento, 0.5 = sentado na borda, 1 = escora máxima
    const lever = lerp(-0.14, 0.58, this.hike);
    const rightMax = this.crewMass * 9.81 * Math.max(lever, 0.03) +
                     OPTI.HULL_MASS * 9.81 * 0.10;
    this.heelRatio = heelMoment / rightMax;
    let heelTarget = 0.62 * Math.pow(clamp(this.heelRatio, 0, 1.6), 1.4); // rad
    // peso a sotavento inclina o barco de propósito (técnica de vento fraco)
    heelTarget += clamp(-lever, 0, 0.14) / 0.14 * 16 * DEG;
    // na popa com pouco vento, leve banda p/ barlavento é o certo (reduz molhada);
    // aqui só zeramos a adernagem
    this.heel = clamp(approach(this.heel, heelTarget, dt, 0.7), 0, 1.35);
    if (this.gybeFlash > 0) this.gybeFlash -= dt * 2;

    // capotagem: momento muito acima da escora por tempo demais
    if (this.heelRatio > 1.35 || this.heel > 55 * DEG) {
      this._capsizeAccum = (this._capsizeAccum || 0) + dt;
      if (this._capsizeAccum > 0.9) {
        this.capsized = true;
        this.capsizeTimer = 8 + this.crewMass * 0.15 + Math.random() * 5;
        this._capsizeAccum = 0;
        return;
      }
    } else this._capsizeAccum = Math.max(0, (this._capsizeAccum || 0) - dt * 2);

    // ---- hidrodinâmica ----
    const hd = this.headingVec();
    const lat = { x: -hd.y, y: hd.x };
    const u = vDot(this.vel, hd);     // velocidade avante
    const wv = vDot(this.vel, lat);   // velocidade lateral (deriva)

    // arrasto avante: atrito + muro de onda perto da velocidade de casco.
    // A sotavento (popa/largo) o muro é mais alto: surf em rajada.
    const surfBonus = smoothstep((awaAbs * RAD - 100) / 60) * 0.35;
    const vh = OPTI.HULL_SPEED * (1 + surfBonus);
    const frw = Math.abs(u) / vh;
    let cFwd = 7.5 * (1 + 2.6 * Math.pow(frw, 6)) * (1 - 0.05 * (1 - this.board));
    if (u < 0) cFwd *= 4.5; // de ré o espelho de popa arrasta muito
    fFwd -= cFwd * u * Math.abs(u);
    // arrasto do leme
    fFwd -= 6.0 * this.rudder * this.rudder * u * Math.abs(u);

    // lateral: bolina segura (estol da bolina se a deriva ficar grande)
    const leewayRatio = Math.abs(wv) / Math.max(Math.abs(u), 0.3);
    const boardStall = leewayRatio > 0.22 ? 0.35 : 1.0;
    // bolina erguida (popa): menos área molhada, muito menos apoio lateral
    const cLat = 420 * boardStall * (0.10 + 0.90 * this.board);
    fLat -= cLat * wv * Math.abs(wv) + 60 * wv;

    // ---- integração (Euler semi-implícito) ----
    const m = this.totalMass;
    const acc = vAdd(vScale(hd, fFwd / m), vScale(lat, fLat / m));
    this.vel = vAdd(this.vel, vScale(acc, dt));
    this.pos = vAdd(this.pos, vScale(this.vel, dt));
    this.speed = vDot(this.vel, hd);

    // ---- guinada ----
    // leme: autoridade cresce com v²; ré inverte; barco parado quase não gira
    const uEff = Math.max(Math.abs(u), 0.28) * Math.sign(u || 1);
    let yawM = 26 * this.rudder * uEff * Math.abs(uEff); // leme + = guina p/ boreste
    // helm de barlavento: vela potente tende a orçar (CE atrás do CLR)
    yawM += windSide * Math.abs(fLat) * 0.06 * (0.4 + this.heel);
    // windage: barco lento aproado ao vento tem a proa soprada p/ sotavento
    // (é assim que se sai do "in irons" de verdade)
    if (this.speed < 0.7 && Math.abs(this.twa) < 75 * DEG) {
      const fallOff = clamp((0.7 - this.speed) / 0.7, 0, 1) *
                      clamp(1 - Math.abs(this.twa) / (75 * DEG), 0, 1);
      // lado com histerese: perto do zero a proa oscila e sign(twa) trocaria
      // a cada frame, cancelando o torque (barco vira "dardo de ré" estável)
      if (Math.abs(this.twa) > 8 * DEG) this._fallSide = Math.sign(this.twa);
      const side = this._fallSide || this.sailSide;
      yawM -= side * fallOff * (1.4 + this.tws * 0.8);
    }
    // amortecimento: casco chato + bolina matam o giro assim que o leme
    // centra (dinghy responde na hora, não tem inércia de quilhado).
    // É hidrodinâmico: forte com seguimento, quase nulo parado — senão o
    // barco parado não consegue nem cair p/ sotavento.
    const yawDampLin = 12 + 43 * Math.min(Math.abs(u) / 1.2, 1);
    yawM -= 6 * this.yawRate * Math.abs(this.yawRate) + yawDampLin * this.yawRate;
    const Iz = 22;
    this.yawRate += (yawM / Iz) * dt;
    this.heading = normAng(this.heading + this.yawRate * dt);

    // ---- na proa do vento sem seguimento: "in irons" ----
    this.inIrons = awaAbs < 35 * DEG && this.speed < 0.35;
  }
}
