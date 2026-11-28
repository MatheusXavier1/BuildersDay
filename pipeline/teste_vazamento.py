"""Prova de anti-vazamento: prever com o arquivo inteiro tem de dar o mesmo resultado que
prever com um GPS do qual foi apagado tudo o que não estava disponível em feita_em."""
import csv

from gtfs import MOB, Gtfs
from io_gps import disponivel, epoch, por_veiculo
from previsao import Dia, Modelo

g = Gtfs.carregar()
modelo = Modelo.carregar(g, ("2026-11-21",))
falhas = total = 0
for linha in ["629", "557", "483", "867", "863"]:
    d = MOB / "exemplos" / f"linha-{linha}"
    veiculos = por_veiculo([str(d / "gps.jsonl.gz")])
    grupos: dict = {}
    with open(d / "pedidos-de-previsao.csv", newline="", encoding="utf-8-sig") as f:
        for p in csv.DictReader(f):
            grupos.setdefault((p["feita_em"], p["id_veiculo"]), []).append(p["stop_id"])
    inteiro = Dia(g, veiculos)
    for fe in sorted({k[0] for k in grupos}):
        T = epoch(fe)
        cortado = {v: [r for r in regs if disponivel(r, T)] for v, regs in veiculos.items()}
        lote = [(vid, T, ids) for (f2, vid), ids in grupos.items() if f2 == fe]
        a = modelo.prever_lote(inteiro, lote)
        b = modelo.prever_lote(Dia(g, {v: r for v, r in cortado.items() if r}), lote)
        for x, y in zip(a, b):
            total += len(x)
            falhas += sum(abs(p[0] - q[0]) > 0.5 for p, q in zip(x, y))
    print(f"linha {linha}: acumulado {falhas} diferenças em {total}", flush=True)
raise SystemExit(1 if falhas else 0)
