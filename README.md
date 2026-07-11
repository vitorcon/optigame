# ⛵ Simulador de Optimist

Simulador de regata na classe Optimist, focado em fidelidade: física de velejo
por forças (não é animação em trilho), regulagens reais do rig do Optimist,
vento vivo com oscilações e rajadas, e as Regras de Regata à Vela (RRS)
auto-arbitradas.

## Como rodar

Não precisa instalar nada:

1. Abra o arquivo `index.html` no navegador (dois cliques), **ou**
2. No terminal: `python3 -m http.server 8642` dentro da pasta e acesse
   `http://localhost:8642`.

## Comandos

| Tecla | Ação |
|---|---|
| ← → | Leme |
| ↑ / ↓ | Caçar / soltar a escota |
| A / Q | Abaixar / erguer a bolina (contínuo) |
| W / S | Escora: mais p/ fora / sentar p/ dentro (meio do termômetro = na borda; mínimo = peso a sotavento) |
| **R** | **Tela de regulagem da vela** (regata continua!): Q/A espicha, W/S esteira, E/D burro, T/G contraburro (uma volta por toque, ou dropdown com o mouse), com a vela em wireframe |
| E | Virada por davante / jibe automático |
| L | Laylines · Z zonas de marca · D dicas de regulagem |
| X | Acelerar o tempo (1×/2×/4×) · P pausa · M som |
| + / − / roda do mouse | Zoom · Tab/H ajuda |

**No celular** o jogo detecta a tela de toque e troca os controles:
slider de leme na base (solte para centrar), slider de escota à direita,
botões VIRAR/VELA/tempo/pausa, pinça para zoom — escora e bolina ficam
automáticas, e os termômetros da tela de regulagem são arrastáveis.
Melhor em paisagem (celular deitado).

## O modelo físico (js/boat.js)

Cada barco integra forças a 90 Hz:

- **Vento aparente** = vento verdadeiro − velocidade do barco (soma vetorial).
  Acelerou, o aparente vai para a proa — precisa caçar ou arribar.
- **Vela como asa**: sustentação e arrasto em função do ângulo de ataque
  (aparente − retranca). Pico de CL ≈ 1,5 em ~28°; solta demais = vela panejando
  (sem força); caçada demais = estol (força suja e muita banda). Na popa é o
  arrasto que empurra — como no barco real.
- **Casco e bolina**: arrasto anisotrópico (bolina segura o través, deriva de
  poucos graus), muro de arrasto na velocidade de casco (~3,6 nós, Fr≈0,4),
  surf parcial na popa com rajada. Bolina erguida na popa = menos molhada.
- **Adernagem**: momento da vela × escora do velejador (peso configurável
  30–55 kg). Banda derruba potência; passou do limite, capotagem — e desvirar
  leva ~15 s.
- **Escora**: o momento de endireitamento depende de onde o velejador está
  (peso a sotavento ↔ borda ↔ escora máxima). Sem escorar na brisa, o barco
  deita e capota; peso a sotavento é técnica de vento muito fraco.
- **Regulagens** (tela R; ótimos por vento/mareação, guias Doyle/North):
  - *Espicha* (sprit): controla a valuma ALTA/twist do topo; solta sob
    pressão aparece o vinco diagonal (arrasto). Fraco = um pouco solta;
    médio = caçada (lisa); forte = solta p/ despejar; popa = caçada.
  - *Esteira* (outhaul): profundidade do pé — fraco/popa = cheia; forte = plana.
  - *Burro* (vang): tensão da valuma com a escota aberta — no contravento a
    escota já fecha a valuma; na popa e no vento forte o burro é essencial.
  - *Contraburro* (0-5 voltas inteiras): segura a retranca no mastro p/ o
    burro caçado não repuxar a testa. Poucas voltas p/ o burro atual =
    testa repuxada (vinco vertical, draft avante); demais = testa frouxa.
    Regra prática: acompanhe o burro (~1 volta por 1/5 de burro).
  - Twist despeja mais **banda** do que potência (o braço do centro de
    esforço cai) — soltar espicha/burro é o caminho real de despotencializar.
  - *Escota*: retranca ~na quina do espelho no contravento; ~90° na popa.
- **In irons**: parado de proa no vento, o barco anda de ré e o windage sopra
  a proa p/ sotavento — saia arribando até ~65-70° e ganhando seguimento.
- **Velocidades-alvo** (validadas na simulação): cingido ~2,9-3,2 nós a 45° do
  vento real com 10-12 nós; popa 3-4 nós com surtos; virada perde ~40% e
  recupera em ~6 s.

## Vento (js/wind.js)

- Direção média oscila (senoides + ruído Ornstein-Uhlenbeck) — amplitude e
  período conforme a "estabilidade" escolhida; shift persistente opcional.
- **Rajadas**: células que nascem a barlavento e derivam a ~80% do vento.
  Mancha **escura** na água = mais vento; clara = calmaria. Vá nas escuras.
- **Vento sujo**: sombra de ~7 comprimentos a sotavento do vento *aparente*
  de cada barco, com até ~45% de perda + turbulência.

## Regras implementadas (js/race.js)

- Sequência de largada RRS 26 (opção 5 min real, 3 min ou 90 s), bandeira P
  (volte e largue de novo) ou U (UFD).
- OCS com bandeira X e recall individual.
- Rota: **R10** (BP×BE), **R11** (barlavento×sotavento), **R12** (safo por
  popa), **R13** (virando por davante), **R18** (zona de 3 comprimentos —
  não vale entre bordos opostos no contravento), **R31** (tocar marca).
- Punições da regra 44: **360°** (marca) e **720°** (rota) — gire de verdade;
  chegar com punição pendente = DSQ. A arbitragem é automática, sem protesto.
- Percursos: **barla-sota** com gate ou **trapézio IODA**
  (START–1–2–3–FINISH, montado por bombordo).
- Pontuação **low point** (Apêndice A): letras = inscritos+1, série com
  descarte a partir de 5 regatas.

## Estrutura

```
index.html      página, HUD e menus (PT-BR)
js/util.js      vetores, ângulos, RNG com semente
js/wind.js      campo de vento (oscilação, rajadas, vento sujo)
js/boat.js      física do Optimist
js/ai.js        adversários (largada, shifts, laylines, regras)
js/race.js      percurso, sinais, regras, pontuação
js/render.js    canvas: água, rajadas, barcos, marcas, laylines
js/main.js      loop, teclado, HUD, série
dev/sim.js      simulação headless: node dev/sim.js [min] [nós] [barcos] [semente]
```

## Fontes da pesquisa

- [RRS 2025–2028 — World Sailing](https://media.sailing.org/sailing/wp-content/uploads/2025/07/29083752/2025-2028-RRS-with-Changes-and-Corrections.pdf)
- [IODA Class Rules 2022](https://www.optiworld.org/uploaded_files/2022%20IODA-Rules-Final%20March%201_22.pdf_2893_en.pdf) — casco 2,30 m / 35 kg, vela ~3,3-3,5 m², rig de esprit
- [IODA Race Management Guidelines](https://www.optiworld.org/uploaded_files/Document_2639_20180715012857_en.pdf) — percurso trapézio, linha, gate
- [Doyle Sails — Opti Tuning Guide](https://www.doylesails.com/wp-content/uploads/2021/05/opti-tuning-guide.pdf) e [North Sails — Optimist Speed Guide](https://www.northsails.com/en-us/blogs/north-sails-blog/optimist-dinghy-speed-guide) — regulagem por faixa de vento
