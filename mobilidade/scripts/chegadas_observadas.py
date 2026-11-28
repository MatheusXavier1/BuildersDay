#!/usr/bin/env python3
"""Organização: constrói as chegadas observadas (gabarito) a partir do GPS e do GTFS.

Chegada observada = instante em que o veículo passou pela posição do ponto ao longo
do traçado da linha (shape), interpolado entre dois registros de GPS consecutivos.
"""
import csv, gzip, io, json, sys, zipfile, datetime as dt, collections, lzma
import numpy as np

LAT0 = -22.9
KX = 111320 * np.cos(np.radians(LAT0)); KY = 110540
def abre_gps(caminho):
    """Abre .jsonl.xz, .jsonl.gz ou .jsonl sem compressão."""
    if caminho.endswith(".xz"): return lzma.open(caminho, "rt", encoding="utf-8")
    if caminho.endswith(".gz"): return gzip.open(caminho, "rt", encoding="utf-8")
    return open(caminho, encoding="utf-8")

def xy(lat, lon): return (np.asarray(lon, float) + 43.2) * KX, (np.asarray(lat, float) - LAT0) * KY
def ts(s): return dt.datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()
def iso(t): return dt.datetime.fromtimestamp(round(t), dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

def carrega_gtfs(caminho):
    z = zipfile.ZipFile(caminho)
    rd = lambda n: csv.DictReader(io.TextIOWrapper(z.open(n), "utf-8-sig"))
    stops = {r["stop_id"]: (r["stop_name"], float(r["stop_lat"]), float(r["stop_lon"])) for r in rd("stops.txt")}
    trip_por_shape = {}; info_shape = {}
    for r in rd("trips.txt"):
        trip_por_shape.setdefault(r["shape_id"], r["trip_id"])
        info_shape.setdefault(r["shape_id"], (r["trip_short_name"], r["route_id"], r["direction_id"], r["trip_headsign"]))
    alvo = {t: s for s, t in trip_por_shape.items()}
    seq = collections.defaultdict(list)
    for r in rd("stop_times.txt"):
        s = alvo.get(r["trip_id"])
        if s: seq[s].append((int(r["stop_sequence"]), r["stop_id"]))
    pts = collections.defaultdict(list)
    for r in rd("shapes.txt"):
        pts[r["shape_id"]].append((int(r["shape_pt_sequence"]), float(r["shape_pt_lat"]), float(r["shape_pt_lon"])))
    shapes = {}
    for s, p in pts.items():
        p.sort(); a = np.array([(q[1], q[2]) for q in p]); x, y = xy(a[:, 0], a[:, 1])
        d = np.concatenate([[0], np.cumsum(np.hypot(np.diff(x), np.diff(y)))])
        shapes[s] = (x, y, d)
    return stops, seq, shapes, info_shape

def projeta(px, py, shp, prev=None, janela=(-150, 2500)):
    """Distância ao longo do shape do ponto mais próximo. Devolve (dist, afastamento)."""
    x, y, d = shp
    ax, ay, bx, by = x[:-1], y[:-1], x[1:], y[1:]
    vx, vy = bx - ax, by - ay; L2 = vx * vx + vy * vy; L2[L2 == 0] = 1e-9
    t = np.clip(((px - ax) * vx + (py - ay) * vy) / L2, 0, 1)
    qx, qy = ax + t * vx, ay + t * vy
    off = np.hypot(px - qx, py - qy); along = d[:-1] + t * np.sqrt(L2)
    if prev is not None:
        m = (along >= prev + janela[0]) & (along <= prev + janela[1])
        if m.any() and off[m].min() <= 60:
            i = np.flatnonzero(m)[np.argmin(off[m])]; return along[i], off[i]
    i = int(np.argmin(off)); return along[i], off[i]

def pontos_no_shape(seq, stops, shp):
    out = []; prev = None
    for n, sid in sorted(seq):
        if sid not in stops: continue
        nome, la, lo = stops[sid]; px, py = xy(la, lo)
        dist, off = projeta(float(px), float(py), shp, prev, janela=(-50, 6000))
        if off > 80: continue
        if prev is not None and dist <= prev: continue
        out.append((n, sid, nome, dist)); prev = dist
    return out

ATRASADOS = collections.Counter()
def le_gps(caminho):
    tr = collections.defaultdict(list)
    with abre_gps(caminho) as f:
        while True:
            try: linha = f.readline()
            except EOFError: break
            if not linha: break
            try: obj = json.loads(linha)
            except Exception: break
            m = ts(obj["minuto_utc"])
            for r in obj["registros"]:
                if r.get("latitude") is None or not r.get("datetime"): continue
                t = ts(r["datetime"])
                if t < m - 600 or t > m + 120: ATRASADOS[r["id_veiculo"]] += 1; continue   # relógio errado ou registro antigo
                tr[r["id_veiculo"]].append((t, r["latitude"], r["longitude"], r.get("shape_id") or "", r.get("servico") or "", r.get("modo") or "", m))
    return tr

def chegadas(gps, stops, seq, shapes, info):
    cache = {}; out = []; stats = collections.Counter()
    for vid, regs in gps.items():
        regs = sorted(set(regs)); i = 0
        while i < len(regs):
            j = i; s = regs[i][3]
            while j < len(regs) and regs[j][3] == s: j += 1
            run = regs[i:j]; i = j
            if not s or s not in shapes or s not in seq: stats["registros_sem_shape_gtfs"] += len(run); continue
            if s not in cache: cache[s] = pontos_no_shape(seq[s], stops, shapes[s])
            pts = cache[s]
            if len(pts) < 2 or len(run) < 2: continue
            sd = np.array([p[3] for p in pts]); vistos = set(); prev = None; pt = pd_ = None
            X, Y = xy([r[1] for r in run], [r[2] for r in run])
            for k, r in enumerate(run):
                dist, off = projeta(float(X[k]), float(Y[k]), shapes[s], prev)
                if off > 60: stats["registros_fora_do_trajeto"] += 1; pt = None; continue
                stats["registros_no_trajeto"] += 1
                if prev is not None and dist < prev - 400: vistos = set(); pt = None   # nova volta
                if pt is not None and 0 < r[0] - pt <= 90 and 0 < dist - pd_ <= 1500:
                    for q in np.flatnonzero((sd > pd_) & (sd <= dist)):
                        if q in vistos: continue
                        vistos.add(q); f = (sd[q] - pd_) / (dist - pd_)
                        n, sid, nome, _ = pts[q]
                        out.append((vid, r[5], r[4] or info[s][0], s, info[s][2], info[s][3], n, sid, nome, pt + f * (r[0] - pt)))
                prev = dist; pt = r[0]; pd_ = dist
    return out, stats

def posicoes(gps, stops, seq, shapes, instantes, k=15, janela=300):
    """Para cada instante T e veículo ativo, os próximos k pontos à frente no traçado, usando só registros anteriores a T."""
    cache = {}; out = []
    for vid, regs in gps.items():
        regs = sorted(set(regs))
        for T in instantes:
            ant = [r for r in regs if r[0] < T and r[6] < T]   # só o que já tinha sido recebido e observado antes de T
            if not ant or T - ant[-1][0] > janela: continue
            s = ant[-1][3]
            if not s or s not in shapes or s not in seq: continue
            j = len(ant)
            while j > 0 and ant[j - 1][3] == s: j -= 1
            run = ant[j:][-40:]
            if s not in cache: cache[s] = pontos_no_shape(seq[s], stops, shapes[s])
            pts = cache[s]
            if len(pts) < 2: continue
            X, Y = xy([r[1] for r in run], [r[2] for r in run]); prev = None; off = 999
            for q in range(len(run)):
                d, off = projeta(float(X[q]), float(Y[q]), shapes[s], prev)
                if off <= 60: prev = d
            if prev is None or off > 60: continue          # último registro fora do trajeto
            n = 0
            for (num, sid, nome, dist) in pts:
                if dist > prev + 30:
                    out.append((T, vid, run[-1][4], s, num, sid, nome)); n += 1
                    if n >= k: break
    return out

if __name__ == "__main__":
    gtfs, gpsf, saida = sys.argv[1:4]
    stops, seq, shapes, info = carrega_gtfs(gtfs)
    gps = le_gps(gpsf)
    ch, st = chegadas(gps, stops, seq, shapes, info)
    ch.sort(key=lambda r: (r[2], r[0], r[9]))
    with open(saida, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f); w.writerow(["id_veiculo", "modo", "servico", "shape_id", "direction_id", "destino", "stop_sequence", "stop_id", "stop_name", "chegada_observada"])
        for r in ch: w.writerow(list(r[:9]) + [iso(r[9])])
    print(len(gps), "veículos |", len(ch), "chegadas |", dict(st))
