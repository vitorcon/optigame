# Mecânica do jogo e regras de regata

## Fluxo

Tela 1 (perfil: nome, peso 30-55 kg → escora, dicas de regulagem, ajudante
de escota) → tela 2 "Instrução de Regata" (encarte de papel com o croqui
do percurso desenhado em SVG conforme as opções — Anexo 1, como nas IRs
reais — e previsão do tempo ilustrada: rosa com leque de oscilação ±5/11/17°
e ondas pela força; condições padrão preenchidas + clima SORTEADO: vento
6-20 nós, estabilidade estável/oscilante/oscilante/instável) com botões
**Alterar** e **LARGAR** →
série de N regatas (1/3/5) → tela de resultados entre regatas →
classificação final da série. O placar acumula em `Game.seriesScores`
(low point; 1 descarte a partir de 5 regatas).

Condições padrão da instrução: trapézio IODA, 1 volta, contravento curto
(220 m), pré-largada 3 min, bandeira Papa, 5 adversários, 3 regatas.
O botão Alterar abre as opções completas: vento médio (4-22 nós),
estabilidade, percurso (barla-sota ou trapézio IODA), contravento
(220/300/450 m), voltas (1/2), adversários (3-9), pré-largada (90 s/3 min/
5 min), bandeira P ou U, regatas na série. Dicas de regulagem = marcas
amarelas de ótimo; ajudante de escota = auto-trim se o jogador não mexer
por 2,5 s. O nome do jogador entra na classificação e nos resultados
(adversários nunca usam o mesmo nome).

## Controles

Cockpit: ←/→ leme (progressivo: toque ~35%, segurando chega a 100% em ~1 s);
↑/↓ escota; A/Q bolina (contínua); W/S escora. E = virada/jibe automático
(espelha o TWA). **R** = tela de regulagem (espicha Q/A, esteira W/S, burro
E/D, contraburro T/G — discreto, uma volta por toque, 0-5 voltas, ou pelo
dropdown com o mouse) com wireframe da vela — **a regata não pausa**.

**Modo celular** (detecção por `pointer: coarse`; `?touch=1` força p/
testar): slider horizontal de leme na base (solta → cana centra), slider
vertical de escota à direita (cima caça), botões VIRAR/VELA/⏩/⏸ à
esquerda, pinça = zoom. Escora e bolina são AUTOMÁTICAS (mesma lógica da
IA). Na tela R os termômetros são arrastáveis (toque ou mouse). HUD
compacto: sem termômetros nem classificação; minimapa some em altura
<500 px. Tudo client-side, mesmo link. L laylines, Z zonas,
D dicas, X tempo 1×/2×/4×, P pausa, M som, +/−/roda zoom (1,8-26 px/m),
Tab/H ajuda, Enter avança telas.

## Sequência de largada (RRS 26)

Configurável: 5 min real (5-4-1-0), 3 min ou 90 s. Sinais com buzina
(WebAudio) e bandeiras no HUD: atenção (classe) → preparação (P ou U) →
1 minuto (arriada) → tiro. `Race.clock` é negativo antes do tiro.

- **OCS (bandeira P)**: casco na linha/percurso no tiro → bandeira X +
  buzina; o barco deve voltar INTEIRO p/ aquém da linha e largar de novo;
  se não voltar, pontua OCS (inscritos+1).
- **Bandeira U**: sobre a linha no tiro → UFD (desclassificado direto).
- Largada válida = cruzar o segmento pin↔comitê de baixo p/ cima após o
  tiro (extensões da linha não valem).

## Percursos

- **Trapézio** (default; anexo da instrução de regata, montado POR
  BOMBORDO/anti-horário): largada → bóia 1 (barlavento) → bóia 2 través
  p/ a ESQUERDA (~62° do eixo, 2/3 do contravento, um pouco a sotavento)
  → gate 3 na popa (o anexo mostra bóia única, mas gate vale) →
  contravento curto → linha de chegada logo a sotavento da bóia 2.
- **Barla-sota**: largada → M1 (barlavento) → gate de sotavento
  (2 boias, 30 m) → [voltas] → chegada na própria linha de largada.
- Linha de largada: comprimento `max(44, 2.8 × LOA × nBarcos)` m,
  perpendicular ao vento médio no sinal de atenção; comitê a boreste,
  pin a bombordo.
- Detecção de montagem de marca: cruzar o plano perpendicular à perna a
  <34 m da marca; gate/chegada: cruzamento de segmento. Se o barco
  escorrega por fora, a IA volta e contorna de novo (ver ia-e-testes).

## Regras de rota implementadas (auto-arbitragem, sem protesto)

Em `Race.mustKeepClear(a, b)` e `_zonePriority`:

| Regra | Implementação |
|---|---|
| R10 bordos opostos | bombordo se mantém afastado (tack = sinal do TWA) |
| R11 mesmo bordo c/ safo | barlavento se mantém afastado (projeção no eixo do vento) |
| R12 mesmo bordo s/ safo | quem vem por popa (projeção no rumo, ±1 LOA) |
| R13 virando por davante | `justTackedTimer` 1,5 s após cruzar a proa do vento |
| R18 zona da marca | zona = 3 LOA (~6,9 m); mais perto da marca = de dentro = tem espaço; NÃO vale entre bordos opostos no contravento |
| R22 | barco cumprindo punição se mantém afastado de todos |
| R31 tocar marca | punição de 1 volta (360°) |
| Infração de rota | punição de 2 voltas (720°, regra 44.1) |

Contato físico: círculos de raio 0,46 LOA; separação posicional + anulação
apenas da velocidade de aproximação (tangencial preservada). Culpado =
quem devia se manter afastado. **Punições viram giro real**: acumula
rotação (`penaltyRotation`) até `voltas × 2π × 0,92`; chegar com punição
pendente = DSQ.

Amortecedores de jogabilidade (decisões deliberadas):
- Punição máxima pendente = 2 voltas (não acumula infinito).
- Sem punição se o culpado está sem seguimento (<0,55 m/s) — parado não
  tem como se manter afastado; só o empurrão físico.
- IA×IA só é arbitrado com ambos acima de 1,2 m/s (senão o bolo da
  largada vira cascata de punições irreal). **Contatos com o jogador são
  SEMPRE arbitrados.**
- Cooldown de 14 s por par de barcos.

## Pontuação (Apêndice A, low point)

1º = 1 pt etc. Letras = inscritos + 1: OCS (queimou e não voltou),
DNS (nunca largou), DNF (não chegou no prazo), DSQ, UFD. Barco ainda em
prova quando a regata encerra pontua pela **classificação ao vivo**
(perna + distância à próxima marca). Limite: 9 min após o 1º colocado
(ou 45 min totais) → DNF. Série: soma, 1 descarte com 5+ regatas.

## Vento sujo e indicadores

Sombra de vento: cone a sotavento do vento APARENTE de cada barco,
~7 LOA de alcance, até 45% de perda + turbulência (25% de perda extra de
CL). HUD mostra: relógio/bandeiras, vento (velocidade/direção/tendência
LIFT-REFUGADA), velocidade/VMG/TWA/posição, minimapa, avisos contextuais
(panejando, estol, vento sujo, muita inclinação, OCS, punição pendente).
