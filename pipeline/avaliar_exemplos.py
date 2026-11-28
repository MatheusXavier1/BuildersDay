"""Nota nos 5 exemplos (modelo x linha de base), com o dia 21/11 fora do treino."""
import subprocess
import sys

from gtfs import GTFS_ZIP, MOB, OUT, RAIZ

sys.path.append(str(MOB / "scripts"))
from avaliar_previsao import avalia, carrega_chegadas, resumo  # noqa: E402

total = {"modelo": [], "baseline": []}
for linha in ["629", "557", "483", "867", "863"]:
    d = MOB / "exemplos" / f"linha-{linha}"
    comum = ["--gps", str(d / "gps.jsonl.gz"), "--pedidos", str(d / "pedidos-de-previsao.csv")]
    notas = []
    for nome, cmd in (
        ("modelo", [str(RAIZ / "pipeline" / "prever.py"), *comum, "--excluir-dia", "2026-11-21"]),
        ("baseline", [str(MOB / "scripts" / "baseline_previsao.py"), *comum, "--gtfs", str(GTFS_ZIP)]),
    ):
        saida = OUT / f"{nome}-{linha}.csv"
        subprocess.run([sys.executable, *cmd, "--saida", str(saida)], check=True, capture_output=True)
        res = avalia(str(saida), carrega_chegadas(str(d / "chegadas-observadas.csv")),
                     str(d / "pedidos-de-previsao.csv"), 20)[0]
        total[nome] += res
        r = resumo(res)
        notas.append(f"{nome} {r['nota']:.1f}% (mediana {r['mediana']:.2f} min)")
    print(f"linha {linha}: " + " | ".join(notas) + f" | n={r['n']}")
for nome, res in total.items():
    r = resumo(res)
    print(f"AGREGADO {nome}: {r['nota']:.1f}% ({r['acertos']}/{r['n']}), mediana {r['mediana']:.2f} min")
