"""Leitor streaming de GPS (.xz/.gz/.jsonl) com limpeza.

Regras aplicadas: duplicatas (veículo + datetime), relógio com ~3h de diferença,
registro antigo reenviado, posição fora do município e velocidade acima de 100.

Anti-vazamento: um registro só é conhecido em T se datetime < T E minuto_utc < T.
`conhecido` guarda o maior entre o datetime original e o corrigido, então um relógio
adiantado nunca antecipa um registro.
"""
from __future__ import annotations

import collections
import datetime as dt
import gzip
import json
import lzma
from typing import Iterable, Iterator, NamedTuple

# caixa que contém o município do Rio
LAT_MIN, LAT_MAX, LON_MIN, LON_MAX = -23.10, -22.74, -43.80, -43.09
TRES_HORAS = 3 * 3600
FOLGA_RELOGIO = 600  # |diferença - 3h| aceita como relógio errado


class Reg(NamedTuple):
    t: float          # datetime do veículo (corrigido), epoch
    m: float          # minuto_utc (recebimento), epoch
    conhecido: float  # max(datetime original, corrigido)
    lat: float
    lon: float
    shape: str
    servico: str
    velocidade: float | None
    corrigido: bool
    id_veiculo: str


def disponivel(r: Reg, T: float) -> bool:
    return r.conhecido < T and r.m < T


def epoch(s: str) -> float:
    return dt.datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()


def iso(t: float) -> str:
    return dt.datetime.fromtimestamp(round(t), dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def abre(caminho: str):
    c = str(caminho)
    if c.endswith(".xz"):
        return lzma.open(c, "rt", encoding="utf-8")
    if c.endswith(".gz"):
        return gzip.open(c, "rt", encoding="utf-8")
    return open(c, encoding="utf-8")


def ler_registros(caminhos: Iterable[str], servicos: set[str] | None = None,
                  stats: collections.Counter | None = None) -> Iterator[Reg]:
    """Entrega registros limpos, na ordem de recebimento."""
    stats = stats if stats is not None else collections.Counter()
    vistos: set[tuple[str, int]] = set()
    for caminho in caminhos:
        with abre(caminho) as f:
            for linha in f:
                obj = json.loads(linha)
                m = epoch(obj["minuto_utc"])
                for r in obj["registros"]:
                    serv = str(r.get("servico") or "")
                    if servicos is not None and serv not in servicos:
                        continue
                    if r.get("latitude") is None or r.get("longitude") is None or not r.get("datetime"):
                        stats["sem_posicao"] += 1
                        continue
                    bruto = t = epoch(r["datetime"])
                    corrigido = False
                    dif = m - t
                    if abs(abs(dif) - TRES_HORAS) <= FOLGA_RELOGIO:
                        t += TRES_HORAS if dif > 0 else -TRES_HORAS
                        corrigido = True
                        stats["relogio_corrigido"] += 1
                    if t < m - 600 or t > m + 120:
                        stats["antigo_ou_relogio_invalido"] += 1
                        continue
                    lat, lon = float(r["latitude"]), float(r["longitude"])
                    if not (LAT_MIN <= lat <= LAT_MAX and LON_MIN <= lon <= LON_MAX):
                        stats["fora_do_municipio"] += 1
                        continue
                    vel = r.get("velocidade")
                    if vel is not None and vel > 100:
                        stats["velocidade_acima_100"] += 1
                        continue
                    vid = str(r["id_veiculo"])
                    chave = (vid, int(t))
                    if chave in vistos:
                        stats["duplicado"] += 1
                        continue
                    vistos.add(chave)
                    stats["validos"] += 1
                    yield Reg(t, m, max(bruto, t), lat, lon, str(r.get("shape_id") or ""), serv,
                              vel, corrigido, vid)


def por_veiculo(caminhos: Iterable[str], servicos: set[str] | None = None,
                stats: collections.Counter | None = None) -> dict[str, list[Reg]]:
    tr: dict[str, list[Reg]] = collections.defaultdict(list)
    for r in ler_registros(caminhos, servicos, stats):
        tr[r.id_veiculo].append(r)
    for v in tr.values():
        v.sort(key=lambda r: r.t)
    return dict(tr)
