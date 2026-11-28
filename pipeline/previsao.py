"""Nível 1: previsão de chegada.

1) posição do veículo no traçado, só com GPS disponível em T;
2) soma dos tempos típicos dos trechos que faltam;
3) correção estatística (gradient boosting, perda absoluta) treinada no histórico.
Nenhuma variável identifica o veículo.
"""
from __future__ import annotations

import bisect
import collections
import pickle

import numpy as np
from sklearn.ensemble import HistGradientBoostingRegressor

from gtfs import LIMITE_TRACADO_M, MOB, OUT, Gtfs, passagens
from io_gps import disponivel, epoch, por_veiculo
from tempos_tipicos import DIAS, PADRAO_S, Tempos, trechos

METODO = "trecho-historico-gbm-v1"
METODO_FALLBACK = "baseline-1.3min"
IDADE_MAX_S = 600


class Visao:
    """Passagens do dia vistas de um instante: as do arquivo, com os veículos atrasados refeitos."""

    def __init__(self, dia: "Dia", refeitos: dict):
        self.dia, self.refeitos = dia, refeitos
        self.extra_vivos = collections.defaultdict(list)
        self.extra_ponto = collections.defaultdict(list)
        self.sujos_vivos, self.sujos_ponto = set(), set()
        for vid, (trechos_v, pontos_v) in refeitos.items():
            self.sujos_vivos.update(c for c, *_ in dia.obs[vid][0])
            self.sujos_ponto.update(c for c, *_ in dia.obs[vid][1])
            for chave, k, quando, dur in trechos_v:
                self.extra_vivos[chave].append((k, quando, dur, vid))
                self.sujos_vivos.add(chave)
            for chave, k, quando in pontos_v:
                self.extra_ponto[chave].append((k, quando, vid))
                self.sujos_ponto.add(chave)
        self._cv: dict = {}
        self._cp: dict = {}

    def _juntar(self, chave, base, extra, sujos, cache):
        if chave not in sujos:
            return base.get(chave, [])
        if chave not in cache:
            limpos = [x for x in base.get(chave, []) if x[-1] not in self.refeitos]
            cache[chave] = sorted(limpos + extra.get(chave, []))
        return cache[chave]

    def vivos(self, chave):
        return self._juntar(chave, self.dia.vivos, self.extra_vivos, self.sujos_vivos, self._cv)

    def no_ponto(self, chave):
        return self._juntar(chave, self.dia.no_ponto, self.extra_ponto, self.sujos_ponto, self._cp)

    def proprios(self, vid):
        if vid in self.refeitos:
            return [(k, quando, a, b, dur) for (a, b), k, quando, dur in self.refeitos[vid][0]]
        return self.dia.proprios.get(vid, [])


class Dia:
    """GPS limpo + passagens observadas (cada uma com o instante em que ficou conhecida)."""

    def __init__(self, g: Gtfs, veiculos: dict):
        self.g, self.veiculos = g, veiculos
        self.tempos_veic = {v: [r.t for r in regs] for v, regs in veiculos.items()}
        self.obs = {vid: self._observar(vid, regs) for vid, regs in veiculos.items()}
        vivos = collections.defaultdict(list)     # (a, b) -> (conhecido, fim, dur, veiculo)
        no_ponto = collections.defaultdict(list)  # (shape, idx) -> (conhecido, instante, veiculo)
        self.proprios = {}                        # veiculo -> [(conhecido, fim, a, b, dur)]
        for vid, (trechos_v, pontos_v) in self.obs.items():
            for chave, k, quando, dur in trechos_v:
                vivos[chave].append((k, quando, dur, vid))
            for chave, k, quando in pontos_v:
                no_ponto[chave].append((k, quando, vid))
            self.proprios[vid] = [(k, quando, a, b, dur) for (a, b), k, quando, dur in trechos_v]
        self.vivos = {k: sorted(v) for k, v in vivos.items()}
        self.no_ponto = {k: sorted(v) for k, v in no_ponto.items()}
        self._visoes: dict = {}
        # instante em que cada registro fica disponível, para achar quem chegou fora de ordem
        self._libera = {v: [max(r.conhecido, r.m) for r in regs] for v, regs in veiculos.items()}

    def _observar(self, vid: str, regs: list):
        """Trechos percorridos e passagens por ponto calculados a partir de `regs`."""
        trechos_v, pontos_v, ant = [], [], None
        for s, volta, q, quando, conhecido, _ in passagens(self.g, regs):
            pts = self.g.pontos(s)[0]
            pontos_v.append(((s, q), conhecido, quando))
            if ant and ant[0] == (s, volta) and q == ant[1] + 1:
                dur = quando - ant[2]
                if 0 < dur <= 900:
                    trechos_v.append(((pts[ant[1]][1], pts[q][1]), max(conhecido, ant[3]), quando, dur))
            ant = ((s, volta), q, quando, conhecido)
        return trechos_v, pontos_v

    def em(self, T: float) -> "Visao":
        """Observações exatamente como seriam calculadas em T.

        Se um veículo tem registro atrasado (um mais antigo ainda não recebido e um mais
        novo já recebido), as passagens dele são refeitas só com o que estava disponível.
        """
        if T not in self._visoes:
            refeitos = {}
            for vid, libera in self._libera.items():
                faltou = False
                for quando in libera:
                    if quando >= T:
                        faltou = True
                    elif faltou:
                        regs = [r for r in self.veiculos[vid] if disponivel(r, T)]
                        refeitos[vid] = self._observar(vid, regs)
                        break
            self._visoes[T] = Visao(self, refeitos)
        return self._visoes[T]

    @classmethod
    def ler(cls, g: Gtfs, caminhos, servicos=None, stats=None) -> "Dia":
        return cls(g, por_veiculo(caminhos, servicos, stats))

    def disponiveis(self, vid: str, T: float, limite: int = 150) -> list:
        regs = self.veiculos.get(vid)
        if not regs:
            return []
        i = bisect.bisect_left(self.tempos_veic[vid], T)
        return [r for r in regs[max(0, i - limite):i] if disponivel(r, T)]

    def estado(self, vid: str, T: float):
        """Posição do veículo no traçado usando só registros disponíveis em T."""
        ant = self.disponiveis(vid, T)
        if not ant or T - ant[-1].t > IDADE_MAX_S:
            return None
        s = ant[-1].shape
        if not self.g.tem(s):
            return None
        j = len(ant)
        while j > 0 and ant[j - 1].shape == s:
            j -= 1
        run = ant[j:][-90:]
        proj = self.g.projetar(s, run)
        hist = [(r.t, d) for r, (d, off) in zip(run, proj) if off <= LIMITE_TRACADO_M]
        if not hist:
            return None
        t0, d0 = hist[-1]
        if run[-1].t - t0 > 180:
            return None

        def vel(janela):
            tt, dd = next((t, d) for t, d in hist if t >= t0 - janela)
            return (d0 - dd) / (t0 - tt) if t0 - tt >= 15 else -1.0

        parado = 0.0
        for tt, dd in reversed(hist):
            if abs(d0 - dd) > 40:
                break
            parado = t0 - tt
        return {"shape": s, "servico": run[-1].servico, "reg": run[-1], "t0": t0, "d0": d0,
                "off": proj[-1][1], "fora": proj[-1][1] > LIMITE_TRACADO_M,
                "v60": vel(60), "v180": vel(180), "v600": vel(600), "parado_s": parado,
                "corrigido": any(r.corrigido for r in run[-5:])}

    def proximos(self, e, k: int = 15) -> list[int]:
        pts = self.g.pontos(e["shape"])[0]
        return [i for i, p in enumerate(pts) if p[3] > e["d0"] + 30][:k]

    def features(self, tp: Tempos, vid: str, T: float, e, indices: list[int]) -> list[list[float]]:
        """Uma linha de features por índice de ponto à frente. A 1ª coluna é a estimativa base (s após T)."""
        s, serv = e["shape"], e["servico"]
        pts, sd = self.g.pontos(s)
        faixa = int((T % 86400) // 900)
        primeiro = next((i for i, d in enumerate(sd) if d > e["d0"]), len(sd))

        visao = self.em(T)
        razoes = []
        for k, fim, a, b, dur in reversed(visao.proprios(vid)):
            if k < T and 0 <= T - fim <= 900:
                razoes.append(dur / max(tp.trecho(serv, a, b, faixa)[0], 5))
                if len(razoes) >= 8:
                    break
        ratio_proprio = float(np.median(razoes)) if razoes else -1.0

        acum = acum_vivo = 0.0
        niveis, vivas, saida, alvo = [], [], {}, set(indices)
        for i in range(primeiro, max(indices) + 1):
            if i == 0:  # veículo antes do primeiro ponto
                seg = (pts[0][3] - e["d0"]) / 5.0
                acum += seg
                acum_vivo += seg
                niveis.append(4)
            else:
                a, b = pts[i - 1][1], pts[i][1]
                seg, nivel = tp.trecho(serv, a, b, faixa)
                recentes = []
                lst = visao.vivos((a, b))
                for j in range(bisect.bisect_left(lst, (T,)) - 1, -1, -1):
                    _, fim, dur, outro = lst[j]
                    if outro != vid and 0 <= T - fim <= 2400:
                        recentes.append(dur)
                        if len(recentes) >= 3:
                            break
                vivo = seg
                if recentes:
                    m = float(np.median(recentes))
                    vivo = 0.5 * seg + 0.5 * m
                    vivas.append(m / max(seg, 5))
                frac = 1.0
                if i == primeiro:
                    frac = min(1.0, max(0.0, (pts[i][3] - e["d0"]) / max(pts[i][3] - pts[i - 1][3], 1)))
                acum += seg * frac
                acum_vivo += vivo * frac
                niveis.append(nivel)
            if i in alvo:
                hw = -1.0  # há quanto tempo outro veículo passou no ponto de destino
                lst = visao.no_ponto((s, i))
                for j in range(bisect.bisect_left(lst, (T,)) - 1, -1, -1):
                    if lst[j][2] != vid:
                        hw = T - lst[j][1]
                        break
                idade = T - e["t0"]
                velocidade = e["reg"].velocidade
                saida[i] = [
                    acum - idade, idade, sd[i] - e["d0"], i - primeiro + 1, e["d0"] / max(sd[-1], 1),
                    e["v60"], e["v180"], e["v600"], e["parado_s"], ratio_proprio,
                    float(np.median(vivas)) if vivas else -1.0, len(vivas), acum_vivo - idade,
                    float(np.mean(niveis)), (T % 86400) / 60, e["d0"], sd[-1] - e["d0"], e["off"],
                    velocidade if velocidade is not None else -1.0, hw,
                ]
        return [saida[i] for i in indices]


def amostras_de_treino(g: Gtfs, dia: str, tp: Tempos):
    """Pedidos sintéticos num dia do histórico; rótulo = chegada observada em até 25 min."""
    import pandas as pd

    d = Dia.ler(g, [str(MOB / "historico" / f"gps-{dia}.jsonl.xz")])
    ch = pd.read_csv(MOB / "historico" / f"chegadas-observadas-{dia}.csv.gz", dtype=str, keep_default_na=False)
    reais = collections.defaultdict(list)
    for v, s, quando in zip(ch.id_veiculo, ch.stop_id, ch.chegada_observada):
        reais[(v, s)].append(epoch(quando))
    for lst in reais.values():
        lst.sort()
    X, y = [], []
    base_dia = epoch(f"{dia}T13:00:00Z")
    for minuto in range(10, 76, 5):  # 10h10..11h15 no Rio
        T = base_dia + minuto * 60
        for vid in d.veiculos:
            e = d.estado(vid, T)
            if not e or e["fora"] or T - e["t0"] > 300:
                continue
            idx = d.proximos(e)
            if not idx:
                continue
            pts = g.pontos(e["shape"])[0]
            alvos, rotulos = [], []
            for i in idx:
                lst = reais.get((vid, pts[i][1]), [])
                k = bisect.bisect_right(lst, T)
                if k < len(lst) and lst[k] - T <= 1500:
                    alvos.append(i)
                    rotulos.append(lst[k] - T)
            if alvos:
                for linha, rot in zip(d.features(tp, vid, T, e, alvos), rotulos):
                    X.append(linha)
                    y.append(rot - linha[0])
    return np.array(X, float), np.array(y, float)


class Modelo:
    def __init__(self, tempos: Tempos, reg):
        self.tempos, self.reg = tempos, reg

    @classmethod
    def carregar(cls, g: Gtfs, excluir: tuple[str, ...] = (), verbose: bool = True) -> "Modelo":
        dias = [d for d in DIAS if d not in excluir]
        cache = OUT / f"modelo-{'_'.join(d[-2:] for d in dias)}.pkl"
        if cache.exists():
            reg, tabela = pickle.loads(cache.read_bytes())
            return cls(tabela, reg)
        Xs, ys = [], []
        for dia in dias:
            # as features de um dia usam tempos dos OUTROS dias (o rótulo não entra na própria feature)
            X, y = amostras_de_treino(g, dia, Tempos(trechos([o for o in dias if o != dia])))
            if verbose:
                print(f"treino {dia}: {len(y)} amostras", flush=True)
            Xs.append(X)
            ys.append(y)
        reg = HistGradientBoostingRegressor(loss="absolute_error", max_iter=500, learning_rate=0.05,
                                            max_leaf_nodes=127, min_samples_leaf=150,
                                            l2_regularization=1.0, random_state=0, early_stopping=False)
        reg.fit(np.vstack(Xs), np.concatenate(ys))
        tabela = Tempos(trechos(dias))
        OUT.mkdir(parents=True, exist_ok=True)
        cache.write_bytes(pickle.dumps((reg, tabela)))
        return cls(tabela, reg)

    def prever_lote(self, d: Dia, grupos: list[tuple]) -> list[list[tuple[float, str]]]:
        """grupos = [(vid, T, [stop_id na ordem do pedido])]. Devolve (instante, método) por stop."""
        X, destino = [], []
        saida = [[(T + PADRAO_S * (n + 1), METODO_FALLBACK) for n in range(len(ids))] for _, T, ids in grupos]
        for gi, (vid, T, ids) in enumerate(grupos):
            e = d.estado(vid, T)
            if not e:
                continue
            pts = d.g.pontos(e["shape"])[0]
            a_frente: dict = {}
            for i, p in enumerate(pts):
                if p[3] > e["d0"] - 30:
                    a_frente.setdefault(p[1], i)
            achados = []
            for n, sid in enumerate(ids):
                i = a_frente.get(sid)
                if i is None:
                    continue
                if pts[i][3] <= e["d0"]:
                    saida[gi][n] = (T + 15, METODO)
                else:
                    achados.append((n, i))
            if achados:
                for (n, _), linha in zip(achados, d.features(self.tempos, vid, T, e, [i for _, i in achados])):
                    X.append(linha)
                    destino.append((gi, n, T, linha[0]))
        if X:
            for (gi, n, T, base), corr in zip(destino, self.reg.predict(np.array(X, float))):
                saida[gi][n] = (T + max(10.0, base + corr), METODO)
        # a chegada não pode voltar no tempo ao avançar nos pontos do mesmo veículo
        for lista in saida:
            maior = 0.0
            for n, (quando, metodo) in enumerate(lista):
                if metodo == METODO:
                    maior = max(maior, quando)
                    lista[n] = (maior, metodo)
        return saida
