"""GTFS: shape_id -> trips -> stop_times -> stops, e projeção do GPS no traçado.

A geometria reaproveita mobilidade/scripts/chegadas_observadas.py (o mesmo código
que gera o gabarito). A ligação é sempre por shape_id, nunca por trip_id do GPS.
"""
from __future__ import annotations

import pickle
import sys
from pathlib import Path

import numpy as np

RAIZ = Path(__file__).resolve().parents[1]
MOB = RAIZ / "mobilidade"
OUT = RAIZ / "pipeline" / "out"
GTFS_ZIP = MOB / "referencias" / "gtfs_schedule.zip"

sys.path.append(str(MOB / "scripts"))
from chegadas_observadas import carrega_gtfs, pontos_no_shape, projeta, xy  # noqa: E402

LIMITE_TRACADO_M = 60


class Gtfs:
    def __init__(self, stops, seq, shapes, info):
        self.stops, self.seq, self.shapes, self.info = stops, seq, shapes, info
        self._pts: dict = {}

    @classmethod
    def carregar(cls) -> "Gtfs":
        cache = OUT / "gtfs.pkl"
        if cache.exists() and cache.stat().st_mtime > GTFS_ZIP.stat().st_mtime:
            dados = pickle.loads(cache.read_bytes())
        else:
            stops, seq, shapes, info = carrega_gtfs(str(GTFS_ZIP))
            dados = (stops, dict(seq), shapes, info)
            OUT.mkdir(parents=True, exist_ok=True)
            cache.write_bytes(pickle.dumps(dados))
        return cls(*dados)

    def tem(self, shape: str) -> bool:
        return bool(shape) and shape in self.shapes and shape in self.seq and len(self.pontos(shape)[0]) >= 2

    def pontos(self, shape: str):
        """(lista de (stop_sequence, stop_id, nome, dist_m), array de distâncias)."""
        if shape not in self._pts:
            p = pontos_no_shape(self.seq[shape], self.stops, self.shapes[shape])
            self._pts[shape] = (p, np.array([q[3] for q in p]))
        return self._pts[shape]

    def projetar(self, shape: str, regs: list) -> list[tuple[float, float]]:
        """[(distância ao longo do shape, afastamento)] para registros em ordem de tempo."""
        X, Y = xy([r.lat for r in regs], [r.lon for r in regs])
        shp, prev, saida = self.shapes[shape], None, []
        for i in range(len(regs)):
            d, off = projeta(float(X[i]), float(Y[i]), shp, prev)
            if off <= LIMITE_TRACADO_M:
                prev = d
            saida.append((float(d), float(off)))
        return saida


def passagens(g: Gtfs, regs: list) -> list[tuple]:
    """Passagens por ponto (mesmo algoritmo das chegadas observadas).

    Devolve (shape, volta, indice_do_ponto, instante, conhecido_em, reg_posterior).
    conhecido_em é o instante a partir do qual os dois registros usados estão disponíveis.
    """
    saida, i, volta = [], 0, 0
    while i < len(regs):
        j, s = i, regs[i].shape
        while j < len(regs) and regs[j].shape == s:
            j += 1
        run, i = regs[i:j], j
        volta += 1
        if not g.tem(s) or len(run) < 2:
            continue
        sd = g.pontos(s)[1]
        vistos: set = set()
        ant = None  # (reg, dist)
        prev = None
        for r, (d, off) in zip(run, g.projetar(s, run)):
            if off > LIMITE_TRACADO_M:
                ant = None
                continue
            if prev is not None and d < prev - 400:
                vistos, ant = set(), None
                volta += 1
            if ant is not None and 0 < r.t - ant[0].t <= 90 and 0 < d - ant[1] <= 1500:
                for q in np.flatnonzero((sd > ant[1]) & (sd <= d)):
                    q = int(q)
                    if q in vistos:
                        continue
                    vistos.add(q)
                    f = (sd[q] - ant[1]) / (d - ant[1])
                    quando = ant[0].t + f * (r.t - ant[0].t)
                    conhecido = max(ant[0].conhecido, ant[0].m, r.conhecido, r.m)
                    saida.append((s, volta, q, float(quando), conhecido, r))
            prev, ant = d, (r, d)
    return saida
