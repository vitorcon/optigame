# Simulador de Optimist — guia do projeto

Simulador de regata da classe Optimist. HTML5/Canvas + JS puro, **sem build,
sem dependências** — abre por `index.html` ou `python3 -m http.server 8642`
(há `.claude/launch.json` com o server `optigame`). UI toda em PT-BR.

## Documentação (ler antes de mexer)

| Arquivo | Conteúdo |
|---|---|
| [docs/mecanica-e-regras.md](docs/mecanica-e-regras.md) | Fluxo do jogo, controles, largada, RRS implementadas, punições, pontuação |
| [docs/optimist-e-fisica.md](docs/optimist-e-fisica.md) | O barco, TODAS as fórmulas de física com os valores do código, polar validado |
| [docs/raia-e-clima.md](docs/raia-e-clima.md) | Campo de vento (oscilações, rajadas, vento sujo), geometria de percurso |
| [docs/ia-e-testes.md](docs/ia-e-testes.md) | Arquitetura da IA, histórico de bugs/correções, ferramentas de teste e números de referência |
| [docs/backlog.md](docs/backlog.md) | Limitações conhecidas e ideias futuras |
| [README.md](README.md) | Visão do jogador (como jogar) |

## Estrutura do código

```
index.html      página, HUD, menus, tela R de regulagem (CSS inline)
js/util.js      vetores, ângulos-bússola, RNG com semente (mulberry32)
js/wind.js      WindField: oscilação + ruído OU + células de rajada + vento sujo
js/boat.js      física do barco (classe Boat + constantes OPTI)
js/ai.js        AIController: largada, tática, regras, recuperações
js/race.js      Race: percurso, sinais, motor de regras, pontuação
js/render.js    canvas do mar + drawSailWireframe (tela R)
js/main.js      Game: loop, teclado, HUD, série de regatas
dev/            ferramentas headless (Node) — ver abaixo
```

## Regra de ouro: como testar

**NUNCA avalie mudança de física/IA por uma regata só — o sistema é caótico
e uma semente engana (já causou 2 falsas melhorias e 1 falsa regressão).**

```
node dev/stats.js 8 12 6 180  # 8 sementes, 12 nós, 6 barcos, pré-largada
                              # 180 s (padrão do jogo) → mediana/p80 de
                              # largada, chegadas, contatos penalizados
node dev/stats.js 8 12 6      # idem, pré-largada 60 s (benchmark apertado)
node dev/sim.js 30 12 6 42    # 1 regata verbosa (semente 42) c/ trace do B1
node dev/steer.js             # feel do leme: orçadinha fina + virada completa
node dev/polar.js             # velocidades de equilíbrio por TWA × vento
```

Números de referência saudáveis (jul/2026):
- Largada (180 s): mediana ~35-55 s pós-tiro (12 nós), ~55-75 s (18 nós);
  primeiros barcos em 6-20 s; **zero** "nunca largou"; 47-48/48 chegam.
  Com pré-largada 60 s: mediana ~65-75 s.
- Polar: cingido 2,7 kn @10 nós / 3,5 kn @18 nós (TWA 45°); popa 3,6-4,8 kn.
- Virada: cruza o olho do vento em ~1,6 s, sai com ~65-80% da velocidade.
- Contatos penalizados: ~3 por regata (60 s) / ~4-6 (180 s, linha disputada).

O preview do navegador **estrangula o rAF em segundo plano** — para avançar
tempo num teste manual, rode o loop de física via `preview_eval` (ver
docs/ia-e-testes.md).

## Nomenclatura obrigatória (pedidos do Vitor)

- **espicha** (nunca esprit), **esteira** (outhaul), **burro** (vang),
  **vela** (nunca pano), **vela panejando** (nunca lavando),
  **inclinação** (nunca adernagem), sempre **caçar/soltar** (nunca tesar).
- Termômetros: mais caçado/baixado/escorado = barra mais cheia. O da
  bolina enche DE CIMA P/ BAIXO (acompanha a bolina descendo: A baixa =
  barra desce, Q ergue = barra recolhe).
- Cockpit: leme ←/→, escota ↑/↓, bolina A/Q, escora W/S.
  Tecla **R** abre a regulagem (espicha Q/A, esteira W/S, burro E/D,
  contraburro T/G em voltas inteiras 0-5) **sem pausar a regata**.
