# Backlog e limitações conhecidas

## Limitações atuais (aceitas por ora)

- **Largada da IA**: primeira fila realista (9-25 s), mas a cauda demora
  1-4 min — perfil de flotilha de escolinha, não de mundial. O jogador
  bate a IA na largada com timing razoável.
- **Sem ondas**: nada de surf de onda discreta, pumping (regra 42),
  submarining de proa; o "surf" é só o muro de arrasto mais alto na popa.
- **Regras simplificadas**: sem R15 (adquirindo direitos), R16 (mudar de
  rumo dando espaço), R17 (rumo devido), R19/20 (obstáculos/espaço p/
  virar); R18 sem a persistência fina do 18.2 nem 18.3 (virar na zona);
  sem exoneração formal (R43). Auto-arbitragem instantânea, sem protesto.
- **Punições da IA vs jogador**: contatos IA×IA em baixa velocidade não
  são arbitrados (anti-churn) — um jogador malicioso pode "usar" um barco
  parado como escudo.
- Chegada do barla-sota na própria linha de largada (comum em clube;
  campeonato usaria linha própria a barlavento da última perna? IODA
  termina no contravento perto de M2 — só o trapézio faz isso aqui).
- Capotagem: modelo simples (vira, espera, desvira de través); sem
  tartaruga, sem água no barco/bailer.
- Som: só buzina de sinal; sem vento/água.

## Ideias futuras

- **Ondas** com fase própria: surf discreto (empurrão por onda na popa),
  pumping limitado (1 por onda, R42), proa enterrando com peso à frente.
- **Modo treino**: barco livre sem regata, com professor virtual apontando
  erros de regulagem/escora em tempo real.
- **Replay/ghost** da regata (posições já são determinísticas por semente).
- **Rake do mastro** como regulagem de terra (entre regatas): pontaria vs
  potência, helm de barlavento.
- Rule 42 (bombear/rolar) com botão e juiz de flagrante.
- Recall geral + bandeira preta; UFD listado no quadro do comitê.
- Série com descartes visíveis e placar detalhado por regata.
- Melhorar a cauda da largada da IA (a fila de trás ainda hesita em
  tráfego denso).
- Touch/mobile (hoje é teclado).

## Convenções de trabalho

- Qualquer mudança de física/IA: rodar `dev/stats.js` ANTES e DEPOIS
  (8 sementes, 12 nós no mínimo; +18 nós se mexer em potência/banda) e
  `dev/steer.js`/`dev/polar.js` se tocar no barco. Comparar com os números
  de referência em ia-e-testes.md.
- Textos de UI seguem a nomenclatura do CLAUDE.md (espicha/esteira/burro/
  vela panejando/inclinação/caçar-soltar).
- Unidades internas SI (m, s, rad, N); exibição em nós e graus-bússola.
