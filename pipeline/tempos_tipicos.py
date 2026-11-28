"""Tempo típico entre pontos consecutivos, aprendido do histórico.

Chave principal: servico x par de stop_id x faixa de 15 min. Nunca por veículo
(o id_veiculo só serve para ordenar as chegadas de uma mesma viagem).
Fallbacks: mesmo par em qualquer faixa -> mesmo par em outras linhas ->
mediana da linha -> 1,3 min por ponto.
"""
from __future__ import annotations

import argparse
import pickle

import pandas as pd

from gtfs import MOB, OUT

DIAS = ["2026-11-07", "2026-11-14", "2026-11-21"]
PADRAO_S = 78.0  # 1,3 min por ponto


def trechos_do_dia(dia: str) -> pd.DataFrame:
    df = pd.read_csv(MOB / "historico" / f"chegadas-observadas-{dia}.csv.gz", dtype=str, keep_default_na=False)
    df["t"] = (pd.to_datetime(df["chegada_observada"], utc=True) - pd.Timestamp(0, tz="UTC")).dt.total_seconds()
    df["seq"] = df["stop_sequence"].astype(int)
    df = df.sort_values(["id_veiculo", "t", "seq"], kind="stable")
    ant = df.shift(1)
    mesmo = ((df.id_veiculo == ant.id_veiculo) & (df.shape_id == ant.shape_id)
             & (df.seq - ant.seq == 1) & (df.t - ant.t > 0) & (df.t - ant.t <= 900))
    out = pd.DataFrame({
        "servico": df.servico[mesmo], "a": ant.stop_id[mesmo], "b": df.stop_id[mesmo],
        "faixa": ((ant.t[mesmo] % 86400) // 900).astype(int), "dur": (df.t - ant.t)[mesmo],
    })
    out["dia"] = dia
    return out


class Tempos:
    def __init__(self, trechos: pd.DataFrame):
        def med(cols):
            return trechos.groupby(cols)["dur"].median().to_dict()

        self.faixa = med(["servico", "a", "b", "faixa"])
        self.n_faixa = trechos.groupby(["servico", "a", "b", "faixa"])["dur"].size().to_dict()
        self.par = med(["servico", "a", "b"])
        self.par_rede = med(["a", "b"])
        self.linha = trechos.groupby("servico")["dur"].median().to_dict()

    def trecho(self, servico: str, a: str, b: str, faixa: int) -> tuple[float, int]:
        """(segundos, nível usado: 0 faixa, 1 par, 2 par na rede, 3 linha, 4 padrão)."""
        if self.n_faixa.get((servico, a, b, faixa), 0) >= 2:
            return self.faixa[(servico, a, b, faixa)], 0
        if (servico, a, b) in self.par:
            return self.par[(servico, a, b)], 1
        if (a, b) in self.par_rede:
            return self.par_rede[(a, b)], 2
        if servico in self.linha:
            return self.linha[servico], 3
        return PADRAO_S, 4


_cache: dict = {}


def trechos(dias: list[str]) -> pd.DataFrame:
    for d in dias:
        if d not in _cache:
            _cache[d] = trechos_do_dia(d)
    return pd.concat([_cache[d] for d in dias], ignore_index=True)


if __name__ == "__main__":
    from tempos_tipicos import Tempos as _Tempos  # para o pickle não apontar para __main__

    ap = argparse.ArgumentParser()
    ap.add_argument("--dias", nargs="+", default=DIAS)
    a = ap.parse_args()
    t = trechos(a.dias)
    OUT.mkdir(parents=True, exist_ok=True)
    t.groupby(["servico", "a", "b", "faixa"])["dur"].agg(["median", "size"]).to_csv(OUT / "tempos-tipicos.csv")
    (OUT / "tempos-tipicos.pkl").write_bytes(pickle.dumps(_Tempos(t)))
    print(f"{len(t)} trechos observados em {len(a.dias)} dias -> pipeline/out/tempos-tipicos.csv")
