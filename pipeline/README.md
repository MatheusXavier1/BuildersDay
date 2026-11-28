# pipeline

Scripts Python de processamento em lote. Instalar: `python3 -m pip install -r pipeline/requirements.txt`.
Precisa dos dados em `mobilidade/` (o `historico/` não vai para o Git) e de Node >= 24 para a validação.
Saídas intermediárias vão para `pipeline/out/` (ignorado pelo git).

| Script | O que faz |
| --- | --- |
| `build_replay.py` | Gera e valida `src/data/replay-bundle.json`. Cerca de 1 min com o modelo em cache; sem cache, treina antes (alguns minutos) |
| `detectar.py` | Lista os eventos (regras, sem LLM) dos dois cenários |
| `prever.py` | CSV de previsões em lote (opcional) |
| `avaliar_exemplos.py` | Nota do modelo x linha de base nos 5 exemplos, com 21/11 fora do treino |
| `teste_vazamento.py` | Confere que apagar o GPS ainda indisponível não muda as previsões |
