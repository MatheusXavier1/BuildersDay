# Arquitetura — Monitor Inteligente da Mobilidade (v2: chatbot)

**Produto:** um assistente de mobilidade que conhece a sua rotina e avisa a hora de sair de casa, com base em dados reais de GPS da SMTR em replay. Tem duas portas de entrada sobre a mesma API:

- **Chat Web** estilo WhatsApp, na Vercel.
- **Bot Telegram**, no Railway.

Não há login nem banco. A conversa e a rotina vivem só na aba do navegador ou no `Map` em memória do bot.

Os contratos ficam em `src/types/mobility.ts`, que é a fonte única. `src/lib/schemas/` só reexporta esse arquivo.

## Prioridades

1. Produto publicado e funcionando ponta a ponta: web e Telegram.
2. Qualidade do código e fluxo agêntico, com ferramentas e traços visíveis.
3. README do time.
4. *(Opcional, fora do caminho crítico)* CSVs em lote (`entregas/previsoes-*.csv` e `eventos.csv`), que o `pipeline/` já gera.

## Fluxo

```mermaid
flowchart LR
  subgraph Py["pipeline/ (offline, 1x)"]
    A[(caso-adicional 371)] --> B[build_bundle.py]
    C[(exemplos/linha-629)] --> B
    G[(gtfs_schedule.zip)] --> B
    H[(historico: tempos típicos)] --> B
  end
  B --> J[src/data/replay-bundle.json]
  subgraph Vercel["Next.js /api (runtime Node)"]
    J --> CHAT[/api/chat — LLM + ferramentas/]
    J --> PRO[/api/proactive — regras + LLM triagem/]
    CAL[/api/calendar/parse — sem LLM/]
  end
  WEB[Chat Web — estado na aba] --> CHAT & PRO & CAL
  TG[bot/telegram.ts no Railway — Map chatId] --> CHAT & PRO & CAL
```

## Quem faz o quê nos três níveis

| Nível | Onde roda | Como | Modelo registrado |
| --- | --- | --- | --- |
| 1. ETA | `build_bundle.py`, pré-calculado por minuto | Tempo típico por linha × trecho × horário, aprendido no histórico e corrigido por GBM, nunca por veículo. Nos 5 exemplos: 80,1% com erro de até 2 min, contra 40,3% da linha de base | `modelo_previsao` = `trecho-historico-gbm-v1` |
| 2. Eventos | `build_bundle.py`, reaproveitando `pipeline/detectar.py` | Regras e estatística: `atraso`, `comboio`, `buraco`, `desvio`, `viagem_nao_saiu`, com evidência numérica | `modelo_detector` = `regra-<tipo>-v1` |
| 3. Triagem | `/api/proactive` | Gemini decide se interrompe o usuário, com que confiança e com que texto | `modelUsed` = `google/<GEMINI_MODEL>`, verificado com `assertModelosDistintos` |

O LLM nunca calcula ETA nem detecta eventos. Ele só consulta o que já foi calculado, por meio das ferramentas, e decide como falar com o usuário.

## Regras de dados (valem para o pipeline)

- **Anti-vazamento:** em cada frame `t`, use só registros com `datetime < t` **e** `minuto_utc < t`. Os eventos têm `detectado_em <= t`.
- **IDs são texto.** No pandas, use `dtype=str` e `keep_default_na=False`.
- **Ligação ao GTFS** só pelo `shape_id`: `trips` → `stop_times` → `stops`. Nunca pelo `trip_id`.
- **Limpeza:** descarte duplicatas, corrija o relógio quando a diferença for de ±3h e descarte posições fora do município.

## `src/data/replay-bundle.json` (`ReplayBundle`, version 2)

Gerado por `python3 pipeline/build_bundle.py` (cerca de 1 min com o modelo já treinado) e validado por `pipeline/validar_bundle.mjs`. Fica versionado no Git e tem **cerca de 12 MB**, com teto de **15 MB**. O motivo: cada veículo guarda 15 pontos à frente, para o alerta enxergar ônibus 10 a 25 min adiante. O tamanho cabe com folga no limite de 250 MB das funções da Vercel, e `next.config.ts` inclui o arquivo nas rotas.

```jsonc
{
  "version": 2,
  "gerado_em": "2026-11-28T16:00:00Z",
  "modelo_previsao": "trecho-historico-gbm-v1",
  "modelo_detector": "regras-v1",
  "stops": { "3065O00003C0": { "stop_id": "3065O00003C0", "stop_name": "Silva Mourão",
                               "lat": -22.9, "lon": -43.3, "servicos": ["371"] } },
  "scenarios": [
    { "id": "caso-adicional-371", "servico": "371", "fonte": "mobilidade/caso-adicional/gps.jsonl.gz",
      "inicio": "2026-01-03T13:00:00Z", "fim": "2026-01-03T14:10:00Z",
      "events": [ /* DetectedEvent[] */ ],
      "frames": [ { "t": "2026-01-03T13:30:00Z",
                    "vehicles": [ /* VehicleState[] com proximos: StopETA[] (até 15) */ ] } ] },
    { "id": "exemplo-629", "servico": "629", "fonte": "mobilidade/exemplos/linha-629/gps.jsonl.gz",
      "inicio": "2026-11-21T13:00:00Z", "fim": "2026-11-21T14:30:00Z", "events": [], "frames": [] }
  ]
}
```

**Relógio simulado.** Os dois cenários são de dias diferentes. O servidor usa só a **hora** do `simulatedTime` (`horaDoDiaUtc`) e a aplica à data de cada cenário. A janela útil vai das **13:00 às 14:10 UTC, ou seja, das 10h00 às 11h10 no Rio**. A UI sempre mostra o relógio simulado. O padrão é 10h15, com velocidade 10× na demo.

O frame usado para um instante `t` é o último frame com `frame.t <= t`. Para chegadas em um ponto, junte os `proximos` de todos os veículos com aquele `stop_id` e ordene por `chegada_prevista`.

## Rotina consolidada (`ConsolidatedRoutineItem`)

As três fontes convivem na mesma lista e não se excluem:

| `source` | Origem | Exemplo |
| --- | --- | --- |
| `google_calendar` | `.ics` exportado do Google Agenda, ou o botão de agenda demo | "Consulta 11:00, 28/11" |
| `fixed_chat` | Rotina fixa dita no chat; usa `daysOfWeek` | "aula às 11h de seg a sex, pego o 371 no ponto X" |
| `adhoc_chat` | Compromisso avulso dito no chat; usa `date` | "amanhã tenho compromisso às 10h50" |

- `targetTime` é a hora do compromisso, em `HH:MM` no horário do Rio.
- `bufferMinutes` é o tempo de casa até o ponto mais uma folga. O padrão é 10.
- `originStopId` igual a `null` significa que ainda falta saber o ponto, e o chat pergunta.
- **Para a demo funcionar**, os compromissos precisam cair dentro da janela de replay, entre 10h30 e 11h30 no Rio. A agenda demo já vem assim.

## Rotas (`src/app/api/*/route.ts`)

O LLM vem sempre de `src/lib/agents/model.ts` (Gemini). As rotas não guardam estado. O cliente manda a rotina inteira em cada chamada.

### `POST /api/chat` — modo reativo
- **Entrada:** `ChatRequest { messages (as últimas 30), simulatedTime, routine, channel }`.
- **Saída:** `ChatResponse { reply, updatedRoutine, toolTraces }`. A resposta é JSON, não stream, para servir igual à web e ao Telegram.
- **Implementação:** `generateText({ model, tools, stopWhen: stepCountIs(5) })`. As ferramentas (`ChatToolName`) são:
  - `buscar_ponto`: recebe um nome ou linha e devolve `StopInfo[]`, pesquisando em `bundle.stops`;
  - `consultar_eta`: devolve `StopETA[]` no `simulatedTime`;
  - `consultar_eventos`: devolve os `DetectedEvent[]` com `detectado_em <= t`;
  - `salvar_rotina`: o LLM extrai um `fixed_chat` ou `adhoc_chat`; o servidor valida com `ConsolidatedRoutineItem` e gera o `id`;
  - `remover_rotina`: apaga um item pelo `id`.
- **Rotina:** as ferramentas mexem numa cópia da rotina recebida. Ela volta inteira em `updatedRoutine`, e o cliente substitui a sua.
- **Rastreio:** cada chamada de ferramenta gera um `ToolTrace`. A UI mostra os traços em "como cheguei nisso".
- **Prompt** em pt-BR, com respostas curtas em texto simples. O modelo nunca inventa horário: se nenhuma ferramenta devolveu um dado, ele diz que não sabe.

### `POST /api/proactive` — modo proativo + triagem (Nível 3)
- **Entrada:** `ProactiveRequest { simulatedTime, routine, notifiedKeys }`.
- **Saída:** `ProactiveResponse { shouldNotify, alertMessage, confidence, modelUsed, evidence, eventKey }`.
- **Implementação, em ordem:**
  1. **Código determinístico.** Para cada item com `originStopId` que vale hoje (`date` igual à data simulada, ou o dia da semana dentro de `daysOfWeek`), pegue os ETAs das `preferredLines` no ponto. Escolha o ônibus que chega mais perto de `targetTime − 20 min` sem passar desse limite. Calcule `leaveBy = chegada − bufferMinutes` e junte os eventos ativos dessa linha ou ponto.
  2. **Filtro.** Siga adiante só se `0 <= minutesUntilLeave <= 15` e se o `eventKey` não estiver em `notifiedKeys`. Caso contrário, responda `shouldNotify:false`, `modelUsed:"nenhum"` e `evidence:null`. Isso economiza chamadas ao LLM.
  3. **LLM de triagem.** Chame `generateObject({ model, schema: ProactiveLLMOutput })` com a `evidence`. O LLM decide se vale interromper, com que confiança, e redige o alerta "hora de sair" (até 280 caracteres) citando a linha, o minuto e o evento, se houver.
  4. Chame `assertModelosDistintos(evidence.detector, modelUsed)` e devolva o `eventKey`. O cliente adiciona esse `eventKey` a `notifiedKeys`.
- **Frequência:** a web chama a cada 15 s reais enquanto a aba está aberta. O bot faz um ciclo único a cada 15 s, passando por todas as sessões.

`ProactiveRequest` atende uma pessoa por vez: o bot chama a rota uma vez por sessão.

### `POST /api/calendar/parse`
- **Entrada:** `{ ics: string }` ou `{ demo: true }`.
- **Saída:** `CalendarParseResponse { items, ignored }`, com todos os itens em `source: "google_calendar"`.
- **Sem LLM e sem dependência nova.** Um parser mínimo de `VEVENT` lê:
  - `SUMMARY` → `title`;
  - `DTSTART` → `targetTime` e `date`, convertidos para a hora do Rio;
  - `LOCATION` → `destinationLabel`;
  - `RRULE:FREQ=WEEKLY;BYDAY=` → `daysOfWeek`, com `date` igual a `null`.
- **Eventos de dia inteiro** entram em `ignored`.
- **Demo:** devolve de 2 a 3 itens fixos, dentro da janela, ligados a pontos reais das linhas 371 e 629.

## Bot Telegram (`bot/telegram.ts`)

- Roda com Node ≥ 24 (`node bot/telegram.ts`, que remove os tipos nativamente). O script é `"bot": "node bot/telegram.ts"`.
- **Sem bibliotecas novas:** usa só `fetch` com long polling em `getUpdates` e `sendMessage`. Importa os contratos por caminho relativo: `../src/types/mobility.ts`.
- **Estado:** `Map<chatId, SessionState>` em memória. Se o Railway reiniciar, as sessões se perdem, como na web.
- **Comandos:**
  - `/start`: explica o bot e ajusta o relógio para 10h15 em 10×;
  - `/agenda_demo`: chama `/api/calendar/parse` com `{ demo: true }`;
  - `/hora HH:MM`: ajusta o relógio simulado;
  - `/rotina`: lista os itens da rotina;
  - **documento `.ics`:** o bot baixa o arquivo e chama `/api/calendar/parse`;
  - **qualquer outro texto:** vai para `/api/chat` com `channel: "telegram"`.
- **Proativo:** a cada 15 s, o bot chama `/api/proactive` para cada sessão com rotina. Quando a resposta vem com `shouldNotify` verdadeiro, envia o `alertMessage`.
- **Variáveis no Railway:** `TELEGRAM_BOT_TOKEN` e `API_BASE_URL` (a URL da Vercel).

## Chat Web (`src/app/page.tsx`, do UICraft)

- **Estado:** `useState` com `messages`, `routine`, `notifiedKeys` e o relógio (`simulatedNow`). Não usa `localStorage`.
- **Tela:** uma única tela com a lista de mensagens, o campo de texto e o cabeçalho com o relógio simulado e os botões "Importar .ics", "Agenda demo" e "Ajustar hora".
- **Alertas proativos** aparecem como mensagens do assistente, destacadas e com a confiança visível.
- **Rotina:** um painel lateral simples lista a rotina e o `source` de cada item.

## Variáveis de ambiente

| Onde | Variável |
| --- | --- |
| Vercel | `GOOGLE_GENERATIVE_AI_API_KEY`, `GEMINI_MODEL` (opcional) |
| Railway | `TELEGRAM_BOT_TOKEN`, `API_BASE_URL` |

## Pastas

```
pipeline/              Python (io_gps, gtfs, tempos_tipicos, previsao, detectar, build_bundle)
src/data/replay-bundle.json
src/types/mobility.ts  contratos
src/lib/server/        bundle.ts (carrega e valida 1x), eta.ts, events.ts, routine.ts, ics.ts
src/lib/agents/        model.ts, chat.ts (tools + prompt), proactive.ts (triagem)
src/app/api/           chat, proactive, calendar/parse
src/app/page.tsx       chat web
bot/telegram.ts        bot Railway
entregas/              CSVs opcionais
```
