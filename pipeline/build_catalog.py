"""Gera src/data/gtfs-catalog.json: o PLANEJADO das 494 linhas de routes.txt.

    python3 pipeline/build_catalog.py

Formato normalizado (cada ponto aparece uma vez em `stops`):
  stops: { stop_id: [name, lat, lon] }
  lines: { short_name: { route_id, short_name, long_name, headway_min,
                         directions: [ { destino, headway_min, stops: [stop_id] } ] } }
  shapes: { shape_id: [short_name, destino] }

headway_min = intervalo planejado (frequencies.txt) nas viagens de SÁBADO que operam
entre 10h00 e 11h10, a janela do replay. null = sem intervalo planejado nesse horário.
headway_h (por sentido) = o mesmo, para cada uma das 24 horas do dia de sábado.
Todos os identificadores são texto ("006" continua "006").
"""
from __future__ import annotations

import collections
import csv
import io
import json
import statistics
import zipfile

from gtfs import GTFS_ZIP, RAIZ

SAIDA = RAIZ / "src" / "data" / "gtfs-catalog.json"
JANELA = (10 * 3600, 11 * 3600 + 600)  # hora local


def segundos(h: str) -> int:
    a, b, c = map(int, h.split(":"))
    return 3600 * a + 60 * b + c


def main():
    with zipfile.ZipFile(GTFS_ZIP) as z:
        def ler(nome):
            return csv.DictReader(io.TextIOWrapper(z.open(nome), "utf-8-sig"))  # tudo como texto

        rotas = list(ler("routes.txt"))
        sabado = {c["service_id"] for c in ler("calendar.txt") if c["saturday"] == "1"}
        viagens = {r["trip_id"]: r for r in ler("trips.txt")}

        intervalos: dict = {}  # trip_id -> menor headway (s) na janela
        por_hora: dict = collections.defaultdict(dict)  # trip_id -> {hora: menor headway (s)}
        for f in ler("frequencies.txt"):
            h_s = int(f["headway_secs"])
            ini, fim = segundos(f["start_time"]), segundos(f["end_time"])
            # o GTFS usa horas acima de 24 para o que passa da meia-noite
            for hora in range(ini // 3600, (max(fim, ini + 1) - 1) // 3600 + 1):
                atual = por_hora[f["trip_id"]].get(hora % 24, h_s)
                por_hora[f["trip_id"]][hora % 24] = min(h_s, atual)
            if segundos(f["start_time"]) < JANELA[1] and segundos(f["end_time"]) > JANELA[0]:
                h = int(f["headway_secs"])
                intervalos[f["trip_id"]] = min(h, intervalos.get(f["trip_id"], h))

        # por (linha, sentido, letreiro): o traçado com mais viagens, preferindo as de sábado
        candidatos: dict = collections.defaultdict(dict)
        um_por_shape: dict = {}
        for trip, r in viagens.items():
            if not r["shape_id"]:
                continue
            um_por_shape.setdefault(r["shape_id"], trip)
            chave = (r["trip_short_name"], r["direction_id"], r["trip_headsign"])
            c = candidatos[chave].setdefault(
                r["shape_id"], {"sab": 0, "total": 0, "trip": trip, "headway": [], "horas": {}})
            c["total"] += 1
            if r["service_id"] in sabado:
                if not c["sab"]:
                    c["trip"] = trip
                c["sab"] += 1
                if trip in intervalos:
                    c["headway"].append(intervalos[trip])
                for hora, h_s in por_hora.get(trip, {}).items():
                    c["horas"][hora] = min(h_s, c["horas"].get(hora, h_s))

        escolhidas = {k: max(v.values(), key=lambda c: (c["sab"], c["total"])) for k, v in candidatos.items()}
        precisa = {c["trip"] for c in escolhidas.values()}
        sequencias = collections.defaultdict(list)
        for r in ler("stop_times.txt"):
            if r["trip_id"] in precisa:
                sequencias[r["trip_id"]].append((int(r["stop_sequence"]), r["stop_id"]))
        todos = {r["stop_id"]: r for r in ler("stops.txt")}

    linhas = {r["route_short_name"]: {"route_id": r["route_id"], "short_name": r["route_short_name"],
                                      "long_name": r["route_long_name"], "headway_min": None, "directions": []}
              for r in rotas}
    usados: set = set()
    for (linha, _, letreiro), c in sorted(escolhidas.items()):
        ids = [s for _, s in sorted(sequencias[c["trip"]]) if s in todos]
        if linha not in linhas or not ids:
            continue
        # o intervalo do traçado principal; se ele não tiver, o das outras variantes do mesmo sentido
        hs = c["headway"] or [h for v in candidatos[(linha, _, letreiro)].values() for h in v["headway"]]
        por_variante = list(candidatos[(linha, _, letreiro)].values())

        def na_hora(hora):
            v = c["horas"].get(hora) or min((o["horas"][hora] for o in por_variante if hora in o["horas"]), default=None)
            return max(1, round(v / 60)) if v else None

        linhas[linha]["directions"].append({
            "destino": letreiro, "headway_min": round(min(hs) / 60) if hs else None,
            "headway_h": [na_hora(h) for h in range(24)], "stops": ids})
        usados.update(ids)
    for linha in linhas.values():
        hs = [d["headway_min"] for d in linha["directions"] if d["headway_min"]]
        linha["headway_min"] = round(statistics.median(hs)) if hs else None

    shapes = {s: [viagens[t]["trip_short_name"], viagens[t]["trip_headsign"]] for s, t in um_por_shape.items()}
    pontos = {s: [todos[s]["stop_name"], round(float(todos[s]["stop_lat"]), 5), round(float(todos[s]["stop_lon"]), 5)]
              for s in sorted(usados)}
    SAIDA.parent.mkdir(parents=True, exist_ok=True)
    SAIDA.write_text(json.dumps({"version": 1, "stops": pontos, "lines": linhas, "shapes": shapes},
                                ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    sem_pontos = [n for n, v in linhas.items() if not v["directions"]]
    sem_intervalo = sum(v["headway_min"] is None for v in linhas.values())
    print(f"{len(linhas)} linhas (routes.txt: {len(rotas)}) | {len(pontos)} pontos | "
          f"sem itinerário: {len(sem_pontos)} {sem_pontos[:8]} | sem intervalo no sábado 10h-11h10: {sem_intervalo}")
    for n in ("006", "483", "557", "371"):
        v = linhas[n]
        print(f"  {n} {v['long_name']!r} headway={v['headway_min']} "
              f"{[(d['destino'], len(d['stops']), d['headway_min']) for d in v['directions']]}")
    mb = SAIDA.stat().st_size / 1e6
    print(f"{SAIDA.relative_to(RAIZ)}: {mb:.2f} MB")
    assert len(linhas) == 494 and mb < 3, "esperado: 494 linhas em menos de 3 MB"


if __name__ == "__main__":
    main()
