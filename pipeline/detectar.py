"""Nível 2: detector de eventos por regras determinísticas e estatísticas (sem LLM).

A cada minuto t, só usa o que estava disponível em t. Todo evento é um CANDIDATO,
com evidência numérica verificável e grau de confiança.

    python3 pipeline/detectar.py   ->  lista os eventos dos dois cenários da demo

O build_replay.py usa `detectar_cenario` para preencher o replay-bundle.json.
"""
from __future__ import annotations

import collections
import csv
import io
import zipfile

import numpy as np
import pandas as pd

from gtfs import GTFS_ZIP, MOB, Gtfs, projeta, xy
from io_gps import epoch, iso
from previsao import Dia
from tempos_tipicos import DIAS, Tempos, trechos

PASSO = 60

# `fora_do_historico`: o exemplo-629 é um recorte de 21/11, então esse dia não pode
# entrar nem no modelo de previsão nem nas referências do detector.
CENARIOS = [
    {"id": "caso-adicional-371", "servico": "371", "fonte": "mobilidade/caso-adicional/gps.jsonl.gz",
     "inicio": "2026-01-03T13:00:00Z", "fim": "2026-01-03T14:10:00Z", "fora_do_historico": ()},
    {"id": "exemplo-629", "servico": "629", "fonte": "mobilidade/exemplos/linha-629/gps.jsonl.gz",
     "inicio": "2026-11-21T13:00:00Z", "fim": "2026-11-21T14:10:00Z", "fora_do_historico": ("2026-11-21",)},
]


def hora(t: float) -> str:
    """Hora do Rio (UTC−3): é a mesma do relógio que a pessoa vê no produto."""
    return iso(t - 3 * 3600)[11:19]


def minutos(s: float) -> str:
    return f"{s / 60:.1f}".replace(".", ",") + " min"


def intervalos_historicos(dias: list[str]) -> dict:
    """Mediana do intervalo entre passagens por (shape_id, stop_id) nos sábados do histórico."""
    partes = []
    for dia in dias:
        df = pd.read_csv(MOB / "historico" / f"chegadas-observadas-{dia}.csv.gz", dtype=str, keep_default_na=False)
        df["t"] = (pd.to_datetime(df.chegada_observada, utc=True) - pd.Timestamp(0, tz="UTC")).dt.total_seconds()
        df = df.sort_values(["shape_id", "stop_id", "t"])
        df["hw"] = df.groupby(["shape_id", "stop_id"]).t.diff()
        partes.append(df.dropna(subset=["hw"])[["shape_id", "stop_id", "hw"]])
    g = pd.concat(partes).groupby(["shape_id", "stop_id"]).hw
    med, n = g.median().to_dict(), g.size().to_dict()
    minimo = 2 * len(dias)
    return {k: (v, n[k]) for k, v in med.items() if n[k] >= minimo}


def intervalos_planejados(servicos: set[str], dia_semana: str = "saturday") -> dict:
    """shape_id -> [(início_s, fim_s, headway_s)] de frequencies.txt, em hora local do Rio."""
    def seg(h: str) -> int:
        a, b, c = map(int, h.split(":"))
        return 3600 * a + 60 * b + c

    with zipfile.ZipFile(GTFS_ZIP) as z:
        def ler(nome):
            return csv.DictReader(io.TextIOWrapper(z.open(nome), "utf-8-sig"))

        no_dia = {c["service_id"] for c in ler("calendar.txt") if c[dia_semana] == "1"}
        viagens = {r["trip_id"]: r["shape_id"] for r in ler("trips.txt")
                   if r["trip_short_name"] in servicos and r["service_id"] in no_dia}
        saida = collections.defaultdict(list)
        for r in ler("frequencies.txt"):
            if r["trip_id"] in viagens:
                saida[viagens[r["trip_id"]]].append(
                    (seg(r["start_time"]), seg(r["end_time"]), int(r["headway_secs"])))
    return dict(saida)


class Detector:
    def __init__(self, g: Gtfs, dia: Dia, cenario: dict):
        # um cenário de uma linha ("servico") ou da rede ("servicos")
        self.g, self.dia = g, dia
        self.servicos = set(cenario.get("servicos") or [cenario["servico"]])
        self.fonte = cenario["fonte"].removeprefix("mobilidade/")
        dias = [d for d in DIAS if d not in cenario["fora_do_historico"]]
        self.n_dias = len(dias)
        self.tempos = Tempos(trechos(dias))
        self.historico = intervalos_historicos(dias)
        self.planejado = intervalos_planejados(self.servicos)
        self.eventos: list[dict] = []
        self._recentes: dict = {}
        self.emitidos: dict = {}  # chave -> instante do último alerta (evita repetição)

    # ------------------------------------------------------------------ apoio
    def nome(self, stop_id: str) -> str:
        return self.g.stops[stop_id][0] if stop_id in self.g.stops else stop_id

    def emitir(self, t, tipo, servico, vid, stop, descricao, evidencia, confianca):
        self.eventos.append({
            "detectado_em": iso(t), "tipo": tipo, "servico": servico,
            "id_veiculo": vid or None, "stop_id": stop or None,
            "descricao": descricao, "evidencia": f"{evidencia} Horários do Rio.",
            "confianca": round(float(min(0.95, max(0.05, confianca))), 2),
            "modelo_detector": f"regra-{tipo}-v1",
        })

    def recente(self, chave, t, janela) -> bool:
        if chave in self.emitidos and t - self.emitidos[chave] < janela:
            return True
        self.emitidos[chave] = t
        return False

    def tracados_observados(self):
        """Traçados da linha com GPS suficiente, e 3 pontos de medição (25%, 50%, 75%)."""
        contagem = collections.Counter(r.shape for regs in self.dia.veiculos.values() for r in regs
                                       if r.servico in self.servicos)
        for s, n in sorted(contagem.items()):
            if n < 100 or not self.g.tem(s) or self.g.info[s][0] not in self.servicos:
                continue
            pts = self.g.pontos(s)[0]
            if len(pts) >= 8:
                yield s, [len(pts) // 4, len(pts) // 2, 3 * len(pts) // 4]

    def com_posicao_recente(self, t: float, idade: float = 300):
        """(veículo, último registro disponível em t)."""
        chave = (t, idade)
        if chave not in self._recentes:
            lista = []
            for vid in self.dia.veiculos:
                ant = self.dia.disponiveis(vid, t, 12)
                if ant and t - ant[-1].t <= idade:
                    lista.append((vid, ant[-1]))
            self._recentes = {k: v for k, v in self._recentes.items() if k[0] == t} | {chave: lista}
        return self._recentes[chave]

    # ------------------------------------------------------------------ regras
    def buraco_e_comboio(self, t, visao, medicao):
        for s, indices in medicao:
            servico, destino = self.g.info[s][0], self.g.info[s][3]
            pts = self.g.pontos(s)[0]
            for i in indices:
                stop = pts[i][1]
                passou = sorted((q, v) for k, q, v in visao.no_ponto((s, i)) if k < t and q < t)
                if not passou:
                    continue
                for (t1, v1), (t2, v2) in zip(passou, passou[1:]):
                    if v1 != v2 and 0 <= t2 - t1 < 90 and t - t2 <= 600:
                        if self.recente(("comboio", s, frozenset((v1, v2))), t, 3600):
                            continue
                        dif = t2 - t1
                        self.emitir(
                            t, "comboio", servico, v2, stop,
                            f"Dois ônibus da linha {servico} (sentido {destino}) passaram com {dif:.0f} s "
                            f"de diferença no ponto {self.nome(stop)}.",
                            f"Diferença de {dif:.0f} s (limite 90 s): {v1} às {hora(t1)} e {v2} às {hora(t2)} "
                            f"no ponto {stop}, traçado {s}, instantes interpolados do GPS ({self.fonte}).",
                            0.65 + 0.25 * (1 - dif / 90))
                ref = self.historico.get((s, stop))
                if not ref:
                    continue
                mediana, n = ref
                ultimo, vid = passou[-1]
                espera = t - ultimo
                if espera <= max(2 * mediana, 600) or self.recente(("buraco", s), t, 1800):
                    continue
                # veículos da linha sem traçado podem ter passado sem registrar passagem
                sem_tracado, a_caminho = 0, []
                for outro, r in self.com_posicao_recente(t):
                    if r.servico != servico:
                        continue
                    if not self.g.tem(r.shape):
                        sem_tracado += 1
                    elif r.shape == s:
                        e = self.dia.estado(outro, t)
                        if e and not e["fora"] and e["d0"] < pts[i][3]:
                            a_caminho.append((pts[i][3] - e["d0"], outro, e["t0"]))
                if a_caminho:
                    falta, prox, quando = min(a_caminho)
                    seguinte = f"Próximo a caminho: {prox}, a {falta / 1000:.1f} km (posição de {hora(quando)})."
                else:
                    seguinte = "Nenhum veículo deste traçado com posição recente antes do ponto."
                self.emitir(
                    t, "buraco", servico, None, stop,
                    f"Há {minutos(espera)} sem passagem observada da linha {servico} (sentido {destino}) "
                    f"no ponto {self.nome(stop)}.",
                    f"Intervalo atual {minutos(espera)} vs mediana {minutos(mediana)} ({espera / mediana:.1f}x; "
                    f"n={n} em {self.n_dias} sábados do histórico). Última passagem: {vid} às {hora(ultimo)} no "
                    f"ponto {stop}, traçado {s} ({self.fonte}). {seguinte} Veículos da linha sem traçado válido "
                    f"agora: {sem_tracado}.",
                    0.45 + 0.15 * min(2.0, espera / mediana - 2) - 0.07 * min(3, sem_tracado))

    def atraso(self, t, visao):
        faixa = int((t % 86400) // 900)
        for vid, r in self.com_posicao_recente(t, 180):
            servico, s = r.servico, r.shape
            if servico not in self.servicos:
                continue
            obs = sorted((fim, a, b, dur) for k, fim, a, b, dur in visao.proprios(vid) if k < t and t - fim <= 1200)
            if len(obs) < 6 or t - obs[-1][0] > 180:
                continue
            real = tipico = inicio = 0.0
            usados = 0
            for fim, a, b, dur in reversed(obs):
                esperado, nivel = self.tempos.trecho(servico, a, b, faixa)
                if nivel > 1:  # só compara com histórico do mesmo par de pontos na mesma linha
                    continue
                real += dur
                tipico += esperado
                usados += 1
                inicio = fim - dur
                if tipico >= 480:
                    break
            if usados < 6 or tipico < 240 or real - tipico < 300 or real / tipico < 1.5:
                continue
            if self.recente(("atraso", vid), t, 2400):
                continue
            stop = obs[-1][2]
            self.emitir(
                t, "atraso", servico, vid, stop,
                f"Ônibus {vid} da linha {servico} levou {minutos(real - tipico)} a mais que o normal nos "
                f"últimos {usados} trechos, até o ponto {self.nome(stop)}.",
                f"{usados} trechos entre {hora(inicio)} e {hora(obs[-1][0])} somaram {minutos(real)} vs típico "
                f"{minutos(tipico)} ({real / tipico:.1f}x; mediana de {self.n_dias} sábados, mesma linha e "
                f"trecho). {vid}, traçado {s} ({self.fonte}).",
                0.5 + 0.2 * min(1.5, real / tipico - 1.5) + 0.02 * min(5, usados - 6))

    def desvio(self, t):
        for vid, ultimo in self.com_posicao_recente(t, 120):
            s, servico = ultimo.shape, ultimo.servico
            if servico not in self.servicos or not self.g.tem(s):
                continue
            run = [r for r in self.dia.disponiveis(vid, t, 120) if r.shape == s and r.servico == servico]
            X, Y = xy([r.lat for r in run], [r.lon for r in run])

            def afastamento(k):
                return float(projeta(float(X[k]), float(Y[k]), self.g.shapes[s])[1])

            fora, afast = [], []
            k = len(run) - 1
            while k >= 0:
                off = afastamento(k)
                if off <= 300:
                    break
                fora.append(run[k])
                afast.append(off)
                k -= 1
            if not fora or k < 0:  # k < 0: nunca esteve perto do traçado (garagem ou cadastro)
                continue
            fora.reverse()
            duracao = fora[-1].t - fora[0].t
            if duracao < 180 or max(b.t - a.t for a, b in zip(fora, fora[1:])) > 120:
                continue
            px, py = xy([r.lat for r in fora], [r.lon for r in fora])
            andou = float(np.hypot(px - px[0], py - py[0]).max())
            # parado fora do traçado não é mudança de itinerário; precisa ter saído de dentro dele
            if andou < 300 or not any(afastamento(j) <= 60 for j in range(max(0, k - 10), k + 1)):
                continue
            if self.recente(("desvio", vid, s), t, 3600):
                continue
            destino = self.g.info[s][3]
            self.emitir(
                t, "desvio", servico, vid, None,
                f"Ônibus {vid} da linha {servico} (sentido {destino}) está há {minutos(duracao)} a mais de "
                f"300 m do trajeto previsto.",
                f"{len(fora)} registros seguidos fora do traçado {s} entre {hora(fora[0].t)} e "
                f"{hora(fora[-1].t)} ({minutos(duracao)}); afastamento máximo {max(afast):.0f} m (limite 300 m); "
                f"deslocou {andou:.0f} m no período. {vid}, posição {fora[-1].lat:.5f}, {fora[-1].lon:.5f} "
                f"({self.fonte}). Pode ser desvio real ou erro de cadastro.",
                0.45 + min(0.2, (duracao - 180) / 1200) + min(0.15, (max(afast) - 300) / 3000))

    def viagem_nao_saiu(self, t, visao, medicao):
        """Nenhuma partida observada no início do traçado por muito mais que o intervalo planejado."""
        local = (t - 3 * 3600) % 86400
        for s, _ in medicao:
            faixas = [h for a, b, h in self.planejado.get(s, []) if a <= local < b]
            if not faixas:
                continue
            planejado = min(faixas)
            pts = self.g.pontos(s)[0]
            partidas = sorted((q, v) for i in (1, 2, 3) for k, q, v in visao.no_ponto((s, i)) if k < t and q < t)
            if not partidas:  # sem nenhuma partida observada não há base para afirmar nada
                continue
            ultima, vid = partidas[-1]
            espera = t - ultima
            if espera <= max(2 * planejado, planejado + 600) or self.recente(("viagem_nao_saiu", s), t, 2700):
                continue
            servico, destino = self.g.info[s][0], self.g.info[s][3]
            aguardando = []
            for outro, r in self.com_posicao_recente(t):
                if r.shape == s and r.servico == servico:
                    e = self.dia.estado(outro, t)
                    if e and not e["fora"] and e["d0"] < pts[1][3]:
                        aguardando.append(outro)
            perto = (f"Veículos ainda antes do 2º ponto: {', '.join(sorted(aguardando))}." if aguardando
                     else "Nenhum veículo com posição recente antes do 2º ponto.")
            self.emitir(
                t, "viagem_nao_saiu", servico, None, pts[0][1],
                f"Possível viagem não iniciada: {minutos(espera)} sem partida observada da linha {servico} "
                f"(sentido {destino}).",
                f"{minutos(espera)} sem partida vs intervalo planejado de {minutos(planejado)} no GTFS de "
                f"sábado ({espera / planejado:.1f}x). Última partida observada: {vid} às {hora(ultima)}, "
                f"2º ao 4º ponto do traçado {s} ({self.fonte}). {perto}",
                0.35 + 0.1 * min(2.0, espera / planejado - 2) - (0.15 if aguardando else 0))

    def rodar(self, inicio: float, fim: float, passo: int = PASSO) -> list[dict]:
        medicao = list(self.tracados_observados())
        t = inicio
        while t <= fim:
            visao = self.dia.em(t)
            self.buraco_e_comboio(t, visao, medicao)
            self.atraso(t, visao)
            self.desvio(t)
            self.viagem_nao_saiu(t, visao, medicao)
            t += passo
        self.eventos.sort(key=lambda e: (e["detectado_em"], e["tipo"], e["id_veiculo"] or ""))
        return self.eventos


def detectar_cenario(g: Gtfs, dia: Dia, cenario: dict) -> list[dict]:
    eventos = Detector(g, dia, cenario).rodar(epoch(cenario["inicio"]), epoch(cenario["fim"]))
    # ids únicos entre cenários
    return [{"id_evento": f"ev-{cenario['servico']}-{n:03d}", **e} for n, e in enumerate(eventos, 1)]


if __name__ == "__main__":
    g = Gtfs.carregar()
    for cenario in CENARIOS:
        dia = Dia.ler(g, [MOB.parent / cenario["fonte"]])
        eventos = detectar_cenario(g, dia, cenario)
        print(cenario["id"], len(eventos), dict(collections.Counter(e["tipo"] for e in eventos)))
        vistos = set()
        for e in eventos:
            if e["tipo"] not in vistos:
                vistos.add(e["tipo"])
                print(" ", e["id_evento"], e["detectado_em"], e["confianca"], e["descricao"])
                print("    ", e["evidencia"])
