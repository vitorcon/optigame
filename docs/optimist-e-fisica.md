# O Optimist e a física do jogo

Fontes da pesquisa: IODA Class Rules 2022, IODA Race Management Guidelines,
North Sails Optimist Speed Guide, Doyle Sails Opti Tuning Guide, RRS
2025-2028 (links no README). O modelo é de FORÇAS integradas (não é barco
em trilho): tudo emerge de vento aparente + aerodinâmica + hidrodinâmica.

## O barco (constantes `OPTI` em boat.js)

| Parâmetro | Valor | Fonte |
|---|---|---|
| LOA | 2,31 m (classe: 2300±7 mm) | class rules |
| Boca | 1,13 m | class rules |
| Casco mínimo | 35 kg (armado ~45) | class rules |
| Vela (quadrilateral, rig de espicha) | 3,3 m² | class rules (3,3-3,6) |
| Massa total simulada | 35 + 10 (rig/bolina/leme) + velejador 30-55 kg | — |
| Velocidade de casco | 1,90 m/s ≈ 3,7 nós (1,25·√LWL) | Fr ≈ 0,40 |
| Altura do centro de esforço | 1,15 m | estimado |
| Zona de marca | 3 × LOA | RRS 18 |
| Velejador | 30-55 kg, escora na borda, sem trapézio | classe (até 15 anos) |

Rig: mastro ≤2350 mm sem estais, retranca, espicha (sprit) ≤2286 mm na
diagonal ao pico. Controles reais → controles do jogo: escota, espicha
(tensão da diagonal → valuma alta/twist do topo/vinco), esteira (outhaul →
profundidade do pé), burro (vang → valuma com escota aberta), contraburro
(voltas 0-5, só inteiras → segura a retranca no mastro p/ o burro não
repuxar a testa), bolina retrátil, posição do corpo (escora).

## Passo de física (90 Hz, Euler semi-implícito, boat.js `update`)

### 1. Vento aparente
```
AW = TW(pos) − v_barco          (vetores; TW já com vento sujo)
awa = ângulo do AW na proa (assinado; + = vento por boreste)
twa = idem p/ vento verdadeiro; tack = sign(twa)
```

### 2. Forma da vela (das regulagens, 0..1 cada)
```
camber  = clamp(1 − 0.82·esteira, 0.12, 1)          # barriga (this.depth)
sheetLeech = (1 − escota) · clamp(1 − |awa|/110°, 0, 1)
leech   = max(burro, 1.1·sheetLeech)                # tensão de valuma efetiva
twist   = 0.55·(1 − espicha) + 0.45·(1 − leech)
vinco   = max(0, 0.5 − espicha) · clamp(AWS/6, 0, 1)
luffPull = burro − contraburro/5      # desequilíbrio na testa (this.luffPull)
```
No contravento a ESCOTA fecha a valuma (burro quase irrelevante); na popa
só o BURRO segura. Espicha manda no topo. `luffPull > 0` = testa repuxada
(vinco vertical no mastro, draft avante); `< 0` = testa frouxa (rugas) —
os dois só custam via trimEff e aparecem na tela R.

### 3. Retranca e ângulo de ataque
```
maxBoom = lerp(8°, 90°, escota)      # escota limita a abertura
boom    = min(|awa|, maxBoom) no lado de sotavento
alpha   = |awa| − boom               # ângulo de ataque
```
A vela troca de lado sozinha quando o aparente passa à frente do través
(|awa| < 80°, virada) ou da popa (|awa| > 155°, JIBE com chicotada de
inclinação `heel += clamp(tws·0.045, 0.05, 0.5)`). Vela "aback" de orça =
força zero (pressionada no mastro); by-the-lee ainda gera força.

### 4. Aerodinâmica
```
q  = ½·1.225·3.3·AWS²
alphaStall = (25 + 6·camber)°
CLmax = (1.12 + 0.52·camber) · (1 − 0.30·twist) · trimEff
CL: 0 em alpha≤0 (panejando); CLmax·sin(90°·α/αstall) até o estol;
    pós-estol 0.85·CLmax·sin(2α)/sin(2αstall) (→0 em 90°)
CD = (0.055 + 0.05·camber + 0.06·vinco) + 1.35·sin²(α); panejando: +0.08
trimEff = clamp(1 − 0.30·dEspicha² − 0.42·dEsteira² − 0.22·dBurro²
                  − 0.18·luffPull², 0.55, 1)
          (desvios vs. Boat.optimalTrim — ver tabela abaixo)
L = q·CL ⊥ ao aparente;  D = q·CD ∥
F_avante  = L·sin|awa| − D·cos|awa|         (× cos^1.3(heel): banda perde)
F_lateral = −lado_do_vento·(L·cos|awa| + D·sin|awa|)
```
Na popa quem empurra é o ARRASTO (α ~90°) — sai naturalmente da decomposição.

### 5. Inclinação e escora (quase-estática)
```
braçoCE = 1.15·(1 − 0.22·twist)     # twist despeja a parte ALTA
momento = |F_lat|·braçoCE·cos(heel)
alavanca do velejador = lerp(−0.14, 0.58, escora)   # 0=sotavento, .5=borda, 1=máx
rightMax = m_crew·g·max(alavanca, 0.03) + 35·g·0.10
heelRatio = momento/rightMax
heel → 0.62·clamp(ratio,0,1.6)^1.4 (tau 0.7 s) + bias de 16°·(peso a sotavento)
CAPOTAGEM: ratio>1.35 (ou heel>55°) por 0.9 s → vira; desvira em
8 + 0.15·m_crew + rand·5 s, sai de través ao vento
```

### 6. Hidrodinâmica
```
surf   = smoothstep((|twa|°−100)/60)·0.35        # muro mais alto na popa
v_hull = 1.90·(1+surf)
cFwd   = 7.5·(1 + 2.6·(u/v_hull)^6)·(1 − 0.05·(1−bolina));  DE RÉ ×4.5
F_av  −= cFwd·u|u| + 6·leme²·u|u|                # arrasto de leme = freio real
cLat   = 420·(bolina: 0.10+0.90·b)·(estol da bolina: deriva/u>0.22 → ×0.35)
F_lat −= cLat·w|w| + 60·w                        # deriva fica em poucos graus
```

### 7. Guinada
```
uEff = max(|u|, 0.28)·sign(u)
M  = 26·leme·uEff|uEff|                          # leme + = boreste; DE RÉ inverte
M += lado·|F_lat|·0.06·(0.4+heel)                # helm de barlavento (orça em rajada)
M −= [12 + 43·min(|u|/1.2, 1)]·r + 6·r|r|        # amortecimento HIDRODINÂMICO:
                                                 # forte c/ seguimento (giro morre
                                                 # em ~0.4 s), quase nulo parado
windage: parado e aproado (|twa|<75°, v<0.7), proa cai p/ sotavento com
  torque (1.4 + tws·0.8)·fallOff, lado com histerese de 8° (sem isso o
  barco vira "dardo de ré" estável no olho do vento)
Iz = 22 kg·m²
```

## Regulagem ótima (Boat.optimalTrim — base Doyle/North)

| Vento | Espicha | Esteira | Burro |
|---|---|---|---|
| <6 nós | 0,45 (vinco leve, topo torce) | solta (pé fundo 0,80) | 0,20 |
| 6-12 | →0,70 (lisa) | →0,55-0,45 | 0,20→ |
| >12 (sobrepot.) | →0,35 (despeja topo) | caçada (pé 0,30-0,18) | →0,85 (máx) |
| Popa (mistura por smoothstep(TWA 90-150°)) | 0,75 | +0,25 de pé | 0,55-0,85 |

Contraburro ótimo: `cb = round(burro·5)` voltas — acompanha o burro p/
zerar o luffPull (burro 0,2 → 1 volta; 0,85 → 4 voltas).

Bolina: baixada no contravento, ~0,2 na popa. Escora: barco PLANO no
contravento; peso a sotavento só em drifter.

## Polar validado (dev/polar.js, trim ótimo, equilíbrio)

| TWA→ | 45° | 60° | 90° | 120° | 150° | 175° |
|---|---|---|---|---|---|---|
| 6 nós | 2,11 | 2,41 | 2,60 | 2,56 | 2,54 | 2,34 |
| 10 nós | 2,66 | 2,99 | 3,28 | 3,30 | 3,61 | 3,57 |
| 14 nós | 2,79 | 3,14 | 3,65 | 3,75 | 4,24 | 4,31 |
| 18 nós | 3,46 | 3,70 | 3,80 | 4,07 | 4,66 | 4,80 |

Alvos da pesquisa (batidos): 10 nós cingido 2,5-3,0 / popa 2,5-3,5;
15-20 nós cingido 3,0-3,6 / popa 3,5-5 c/ surf. Virada: cruza o vento em
~1,6 s, retém 65-80%. Zona morta ±~42-45°; in irons = deriva de ré ~0,5-1 kn
com leme invertido.

## Lições de tuning (caras — não repetir)

1. A vela PRECISA trocar de lado quando o aparente cruza a proa (não só no
   jibe) — sem isso metade da frota nasce "aback" e morta.
2. `Math.pow(cos(heel), x)` com heel >90° = NaN, e um NaN infecta a frota
   inteira via cálculo de vento sujo em 1 frame. Clamps salvos.
3. Amortecimento de guinada fixo alto = barco parado não gira (nem cai do
   irons); baixo = "quilhado oceânico" (giro segue por segundos). Tem que
   ser ∝ velocidade.
4. Sinais perto de twa=0 oscilam a cada frame: qualquer lógica lado-do-vento
   precisa de HISTERESE (8°), senão os torques se cancelam.
5. De ré o leme responde INVERTIDO — física e IA precisam saber.
