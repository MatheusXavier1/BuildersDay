#!/usr/bin/env python3
"""Mede as previsões de chegada contra as chegadas observadas.

Uso:
    python3 avaliar_previsao.py --previsoes previsoes.csv \
        --pedidos pedidos-de-previsao.csv --chegadas chegadas-observadas.csv

previsoes.csv (uma linha por previsão):
    feita_em,id_veiculo,stop_id,chegada_prevista
    2026-11-21T14:10:00Z,B31066,2028O00023C0,2026-11-21T14:17:30Z

Como a conta é feita:
  1. Cada pedido pergunta quando um veículo chega a um dos próximos pontos do seu trajeto.
  2. Só entram na conta os pedidos com resposta conhecida: o veículo de fato chegou ao
     ponto em até HORIZONTE minutos depois de feita_em. Você não sabe quais são.
  3. Pedido com resposta conhecida e sem previsão conta como erro.
  4. A nota é a parcela dos pedidos com resposta conhecida em que o erro foi de até 2 minutos.

A lista de pedidos é sempre a oficial (--pedidos). Linha que falta conta como erro,
linha que não está nos pedidos é ignorada e chave repetida vale só na primeira vez.

Os horários podem vir em ISO 8601 com fuso ou em epoch (segundos).
Meta da Prefeitura: erro de até 2 minutos em 90% dos casos.
"""
import argparse, bisect, collections, csv, datetime as dt, gzip, lzma, statistics, sys

def epoch(v):
    if v is None or str(v).strip() == "": return None
    s = str(v).strip()
    try:
        x = float(s); return x / 1000 if x > 1e11 else x
    except ValueError:
        pass
    try:
        d = dt.datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        return None
    if d.tzinfo is None: d = d.replace(tzinfo=dt.timezone.utc)
    return d.timestamp()

def abre(caminho):
    abridor = lzma.open if caminho.endswith(".xz") else gzip.open if caminho.endswith(".gz") else open
    return abridor(caminho, "rt", newline="", encoding="utf-8-sig")

def carrega_chegadas(caminho):
    reais = collections.defaultdict(list)
    with abre(caminho) as f:
        for r in csv.DictReader(f):
            t = epoch(r["chegada_observada"])
            if t is not None: reais[(r["id_veiculo"], r["stop_id"])].append(t)
    for v in reais.values(): v.sort()
    return reais

def chave(r):
    fe = epoch(r.get("feita_em"))
    return (None if fe is None else round(fe), (r.get("id_veiculo") or "").strip(), (r.get("stop_id") or "").strip())

def avalia(previsoes, reais, pedidos, horizonte_min=20):
    """Devolve (resultados, n_sem_resposta, problemas).
    resultados = lista de (horizonte_min, erro_min ou None) para cada pedido com resposta conhecida."""
    with abre(pedidos) as f:
        universo = list(dict.fromkeys(chave(r) for r in csv.DictReader(f)))
    esperado = set(universo); prev = {}; prob = collections.Counter()
    with abre(previsoes) as f:
        for p in csv.DictReader(f):
            k = chave(p)
            if k not in esperado: prob["linhas que não estão nos pedidos (ignoradas)"] += 1; continue
            if k in prev: prob["chaves repetidas (vale a primeira)"] += 1; continue
            prev[k] = epoch(p.get("chegada_prevista"))
    prob["pedidos sem linha no arquivo"] = len(esperado) - len(prev)
    res = []; sem = 0
    for k in universo:
        fe, v, s = k
        lista = reais.get((v, s)); i = bisect.bisect_right(lista, fe) if lista else 0
        if not lista or i == len(lista) or lista[i] - fe > horizonte_min * 60: sem += 1; continue
        real = lista[i]; p = prev.get(k)
        res.append(((real - fe) / 60, None if p is None else abs(p - real) / 60))
    return res, sem, {k: v for k, v in prob.items() if v}

def resumo(res):
    n = len(res); erros = sorted(e for _, e in res if e is not None)
    return dict(n=n, respondidos=len(erros), acertos=sum(e <= 2 for e in erros),
                nota=100 * sum(e <= 2 for e in erros) / n if n else 0.0,
                mediana=statistics.median(erros) if erros else None,
                media=statistics.mean(erros) if erros else None,
                p90=erros[min(len(erros) - 1, int(0.9 * len(erros)))] if erros else None)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--previsoes", required=True)
    ap.add_argument("--chegadas", required=True)
    ap.add_argument("--pedidos", required=True, help="arquivo oficial de pedidos; previsão que falta conta como erro")
    ap.add_argument("--horizonte", type=float, default=20)
    a = ap.parse_args()
    res, sem, prob = avalia(a.previsoes, carrega_chegadas(a.chegadas), a.pedidos, a.horizonte)
    r = resumo(res)
    for k, v in prob.items(): print(f"Aviso: {v} {k}")
    print(f"Pedidos com resposta conhecida: {r['n']}  (sem resposta conhecida, fora da conta: {sem})")
    if not r["n"]: sys.exit("Nenhum pedido pôde ser avaliado.")
    print(f"Respondidos: {r['respondidos']}  |  em branco, contam como erro: {r['n'] - r['respondidos']}")
    if r["respondidos"]:
        print(f"Erro mediano: {r['mediana']:.2f} min | médio: {r['media']:.2f} min | percentil 90: {r['p90']:.2f} min")
    for nome, lo, hi in (("até 5 min à frente", 0, 5), ("de 5 a 10 min", 5, 10), ("de 10 a 20 min", 10, 1e9)):
        f = [x for x in res if lo < x[0] <= hi]
        if f: print(f"  {nome:>20}: {100 * sum(e is not None and e <= 2 for _, e in f) / len(f):5.1f}% de {len(f)}")
    print(f"NOTA. Dentro de 2 minutos: {r['nota']:.1f}%  ({r['acertos']} de {r['n']}; meta da Prefeitura: 90%)")

if __name__ == "__main__":
    main()
