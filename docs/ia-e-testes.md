# As IAs: arquitetura, histórico de evolução e ferramentas de teste

## Arquitetura (js/ai.js — AIController)

Cada adversário tem `skill` 0,62-0,96 sorteado, que escala: erro de
regulagem, atraso de leitura de shift (14→4 s), TWA de cingir (50°→44°),
TWA de popa (140°→155°), margens de largada e velocidade de resposta da
escora/escota.

Ordem de decisão por frame (update):
1. **Regulagem contínua**: espicha/esteira/burro → ótimo ± erro por skill
   (tau 3 s); bolina por mareação (tau 1,5 s); escora segue a banda
   (`hike → clamp(heelRatio·1.15−0.05)`, piso 0,6 no contravento c/ brisa,
   tau 0,3-0,8 s — criança escora RÁPIDO).
2. **Punição pendente**: afasta-se do barco mais próximo (máx 7 s) e gira.
3. **Recuperação de irons** (histerese): entra com v<0,5 e |twa|<70°; cai
   p/ o lado ATUAL da proa (histerese de 8° — ver bug #7) a twa 68°, escota
   solta se aproado; só libera com v>1,6 ou |twa|>100°.
4. **Manobra comprometida** (`_tackTarget`): virada/jibe segue até
   completar (<10° do alvo) — sem isso toda virada abortava no frame
   seguinte (bug #4).
5. **Fases**: pré-largada → não-largou → OCS-retorno → chegou → regata
   (contravento/través/popa por perna).

### Pré-largada
- Patrulha em MOVIMENTO na própria raia (lat ±clamp(0,16·linha, 6, 26) m,
  profundidade 10-24 m por lineFrac/skill), vaivém de través meio
  despotencializado (escota com folga em TAXA, +0,3/s sobre o autoSheet) —
  barco parado no bolo = enrosco.
- `tNeed = dist/vmc + margem(9→4 s)`, vmc = 0,85+0,25·skill: caminho
  cingido é diagonal, a velocidade ÚTIL é bem menor que a do barco.
- Aproximação: cinge p/ o ponto na linha a POTÊNCIA TOTAL; freio (escota
  0,7) só se `dist/t < 0,55·vmc` (muito cedo) — a pairada absorve a sobra.
- Colado na linha cedo E a <18 m do próprio ponto: **paira aproado**
  (twa ~55°, escota solta) segurando o lugar; a saída da pairada é o
  gatilho `lerp(4, 6, skill)` s antes do tiro (craque arma antes e cruza
  acelerado). Perto da linha mas LONGE do ponto: desce a twd±125° e
  reposiciona. Pairando, a recuperação de irons NÃO engata (parado de
  propósito; o windage desencalha a proa com a escota solta).
- Passou por cima antes do tiro: volta imediatamente.
- Não-largou pós-tiro: cruza pelo ponto MAIS PERTO (frac clamp 0,15-0,85),
  +10 m acima; ignora barcos <1,3 m/s como ameaças (só obstáculos).

### Contravento
TWA ótimo por skill; média móvel da direção → vira em refugada além de
5-9°; laylines a 0,92·TWA (não ultrapassa); foge de vento sujo persistente;
perto da marca aproxima pela layline de boreste (chega com direitos).

### Popa
TWA 140-155°, jiba quando o outro bordo aponta ≥12° melhor p/ a marca,
bolina erguida, reta final mira a marca.

### Regras/anti-colisão (_avoidBoats)
Horizonte: 8 LOA / tcpa 10 s / dcpa 1,8 LOA. Se `mustKeepClear`:
- BP × BE no contravento com velocidade (>1,2 m/s, tcpa>2,5 s): **CAMBA**
  p/ boreste (manobra comprometida).
- Senão: arriba e passa por popa (desvio comprometido por 1 s, lado fixo).
- O desvio NUNCA aponta p/ dentro da zona morta (quem desvia arriba, não
  orça até morrer) — bug #6.

### _steerTo (piloto)
`leme = clamp(1.5·erro − 0.85·yawRate)`; **de ré inverte o comando**
(bug #8). Sem velocidade p/ virar (alvo do outro lado do vento, v<1,05):
NÃO roda 360 por sotavento — acelera a twa 70° do bordo atual e vira
depois com força.

## Histórico de bugs (a saga — não reintroduzir!)

1. **Vela aback permanente**: só trocava de lado no jibe (>155°); quem
   cruzava a proa do vento ficava com força ZERO p/ sempre; e a colocação
   inicial invertia o lado. Fix: troca quando aparente < 80° da proa.
2. **NaN em cascata**: `_dodgeT` undefined → leme NaN → posição NaN →
   infectava a frota via vento sujo em 1 frame. (E cos(heel>90°)^1.3.)
3. **Laylines invertidas**: condição de virada trocada → barcos saíam do
   percurso p/ sempre sem virar.
4. **Manobra sem compromisso**: comandava a virada 1 frame e voltava ao
   rumo velho no seguinte (tackTimer) → nenhuma virada completava.
5. **Barreira refletora na linha** (o pior): no estado não-largou, a <2 m
   da linha o alvo pulava p/ 20 m ABAIXO ("desce primeiro") → barcos
   investiam, davam meia-volta a 3 m do bronze, em loop eterno. Sementes
   inteiras sem NINGUÉM largar. Fix: só desce se realmente acima (+1,2 m).
6. **Desvio p/ a zona morta**: dodge girava o alvo p/ barlavento → irons →
   ciclo. Fix: desvio sempre arriba.
7. **Dardo de ré**: aproado andando p/ trás, sign(twa) oscilava a cada
   frame e os torques (windage + leme da IA) se cancelavam — barco estável
   de ré por minutos. Fix: histerese de lado (8°). Segunda encarnação: a
   recuperação com histerese de 15° DESFAZIA viradas que morriam depois de
   cruzar o vento (loop infinito de tentativas a 18 nós). Fix: 8°.
8. **Leme invertido de ré**: a IA se auto-estabilizava aproada andando de
   ré (realimentação positiva). Fix: inverter comando com v<−0,1.
9. **Churn de punição**: contatos em série no bolo → 720° atrás de 720°
   (um barco chegou a dever 10 voltas). Fix: cap de 2 voltas + sem
   arbitragem IA×IA em baixa velocidade + regra 44.2 (afastar antes de girar,
   com prazo de 7 s — dois punidos fugiam em paralelo p/ sempre).
10. **Restage**: manobra de "abortar e reatacar a largada" MEDIU pior no
    A/B (mediana 408→166 s ao remover) — removida. Lição: intuição de
    melhoria ≠ melhoria; medir sempre.
11. **A saga da largada atrasada** (frota cruzando com mediana de 80-95 s
    pós-tiro; jul/2026). Quatro causas independentes, cada uma medida:
    - *Freio com ETA otimista*: `early = t − dist/velocidade` usava a
      velocidade CHEIA num caminho cingido (diagonal) — o barco achava que
      chegaria cedo, freava, e chegava sistematicamente atrasado. Fix:
      aproximação a potência total; freio só se dist/t < 0,55·vmc.
    - *Alvo alternando de bordo*: em `_sailableHeadingTo`, com o alvo quase
      alinhado ao vento `lat≈0` trocava o sinal a cada frame → alvo pulava
      ±45° → proa no vento → estol → recuperação. Fix: histerese de 6 m
      (+ abre 14° quando lento: a 45° sem velocidade o helm de barlavento
      vence o leme e o barco orça sozinho até o irons).
    - *Escota saturada na patrulha*: `sheet += 0,12` POR FRAME → 100% solta
      em 4 frames → barco morto → recuperação. Fix: folga em taxa (0,3/s).
    - *Pairada-armadilha*: pairar valia em qualquer ponto da linha (barcos
      estacionados na ponta errada por minutos, dP 90-110 m) e a
      recuperação sequestrava o barco pairando (parado de propósito) p/
      twa 68°, derivando p/ longe. Fix: pairar só a <18 m do ponto, senão
      reposicionar; sem recuperação durante a pairada. E a *varredura da
      patrulha* (±26 m fixos) estourava as pontas de uma linha de 44 m
      (frac −0,6..1,7) — fix: ±0,16·linha.
    - A/B negativos (não reintroduzir): sair da recuperação a 1,15 m/s com
      proa >55° (mediana 69→97 s — loop de viradas que morrem, cf. #7);
      piso de escota 0,35 na recuperação (60 s: 69→89 s).
12. **Fuga infinita pós-marca** (descoberto ao testar o trapézio novo —
    pré-existente, o trapézio nunca tinha rodado headless): o barco chegava
    a 22 m da marca, escorregava por FORA do raio de contorno (26 m) e a
    perna não avançava; com a marca a sotavento, as laylines do `_upwind`
    mandavam cingir p/ sempre — barcos a 400+ m mar afora, DNF. Fix duplo:
    `_upwind` volta direto quando |brgWind| > 110° (marca ficou p/ trás) e
    raio de contorno 26→34 m.

## Ferramentas de teste (dev/, Node puro — sem navegador)

Os módulos js/ (menos render/main) rodam em `vm` do Node.

- **`node dev/sim.js [min] [nós] [nBarcos] [semente] [préLargadaS]`** —
  regata completa verbosa: estado da frota a cada 30 s, cruzamentos de
  linha, trace fino do B1 enquanto não largou (velocidade, twa, sheet,
  recuperação, banda, escora), contatos penalizados, resultado.
  Pré-largada padrão 60 s; o jogo usa 180 s por padrão (90/180/300 no menu).
- **`node dev/stats.js [N] [nós] [nBarcos] [préLargadaS]`** — N sementes →
  largadas por barco, mediana/p80/pior, "nunca largaram", chegadas,
  contatos. **É o árbitro de qualquer mudança de IA/física.** O sistema é
  caótico: uma semente já produziu 2 falsas melhorias e 1 falsa regressão.
  Medir largada nos DOIS cenários: 60 s (benchmark histórico, apertado —
  os barcos nascem parados 31-65 m abaixo da linha) e 180 s (o que o
  jogador vê).
- **`node dev/steer.js`** — feel do leme: orçadinha de toque (deve mudar
  3-8° sem cruzar o vento) e virada a leme cheio (deve cruzar em ~1,6 s e
  sair com seguimento).
- **`node dev/polar.js`** — velocidade de equilíbrio por TWA × vento com
  trim ótimo; comparar com os alvos da pesquisa (tabela em
  optimist-e-fisica.md).

### Números de referência (estado atual, jul/2026 pós-saga da largada)
- 12 nós, 6 barcos, 8 sementes, **pré-largada 180 s** (padrão do jogo):
  largada mediana ~35-55 s, p80 ~70-90 s, pior ~140-170 s, primeiros
  barcos 6-20 s, zero nunca-largou, 47-48/48 chegam, ~4-6 contatos/regata
  (a linha agora é disputada de verdade).
- 12 nós, **pré-largada 60 s** (benchmark histórico): mediana ~65-75 s,
  p80 ~100-130 s, 45-48/48 chegam, ~3 contatos/regata.
- 18 nós, 180 s: mediana ~55-75 s, todos chegam.
- 9 barcos, 180 s: mediana ~30-40 s, p80 ~50-70 s, sem degradação.

### Testar no navegador
O preview estrangula o rAF em segundo plano (tempo quase não passa e
screenshots ficam velhos). Para avançar: rodar o loop na mão via eval —
```js
const h = 1/60;
for (let s = 0; s < 300/h; s++) {
  game.wind.update(h);
  for (const b of game.boats) if (b.ai) b.ai.update(h, game);
  const prev = game.boats.map(b => ({x: b.pos.x, y: b.pos.y}));
  for (const b of game.boats) b.update(h, game.wind, game.boats);
  game.race.update(h, prev);
}
game.race.sounds.length = 0;
```
e p/ screenshots da frota: `game.paused = true` + posicionar
`game.renderer.cam` (o follow do jogador roda no rAF).
