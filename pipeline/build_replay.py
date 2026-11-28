"""Gera src/data/replay-bundle.json (ReplayBundle v2) e valida com o Zod do projeto.

    python3 pipeline/build_replay.py

Um frame por minuto. Em cada frame t só entra GPS com datetime < t E minuto_utc < t.
A previsão usa o cache pipeline/out/modelo-*.pkl; sem cache, o treino roda antes
(alguns minutos, só na primeira vez).
"""
from __future__ import annotations

import collections
import json
import subprocess
import time

from detectar import CENARIOS, detectar_cenario
from gtfs import MOB, RAIZ, Gtfs
from io_gps import epoch, iso
from previsao import METODO, Dia, Modelo

SAIDA = RAIZ / "src" / "data" / "replay-bundle.json"
IDADE_MAX_VEICULO_S = 600
MAX_PROXIMOS = 15


def frame(g: Gtfs, dia: Dia, modelo: Modelo, servico: str, T: float) -> dict:
    veiculos, lote, alvos = [], [], []
    for vid in sorted(dia.veiculos):
        ant = dia.disponiveis(vid, T, 5)
        if not ant or T - ant[-1].t > IDADE_MAX_VEICULO_S or ant[-1].servico != servico:
            continue
        r = ant[-1]
        tem = g.tem(r.shape)
        e = dia.estado(vid, T) if tem else None
        fora = bool(e and e["fora"])
        v = {
            "id_veiculo": vid, "servico": servico,
            "shape_id": r.shape if tem else None,
            "destino": g.info[r.shape][3] if tem else None,
            "lat": round(r.lat, 5), "lon": round(r.lon, 5),
            "visto_em": iso(r.t), "fora_do_tracado": fora, "proximos": [],
        }
        assert r.conhecido < T and r.m < T, "vazamento temporal"
        veiculos.append(v)
        if e and not fora:
            pts = g.pontos(r.shape)[0]
            idx = dia.proximos(e, MAX_PROXIMOS)
            if idx:
                lote.append((vid, T, [pts[i][1] for i in idx]))
                alvos.append((v, [pts[i] for i in idx]))
    for (v, pontos), previsoes in zip(alvos, modelo.prever_lote(dia, lote)):
        for (seq, stop_id, nome, _), (quando, metodo) in zip(pontos, previsoes):
            v["proximos"].append({
                "feita_em": iso(T), "id_veiculo": v["id_veiculo"], "servico": servico, "destino": v["destino"],
                "stop_id": stop_id, "stop_name": nome, "stop_sequence": seq,
                "chegada_prevista": iso(quando), "minutos": round((quando - T) / 60, 1), "metodo": metodo,
            })
    return {"t": iso(T), "vehicles": veiculos}


def main():
    comeco = time.time()
    g = Gtfs.carregar()
    cenarios, pontos = [], {}
    for c in CENARIOS:
        dia = Dia.ler(g, [MOB.parent / c["fonte"]])
        modelo = Modelo.carregar(g, c["fora_do_historico"])
        eventos = detectar_cenario(g, dia, c)
        T, fim, frames, shapes = epoch(c["inicio"]), epoch(c["fim"]), [], set()
        while T <= fim:
            f = frame(g, dia, modelo, c["servico"], T)
            frames.append(f)
            shapes.update(v["shape_id"] for v in f["vehicles"] if v["proximos"])
            T += 60
        for s in sorted(shapes):
            if g.info[s][0] != c["servico"]:
                continue
            for _, stop_id, nome, _ in g.pontos(s)[0]:
                _, lat, lon = g.stops[stop_id]
                p = pontos.setdefault(stop_id, {"stop_id": stop_id, "stop_name": nome,
                                                "lat": round(lat, 5), "lon": round(lon, 5), "servicos": []})
                if c["servico"] not in p["servicos"]:
                    p["servicos"].append(c["servico"])
        cenarios.append({k: c[k] for k in ("id", "servico", "fonte", "inicio", "fim")}
                        | {"events": eventos, "frames": frames})
        tipos = dict(collections.Counter(e["tipo"] for e in eventos))
        veic = sum(len(f["vehicles"]) for f in frames)
        etas = sum(len(v["proximos"]) for f in frames for v in f["vehicles"])
        print(f"{c['id']}: {len(frames)} frames, {veic} veículos-frame, {etas} ETAs, "
              f"{len(eventos)} eventos {tipos}")
    bundle = {"version": 2, "gerado_em": iso(time.time()), "modelo_previsao": METODO,
              "modelo_detector": "rule-based-v1", "stops": pontos, "scenarios": cenarios}
    SAIDA.parent.mkdir(parents=True, exist_ok=True)
    SAIDA.write_text(json.dumps(bundle, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(pontos)} pontos | {SAIDA.relative_to(RAIZ)}: {SAIDA.stat().st_size / 1e6:.2f} MB")
    subprocess.run(["node", str(RAIZ / "pipeline" / "validar_bundle.mjs")], check=True, cwd=RAIZ)
    print(f"tempo total: {time.time() - comeco:.0f} s")


if __name__ == "__main__":
    main()
