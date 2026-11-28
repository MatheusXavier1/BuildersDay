"""Gera src/data/replay-network.json: retrato compacto da rede inteira no horário do replay.

    python3 pipeline/build_network.py

Fonte: GPS do sábado A (toda a rede, 10h00-11h10 no Rio). As linhas do replay detalhado
(371 e 629) ficam de fora, porque já estão no replay-bundle.json.
Um frame a cada 5 min; em cada frame t só entra GPS com datetime < t E minuto_utc < t.
Eventos (Nível 2): mesmas regras de detectar.py, avaliadas minuto a minuto.

Formato:
  shapes: { shape_id: { destino, stops: [stop_id], seq: [stop_sequence] } }
  frames: [ { t, v: [ [id_veiculo, linha, shape_id|"", lat, lon, idade_s, 1º ponto à frente, [s até chegar]] ] } ]
"""
from __future__ import annotations

import collections
import json
import time

from detectar import CENARIOS, Detector
from gtfs import MOB, RAIZ, Gtfs
from io_gps import epoch, iso
from previsao import METODO, Dia, Modelo

SAIDA = RAIZ / "src" / "data" / "replay-network.json"
CATALOGO = RAIZ / "src" / "data" / "gtfs-catalog.json"
FONTE = "mobilidade/caso-principal/gps-sabado-a.jsonl.xz"
INICIO, FIM, PASSO_S = "2026-01-03T13:00:00Z", "2026-01-03T14:10:00Z", 300


def main():
    comeco = time.time()
    catalogo = json.loads(CATALOGO.read_text(encoding="utf-8"))
    destacadas = {c["servico"] for c in CENARIOS}
    g = Gtfs.carregar()
    modelo = Modelo.carregar(g)  # os 3 sábados do histórico são outros dias
    dia = Dia.ler(g, [RAIZ / FONTE])
    linhas = sorted({r.servico for regs in dia.veiculos.values() for r in regs
                     if r.servico in catalogo["lines"] and r.servico not in destacadas})
    alvo = set(linhas)
    print(f"GPS lido: {len(dia.veiculos)} veículos, {len(linhas)} linhas ({time.time() - comeco:.0f} s)", flush=True)

    shapes: dict = {}
    frames = []
    T = epoch(INICIO)
    while T <= epoch(FIM):
        veiculos, lote, destinos = [], [], []
        for vid in sorted(dia.veiculos):
            ant = dia.disponiveis(vid, T, 3)
            if not ant or T - ant[-1].t > 600 or ant[-1].servico not in alvo:
                continue
            r = ant[-1]
            assert r.conhecido < T and r.m < T, "vazamento temporal"
            v = [vid, r.servico, "", round(r.lat, 5), round(r.lon, 5), round(T - r.t), 0, []]
            veiculos.append(v)
            # ETA só com traçado da própria linha e veículo dentro dele
            if not g.tem(r.shape) or g.info[r.shape][0] != r.servico:
                continue
            e = dia.estado(vid, T)
            if not e or e["fora"]:
                continue
            idx = dia.proximos(e, 15)
            if not idx:
                continue
            pts = g.pontos(r.shape)[0]
            if r.shape not in shapes:
                shapes[r.shape] = {"destino": g.info[r.shape][3], "stops": [p[1] for p in pts],
                                   "seq": [p[0] for p in pts]}
            v[2], v[6] = r.shape, idx[0]
            lote.append((vid, T, [pts[i][1] for i in idx]))
            destinos.append(v)
        for v, previsoes in zip(destinos, modelo.prever_lote(dia, lote)):
            v[7] = [round(quando - T) for quando, _ in previsoes]
        frames.append({"t": iso(T), "v": veiculos})
        print(f"  frame {iso(T)[11:16]}Z: {len(veiculos)} veículos, {len(destinos)} com previsão "
              f"({time.time() - comeco:.0f} s)", flush=True)
        T += PASSO_S

    cenario = {"servicos": linhas, "fonte": FONTE, "fora_do_historico": ()}
    brutos = Detector(g, dia, cenario).rodar(epoch(INICIO), epoch(FIM))
    eventos = [{"id_evento": f"ev-rede-{n:04d}", **e} for n, e in enumerate(brutos, 1)]
    print(f"eventos: {len(eventos)} {dict(collections.Counter(e['tipo'] for e in eventos))} "
          f"({time.time() - comeco:.0f} s)")

    faltam = {s for sh in shapes.values() for s in sh["stops"]} | {e["stop_id"] for e in eventos if e["stop_id"]}
    faltam -= set(catalogo["stops"])
    extras = {s: [g.stops[s][0], round(g.stops[s][1], 5), round(g.stops[s][2], 5)] for s in sorted(faltam) if s in g.stops}

    SAIDA.write_text(json.dumps({
        "version": 1, "gerado_em": iso(time.time()), "fonte": FONTE, "inicio": INICIO, "fim": FIM,
        "passo_s": PASSO_S, "modelo_previsao": METODO, "modelo_detector": "rule-based-v1",
        "linhas": linhas, "extra_stops": extras, "shapes": shapes, "frames": frames, "events": eventos,
    }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{SAIDA.relative_to(RAIZ)}: {SAIDA.stat().st_size / 1e6:.2f} MB | pontos fora do catálogo: "
          f"{len(extras)} | total {time.time() - comeco:.0f} s")


if __name__ == "__main__":
    main()
