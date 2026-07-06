// render.js — desenho do mundo no canvas
//
// A água mostra o vento de verdade: manchas escuras = rajada, claras = calmaria
// (é assim que velejador lê o campo de regata). Riscos alinhados com o vento
// local. Barcos com casco pram, vela curva conforme a regulagem, esteira.

// ---------------------------------------------------------------------------
// Wireframe da vela p/ a tela de regulagem (R): vela quadrilateral do
// Optimist vista de sotavento. Faixas horizontais de draft mostram a barriga
// (esteira), a valuma abre com o twist (burro/escota) e a espicha controla o
// topo — solta demais aparece o vinco diagonal, caçada demais o vinco do pico.
function drawSailWireframe(cv, b) {
  const ctx = cv.getContext('2d');
  const Wc = cv.width, Hc = cv.height;
  ctx.clearRect(0, 0, Wc, Hc);

  // cantos da vela (tack = punho da amura, clew = punho da escota,
  // throat = boca do mastro, peak = pico na espicha) com o plano vélico da
  // IODA (mm): testa 1730, gurutil 1240, valuma 2800, diagonal boca-escota
  // ~2515 → pé ~1826. Resolvendo os triângulos: pico em (856, 2627) com a
  // amura na origem — o ponto da espicha é o mais alto da vela, ~900 mm
  // ACIMA da boca do mastro (a espicha passa do topo do mastro)
  const S = 0.14; // px por mm
  const tack = { x: 84, y: Hc - 54 };
  const clew = { x: tack.x + 1826 * S, y: tack.y - 6 };
  const throat = { x: tack.x, y: tack.y - 1730 * S };
  const twistTop = 1 - b.sprit;
  const twistMid = 1 - b.leech;
  // twist "abre" o pico p/ sotavento (aqui: p/ a direita)
  const peak = { x: tack.x + 856 * S + twistTop * 26, y: tack.y - 2627 * S + twistTop * 18 };

  // mastro e retranca
  ctx.strokeStyle = '#8a6a42'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(tack.x, tack.y + 18); ctx.lineTo(throat.x, throat.y - 22); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(tack.x - 8, tack.y); ctx.lineTo(clew.x + 26, clew.y + 6); ctx.stroke();
  // espicha (diagonal)
  ctx.strokeStyle = '#a5834f'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(tack.x + 7, tack.y - 34); ctx.lineTo(peak.x, peak.y); ctx.stroke();

  // contorno da vela (valuma curva; abre com o twist do meio)
  const leechCtl = {
    x: (peak.x + clew.x) / 2 + 26 + twistMid * 42,
    y: (peak.y + clew.y) / 2,
  };
  ctx.beginPath();
  ctx.moveTo(tack.x, tack.y);
  ctx.lineTo(throat.x, throat.y);
  ctx.quadraticCurveTo((throat.x + peak.x) / 2, (throat.y + peak.y) / 2 - 8, peak.x, peak.y);
  ctx.quadraticCurveTo(leechCtl.x, leechCtl.y, clew.x, clew.y);
  ctx.closePath();
  ctx.fillStyle = 'rgba(245,240,228,0.10)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(235,228,210,0.85)'; ctx.lineWidth = 1.6;
  ctx.stroke();

  // faixas de draft: barriga embaixo = esteira; em cima = espicha
  const cLow = 0.14 + 0.80 * (1 - b.outhaul);
  const cTop = clamp(cLow * (0.50 + 0.40 * b.sprit), 0.05, 1);
  // espicha caçada leva o draft p/ ré; testa repuxada (burro sem contraburro)
  // puxa o draft p/ vante
  const draftPos = clamp(0.38 + 0.16 * b.sprit - 0.18 * b.luffPull, 0.2, 0.62);
  ctx.lineWidth = 1.4;
  for (const t of [0.16, 0.40, 0.64, 0.86]) {
    const L = { x: lerp(tack.x, throat.x, t), y: lerp(tack.y, throat.y, t) };
    const tw = t * (0.55 * twistTop * t + 0.45 * twistMid);
    const R = {
      x: lerp(clew.x, peak.x, t) + tw * 52,
      y: lerp(clew.y, peak.y, t) + tw * 6,
    };
    const c = lerp(cLow, cTop, smoothstep((t - 0.12) / 0.75));
    const sag = c * 46;
    const cpx = lerp(L.x, R.x, draftPos), cpy = lerp(L.y, R.y, draftPos) + sag * 2;
    ctx.strokeStyle = 'rgba(140,190,225,0.9)';
    ctx.beginPath();
    ctx.moveTo(L.x, L.y);
    ctx.quadraticCurveTo(cpx, cpy, R.x, R.y);
    ctx.stroke();
    // ponto de draft máximo
    const mx = 0.25 * L.x + 0.5 * cpx + 0.25 * R.x;
    const my = 0.25 * L.y + 0.5 * cpy + 0.25 * R.y;
    ctx.fillStyle = 'rgba(255,233,94,0.85)';
    ctx.beginPath(); ctx.arc(mx, my, 2.5, 0, TAU); ctx.fill();
  }

  // vinco diagonal: espicha solta sob pressão (do topo do mastro ao punho
  // da escota); espicha caçada demais = vinco do pico à amura
  const loose = clamp((0.5 - b.sprit) * 2.0, 0, 0.8) * clamp(b.aws / 4, 0.3, 1);
  if (loose > 0.05) {
    ctx.strokeStyle = 'rgba(90,80,60,' + loose.toFixed(2) + ')';
    ctx.lineWidth = 2; ctx.setLineDash([7, 5]);
    ctx.beginPath(); ctx.moveTo(throat.x + 8, throat.y + 6);
    ctx.lineTo(clew.x - 10, clew.y - 8); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,180,120,0.9)';
    ctx.font = '12px system-ui';
    ctx.fillText('vinco (espicha solta)', (throat.x + clew.x) / 2 - 40, (throat.y + clew.y) / 2 - 8);
  }
  const tight = clamp((b.sprit - 0.85) * 5, 0, 0.7);
  if (tight > 0.05) {
    ctx.strokeStyle = 'rgba(90,80,60,' + tight.toFixed(2) + ')';
    ctx.lineWidth = 2; ctx.setLineDash([7, 5]);
    ctx.beginPath(); ctx.moveTo(peak.x - 8, peak.y + 6);
    ctx.lineTo(tack.x + 10, tack.y - 10); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,180,120,0.9)';
    ctx.font = '12px system-ui';
    ctx.fillText('vinco (espicha caçada demais)', Wc / 2 - 90, Hc / 2 + 30);
  }

  // testa: desequilíbrio burro × contraburro — repuxada = vinco vertical
  // colado ao mastro (draft avante); frouxa = rugas horizontais na testa
  const pull = clamp(b.luffPull, -1, 1) * clamp(b.aws / 4, 0.3, 1);
  if (pull > 0.25) {
    const a = clamp((pull - 0.25) * 1.6, 0.15, 0.8);
    ctx.strokeStyle = 'rgba(90,80,60,' + a.toFixed(2) + ')';
    ctx.lineWidth = 2; ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.moveTo(tack.x + 26, tack.y - 22);
    ctx.quadraticCurveTo(tack.x + 36, (tack.y + throat.y) / 2, throat.x + 20, throat.y + 28);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,180,120,0.9)';
    ctx.font = '12px system-ui';
    ctx.fillText('testa repuxada (falta contraburro)', tack.x + 46, (tack.y + throat.y) / 2 - 12);
  } else if (pull < -0.25) {
    const a = clamp((-pull - 0.25) * 1.6, 0.15, 0.8);
    ctx.strokeStyle = 'rgba(90,80,60,' + a.toFixed(2) + ')';
    ctx.lineWidth = 1.6; ctx.setLineDash([5, 4]);
    for (const t of [0.32, 0.56, 0.80]) {
      const y = lerp(tack.y, throat.y, t);
      ctx.beginPath();
      ctx.moveTo(throat.x + 4, y);
      ctx.quadraticCurveTo(throat.x + 32, y + 10, throat.x + 60, y + 3);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,180,120,0.9)';
    ctx.font = '12px system-ui';
    ctx.fillText('testa frouxa (contraburro demais)', tack.x + 46, (tack.y + throat.y) / 2 + 48);
  }

  // rótulos
  ctx.fillStyle = 'rgba(160,200,230,0.75)';
  ctx.font = '11.5px system-ui';
  ctx.fillText('espicha', (tack.x + peak.x) / 2 + 16, (tack.y + peak.y) / 2 + 4);
  ctx.fillText('valuma', (peak.x + clew.x) / 2 + 46 + twistMid * 42, (peak.y + clew.y) / 2);
  ctx.fillText('esteira → pé da vela', (tack.x + clew.x) / 2 - 50, tack.y + 26);
  ctx.fillText('mastro', tack.x - 46, (tack.y + throat.y) / 2);
}

class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.cam = { x: 0, y: 0, zoom: 6.6 };   // px por metro
    this.showLaylines = true;
    this.showZones = true;

    // textura de rajadas em baixa resolução, atualizada a cada ~0.25 s
    this.gustCanvas = document.createElement('canvas');
    this.gustCanvas.width = 96; this.gustCanvas.height = 96;
    this.gustTimer = 0;
    this.gustArea = null; // retângulo do mundo coberto pela textura

    this.streaks = [];    // riscos de vento na água
    this.t = 0;
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = this.canvas.clientWidth * dpr;
    this.canvas.height = this.canvas.clientHeight * dpr;
    this.dpr = dpr;
  }

  w2s(p) { // mundo → tela
    return {
      x: (p.x - this.cam.x) * this.cam.zoom * this.dpr + this.canvas.width / 2,
      y: (p.y - this.cam.y) * this.cam.zoom * this.dpr + this.canvas.height / 2,
    };
  }
  s2w(p) {
    return {
      x: (p.x - this.canvas.width / 2) / (this.cam.zoom * this.dpr) + this.cam.x,
      y: (p.y - this.canvas.height / 2) / (this.cam.zoom * this.dpr) + this.cam.y,
    };
  }

  follow(target, dt) {
    this.cam.x = approach(this.cam.x, target.x, dt, 0.5);
    this.cam.y = approach(this.cam.y, target.y, dt, 0.5);
  }

  draw(game, dt) {
    this.t += dt;
    const ctx = this.ctx, W = this.canvas.width, H = this.canvas.height;

    // fundo (água)
    ctx.fillStyle = '#1a5f8a';
    ctx.fillRect(0, 0, W, H);

    this._drawGusts(game, dt);
    this._drawStreaks(game, dt);
    if (game.race) this._drawCourse(game);
    for (const b of game.boats) this._drawWake(b);
    for (const b of game.boats) this._drawBoat(b, game);
    if (game.race) this._drawLineAids(game);
  }

  // ---- manchas de rajada ----
  _drawGusts(game, dt) {
    this.gustTimer -= dt;
    const span = Math.max(this.canvas.width, this.canvas.height) / (this.cam.zoom * this.dpr);
    if (this.gustTimer <= 0) {
      this.gustTimer = 0.22;
      const g = this.gustCanvas.getContext('2d');
      const N = this.gustCanvas.width;
      const img = g.createImageData(N, N);
      const x0 = this.cam.x - span * 0.7, y0 = this.cam.y - span * 0.7, sc = span * 1.4 / N;
      const base = game.wind.meanSpeed();
      for (let j = 0; j < N; j++) {
        for (let i = 0; i < N; i++) {
          const wx = x0 + i * sc, wy = y0 + j * sc;
          const s = game.wind.sample(wx, wy).speed;
          const rel = clamp((s / base - 1) * 2.2, -0.9, 0.9);
          const k = (j * N + i) * 4;
          // rajada = água mais escura e mais azul-profunda; calmaria = clara
          if (rel > 0) {
            img.data[k] = 8; img.data[k + 1] = 40; img.data[k + 2] = 72;
            img.data[k + 3] = rel * 200;
          } else {
            img.data[k] = 175; img.data[k + 1] = 218; img.data[k + 2] = 238;
            img.data[k + 3] = -rel * 120;
          }
        }
      }
      g.putImageData(img, 0, 0);
      this.gustArea = { x0, y0, size: span * 1.4 };
    }
    if (this.gustArea) {
      const a = this.gustArea;
      const p = this.w2s({ x: a.x0, y: a.y0 });
      const s = a.size * this.cam.zoom * this.dpr;
      this.ctx.save();
      this.ctx.imageSmoothingEnabled = true;
      this.ctx.drawImage(this.gustCanvas, p.x, p.y, s, s);
      this.ctx.restore();
    }
  }

  // ---- riscos de vento na superfície ----
  _drawStreaks(game, dt) {
    const span = Math.max(this.canvas.width, this.canvas.height) / (this.cam.zoom * this.dpr);
    const want = 90;
    while (this.streaks.length < want) {
      this.streaks.push({
        x: this.cam.x + (Math.random() - 0.5) * span * 1.5,
        y: this.cam.y + (Math.random() - 0.5) * span * 1.5,
        life: Math.random() * 3,
      });
    }
    const ctx = this.ctx;
    ctx.save();
    for (const s of this.streaks) {
      s.life -= dt;
      const w = game.wind.sample(s.x, s.y);
      const flow = compassVec(normAng(w.dir + Math.PI));
      s.x += flow.x * w.speed * 0.35 * dt;
      s.y += flow.y * w.speed * 0.35 * dt;
      if (s.life <= 0 || vDist(s, this.cam) > span) {
        s.x = this.cam.x + (Math.random() - 0.5) * span * 1.4;
        s.y = this.cam.y + (Math.random() - 0.5) * span * 1.4;
        s.life = 2 + Math.random() * 3;
      }
      const p = this.w2s(s);
      const len = (2.2 + w.speed * 0.5) * this.cam.zoom * this.dpr;
      const a = clamp(Math.sin((s.life / 5) * Math.PI) * 0.35, 0, 0.35);
      ctx.strokeStyle = 'rgba(220,240,255,' + a.toFixed(3) + ')';
      ctx.lineWidth = 1.1 * this.dpr;
      ctx.beginPath();
      ctx.moveTo(p.x - flow.x * len / 2, p.y - flow.y * len / 2);
      ctx.lineTo(p.x + flow.x * len / 2, p.y + flow.y * len / 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ---- percurso: linha, marcas, gate, zona, chegada ----
  _drawCourse(game) {
    const ctx = this.ctx, race = game.race;
    const z = this.cam.zoom * this.dpr;

    // linha de largada/chegada
    const pin = this.w2s(race.pin), cb = this.w2s(race.committee);
    ctx.save();
    ctx.setLineDash([6 * this.dpr, 6 * this.dpr]);
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 1.4 * this.dpr;
    ctx.beginPath(); ctx.moveTo(pin.x, pin.y); ctx.lineTo(cb.x, cb.y); ctx.stroke();
    if (race.courseType === 'trap') {
      const fa = this.w2s(race.finishA), fb = this.w2s(race.finishB);
      ctx.strokeStyle = 'rgba(120,220,255,0.8)';
      ctx.beginPath(); ctx.moveTo(fa.x, fa.y); ctx.lineTo(fb.x, fb.y); ctx.stroke();
      this._buoy(race.finishA, '#7fd4ff', 0.45);
      this._buoy(race.finishB, '#7fd4ff', 0.45);
    }
    ctx.restore();

    // barco do comitê (na ponta de boreste da linha)
    this._committee(race.committee, race.windAtStart);
    this._buoy(race.pin, '#ff9f2e', 0.5);

    // marcas + zona de 3 comprimentos
    for (const m of race.marks) {
      if (this.showZones) {
        const p = this.w2s(m.pos);
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,255,0.20)';
        ctx.setLineDash([4 * this.dpr, 7 * this.dpr]);
        ctx.lineWidth = 1 * this.dpr;
        ctx.beginPath();
        ctx.arc(p.x, p.y, OPTI.ZONE * z, 0, TAU);
        ctx.stroke();
        ctx.restore();
      }
      this._buoy(m.pos, m.type === 'gate' ? '#ffd12e' : '#ff5a2e', 0.55);
      const p = this.w2s(m.pos);
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.font = (10 * this.dpr) + 'px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(m.name, p.x, p.y - 10 * this.dpr);
    }

    // laylines da marca da perna atual (só p/ pernas de contravento)
    if (this.showLaylines) {
      const player = game.player;
      if (player && !player.race.finished) {
        const leg = race.legs[Math.min(player.race.leg, race.legs.length - 1)];
        if (leg.type === 'upwind') {
          const tgt = race.legTarget(player).point;
          const twd = game.wind.meanDir();
          const lay = 45 * DEG;
          ctx.save();
          ctx.setLineDash([3 * this.dpr, 8 * this.dpr]);
          ctx.lineWidth = 1 * this.dpr;
          for (const s of [-1, 1]) {
            const dir = compassVec(normAng(twd + Math.PI + s * lay));
            const p1 = this.w2s(tgt);
            const p2 = this.w2s(vAdd(tgt, vScale(dir, race.beatLength * 1.3)));
            ctx.strokeStyle = s === 1 ? 'rgba(120,255,140,0.35)' : 'rgba(255,120,120,0.35)';
            ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
          }
          ctx.restore();
        }
      }
    }
  }

  _buoy(pos, color, r) {
    const p = this.w2s(pos), z = this.cam.zoom * this.dpr;
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); ctx.ellipse(p.x + 2, p.y + 3, r * z, r * z * 0.7, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(r * z, 3), 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 1 * this.dpr;
    ctx.stroke();
    ctx.restore();
  }

  _committee(pos, windDir) {
    const p = this.w2s(pos), z = this.cam.zoom * this.dpr;
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(windDir); // aproado ao vento
    const L = 5 * z, W = 1.9 * z;
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); ctx.ellipse(2, 3, L * 0.55, W * 0.7, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#e8e4da';
    ctx.beginPath();
    ctx.moveTo(0, -L / 2);
    ctx.quadraticCurveTo(W / 2, -L * 0.25, W / 2, L * 0.2);
    ctx.lineTo(W / 2, L / 2); ctx.lineTo(-W / 2, L / 2);
    ctx.lineTo(-W / 2, L * 0.2);
    ctx.quadraticCurveTo(-W / 2, -L * 0.25, 0, -L / 2);
    ctx.fill();
    ctx.strokeStyle = '#8a8578'; ctx.lineWidth = 1 * this.dpr; ctx.stroke();
    ctx.fillStyle = '#c96'; ctx.fillRect(-W * 0.25, -L * 0.1, W * 0.5, L * 0.35);
    // bandeira laranja da linha
    ctx.fillStyle = '#ff7f1f';
    ctx.fillRect(W * 0.1, -L * 0.62, 6 * this.dpr, 4 * this.dpr);
    ctx.restore();
  }

  _drawWake(b) {
    if (!b.wake) b.wake = [];
    if (b.speed > 0.4 && !b.capsized) {
      b.wake.push({ x: b.pos.x, y: b.pos.y, t: 2.2 });
    }
    if (b.wake.length > 70) b.wake.shift();
    const ctx = this.ctx;
    ctx.save();
    for (const w of b.wake) {
      w.t -= 1 / 60;
      if (w.t <= 0) continue;
      const p = this.w2s(w);
      const a = clamp(w.t / 2.2 * 0.28, 0, 0.28);
      ctx.fillStyle = 'rgba(255,255,255,' + a.toFixed(3) + ')';
      const r = (0.25 + (2.2 - w.t) * 0.35) * this.cam.zoom * this.dpr;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill();
    }
    b.wake = b.wake.filter(w => w.t > 0);
    ctx.restore();
  }

  _drawBoat(b, game) {
    const ctx = this.ctx, z = this.cam.zoom * this.dpr;
    const p = this.w2s(b.pos);
    const L = OPTI.LOA * z, W = OPTI.BEAM * z;

    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(b.heading);

    if (b.capsized) {
      // casco de borco: elipse + vela na água
      ctx.rotate(0.9);
      ctx.fillStyle = '#d9d4c8';
      ctx.beginPath(); ctx.ellipse(0, 0, W * 0.62, L * 0.5, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'hsl(' + b.hue + ',65%,45%)';
      ctx.lineWidth = 2 * this.dpr; ctx.stroke();
      ctx.fillStyle = 'rgba(245,242,230,0.65)';
      ctx.beginPath();
      ctx.moveTo(0, 0); ctx.lineTo(L * 0.95, L * 0.3); ctx.lineTo(L * 0.55, L * 0.62);
      ctx.closePath(); ctx.fill();
      ctx.restore();
      this._label(b, p);
      return;
    }

    // deslocamento visual do topo pela adernagem (efeito pseudo-3D)
    const heelOff = Math.sin(b.heel) * b.sailSide * W * 0.55;

    // sombra
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath(); ctx.ellipse(1.5, 2.5, W * 0.55, L * 0.52, 0, 0, TAU); ctx.fill();

    // casco pram (proa chata)
    const bow = -L / 2, stern = L / 2;
    ctx.fillStyle = '#efe9dc';
    ctx.beginPath();
    ctx.moveTo(-W * 0.36, bow);                    // espelho de proa bem largo
    ctx.lineTo(W * 0.36, bow);
    ctx.quadraticCurveTo(W * 0.55, -L * 0.1, W * 0.5, L * 0.28);
    ctx.lineTo(W * 0.44, stern);                   // espelho de popa
    ctx.lineTo(-W * 0.44, stern);
    ctx.lineTo(-W * 0.5, L * 0.28);
    ctx.quadraticCurveTo(-W * 0.55, -L * 0.1, -W * 0.36, bow);
    ctx.fill();
    ctx.strokeStyle = 'hsl(' + b.hue + ',65%,42%)';
    ctx.lineWidth = Math.max(1.5, 0.06 * z) * 1.2;
    ctx.stroke();
    // fundo interno
    ctx.fillStyle = '#d8cfba';
    ctx.beginPath();
    ctx.moveTo(-W * 0.22, bow + L * 0.08);
    ctx.lineTo(W * 0.22, bow + L * 0.08);
    ctx.lineTo(W * 0.34, L * 0.3); ctx.lineTo(W * 0.3, stern - L * 0.06);
    ctx.lineTo(-W * 0.3, stern - L * 0.06); ctx.lineTo(-W * 0.34, L * 0.3);
    ctx.closePath(); ctx.fill();

    // velejador (bolinha no lado de barlavento, escorando conforme adernagem)
    const hikeX = -b.sailSide * W * (0.15 + 0.3 * clamp(b.heelRatio, 0, 1));
    ctx.fillStyle = '#3b3b3b';
    ctx.beginPath(); ctx.arc(hikeX, L * 0.12, Math.max(0.12 * z, 2), 0, TAU); ctx.fill();

    // leme
    ctx.strokeStyle = '#7a5230';
    ctx.lineWidth = Math.max(0.05 * z, 1.5);
    ctx.beginPath();
    ctx.moveTo(0, stern);
    const rud = -b.rudder * 0.6;
    ctx.lineTo(Math.sin(rud) * 0.35 * z, stern + Math.cos(rud) * 0.35 * z);
    ctx.stroke();

    // vela: curva do mastro (perto da proa) à valuma, no ângulo da retranca
    const mastY = bow + L * 0.14;
    const boom = b.boomAngle + Math.PI; // desenhada p/ ré do mastro
    const sailLen = L * 0.92 * (1 - 0.25 * Math.sin(b.heel)); // encurta com banda
    const tipX = Math.sin(boom) * sailLen * -1 * 0 + Math.sin(b.boomAngle) * sailLen;
    const tipY = mastY + Math.cos(b.boomAngle) * sailLen;
    // barriga da vela p/ sotavento proporcional à profundidade regulada
    const belly = (0.14 + 0.30 * b.depth) * sailLen * (b.luffing ? 0.25 : 1);
    const perpX = Math.cos(b.boomAngle) * -b.sailSide;
    const perpY = -Math.sin(b.boomAngle) * -b.sailSide;
    const midX = Math.sin(b.boomAngle) * sailLen * 0.5 + perpX * belly * -1;
    const midY = mastY + Math.cos(b.boomAngle) * sailLen * 0.5 + perpY * belly * -1;

    ctx.save();
    ctx.translate(heelOff * 0.4, 0);
    const flut = b.luffing ? Math.sin(this.t * 25 + b.hue) * 0.08 * z : 0;
    ctx.fillStyle = b.isPlayer ? 'rgba(255,252,240,0.96)' : 'rgba(243,238,226,0.92)';
    ctx.strokeStyle = b.stalled ? 'rgba(200,60,50,0.9)' : 'rgba(120,110,95,0.8)';
    ctx.lineWidth = Math.max(0.04 * z, 1);
    ctx.beginPath();
    ctx.moveTo(0, mastY);
    ctx.quadraticCurveTo(midX + flut, midY, tipX, tipY);
    ctx.lineTo(tipX * 0.92, tipY);
    ctx.quadraticCurveTo(midX * 0.8 + flut, midY, 0, mastY + L * 0.06);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    // faixa colorida na vela (identificação)
    ctx.strokeStyle = 'hsla(' + b.hue + ',70%,45%,0.85)';
    ctx.lineWidth = Math.max(0.07 * z, 1.5);
    ctx.beginPath();
    ctx.moveTo(Math.sin(b.boomAngle) * sailLen * 0.25, mastY + Math.cos(b.boomAngle) * sailLen * 0.25);
    ctx.quadraticCurveTo(midX * 0.6, midY * 0.98, tipX * 0.8, tipY * 0.98);
    ctx.stroke();
    ctx.restore();

    // biruta no topo do mastro (como no Opti real) — só no jogador.
    // Desenhada afastada do casco p/ não parecer parte da proa.
    if (b.isPlayer) {
      const awDir = angDiff(normAng(b.apparentFlowDir), b.heading);
      const mastYv = bow + L * 0.14;
      ctx.save();
      ctx.translate(heelOff * 0.4, mastYv);
      // pé do mastro
      ctx.fillStyle = '#7a5230';
      ctx.beginPath(); ctx.arc(0, 0, Math.max(0.07 * z, 1.5), 0, TAU); ctx.fill();
      ctx.rotate(awDir);
      ctx.strokeStyle = '#ff9f2e';
      ctx.lineWidth = Math.max(0.05 * z, 1.2);
      ctx.beginPath(); ctx.moveTo(0, -0.34 * z); ctx.lineTo(0, 0.30 * z); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, 0.30 * z); ctx.lineTo(-0.11 * z, 0.08 * z);
      ctx.moveTo(0, 0.30 * z); ctx.lineTo(0.11 * z, 0.08 * z);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    this._label(b, p);

    // indicador de punição
    if (b.race && b.race.penaltyTurns > 0) {
      ctx.save();
      ctx.fillStyle = '#ff4545';
      ctx.font = 'bold ' + (11 * this.dpr) + 'px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText('⟳' + b.race.penaltyTurns * 360 + '°', p.x, p.y - L * 0.85);
      ctx.restore();
    }
  }

  _label(b, p) {
    const ctx = this.ctx;
    ctx.save();
    ctx.font = (9.5 * this.dpr) + 'px system-ui';
    ctx.textAlign = 'center';
    ctx.fillStyle = b.isPlayer ? '#ffe95e' : 'rgba(255,255,255,0.75)';
    ctx.fillText(b.name, p.x, p.y + OPTI.LOA * this.cam.zoom * this.dpr * 0.85);
    ctx.restore();
  }

  // realce da linha na pré-largada (verde aquém / vermelho além)
  _drawLineAids(game) {
    const race = game.race;
    if (race.phase !== 'prestart' || !game.player) return;
    const d = race.lineDist(game.player.pos);
    if (d > -0.5) {
      const ctx = this.ctx;
      ctx.save();
      ctx.fillStyle = 'rgba(255,60,60,0.12)';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      ctx.restore();
    }
  }
}
