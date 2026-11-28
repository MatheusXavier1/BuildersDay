#!/usr/bin/env python3
"""Ponto de partida: lê um arquivo de GPS e o GTFS e mostra o que tem dentro.

Uso:
    python3 exemplo_ler_dados.py --gps gps.jsonl.gz --gtfs gtfs_schedule.zip
"""
import argparse, collections, csv, gzip, io, json, zipfile, lzma

def abre_gps(caminho):
    """Abre .jsonl.xz, .jsonl.gz ou .jsonl sem compressão."""
    if caminho.endswith(".xz"): return lzma.open(caminho, "rt", encoding="utf-8")
    if caminho.endswith(".gz"): return gzip.open(caminho, "rt", encoding="utf-8")
    return open(caminho, encoding="utf-8")

def le_gps(caminho):
    """Gera (minuto_utc, registros) para cada minuto do arquivo."""
    with abre_gps(caminho) as f:
        for linha in f:
            if linha.strip():
                obj = json.loads(linha)
                yield obj["minuto_utc"], obj["registros"]

def le_gtfs(caminho, arquivo):
    """Lê um arquivo do GTFS como lista de dicionários. Ex.: le_gtfs(zip, 'stops.txt')."""
    with zipfile.ZipFile(caminho) as z, z.open(arquivo) as f:
        return list(csv.DictReader(io.TextIOWrapper(f, "utf-8-sig")))

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--gps", required=True); ap.add_argument("--gtfs", required=True)
    a = ap.parse_args()
    shapes_gtfs = {t["shape_id"] for t in le_gtfs(a.gtfs, "trips.txt")}
    trips_gtfs = {t["trip_id"] for t in le_gtfs(a.gtfs, "trips.txt")}
    minutos = total = com_trip = trip_ok = com_shape = shape_ok = 0
    veiculos = set(); modos = collections.Counter(); servicos = collections.Counter(); primeiro = ultimo = None
    for minuto, regs in le_gps(a.gps):
        minutos += 1; primeiro = primeiro or minuto; ultimo = minuto
        for r in regs:
            total += 1; veiculos.add(r["id_veiculo"]); modos[r["modo"]] += 1; servicos[r["servico"]] += 1
            if r.get("trip_id"): com_trip += 1; trip_ok += r["trip_id"] in trips_gtfs
            if r.get("shape_id"): com_shape += 1; shape_ok += r["shape_id"] in shapes_gtfs
    print(f"GPS: {minutos} minutos, de {primeiro} a {ultimo} (UTC)")
    print(f"  {total} registros, {len(veiculos)} veículos, {len(servicos)} serviços, modos {dict(modos)}")
    if total:
        print(f"  shape_id preenchido: {com_shape / total:.0%} | shape_id que existe no GTFS: {shape_ok / total:.0%}")
        print(f"  trip_id preenchido:  {com_trip / total:.0%} | trip_id que existe no GTFS:  {trip_ok / total:.0%}")
    print(f"  serviços com mais registros: {servicos.most_common(5)}")
    with zipfile.ZipFile(a.gtfs) as z:
        print(f"GTFS: {sorted(n for n in z.namelist() if n.endswith('.txt'))}")
    for arq in ("routes.txt", "trips.txt", "stops.txt"):
        print(f"  {arq}: {len(le_gtfs(a.gtfs, arq))} linhas")

if __name__ == "__main__":
    main()
