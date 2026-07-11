// main.js — loop do jogo, entrada, HUD, menus e série de regatas

const AI_NAMES = ['Marina', 'Pedro', 'Sofia', 'Lucas', 'Alice', 'Gabriel', 'Laura', 'Rafa', 'Bia'];

class Game {
  constructor() {
    this.canvas = document.getElementById('sea');
    this.renderer = new Renderer(this.canvas);
    this.state = 'menu';       // menu | race | results | seriesEnd
    this.boats = [];
    this.player = null;
    this.race = null;
    this.wind = null;
    this.raceIndex = 0;
    this.seriesScores = new Map(); // name -> [pts...]
    this.timeScale = 1;
    this.paused = false;
    this.muted = false;
    this.keys = {};
    this.autoTackTarget = null;
    this.lastSheetKeyT = -99;
    this.simTime = 0;
    this.windTrendSlow = null;

    this.cfg = {
      name: 'VOCÊ',
      windKn: 10, stability: 'normal', course: 'trap', beat: 220, laps: 1,
      rivals: 5, prestart: 180, flag: 'P', races: 3, crew: 42,
      hints: true, sheetAssist: false,
    };

    // modo celular: tela de toque → sliders de leme/escota + escora e
    // bolina automáticas ("?touch=1" força, p/ testar no desktop)
    this.isTouch = matchMedia('(pointer: coarse)').matches ||
      location.search.indexOf('touch=1') >= 0;
    if (this.isTouch) document.body.classList.add('touch');
    this.touchRudder = null;   // posição do slider de leme (null = solto)

    this._audio = null;
    this._bindUI();
    this._bindKeys();
    this._bindTouch();
    window.addEventListener('resize', () => this.renderer.resize());
    this.renderer.resize();

    this._last = performance.now();
    requestAnimationFrame(t => this._frame(t));
  }

  // ---------------- áudio (buzina do comitê) ----------------
  _horn(long) {
    if (this.muted) return;
    if (!this._audio) this._audio = new (window.AudioContext || window.webkitAudioContext)();
    const ctx = this._audio;
    // iOS: o contexto nasce suspenso até um gesto do usuário
    if (ctx.state === 'suspended') ctx.resume();
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sawtooth'; o.frequency.value = 220;
    g.gain.setValueAtTime(0.12, ctx.currentTime);
    const dur = long ? 1.1 : 0.55;
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    o.connect(g); g.connect(ctx.destination);
    o.start(); o.stop(ctx.currentTime + dur);
  }

  // ---------------- montagem de uma regata ----------------
  startRace() {
    const cfg = this.cfg;
    const seed = (Date.now() % 1e9) + this.raceIndex * 7919;
    const rng = makeRng(seed);

    // barcos
    this.boats = [];
    this.player = new Boat({
      name: cfg.name, isPlayer: true, hue: 48, sailNum: 'BRA 100', crewMass: cfg.crew,
    });
    this.boats.push(this.player);
    // adversários não usam o nome do jogador
    const aiPool = AI_NAMES.filter(n => n.toLowerCase() !== cfg.name.toLowerCase());
    for (let i = 0; i < cfg.rivals; i++) {
      const b = new Boat({
        name: aiPool[i % aiPool.length],
        hue: (i * 47 + 190) % 360,
        sailNum: 'BRA ' + (101 + i),
        crewMass: 34 + rng() * 16,
      });
      b.ai = new AIController(b, 0.62 + rng() * 0.34, makeRng(seed + i + 1));
      // espalha os pontos preferidos de largada ao longo da linha
      b.ai.lineFrac = clamp((i + 0.7 + rng() * 0.5) / (cfg.rivals + 1.5), 0.1, 0.9);
      this.boats.push(b);
    }

    // vento
    const stab = {
      estavel: { amp: 5 * DEG, period: 420 },
      normal: { amp: 11 * DEG, period: 260 },
      instavel: { amp: 17 * DEG, period: 160 },
    }[cfg.stability];
    const beat = cfg.beat;
    this.wind = new WindField({
      baseDir: (rng() - 0.5) * 30 * DEG,
      baseSpeed: cfg.windKn * KN * (0.92 + rng() * 0.16),
      oscAmp: stab.amp, oscPeriod: stab.period,
      persistentShift: (rng() - 0.5) * (cfg.stability === 'instavel' ? 24 : 12) * DEG,
      raceDuration: 900,
      area: { x0: -beat * 1.2, y0: -beat * 1.6, x1: beat * 1.2, y1: 250 },
      rng,
    });
    for (let i = 0; i < 200; i++) this.wind.update(0.5); // aquecer o campo

    this.race = new Race({
      courseType: cfg.course, beatLength: beat, laps: cfg.laps,
      boats: this.boats, wind: this.wind,
      prestartSecs: cfg.prestart, flagMode: cfg.flag, rng,
    });

    this.state = 'race';
    this.simTime = 0;
    this.windTrendSlow = null;
    this.autoTackTarget = null;
    this.sailScreen = false;
    document.getElementById('sailscreen').style.display = 'none';
    this.renderer.cam.x = this.player.pos.x;
    this.renderer.cam.y = this.player.pos.y;
    document.getElementById('menu').style.display = 'none';
    document.getElementById('briefing').style.display = 'none';
    document.getElementById('menu-options').style.display = 'none';
    document.getElementById('results').style.display = 'none';
    document.getElementById('hud').style.display = 'block';
    this.race.msg('Regata ' + (this.raceIndex + 1) + ' de ' + cfg.races +
      ' — sequência de largada em andamento', 'info');
  }

  // ---------------- entrada ----------------
  _bindKeys() {
    window.addEventListener('keydown', e => {
      if (e.key === 'Tab') e.preventDefault();
      this.keys[e.key.toLowerCase()] = true;
      if (this.state !== 'race') {
        if (e.key === 'Enter') this._advanceScreens();
        return;
      }
      switch (e.key.toLowerCase()) {
        case 'e': if (!this.sailScreen) this._autoTack(); break;
        case 'r': this._toggleSailScreen(); break;
        // contraburro: regulagem discreta, uma volta por toque (sem repeat)
        case 't': if (this.sailScreen && !e.repeat) this._cbStep(1); break;
        case 'g': if (this.sailScreen && !e.repeat) this._cbStep(-1); break;
        case 'l': this.renderer.showLaylines = !this.renderer.showLaylines; break;
        case 'z': this.renderer.showZones = !this.renderer.showZones; break;
        case 'd': if (!this.sailScreen) this.cfg.hints = !this.cfg.hints; break;
        case 'x':
          this.timeScale = this.timeScale >= 4 ? 1 : this.timeScale * 2;
          this.race.msg('Velocidade do tempo: ' + this.timeScale + 'x', 'info');
          break;
        case 'p': case 'escape': this.paused = !this.paused; break;
        case 'm': this.muted = !this.muted; break;
        case 'h': case 'f1':
          e.preventDefault();
          const h = document.getElementById('help');
          h.style.display = h.style.display === 'block' ? 'none' : 'block';
          break;
        case '+': case '=': this.renderer.cam.zoom = clamp(this.renderer.cam.zoom * 1.2, 1.8, 26); break;
        case '-': this.renderer.cam.zoom = clamp(this.renderer.cam.zoom / 1.2, 1.8, 26); break;
        case 'enter':
          if (this.race.phase === 'done' ||
              (this.player.race.finished && this.race.phase === 'racing')) this._endRace();
          break;
      }
    });
    window.addEventListener('keyup', e => { this.keys[e.key.toLowerCase()] = false; });
    this.canvas.addEventListener('wheel', e => {
      e.preventDefault();
      const f = e.deltaY < 0 ? 1.1 : 1 / 1.1;
      this.renderer.cam.zoom = clamp(this.renderer.cam.zoom * f, 1.8, 26);
    }, { passive: false });
  }

  // ---------------- controles de toque (celular) ----------------
  _bindTouch() {
    const $ = id => document.getElementById(id);

    // slider de leme: arrasta p/ os lados, solta e a cana centra
    const tiller = $('tiller'), tknob = $('tiller-knob');
    let tillerDrag = false;
    const setRud = clientX => {
      const r = tiller.getBoundingClientRect();
      const half = r.width / 2 - 26;
      const v = clamp((clientX - (r.left + r.width / 2)) / half, -1, 1);
      this.touchRudder = v;
      tknob.style.left = 'calc(50% + ' + (v * half).toFixed(0) + 'px)';
    };
    tiller.addEventListener('pointerdown', e => {
      e.preventDefault();
      tillerDrag = true;
      setRud(e.clientX);
      try { tiller.setPointerCapture(e.pointerId); } catch (_) {}
    });
    tiller.addEventListener('pointermove', e => { if (tillerDrag) setRud(e.clientX); });
    const tillerRelease = () => {
      tillerDrag = false;
      this.touchRudder = null;              // mola: cana volta ao centro
      tknob.style.left = '50%';
    };
    tiller.addEventListener('pointerup', tillerRelease);
    tiller.addEventListener('pointercancel', tillerRelease);

    // slider de escota: posição direta (cima = caçada, baixo = solta)
    const sheet = $('sheet-ctl'), sknob = $('sheet-knob');
    this._sheetDragging = false;
    const setSheet = clientY => {
      if (!this.player) return;
      const r = sheet.getBoundingClientRect();
      const v = clamp((clientY - r.top - 26) / (r.height - 52), 0, 1);
      this.player.sheet = v;
      this.lastSheetKeyT = this.simTime;
    };
    sheet.addEventListener('pointerdown', e => {
      e.preventDefault();
      this._sheetDragging = true;
      setSheet(e.clientY);
      try { sheet.setPointerCapture(e.pointerId); } catch (_) {}
    });
    sheet.addEventListener('pointermove', e => { if (this._sheetDragging) setSheet(e.clientY); });
    sheet.addEventListener('pointerup', () => this._sheetDragging = false);
    sheet.addEventListener('pointercancel', () => this._sheetDragging = false);
    this._sheetKnob = sknob;

    // botões
    $('tb-tack').addEventListener('click', () => {
      if (this.state === 'race' && !this.sailScreen) this._autoTack();
    });
    $('tb-sail').addEventListener('click', () => {
      if (this.state === 'race') this._toggleSailScreen();
    });
    $('tb-time').addEventListener('click', () => {
      if (this.state !== 'race') return;
      this.timeScale = this.timeScale >= 4 ? 1 : this.timeScale * 2;
      $('tb-time').textContent = '⏩ ' + this.timeScale + '×';
    });
    $('tb-pause').addEventListener('click', () => {
      if (this.state === 'race') this.paused = !this.paused;
    });

    // pinça = zoom no canvas do mar
    let pinchD = null;
    const dist2 = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    this.canvas.addEventListener('touchstart', e => {
      if (e.touches.length === 2) pinchD = dist2(e.touches);
    }, { passive: true });
    this.canvas.addEventListener('touchmove', e => {
      if (e.touches.length === 2 && pinchD) {
        e.preventDefault();
        const d = dist2(e.touches);
        this.renderer.cam.zoom = clamp(this.renderer.cam.zoom * d / pinchD, 1.8, 26);
        pinchD = d;
      }
    }, { passive: false });
    this.canvas.addEventListener('touchend', () => pinchD = null);

    // tela R: termômetros arrastáveis (toque OU mouse) — espicha/esteira/burro
    const bindBar = (barId, set) => {
      const bar = $(barId + '-fill').parentElement;
      let drag = false;
      const apply = clientY => {
        if (!this.player) return;
        const r = bar.getBoundingClientRect();
        set(this.player, clamp(1 - (clientY - r.top) / r.height, 0, 1));
      };
      bar.addEventListener('pointerdown', e => {
        e.preventDefault(); drag = true;
        apply(e.clientY);
        try { bar.setPointerCapture(e.pointerId); } catch (_) {}
      });
      bar.addEventListener('pointermove', e => { if (drag) apply(e.clientY); });
      bar.addEventListener('pointerup', () => drag = false);
      bar.addEventListener('pointercancel', () => drag = false);
    };
    bindBar('sail-sprit', (b, v) => b.sprit = v);
    bindBar('sail-out', (b, v) => b.outhaul = v);
    bindBar('sail-vang', (b, v) => b.vang = v);
  }

  _autoTack() {
    // vira por davante (ou jibe) espelhando o TWA atual.
    // twa = twd − proa, logo a proa atual é twd − twa e a espelhada é
    // twd + twa (com o sinal errado o "alvo" era a própria proa: a tecla
    // E não fazia nada)
    const b = this.player;
    if (b.capsized) return;
    const twd = b.localWindDir;
    this.autoTackTarget = normAng(twd + b.twa);
  }

  _playerInput(dt) {
    const b = this.player;
    if (!b || b.capsized) return;
    const k = this.keys;

    // leme progressivo: toque curto = correção fina, segurando = leme a fundo
    let rudDir = 0;
    if (k['arrowleft']) rudDir -= 1;
    if (k['arrowright']) rudDir += 1;

    let rudTarget = 0;
    let manual = rudDir !== 0;
    if (rudDir !== 0) {
      if (Math.sign(this._rudHoldDir || 0) !== rudDir) this._rudHold = 0;
      this._rudHoldDir = rudDir;
      this._rudHold = Math.min((this._rudHold || 0) + dt, 1.0);
      // começa em 35% e chega a 100% depois de ~1 s segurando
      rudTarget = rudDir * (0.35 + 0.65 * smoothstep(this._rudHold / 1.0));
    } else {
      this._rudHold = 0;
    }

    // leme por toque: o slider comanda a posição da cana diretamente
    if (this.touchRudder !== null) {
      rudTarget = this.touchRudder;
      if (Math.abs(this.touchRudder) > 0.2) manual = true;
    }

    // virada automática (tecla E / botão VIRAR) tem controle total do leme
    if (this.autoTackTarget !== null) {
      const err = angDiff(this.autoTackTarget, b.heading);
      if (Math.abs(err) < 6 * DEG || manual) {
        this.autoTackTarget = null;
      } else {
        rudTarget = clamp(err * 2.5, -1, 1);
      }
    }
    b.rudder = approach(b.rudder, rudTarget, dt, rudTarget === 0 ? 0.18 : 0.13);

    // escota
    const rate = 0.55;
    if (k['arrowup']) { b.sheet = clamp(b.sheet - rate * dt, 0, 1); this.lastSheetKeyT = this.simTime; }
    if (k['arrowdown']) { b.sheet = clamp(b.sheet + rate * dt, 0, 1); this.lastSheetKeyT = this.simTime; }
    // ajudante de escota (opcional)
    if (this.cfg.sheetAssist && this.simTime - this.lastSheetKeyT > 2.5) {
      const awaAbs = Math.abs(b.awa);
      let boomWant = clamp(awaAbs - 24 * DEG, 6 * DEG, 90 * DEG);
      if (b.heelRatio > 0.95) boomWant = clamp(boomWant + (b.heelRatio - 0.95) * 80 * DEG, 6 * DEG, 90 * DEG);
      b.sheet = approach(b.sheet, clamp(boomWant / (90 * DEG), 0.05, 1), dt, 0.5);
    }

    // Q/A/W/S/E/D mudam de função conforme a tela ativa
    const trate = 0.5;
    if (this.sailScreen) {
      // tela de regulagem: espicha / esteira / burro
      if (k['q']) b.sprit = clamp(b.sprit + trate * dt, 0, 1);
      if (k['a']) b.sprit = clamp(b.sprit - trate * dt, 0, 1);
      if (k['w']) b.outhaul = clamp(b.outhaul + trate * dt, 0, 1);
      if (k['s']) b.outhaul = clamp(b.outhaul - trate * dt, 0, 1);
      if (k['e']) b.vang = clamp(b.vang + trate * dt, 0, 1);
      if (k['d']) b.vang = clamp(b.vang - trate * dt, 0, 1);
    } else {
      // cockpit: bolina (A abaixa / Q ergue) e escora (W escora / S senta)
      if (k['a']) b.board = clamp(b.board + 0.8 * dt, 0, 1);
      if (k['q']) b.board = clamp(b.board - 0.8 * dt, 0, 1);
      if (k['w']) b.hike = clamp(b.hike + 0.9 * dt, 0, 1);
      if (k['s']) b.hike = clamp(b.hike - 0.9 * dt, 0, 1);
    }

    // modo celular: escora e bolina automáticas (mesma lógica da IA) —
    // no toque o jogador cuida de leme, escota e tática
    if (this.isTouch) {
      let hikeWant = clamp(b.heelRatio * 1.15 - 0.05, 0.12, 1);
      if (Math.abs(b.twa) < 100 * DEG && b.tws > 4) hikeWant = Math.max(hikeWant, 0.6);
      b.hike = approach(b.hike, hikeWant, dt, 0.4);
      b.board = approach(b.board, Math.abs(b.twa) > 120 * DEG ? 0.2 : 1.0, dt, 1.5);
    }
  }

  _cbStep(d) {
    const b = this.player;
    if (!b || b.capsized) return;
    b.cbTurns = clamp(b.cbTurns + d, 0, 5);
  }

  _toggleSailScreen() {
    this.sailScreen = !this.sailScreen;
    document.getElementById('sailscreen').style.display =
      this.sailScreen ? 'flex' : 'none';
  }

  // ---------------- fim de regata / série ----------------
  _endRace() {
    const scores = this.race.scores();
    for (const s of scores) {
      if (!this.seriesScores.has(s.boat.name)) this.seriesScores.set(s.boat.name, []);
      this.seriesScores.get(s.boat.name).push(s.pts);
    }
    this.raceIndex++;
    this.state = this.raceIndex >= this.cfg.races ? 'seriesEnd' : 'results';
    this._showResults(scores);
  }

  _showResults(scores) {
    const div = document.getElementById('results');
    const isEnd = this.state === 'seriesEnd';
    const sorted = [...scores].sort((a, b) => a.pts - b.pts ||
      (a.boat.race.finishPos || 99) - (b.boat.race.finishPos || 99));

    let html = '<h2>' + (isEnd ? 'Resultado final da série' :
      'Regata ' + this.raceIndex + ' — resultado') + '</h2>';
    html += '<table><tr><th></th><th>Barco</th><th>Regata</th><th>Total</th></tr>';

    const totals = [...this.seriesScores.entries()].map(([name, pts]) => {
      // 1 descarte a partir de 5 regatas
      let t = pts.reduce((x, y) => x + y, 0);
      if (pts.length >= 5) t -= Math.max(...pts);
      return { name, total: t };
    }).sort((a, b) => a.total - b.total);

    const order = isEnd ? totals.map(t => sorted.find(s => s.boat.name === t.name))
                        : sorted;
    let pos = 0;
    for (const s of order) {
      if (!s) continue;
      pos++;
      const tot = totals.find(t => t.name === s.boat.name);
      const me = s.boat.isPlayer;
      html += '<tr' + (me ? ' class="me"' : '') + '><td>' + pos + 'º</td><td>' +
        s.boat.name + '</td><td>' + (s.code || s.pts) + '</td><td>' +
        (tot ? tot.total : '-') + '</td></tr>';
    }
    html += '</table>';
    if (isEnd) {
      const winner = totals[0];
      html += '<p class="big">' + (winner.name === this.player.name ?
        '🏆 CAMPEÃO DA SÉRIE! Parabéns!' :
        'Campeã(o) da série: ' + winner.name) + '</p>';
      html += '<button onclick="game.backToMenu()">Voltar ao menu</button>';
    } else {
      html += '<p>Pressione <b>Enter</b> ou clique para a próxima regata.</p>';
      html += '<button onclick="game.startRace()">Próxima regata</button>';
    }
    div.innerHTML = html;
    div.style.display = 'block';
    document.getElementById('hud').style.display = 'none';
  }

  _advanceScreens() {
    if (this.state === 'results') this.startRace();
    else if (this.state === 'seriesEnd') this.backToMenu();
  }

  backToMenu() {
    this.state = 'menu';
    this.raceIndex = 0;
    this.seriesScores.clear();
    document.getElementById('results').style.display = 'none';
    document.getElementById('briefing').style.display = 'none';
    document.getElementById('menu-options').style.display = 'none';
    document.getElementById('menu').style.display = 'flex';
  }

  // ---------------- instrução de regata (tela 2) ----------------
  // sorteia as condições climáticas e apresenta como instrução de regata
  _showBriefing(sortear) {
    if (sortear) {
      const kn = 6 + Math.round(Math.random() * 14);        // 6-20 nós
      const stabs = ['estavel', 'normal', 'normal', 'instavel'];
      const st = stabs[Math.floor(Math.random() * stabs.length)];
      this.cfg.windKn = kn;
      this.cfg.stability = st;
      // reflete o sorteio nos controles da tela "Alterar"
      document.getElementById('opt-wind').value = kn;
      document.getElementById('opt-wind-v').textContent = kn + ' nós';
      document.getElementById('opt-stab').value = st;
    }
    this._renderBriefing();
    document.getElementById('menu').style.display = 'none';
    document.getElementById('menu-options').style.display = 'none';
    document.getElementById('briefing').style.display = 'flex';
  }

  _renderBriefing() {
    const c = this.cfg;
    const courseTxt = c.course === 'trap' ? 'trapézio' : 'barla-sota (W/L)';
    const beatTxt = { 220: 'curto (220 m)', 300: 'médio (300 m)', 450: 'longo (450 m)' }[c.beat] || c.beat + ' m';
    const preTxt = c.prestart >= 300 ? '5 minutos (RRS 26)'
                 : c.prestart >= 180 ? '3 minutos' : c.prestart + ' segundos';
    const flagTxt = c.flag === 'P' ? 'Papa (P) — quem queimar a largada pode voltar'
                                   : 'Uniform (U) — quem queimar está fora (UFD)';
    document.getElementById('briefing-evento').textContent =
      'Simulador de Optimist · flotilha de ' + c.name;
    document.getElementById('briefing-body').innerHTML =
      '<ol>' +
      '<li><b>Percurso:</b> <span class="val">' + courseTxt + '</span>, ' +
        c.laps + (c.laps > 1 ? ' voltas' : ' volta') +
        ', marcas por bombordo — contravento <span class="val">' + beatTxt + '</span>.' +
        ' Montagem conforme o Anexo 1.</li>' +
      '<li><b>Largada:</b> sequência de <span class="val">' + preTxt +
        '</span>, bandeira de preparação <span class="val">' + flagTxt + '</span>.</li>' +
      '<li><b>Frota:</b> <span class="val">' + (c.rivals + 1) + ' Optimists</span> (' +
        c.name + ' e ' + c.rivals + ' adversários).</li>' +
      '<li><b>Série:</b> ' + c.races + (c.races > 1 ? ' regatas' : ' regata') +
        (c.races >= 5 ? ', com 1 descarte' : '') + '.</li>' +
      '<li><b>Tempo:</b> ' + this._weatherText(c) + '.</li>' +
      '</ol>';
    document.getElementById('course-svg').innerHTML = this._courseSvg(c);
    document.getElementById('course-legend').textContent =
      c.course === 'trap'
        ? 'Ordem de montagem: largada — bóia 1, bóia 2, gate 3, chegada.'
        : 'Ordem: largada — bóia 1, gate' + (c.laps > 1 ? ' (×' + c.laps + ' voltas)' : '') +
          ', chegada na própria linha.';
    document.getElementById('weather-panel').innerHTML = this._weatherHtml(c);
  }

  _weatherText(c) {
    const kn = c.windKn;
    const forca = kn < 8 ? 'vento fraco' : kn < 14 ? 'vento moderado' : 'vento forte';
    const stabTxt = {
      estavel: 'direção firme (±5°)',
      normal: 'direção oscilante (±11°)',
      instavel: 'muito instável (±17°, entradas de rajada)',
    }[c.stability];
    return forca + ', <span class="val">' + kn + ' nós</span>, rajadas até ~' +
      Math.round(kn * 1.3) + ' nós, ' + stabTxt;
  }

  // desenho do percurso (Anexo 1 do encarte), no estilo do croqui da
  // instrução de regata: tinta azul-marinho sobre papel
  _courseSvg(c) {
    const INK = '#1e3a5f', BUOY = '#c85a2d', GATE = '#c99b1f', MUT = '#7b6f57';
    const defs =
      '<defs><marker id="arr" viewBox="0 0 8 8" refX="6.5" refY="4" ' +
      'markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">' +
      '<path d="M0,0 L8,4 L0,8 z" fill="' + INK + '"/></marker></defs>';
    // barquinho (vela triangular + casco), âncora em (x,y) = popa do casco
    const boat = (x, y, s) =>
      '<g transform="translate(' + x + ',' + y + ') scale(' + (s || 1) + ')">' +
      '<path d="M0,0 h11 l-2.4,3 h-6.2 z" fill="' + INK + '"/>' +
      '<path d="M5.4,-1.2 l0,-9 l5.2,9 z" fill="none" stroke="' + INK + '" stroke-width="1.1"/>' +
      '</g>';
    const buoy = (x, y, fill) =>
      '<circle cx="' + x + '" cy="' + y + '" r="4" fill="' + fill + '" ' +
      'stroke="' + INK + '" stroke-width="1"/>';
    const line = (x1, y1, x2, y2, dash, arrow) =>
      '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 +
      '" stroke="' + INK + '" stroke-width="1.5"' +
      (dash ? ' stroke-dasharray="4 4"' : '') +
      (arrow ? ' marker-end="url(#arr)"' : '') + '/>';
    const txt = (x, y, s, anchor, size, fill) =>
      '<text x="' + x + '" y="' + y + '" text-anchor="' + (anchor || 'middle') +
      '" font-size="' + (size || 10) + '" fill="' + (fill || INK) +
      '" font-family="Georgia, serif">' + s + '</text>';

    // vento (comum aos dois percursos)
    let s = defs +
      line(160, 12, 160, 38, false, true) + txt(172, 28, 'VENTO', 'start', 9, MUT);

    if (c.course === 'trap') {
      s +=
        // largada (canto inferior direito) + frota
        buoy(204, 244, BUOY) + boat(248, 240, 1.15) + line(210, 243, 244, 240, true) +
        boat(216, 270, 0.9) + boat(238, 266, 0.9) +
        txt(232, 288, 'LARGADA', 'middle', 9, MUT) +
        // pernas com setas
        line(230, 234, 236, 90, false, true) +      // contravento
        line(226, 68, 100, 92, false, true) +       // través p/ a esquerda
        line(84, 108, 84, 210, false, true) +       // popa
        line(87, 216, 90, 148, false, true) +       // contravento curto final
        // bóias
        buoy(238, 76, BUOY) + txt(248, 80, 'BÓIA 1', 'start') +
        buoy(88, 98, BUOY) + txt(78, 90, 'BÓIA 2', 'end') +
        buoy(70, 224, GATE) + buoy(100, 224, GATE) +
        txt(85, 246, 'GATE 3', 'middle') +
        // chegada: linha curta sob a bóia 2
        line(76, 136, 100, 136, true) + boat(104, 133, 0.85) +
        txt(112, 128, 'CHEGADA', 'start', 9, MUT) +
        txt(252, 165, c.beat + ' m', 'start', 9, MUT);
      if (c.laps > 1) s += txt(160, 170, '× ' + c.laps + ' VOLTAS', 'middle', 11, MUT);
    } else {
      s +=
        buoy(116, 248, BUOY) + boat(210, 242, 1.15) + line(122, 247, 206, 243, true) +
        boat(148, 274, 0.9) + boat(176, 270, 0.9) +
        txt(166, 292, 'LARGADA E CHEGADA', 'middle', 9, MUT) +
        line(172, 238, 168, 80, false, true) +      // contravento
        line(156, 84, 150, 212, false, true) +      // popa
        buoy(164, 66, BUOY) + txt(174, 62, 'BÓIA 1', 'start') +
        buoy(146, 220, GATE) + buoy(178, 220, GATE) +
        txt(162, 240, 'GATE', 'middle') +
        txt(252, 165, c.beat + ' m', 'start', 9, MUT);
      if (c.laps > 1) s += txt(110, 160, '× ' + c.laps + ' VOLTAS', 'middle', 11, MUT);
    }
    return s;
  }

  // previsão ilustrada: rosa com leque de oscilação + ondas pela força
  _weatherHtml(c) {
    const INK = '#1e3a5f', MUT = '#7b6f57';
    const kn = c.windKn;
    const amp = { estavel: 5, normal: 11, instavel: 17 }[c.stability];
    const forca = kn < 8 ? 'fraco' : kn < 14 ? 'moderado' : 'forte';
    const stabTxt = { estavel: 'direção firme', normal: 'direção oscilante',
                      instavel: 'muito instável' }[c.stability];
    // leque de oscilação: setor de ±amp em torno do vento (apontando p/ baixo)
    const cx = 56, cy = 52, r = 40;
    const a1 = (90 - amp * 2.2) * Math.PI / 180, a2 = (90 + amp * 2.2) * Math.PI / 180;
    const fan = 'M' + cx + ',' + cy +
      ' L' + (cx + r * Math.cos(a1)).toFixed(1) + ',' + (cy + r * Math.sin(a1)).toFixed(1) +
      ' A' + r + ',' + r + ' 0 0 1 ' +
      (cx + r * Math.cos(a2)).toFixed(1) + ',' + (cy + r * Math.sin(a2)).toFixed(1) + ' Z';
    // ondas: quantidade/amplitude pela força
    const nW = kn < 8 ? 1 : kn < 14 ? 2 : 3;
    let waves = '';
    for (let i = 0; i < nW; i++) {
      const y = 106 + i * 6;
      waves += '<path d="M' + (18 + i * 8) + ',' + y +
        ' q8,-6 16,0 t16,0 t16,0 t16,0" fill="none" stroke="' + INK +
        '" stroke-width="1.4" opacity="' + (0.85 - i * 0.2) + '"/>';
    }
    return '<svg width="118" height="122" viewBox="0 0 112 122">' +
      '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" ' +
        'stroke="' + INK + '" stroke-width="1.2" opacity="0.5"/>' +
      '<path d="' + fan + '" fill="' + INK + '" opacity="0.14"/>' +
      '<text x="' + cx + '" y="9" text-anchor="middle" font-size="8.5" ' +
        'fill="' + MUT + '" font-family="Georgia, serif">N</text>' +
      '<line x1="' + cx + '" y1="' + (cy - r + 7) + '" x2="' + cx + '" y2="' +
        (cy + r - 4) + '" stroke="' + INK + '" stroke-width="2.4" ' +
        'marker-end="url(#warr)"/>' +
      '<defs><marker id="warr" viewBox="0 0 8 8" refX="6.5" refY="4" ' +
        'markerWidth="5" markerHeight="5" orient="auto">' +
        '<path d="M0,0 L8,4 L0,8 z" fill="' + INK + '"/></marker></defs>' +
      waves + '</svg>' +
      '<div class="wtxt"><span class="big">' + kn + ' nós</span> · vento ' + forca +
      '<br>rajadas até ~' + Math.round(kn * 1.3) + ' nós' +
      '<br>' + stabTxt + ' (±' + amp + '°)</div>';
  }

  // ---------------- menu ----------------
  _bindUI() {
    const bind = (id, fn) => {
      const el = document.getElementById(id);
      el.addEventListener('input', () => fn(el));
      fn(el); // valor inicial
    };
    bind('opt-wind', el => {
      this.cfg.windKn = +el.value;
      document.getElementById('opt-wind-v').textContent = el.value + ' nós';
    });
    bind('opt-stab', el => this.cfg.stability = el.value);
    bind('opt-course', el => this.cfg.course = el.value);
    bind('opt-beat', el => this.cfg.beat = +el.value);
    bind('opt-laps', el => this.cfg.laps = +el.value);
    bind('opt-rivals', el => this.cfg.rivals = +el.value);
    bind('opt-prestart', el => this.cfg.prestart = +el.value);
    bind('opt-flag', el => this.cfg.flag = el.value);
    bind('opt-races', el => this.cfg.races = +el.value);
    bind('opt-crew', el => {
      this.cfg.crew = +el.value;
      document.getElementById('opt-crew-v').textContent = el.value + ' kg';
    });
    bind('opt-hints', el => this.cfg.hints = el.checked);
    bind('opt-assist', el => this.cfg.sheetAssist = el.checked);
    bind('opt-name', el => this.cfg.name = el.value.trim().toUpperCase() || 'VOCÊ');
    const startSeries = () => {
      this.raceIndex = 0;
      this.seriesScores.clear();
      this.startRace();
    };
    document.getElementById('btn-start').addEventListener('click', startSeries);
    document.getElementById('btn-start-brief').addEventListener('click', startSeries);
    // navegação: perfil → instrução (sorteia clima) → alterar ↔ voltar
    document.getElementById('btn-continue').addEventListener('click', () =>
      this._showBriefing(true));
    document.getElementById('btn-alter').addEventListener('click', () => {
      document.getElementById('briefing').style.display = 'none';
      document.getElementById('menu-options').style.display = 'flex';
    });
    document.getElementById('btn-back-brief').addEventListener('click', () =>
      this._showBriefing(false));
    // X da tela de regulagem: fecha com o mouse (equivale a apertar R)
    document.getElementById('sail-close').addEventListener('click', () => {
      if (this.sailScreen) this._toggleSailScreen();
    });
    // dropdown do contraburro (tela R); devolve o foco ao jogo p/ as teclas
    const cbSel = document.getElementById('sail-cb');
    cbSel.addEventListener('change', () => {
      if (this.player) this.player.cbTurns = clamp(+cbSel.value, 0, 5);
      cbSel.blur();
    });
  }

  // ---------------- HUD ----------------
  _updateHUD() {
    const b = this.player, race = this.race;
    const $ = id => document.getElementById(id);

    // relógio e bandeiras
    const t = race.clock;
    $('clock').textContent = t < 0 ? '-' + fmtTime(-t) : fmtTime(t);
    $('clock').className = t < 0 ? 'pre' : '';
    $('flags').textContent = race.flags().map(f => '⚑ ' + f).join('  ');

    // vento
    const w = this.wind.sample(b.pos.x, b.pos.y);
    $('wind-speed').textContent = (b.tws * MS2KN).toFixed(1) + ' nós';
    $('wind-dir').textContent = fmtDeg(w.dir);
    // a seta (⬇) aponta p/ onde o vento SOPRA: rotação = direção "de onde vem"
    $('wind-arrow').style.transform = 'rotate(' + (w.dir * RAD) + 'deg)';

    // tendência (lift/refugada p/ o bordo atual)
    if (this.windTrendSlow === null) this.windTrendSlow = w.dir;
    this.windTrendSlow += angDiff(w.dir, this.windTrendSlow) * 0.002;
    const shift = angDiff(w.dir, this.windTrendSlow) * RAD;
    const onStbd = b.tack === 'starboard';
    const upwind = Math.abs(b.twa) < 90 * DEG;
    let trendTxt = '', trendCls = '';
    if (Math.abs(shift) > 2.5 && upwind && !b.race.finished) {
      const lifted = onStbd ? shift > 0 : shift < 0;
      trendTxt = lifted ? '▲ LIFT' : '▼ hora de virar?';
      trendCls = lifted ? 'good' : 'bad';
    }
    $('wind-trend').textContent = trendTxt;
    $('wind-trend').className = trendCls;

    // desempenho
    $('speed').textContent = (b.speed * MS2KN).toFixed(1);
    const vmg = b.speed * Math.cos(b.twa) * MS2KN;
    $('vmg').textContent = (upwind ? vmg : -vmg).toFixed(1);
    $('twa').textContent = Math.round(Math.abs(b.twa) * RAD) + '° ' + (onStbd ? 'BE' : 'BP');
    $('pos').textContent = b.race.standing + 'º/' + this.boats.length;

    // barras de regulagem
    const setBar = (id, val, opt, topdown) => {
      $(id + '-fill').style.height = (val * 100) + '%';
      const m = $(id + '-opt');
      if (opt !== null && this.cfg.hints) {
        m.style.display = 'block';
        // barra de cima p/ baixo (bolina): a ponta do preenchimento fica
        // a val·100% do topo — o marcador de ótimo acompanha
        if (topdown) { m.style.top = (opt * 100) + '%'; m.style.bottom = 'auto'; }
        else { m.style.bottom = (opt * 100) + '%'; m.style.top = 'auto'; }
      } else m.style.display = 'none';
    };
    // convenção dos termômetros: mais caçado/baixado/escorado = mais cheio
    // (a da bolina enche de cima p/ baixo, acompanhando a bolina descendo)
    const awaAbs = Math.abs(b.awa);
    const sheetOpt = clamp((awaAbs - 24 * DEG) / (90 * DEG), 0.05, 1);
    setBar('bar-sheet', 1 - b.sheet, 1 - sheetOpt);
    setBar('bar-board', b.board, awaAbs > 120 * DEG ? 0.2 : 1, true);
    setBar('bar-hike', b.hike, clamp(b.heelRatio * 1.15 - 0.05, 0.05, 1));

    if (this.sailScreen) this._updateSailScreen();

    // modo celular: o botão do slider de escota acompanha o valor real
    if (this.isTouch && !this._sheetDragging && this._sheetKnob) {
      const h = document.getElementById('sheet-ctl').getBoundingClientRect().height;
      this._sheetKnob.style.top = (4 + b.sheet * (h - 52)).toFixed(0) + 'px';
    }

    // medidores centrados (zero no meio, enche p/ o lado real)
    const setCenterMeter = (id, v, color) => {
      const el = $(id);
      const w = Math.min(Math.abs(v), 1) * 50;
      el.style.width = w + '%';
      el.style.left = v >= 0 ? '50%' : (50 - w) + '%';
      if (color) el.style.background = color;
    };
    // inclinação: enche p/ o lado p/ onde o barco está caindo (sotavento)
    const heelPct = clamp(b.heelRatio / 1.35, 0, 1);
    setCenterMeter('heel-fill', heelPct * b.sailSide,
      heelPct > 0.8 ? '#ff4545' : heelPct > 0.6 ? '#ffb02e' : '#6fd66f');
    // leme: posição atual da cana
    setCenterMeter('rudder-fill', b.rudder, '#4fb3e8');

    // avisos
    let warn = '';
    if (b.capsized) warn = '🌊 VIROU! Aguarde desvirar...';
    else if (b.race.penaltyTurns > 0) warn = '⟳ PUNIÇÃO: faça ' + (b.race.penaltyTurns * 360) + '° (' +
      Math.round(b.race.penaltyRotation * RAD) + '° feitos)';
    else if (b.race.ocs) warn = '🚩 OCS! Volte para trás da linha!';
    else if (b.inIrons) warn = '⚠ Na proa do vento — arribe para pegar seguimento';
    else if (b.luffing) warn = 'Vela panejando — cace a escota (↑)';
    else if (b.stalled) warn = 'Vela estolada — solte a escota (↓)';
    else if (b.dirtyAirTurb > 0.18) warn = '💨 Vento sujo — saia da sombra!';
    else if (b.heelRatio > 1.05) warn = '⚠ MUITA INCLINAÇÃO — escore (W), solte escota (↓)!';
    $('warn').textContent = warn;

    // mensagens da regata
    $('messages').innerHTML = race.messages.map(m =>
      '<div class="msg ' + m.kind + '">' + m.text + '</div>').join('');

    // classificação lateral
    const ranked = [...this.boats].sort((a, c) => a.race.standing - c.race.standing);
    $('standings').innerHTML = '<b>Classificação</b>' + ranked.map(x =>
      '<div class="' + (x.isPlayer ? 'me' : '') + '">' + x.race.standing + 'º ' + x.name +
      (x.race.finished ? (x.race.dsq ? ' (DSQ)' : x.race.dnf ? ' (DNF)' : ' ✔') :
        x.race.ocs ? ' (OCS)' : x.race.penaltyTurns > 0 ? ' ⟳' : '') + '</div>').join('');

    // dica de fase
    if (race.phase === 'done' || b.race.finished) {
      $('phase-hint').textContent = race.phase === 'done' || this.boats.every(x => x.race.finished || x.race.dnf)
        ? 'Regata encerrada — Enter para o resultado'
        : 'Você chegou! Enter para encerrar, ou espere os outros';
    } else if (this.paused) {
      $('phase-hint').textContent = 'PAUSADO (P para continuar)';
    } else {
      $('phase-hint').textContent = this.timeScale > 1 ? '⏩ ' + this.timeScale + 'x (X volta ao normal)' : '';
    }
  }

  // ---------------- tela de regulagem da vela (R) ----------------
  _updateSailScreen() {
    const b = this.player;
    const $ = id => document.getElementById(id);
    const opt = Boat.optimalTrim(b.tws, Math.abs(b.awa));
    const set = (id, v, o) => {
      $(id + '-fill').style.height = (v * 100) + '%';
      const m = $(id + '-opt');
      if (this.cfg.hints) { m.style.display = 'block'; m.style.bottom = (o * 100) + '%'; }
      else m.style.display = 'none';
    };
    set('sail-sprit', b.sprit, opt.sprit);
    set('sail-out', b.outhaul, opt.outhaul);
    set('sail-vang', b.vang, opt.vang);
    // contraburro: dropdown (não sobrescrever enquanto o usuário o segura aberto)
    const cbSel = $('sail-cb');
    if (document.activeElement !== cbSel) cbSel.value = String(b.cbTurns);
    $('sail-cb-opt-txt').textContent = this.cfg.hints ? 'ótimo: ' + opt.cb : '';
    const testa = b.luffPull > 0.25 ? ' · testa <b>repuxada</b>'
                : b.luffPull < -0.25 ? ' · testa <b>frouxa</b>' : '';
    $('sail-info').innerHTML =
      'profundidade ~<b>' + Math.round(7 + 9 * b.depth) + '%</b> · twist ~<b>' +
      Math.round(3 + 30 * b.twist) + '°</b>' + testa + '<br>' +
      'vento ' + (b.tws * MS2KN).toFixed(0) + ' nós · TWA ' +
      Math.round(Math.abs(b.twa) * RAD) + '°';
    drawSailWireframe(document.getElementById('sailcv'), b);
  }

  _drawMinimap() {
    const cv = document.getElementById('minimap');
    const ctx = cv.getContext('2d');
    const race = this.race;
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = 'rgba(8,40,60,0.85)';
    ctx.fillRect(0, 0, cv.width, cv.height);

    // limites do mundo p/ o percurso
    const pts = [race.pin, race.committee, ...race.marks.map(m => m.pos), race.finishA, race.finishB];
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const p of pts) {
      x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
      y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
    }
    const pad = 40;
    x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
    const sc = Math.min(cv.width / (x1 - x0), cv.height / (y1 - y0));
    const map = p => ({
      x: (p.x - x0) * sc + (cv.width - (x1 - x0) * sc) / 2,
      y: (p.y - y0) * sc + (cv.height - (y1 - y0) * sc) / 2,
    });

    // linha e marcas
    const a = map(race.pin), c = map(race.committee);
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(c.x, c.y); ctx.stroke();
    for (const m of race.marks) {
      const p = map(m.pos);
      ctx.fillStyle = m.type === 'gate' ? '#ffd12e' : '#ff5a2e';
      ctx.beginPath(); ctx.arc(p.x, p.y, 3, 0, TAU); ctx.fill();
    }
    // barcos
    for (const b of this.boats) {
      const p = map(b.pos);
      ctx.fillStyle = b.isPlayer ? '#ffe95e' : 'hsl(' + b.hue + ',70%,60%)';
      ctx.beginPath(); ctx.arc(p.x, p.y, b.isPlayer ? 3.5 : 2.5, 0, TAU); ctx.fill();
    }
    // seta do vento
    const wd = this.wind.meanDir();
    ctx.save();
    ctx.translate(cv.width - 16, 16);
    ctx.rotate(wd);
    ctx.strokeStyle = '#9fdcff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(0, 9); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, 9); ctx.lineTo(-4, 3); ctx.moveTo(0, 9); ctx.lineTo(4, 3); ctx.stroke();
    ctx.restore();
  }

  // ---------------- loop principal ----------------
  _frame(now) {
    requestAnimationFrame(t => this._frame(t));
    let dt = Math.min((now - this._last) / 1000, 0.1);
    this._last = now;

    if (this.state !== 'race') return;
    if (this.paused) {
      this.renderer.draw(this, 0);
      this._updateHUD();
      return;
    }

    // física em subpassos fixos
    const SUB = 1 / 90;
    let acc = dt * this.timeScale;
    let steps = 0;
    while (acc > 1e-6 && steps < 24) {
      const h = Math.min(SUB, acc);
      acc -= h; steps++;
      this.simTime += h;

      this.wind.update(h);
      this._playerInput(h);
      for (const b of this.boats) if (b.ai) b.ai.update(h, this);

      const prev = this.boats.map(b => ({ x: b.pos.x, y: b.pos.y }));
      for (const b of this.boats) b.update(h, this.wind, this.boats);
      this.race.update(h, prev);
    }

    // sons
    for (const s of this.race.sounds) this._horn(s === 'long');
    this.race.sounds.length = 0;

    // câmera e desenho
    this.renderer.follow(this.player.pos, dt);
    this.renderer.draw(this, dt);
    this._drawMinimap();
    this._updateHUD();

    // fim automático
    if (this.race.phase === 'done' && !this._endScheduled) {
      this._endScheduled = true;
      setTimeout(() => { this._endScheduled = false; if (this.state === 'race') this._endRace(); }, 4000);
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.game = new Game();
});
