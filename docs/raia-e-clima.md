# A raia: vento, rajadas e geometria do campo de regata

## Campo de vento (js/wind.js — classe WindField)

O vento é um campo `W(x, y, t)` com quatro camadas:

### 1. Direção média oscilante
```
dir(t) = base + A·sin(2πt/T + φ1) + 0.4A·sin(2πt/0.37T + φ2)
       + shift_persistente·clamp(t/900, 0, 1) + ruído_OU
```
- Estabilidade (menu): estável A=5° T=420 s · oscilante A=11° T=260 s ·
  muito instável A=17° T=160 s.
- Shift persistente sorteado por regata: ±6° (normal) a ±12° (instável) —
  frente/rotação de brisa ao longo da prova.
- Ruído Ornstein-Uhlenbeck: σ=3°, correlação 40 s (tremido realista).
- Intensidade global também "respira" (OU ±6%, correlação 60 s, clamp
  −25%/+30%).

É a base da TÁTICA: navegando amurado, refugada além do limiar = hora de
virar. O HUD compara a direção local com uma média móvel lenta e mostra
LIFT/REFUGADA.

### 2. Células de rajada e calmaria
14 células vivas; cada uma: raio 35-110 m, vida 60-200 s, 62% de chance de
ser rajada (+12% a +38% de vento) senão calmaria (−12% a −35%), e um
micro-shift próprio de ±9°. Nascem FORA da área, a barlavento, e derivam a
sotavento a 80% da velocidade do vento (como na natureza). Envelope
gaussiano suave + fade in/out de 15 s.

**Renderização**: textura 96×96 amostrada do campo real a cada 0,22 s —
rajada = mancha ESCURA na água, calmaria = mancha clara/lisa. É informação
tática legítima: vá até as manchas escuras. Riscos de espuma alinhados com
o vento local completam a leitura.

### 3. Vento sujo (sombra dos barcos)
Para cada barco, cone a sotavento do seu vento **APARENTE** (não o real):
alcance 7 LOA, meia-largura crescendo de 0,7 a 1,7 LOA. Perda de até 45%
na velocidade perto do barco + turbulência que corta até 25% do CL de quem
está na sombra. IA foge de sombra persistente (>4-10 s) virando.

### 4. Amostragem
`wind.sample(x, y)` = direção média + Σ células; usado por barco (física),
pela textura da água e pelos riscos. Sem grade — funções analíticas, barato.

## Geometria da raia (js/race.js)

- Eixo do percurso = vento médio no sinal de ATENÇÃO (`windAtStart`) — se o
  vento girar durante a prova, o percurso fica torto de propósito (um lado
  favorecido), como na vida real.
- Linha de largada: `max(44, 2.8·LOA·N)` m, perpendicular ao eixo; comitê
  (barquinho desenhado, bandeira laranja) na ponta de boreste, pin
  (boia laranja) a bombordo. A frota é posicionada 35-50 m a sotavento.
- Barla-sota: M1 a `beat` m (220/300/450) diretamente a barlavento do
  centro da linha; gate de sotavento (2 boias amarelas, 30 m de boca) a
  55 m acima da linha; chegada = a própria linha.
- Trapézio (START–1–2–3–FINISH, anexo da instrução de regata): montado
  POR BOMBORDO (anti-horário). Bóia 1 a barlavento da largada; perna 2 de
  través p/ a ESQUERDA (olhando p/ barlavento) a ~62° do eixo com 2/3 do
  contravento; gate 3 (2 boias, 30 m de boca — o anexo mostra bóia única,
  mas gate vale) a sotavento da bóia 2; chegada em linha própria curta
  logo a sotavento da bóia 2 (boias azuis), alcançada por um contravento
  curto a partir do gate.
- Zonas de 3 LOA desenhadas tracejadas; laylines de M1 a partir de ±45° do
  vento MÉDIO (verde = boreste, vermelha = bombordo), toggle L.
- Referências IODA usadas p/ escala: prova-alvo de ~50 min no mundial
  (encurtada aqui p/ 10-20 min), linha real = 1,5·casco·N (alargada p/
  2,8 por causa da IA), gate real ~30 m, limites de vento 4-25 nós.

## Condições e efeitos práticos

| Vento | Comportamento emergente |
|---|---|
| 4-6 nós | Subpotenciado: vela cheia, escora p/ dentro (ou sotavento), bolina ~full; VMG baixo, oscilações valem ouro |
| 8-12 | Full power: escora na borda→máxima, trim padrão |
| 14-18 | Sobrepotenciado: despotencializar (espicha solta, esteira caçada, burro máximo), rajada = escorar + soltar escota; capotagem se dormir |
| Popa forte | Surf parcial (muro de casco +35%), jibe com chicotada — risco real de virar |

Tempo acelerado (X: 1×/2×/4×) só multiplica o dt da física; o vento evolui
na mesma escala. O rAF do navegador em segundo plano estrangula o loop —
ver nota de teste no CLAUDE.md.
