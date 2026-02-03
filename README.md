# Metrônomo Timer (WebAudio) — Projeto em HTML/CSS/JS

Este projeto é um **metrônomo avançado** (single-page app) feito em **HTML + CSS + JavaScript**, com foco em **precisão de tempo** usando **WebAudio Scheduler** (lookahead) e recursos de estudo (timer, treinos, polirritmia, etc.).

> **Estrutura do projeto (3 arquivos)**
- `index.html` — markup da interface (todos os controles e modais)
- `styles.css` — tema/estilo completo do app
- `renderer.js` — **toda a lógica** (estado, áudio, UI bindings, persistência, etc.)

---

## Recursos principais (o que o app já faz)

### Núcleo (metrônomo)
- **Scheduler com lookahead (WebAudio)** para maior precisão (reduz drift/jitter em comparação com `setInterval` puro).
- Clique com **acento** (forte/fraco) e **pausas**.
- **Editor de célula rítmica** em grade (Forte / Fraco / Pausa) + playhead visual.

### Estudo / Rotinas
- **Timer (contagem regressiva)** com parada automática.
- **Intervalos tipo Pomodoro** (ex.: tocar X min, descanso Y min).
- **BPM progressivo (BPM Increment)** por tempo ou por número de compassos.
- **Aquecimento (rampa de BPM)** com curva configurável.

### Polirritmia
- Módulo de **polirritmia** (metrônomo extra) com grid/padrão próprio.
- Playhead visual independente + controle de volume do poly.

### Treinos e eventos (modo “Treino” / Event Bar)
- Sistema de **eventos de treino** com parâmetros (BPM, duração, compasso/metros, padrões).
- **Histórico/edição de eventos** (tabela e modal).
- Visualizações (ex.: **histórico em canvas** / gráficos auxiliares).

### Persistência
- Estado salvo em `localStorage` com chave:
  - `STORAGE_KEY = "metronomo_timer_v1"`
- Mantém configurações e rotinas entre sessões (sempre que possível no browser).

---

## Como rodar (modo simples)
Como é um SPA puro, você pode rodar de duas formas:

### Opção A — abrir direto (mais simples)
1. Clique duas vezes em `index.html` e abra no navegador.

> Observação: alguns navegadores podem impor restrições ao `file://` dependendo de recursos. Se algo não funcionar como esperado, use a opção B.

### Opção B — servidor local (recomendado)
No **VSCode**, instale a extensão **Live Server** e:
1. Abra a pasta do projeto
2. Clique em **“Go Live”**
3. Acesse a URL local gerada (ex.: `http://127.0.0.1:5500`)

---

## Notas de funcionamento (WebAudio)
- O áudio só inicia após **interação do usuário** (política do navegador).  
  Ex.: clique em “Play” para liberar o `AudioContext`.
- Mudanças em BPM/padrões devem preservar:
  - **precisão temporal**
  - **continuidade do scheduler**
  - **integridade da UI (estado/valores)**

---

## Arquitetura (visão rápida para desenvolvimento)

### `renderer.js` (monolito organizado por seções)
O arquivo está dividido por blocos, por exemplo:
- Utils / Ícones inline
- Persistência de estado
- Bindings de DOM
- Tema e escala da UI
- FX / Playheads
- MIDI quick button
- BPM Increment e Aquecimento
- **Audio scheduler (WebAudio)**
- Polirritmia
- Transições e Timer/Intervalos
- Presets/rotinas/treinos
- Modais e histórico de eventos

**Importante:** o `renderer.js` mistura (a) estado global, (b) lógica de áudio, (c) atualização do DOM.
Qualquer refatoração deve ser feita em **etapas pequenas** para não quebrar o timing.

---

## O que NÃO pode quebrar
1. **Precisão do metrônomo** (scheduler/lookahead).
2. **Persistência** do estado (`localStorage`).
3. **Fluxo Play/Pause/Stop** (principal).
4. **Edição de padrão** (grid e playhead).
5. **Timer/intervalos** (término automático e transições).

---

## Como pedir ajuda ao Codex (do jeito que funciona bem)

### 1) Dê contexto e restrições
Peça para o Codex começar com diagnóstico + plano, antes de alterar tudo:

**Prompt recomendado (copiar e colar):**
> Leia `index.html`, `styles.css` e principalmente `renderer.js`.  
> 1) Faça um diagnóstico dos pontos frágeis (precisão, drift, UI travando, acoplamento, bugs prováveis).  
> 2) Proponha melhorias priorizadas (alto impacto / baixo risco).  
> 3) Implemente **apenas 1 ou 2 melhorias** em um patch pequeno.  
> 4) Inclua checklist de testes manuais para validar que a precisão não piorou.

### 2) Trabalhe por “tickets” (PRs pequenos)
Em vez de “melhorar tudo”, use tickets, por exemplo:
- “Separar camada de áudio do DOM (sem mudar UI)”
- “Adicionar preset export/import JSON”
- “Criar modo diagnóstico: medir jitter do scheduler e logar”
- “Melhorar acessibilidade/atalhos sem mexer no áudio”

### 3) Sempre exigir testes manuais
Peça ao Codex para deixar uma lista do tipo:
- Teste 120 BPM por 3 min (sem drift perceptível)
- Trocar BPM durante execução
- Ativar/desativar timer e intervalos
- Alterar padrão no grid com o metrônomo tocando
- Ligar/desligar polirritmia

---

## Convenções sugeridas (para evoluir com segurança)
- Mudanças no áudio: **sempre** pequenas, com validação prática.
- Mudanças de UI: preferir mexer em `index.html` + `styles.css` com impacto mínimo no JS.
- Persistência: qualquer mudança no schema do estado deve:
  - manter retrocompatibilidade, ou
  - versionar e migrar o state.

---

## Próximas melhorias (ideias objetivas)
- **Modo diagnóstico**: exibir jitter médio/pico do scheduler e eventos perdidos.
- **Export/Import** de presets/rotinas em JSON.
- **Atalhos de teclado** (play/pause/stop, BPM +/-).
- Refatoração gradual: separar `audioEngine`, `uiState`, `storage`, `trainer`.

---

## Licença
Defina aqui se for compartilhar. Se for uso pessoal, pode deixar “All rights reserved” ou similar.
