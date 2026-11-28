"""Preenche um arquivo de pedidos. Grava exatamente PREVISAO_COLUMNS, sem linha em branco.

    python3 pipeline/prever.py --gps a.jsonl.xz [b.jsonl.xz] --pedidos pedidos.csv --saida saida.csv

Para validar nos exemplos (recortes de 21/11) use --excluir-dia 2026-11-21.
"""
from __future__ import annotations

import argparse
import collections
import csv
from pathlib import Path

from gtfs import Gtfs
from io_gps import epoch, iso
from previsao import METODO_FALLBACK, Dia, Modelo

COLUNAS = ["feita_em", "id_veiculo", "stop_id", "chegada_prevista"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--gps", required=True, nargs="+")
    ap.add_argument("--pedidos", required=True)
    ap.add_argument("--saida", required=True)
    ap.add_argument("--excluir-dia", nargs="*", default=[], help="dias do histórico fora do treino")
    a = ap.parse_args()
    g = Gtfs.carregar()
    modelo = Modelo.carregar(g, tuple(a.excluir_dia))
    stats: collections.Counter = collections.Counter()
    dia = Dia.ler(g, a.gps, stats=stats)
    with open(a.pedidos, newline="", encoding="utf-8-sig") as f:
        pedidos = list(csv.DictReader(f))  # csv entrega tudo como texto (IDs preservados)
    grupos: dict = {}
    for p in pedidos:
        grupos.setdefault((p["id_veiculo"], p["feita_em"]), []).append(p["stop_id"])
    respostas = modelo.prever_lote(dia, [(vid, epoch(fe), ids) for (vid, fe), ids in grupos.items()])
    filas = {k: collections.deque(r) for k, r in zip(grupos, respostas)}
    metodos: collections.Counter = collections.Counter()
    Path(a.saida).parent.mkdir(parents=True, exist_ok=True)
    with open(a.saida, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(COLUNAS)
        for p in pedidos:
            quando, metodo = filas[(p["id_veiculo"], p["feita_em"])].popleft()
            metodos[metodo] += 1
            w.writerow([p["feita_em"], p["id_veiculo"], p["stop_id"], iso(quando)])
    print(f"GPS: {dict(stats)}")
    print(f"{len(pedidos)} previsões em {a.saida} | fallback 1,3 min/ponto: {metodos[METODO_FALLBACK]}")


if __name__ == "__main__":
    main()
