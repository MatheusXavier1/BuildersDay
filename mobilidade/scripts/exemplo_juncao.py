#!/usr/bin/env python3
"""Junção passo a passo: do shape_id que vem no GPS até a lista ordenada de pontos.

Uso:
    python3 exemplo_juncao.py --gtfs referencias/gtfs_schedule.zip --servico 371
    python3 exemplo_juncao.py --gtfs referencias/gtfs_schedule.zip --shape <shape_id>

O caminho é:
    shape_id (GPS)  ->  trips.txt (viagens com esse traçado)
                    ->  calendar.txt (só as que rodam no sábado)
                    ->  stop_times.txt (pontos da viagem, em ordem)
                    ->  stops.txt (nome e coordenada de cada ponto)

O trip_id do GPS quase nunca existe no GTFS. Por isso a junção parte do shape_id.
"""
import argparse, csv, io, sys, zipfile

def le(z, nome):
    with z.open(nome) as f:
        yield from csv.DictReader(io.TextIOWrapper(f, "utf-8-sig"))

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--gtfs", required=True)
    ap.add_argument("--servico", help="número da linha, como 371. Lista os traçados e segue com o primeiro.")
    ap.add_argument("--shape", help="shape_id, como vem no GPS")
    ap.add_argument("--dia", default="saturday", help="coluna de calendar.txt (padrão: saturday)")
    a = ap.parse_args()
    z = zipfile.ZipFile(a.gtfs)
    trips = list(le(z, "trips.txt"))          # ids são texto: não converta para número, há zeros à esquerda
    no_dia = {c["service_id"] for c in le(z, "calendar.txt") if c.get(a.dia) == "1"}

    shape = a.shape
    if a.servico:
        vistos = {}
        for t in trips:
            if t["trip_short_name"] == a.servico: vistos.setdefault(t["shape_id"], t)
        if not vistos: sys.exit(f"Nenhuma viagem com trip_short_name = {a.servico}.")
        print(f"Linha {a.servico}: {len(vistos)} traçados no GTFS")
        for s, t in vistos.items():
            print(f"  {s}  sentido {t['direction_id']}  destino {t['trip_headsign']}")
        shape = shape or next(iter(vistos))
    if not shape: sys.exit("Informe --servico ou --shape.")

    do_shape = [t for t in trips if t["shape_id"] == shape]
    if not do_shape:
        sys.exit(f"\nshape_id {shape} não existe no GTFS. É o caso de cerca de 4% dos registros que trazem shape_id: "
                 "o veículo informa um traçado que não está no planejado. Não há pontos para associar.")
    validas = [t for t in do_shape if t["service_id"] in no_dia]
    print(f"\nshape_id {shape}: {len(do_shape)} viagens no GTFS, {len(validas)} rodam em {a.dia}")
    if not validas:
        print("  Nenhuma viagem nesse dia. O traçado existe, mas o planejado não prevê operação.")
        print("  A sequência de pontos abaixo vem de uma viagem de outro dia e serve como aproximação.")
    viagem = (validas or do_shape)[0]
    print(f"  viagem usada: {viagem['trip_id']}  ({viagem['trip_short_name']} para {viagem['trip_headsign']})")

    pontos = {s["stop_id"]: s for s in le(z, "stops.txt")}
    seq = sorted(((int(r["stop_sequence"]), r["stop_id"], r.get("shape_dist_traveled", "")) for r in le(z, "stop_times.txt") if r["trip_id"] == viagem["trip_id"]))
    print(f"\n{len(seq)} pontos, em ordem:")
    print("  seq  stop_id          dist_no_traçado  lat, lon               nome")
    for n, sid, d in seq:
        p = pontos.get(sid)
        if p: print(f"  {n:3d}  {sid:15s}  {d:>15s}  {p['stop_lat']}, {p['stop_lon']}  {p['stop_name']}")
        else: print(f"  {n:3d}  {sid:15s}  ponto ausente em stops.txt")
    freq = [f for f in le(z, "frequencies.txt") if f["trip_id"] == viagem["trip_id"]]
    if freq:
        print(f"\nA viagem é programada por intervalo ({len(freq)} faixas em frequencies.txt). Exemplo:")
        f = freq[0]; print(f"  das {f['start_time']} às {f['end_time']}, um ônibus a cada {int(f['headway_secs']) // 60} min")
        print("  Os horários de stop_times.txt são relativos ao início da viagem, não horários de relógio.")

if __name__ == "__main__":
    main()
