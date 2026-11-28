"""Gera src/data/linhas-gtfs.json: itinerário PLANEJADO (GTFS) de todas as linhas.

    python3 pipeline/build_linhas.py

Para cada linha e sentido (direction_id + letreiro), usa o traçado com mais viagens
(preferindo as de sábado, o dia do replay) e a lista completa de pontos de stop_times.
"""
from __future__ import annotations

import collections
import csv
import io
import json
import zipfile

from gtfs import GTFS_ZIP, RAIZ

SAIDA = RAIZ / "src" / "data" / "linhas-gtfs.json"


def main():
    with zipfile.ZipFile(GTFS_ZIP) as z:
        def ler(nome):
            return csv.DictReader(io.TextIOWrapper(z.open(nome), "utf-8-sig"))  # tudo como texto

        sabado = {c["service_id"] for c in ler("calendar.txt") if c["saturday"] == "1"}
        # (linha, sentido, letreiro) -> shape -> [viagens de sábado, viagens, trip_id exemplo]
        candidatos: dict = collections.defaultdict(dict)
        for r in ler("trips.txt"):
            if not r["trip_short_name"] or not r["shape_id"]:
                continue
            chave = (r["trip_short_name"], r["direction_id"], r["trip_headsign"])
            c = candidatos[chave].setdefault(r["shape_id"], [0, 0, r["trip_id"]])
            if r["service_id"] in sabado:
                if not c[0]:
                    c[2] = r["trip_id"]
                c[0] += 1
            c[1] += 1
        escolhidos = {max(shapes.values(), key=lambda c: (c[0], c[1]))[2]: chave
                      for chave, shapes in candidatos.items()}
        sequencias = collections.defaultdict(list)
        for r in ler("stop_times.txt"):
            if r["trip_id"] in escolhidos:
                sequencias[r["trip_id"]].append((int(r["stop_sequence"]), r["stop_id"]))
        nomes = {r["stop_id"]: r["stop_name"] for r in ler("stops.txt")}

    linhas: dict = collections.defaultdict(list)
    for trip, (linha, _, letreiro) in sorted(escolhidos.items(), key=lambda kv: kv[1]):
        pontos = [nomes[s] for _, s in sorted(sequencias[trip]) if s in nomes]
        if pontos:
            linhas[linha].append({"destino": letreiro, "pontos": pontos})
    SAIDA.write_text(json.dumps(linhas, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(linhas)} linhas | {SAIDA.relative_to(RAIZ)}: {SAIDA.stat().st_size / 1e6:.2f} MB")
    for linha in ("371", "629"):
        print(linha, [(s["destino"], len(s["pontos"])) for s in linhas[linha]])
    maior = max((len("\n".join(s["pontos"])), n) for n, ss in linhas.items() for s in ss)
    print("maior lista (caracteres, linha):", maior)


if __name__ == "__main__":
    main()
