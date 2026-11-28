#!/usr/bin/env python3
"""Linha de base: preenche um arquivo de pedidos com a previsão mais simples possível.

Uso:
    python3 baseline_previsao.py --gps gps.jsonl.gz --gtfs gtfs_schedule.zip \
        --pedidos pedidos-de-previsao.csv --saida previsoes.csv

--gps aceita mais de um arquivo.

Para cada pedido (feita_em, id_veiculo, stop_id):
  1. pega a última posição do veículo antes de feita_em;
  2. mede a distância em linha reta até o ponto e multiplica por 1,3;
  3. divide pela velocidade média do veículo nos últimos 5 minutos, limitada entre 8 e 40 km/h.

Não usa o traçado da linha, o horário programado nem o trânsito.

Regra de corte: em feita_em só está disponível o registro observado antes de feita_em
(datetime) e recebido em um minuto anterior a feita_em (minuto_utc).
"""
import argparse, bisect, collections, csv, datetime as dt, gzip, lzma, io, json, math, zipfile

def abre_gps(caminho):
    """Abre .jsonl.xz, .jsonl.gz ou .jsonl sem compressão."""
    if caminho.endswith(".xz"): return lzma.open(caminho, "rt", encoding="utf-8")
    if caminho.endswith(".gz"): return gzip.open(caminho, "rt", encoding="utf-8")
    return open(caminho, encoding="utf-8")

def epoch(s):
    try:
        x = float(s); return x / 1000 if x > 1e11 else x
    except ValueError:
        return dt.datetime.fromisoformat(str(s).replace("Z", "+00:00")).timestamp()

def iso(t): return dt.datetime.fromtimestamp(round(t), dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

def dist_m(a, b, c, d):
    p1, p2 = math.radians(a), math.radians(c)
    x = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(d - b) / 2) ** 2
    return 2 * 6371000 * math.asin(math.sqrt(x))

def le_gps(caminhos):
    tr = collections.defaultdict(list)
    for caminho in caminhos:
      with abre_gps(caminho) as f:
        for linha in f:
            obj = json.loads(linha); m = epoch(obj["minuto_utc"])
            for r in obj["registros"]:
                if r.get("latitude") is None or not r.get("datetime"): continue
                t = epoch(r["datetime"])
                if t < m - 600 or t > m + 120: continue      # relógio errado ou registro antigo
                tr[r["id_veiculo"]].append((t, r["latitude"], r["longitude"], m))
    for v in tr.values(): v.sort()
    return tr

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--gps", required=True, nargs="+", help="um ou mais arquivos de GPS"); ap.add_argument("--gtfs", required=True)
    ap.add_argument("--pedidos", required=True); ap.add_argument("--saida", default="previsoes.csv")
    a = ap.parse_args()
    with zipfile.ZipFile(a.gtfs) as z, z.open("stops.txt") as f:
        pontos = {r["stop_id"]: (float(r["stop_lat"]), float(r["stop_lon"])) for r in csv.DictReader(io.TextIOWrapper(f, "utf-8-sig"))}
    gps = le_gps(a.gps); feitas = vazias = 0
    with open(a.pedidos, newline="", encoding="utf-8-sig") as f, open(a.saida, "w", newline="", encoding="utf-8") as g:
        w = csv.writer(g); w.writerow(["feita_em", "id_veiculo", "stop_id", "chegada_prevista"])
        for p in csv.DictReader(f):
            T = epoch(p["feita_em"]); tr = gps.get(p["id_veiculo"], []); prev = ""
            # disponível em T: observado antes de T e recebido em um minuto anterior a T
            disp = [r for r in tr[max(0, bisect.bisect_left(tr, (T - 900,))):bisect.bisect_left(tr, (T,))] if r[3] < T]
            if disp and p["stop_id"] in pontos and T - disp[-1][0] <= 300:
                t1, la, lo, _ = disp[-1]
                t0, la0, lo0, _ = next(r for r in disp if r[0] >= t1 - 300)
                v = dist_m(la0, lo0, la, lo) / (t1 - t0) if t1 > t0 else 0
                v = min(max(v, 8 / 3.6), 40 / 3.6)
                d = 1.3 * dist_m(la, lo, *pontos[p["stop_id"]])
                prev = iso(max(T, t1 + d / v)); feitas += 1
            else:
                vazias += 1
            w.writerow([p["feita_em"], p["id_veiculo"], p["stop_id"], prev])
    print(f"{feitas} previsões gravadas em {a.saida}. Pedidos sem previsão: {vazias}.")

if __name__ == "__main__":
    main()
