# Bora Lá · Monitor de Mobilidade

Assistente de mobilidade para o Rio: diz onde está o ônibus, avisa quando sair e cruza sua rotina com os dados reais de GPS.

## Links

- **Produto web (Vercel):** `https://buildersday-ten.vercel.app/`
- **Bot do Telegram (Railway):** `[COLE_O_HANDLE_DO_BOT]` — `[COLE_A_URL_DO_RAILWAY_SE_HOUVER]`

## Teste em 1 minuto

1. Abra o link da Vercel. Os dados da demo começam às **10:15** (horário do Rio). O chat está vazio.
2. **Modo Reativo:** clique em **"Onde está o 371?"**. O agente responde com a previsão da linha 371 nos pontos próximos.
3. **Três fontes de rotina:**
   - clique em **📅 Agenda → "Conectar Google Agenda (Demo)"**;
   - clique em **"Tenho aula todo dia às 11:30 pegando o 371"** (rotina fixa);
   - envie: *"Hoje tenho consulta médica às 11:25 na Praça Tiradentes, saio do ponto Santo Antônio pegando o 371"* (evento avulso).
   - Abra **📋 Rotina (3)**: aparecem os 3 itens, cada um com a etiqueta da origem (Google Agenda, Rotina Fixa, Avulso).
4. **Modo Proativo:** clique em **+5 min** algumas vezes. Ao chegar perto do horário, o agente envia sozinho um **⚠️ Aviso Proativo** que cruza sua rotina, a previsão do Nível 1 e os eventos do Nível 2. Clique em **▶ Ver evidência IA** para ver a evidência, a confiança e os modelos usados.
5. **Efemeridade:** recarregue a página. Tudo volta limpo, sem login e sem persistência.

Também dá para testar pelo Telegram: abra o bot e envie `/start`, `/agenda`, `/rotina` ou texto livre.

## Como cobrimos os 3 níveis do desafio

| Nível | O que faz | Onde está |
|---|---|---|
| **1 — Previsão (ETA)** | Prevê a chegada do ônibus em cada ponto usando só o GPS **anterior** ao momento da previsão (anti-vazamento: `datetime < t` e `minuto_utc < t`). Liga o GPS ao trajeto pelo `shape_id` do GTFS. | `pipeline/prever.py`, `pipeline/tempos_tipicos.py`, `pipeline/gtfs.py` |
| **2 — Detector de eventos** | Regras determinísticas, **sem LLM**: `buraco`, `comboio`, `atraso`, `desvio` e `viagem_nao_saiu`. Cada evento traz evidência factual e confiança. | `pipeline/detectar.py` (modelo `rule-based-v1`) |
| **3 — Triagem e decisão proativa** | Um agente LLM (Google Gemini, via Vercel AI SDK) decide se avisa a pessoa, com texto em pt-BR e até 200 caracteres. O modelo de triagem é **diferente** do detector e é checado em `assertModelosDistintos`. | `src/lib/agents/triage.ts`, `src/lib/agents/proactive.ts` |

Esses 3 níveis aparecem no aviso proativo: a evidência do Nível 2 e a decisão do Nível 3 vão juntas, com o modelo usado em cada um.

**Consolidação das 3 fontes de rotina:** Google Agenda (`.ics` ou demo), rotina fixa (ex.: aula todo dia) e evento avulso (conversa) são unidos num único cadastro da pessoa, cada um com sua origem. A rotina é consultada a cada avanço do relógio, junto com os níveis 1 e 2.

## Arquitetura (repositório único)

```
BuildersDay/
├── src/                  Next.js App Router (TypeScript strict, Tailwind)
│   ├── app/              página "/" (chat) e Route Handlers /api/*
│   ├── app/api/chat      agente reativo (Vercel AI SDK, Gemini)
│   ├── app/api/proactive aviso proativo (Níveis 1+2+3)
│   ├── app/api/calendar/parse  lê .ics / demo da agenda
│   ├── lib/agents/       modelo (model.ts), chat, triagem e proativo
│   ├── lib/schemas/      contratos Zod
│   ├── types/mobility.ts  tipos compartilhados (fonte única)
│   └── data/replay-bundle.json  replay leve gerado pelo pipeline
├── pipeline/             Python: processamento em lote (GPS .xz/.gz + GTFS)
│   └── build_replay.py   gera src/data/replay-bundle.json
├── bot/telegram.ts       Bot do Telegram (grammy), roda no Railway
├── entregas/             CSVs obrigatórios (previsões e eventos)
├── docs/ARCHITECTURE.md  contratos das rotas e formato do bundle
└── mobilidade/           dados do desafio (arquivos pesados fora do git)
```

- **Vercel:** serve o Next.js e as rotas. O replay roda a partir de um JSON leve, sem processar GPS em tempo de requisição.
- **Railway:** roda o bot do Telegram (`npm run bot`), que chama as rotas da Vercel por `API_BASE_URL`.
- **Python:** `pipeline/` gera os CSVs de entrega e o bundle. Não roda na Vercel.

## Como rodar

```bash
npm install
cp .env.example .env.local        # preencha GOOGLE_GENERATIVE_AI_API_KEY
npm run dev                        # http://localhost:3000
npm run bot                        # bot do Telegram (precisa de TELEGRAM_BOT_TOKEN e API_BASE_URL)
python3 -m pip install -r pipeline/requirements.txt
python3 pipeline/build_replay.py   # regenera src/data/replay-bundle.json
```

## Deploy

**Vercel (produto web)**
- Importe o repositório. Framework: Next.js. Branch: `main`.
- Variáveis de ambiente (Settings → Environment Variables):
  - `GOOGLE_GENERATIVE_AI_API_KEY` — chave do Gemini (obrigatória)
  - `GEMINI_MODEL` — opcional, padrão `gemini-flash-lite-latest`
  - `GEMINI_FALLBACK_MODEL` — opcional, padrão `gemini-3.5-flash`

**Railway (bot do Telegram)**
- Crie um serviço a partir do repositório. Comando de start: `npm run bot`.
- Variáveis de ambiente:
  - `TELEGRAM_BOT_TOKEN` — token do BotFather (obrigatória)
  - `API_BASE_URL` — URL da Vercel, ex.: `https://seu-app.vercel.app` (obrigatória)

Nunca commite `.env.local`: ele é ignorado pelo `.gitignore`.

## Dados e limites

- Os arquivos pesados do desafio (`*.xz`, `*.gz`, `historico/`, `caso-principal/`) estão no `.gitignore`, mas `gps-sabado-a.jsonl.xz`, `gps-sabado-b.jsonl.xz` e `caso-adicional/gps.jsonl.gz` já estavam versionados no GitHub antes dessa regra. Eles ainda não foram removidos do histórico. O replay é um JSON de cerca de 10 MB (sem compressão).
- As decisões dos operadores são guardadas só em memória e em `/tmp` durante a execução. Não há banco de dados.
