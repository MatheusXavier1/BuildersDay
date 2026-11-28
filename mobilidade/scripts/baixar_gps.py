#!/usr/bin/env python3
"""Baixa uma janela de posições dos veículos do Rio e grava em um arquivo para replay.

A API da SMTR devolve um minuto por consulta. Este script percorre a janela pedida,
minuto a minuto, seguindo a paginação.

Atenção: a retenção do histórico varia por fornecedor. Alguns só expõem a posição
atual ou as últimas horas. Para histórico completo, a SMTR indica o BigQuery
(projeto rj-smtr, conjunto monitoramento). Os arquivos desta pasta são o caminho garantido.

Uso:
    # 90 minutos a partir de sábado, 21/11/2026, 10h de Brasília (13h UTC)
    python3 baixar_gps.py --inicio 2026-11-21T13:00:00Z --minutos 90 --saida gps.jsonl.gz

    # os últimos 30 minutos
    python3 baixar_gps.py --minutos 30 --saida gps_agora.jsonl.gz

Cada linha do arquivo é um minuto:
    {"minuto_utc": "2026-11-21T13:00:00Z", "registros": [ {...}, {...} ]}

Por padrão grava só os campos essenciais. Use --completo para guardar tudo.
Só usa a biblioteca padrão. Fica abaixo do limite de 5 requisições por segundo.
"""
import argparse, datetime as dt, gzip, json, os, sys, time, urllib.parse, urllib.request

URL = "https://its.mobilidade.rio/v1/geolocalizacao/veiculos"
CAMPOS = ["id_veiculo", "modo", "servico", "sentido", "latitude", "longitude", "velocidade",
          "route_id", "trip_id", "shape_id", "direction_id", "datetime"]

def consulta(url, params, tentativas=4):
    alvo = url + "?" + urllib.parse.urlencode(params)
    for i in range(tentativas):
        try:
            req = urllib.request.Request(alvo, headers={"User-Agent": "builders-day-rio/1.0"})
            with urllib.request.urlopen(req, timeout=40) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception:
            if i == tentativas - 1: raise
            time.sleep(2 * (i + 1))

def baixa_minuto(url, minuto, modo=None, pausa=0.3, max_paginas=40):
    registros, cursor, pendentes = [], None, set()
    for _ in range(max_paginas):
        p = {"minuto_utc": minuto, "limit": 5000}
        if modo: p["modo"] = modo
        if cursor: p["cursor"] = cursor
        j = consulta(url, p)
        registros += j.get("data", [])
        pendentes |= {k for k, v in (j.get("providers_status") or {}).items() if v != "ok"}
        cursor = j.get("next_cursor")
        if not cursor: break
        time.sleep(pausa)
    else:
        print(f"{minuto}: paginação interrompida em {max_paginas} páginas, minuto incompleto", file=sys.stderr, flush=True)
    return registros, sorted(pendentes)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--inicio", help="primeiro minuto, em UTC (ex.: 2026-11-21T13:00:00Z). Sem ele, termina no minuto anterior ao atual.")
    ap.add_argument("--minutos", type=int, default=60)
    ap.add_argument("--saida", default="gps.jsonl.gz")
    ap.add_argument("--modo", default=None, help="onibus, brt ou vlt. Sem filtro, grava todos.")
    ap.add_argument("--completo", action="store_true", help="guarda todos os campos da API")
    ap.add_argument("--url", default=URL)
    a = ap.parse_args()
    if a.inicio:
        t0 = dt.datetime.fromisoformat(a.inicio.replace("Z", "+00:00")).replace(second=0, microsecond=0)
    else:
        t0 = dt.datetime.now(dt.timezone.utc).replace(second=0, microsecond=0) - dt.timedelta(minutes=a.minutos + 1)
    if os.path.exists(a.saida):
        sys.exit(f"{a.saida} já existe. Apague ou escolha outro nome, para não duplicar minutos.")
    total = falhas = 0
    with gzip.open(a.saida, "wt", encoding="utf-8") as f:
        for i in range(a.minutos):
            minuto = (t0 + dt.timedelta(minutes=i)).strftime("%Y-%m-%dT%H:%M:%SZ")
            try:
                regs, pend = baixa_minuto(a.url, minuto, a.modo)
            except Exception as e:
                falhas += 1
                print(f"{minuto} falhou: {e}", file=sys.stderr, flush=True)
                continue
            if not a.completo:
                regs = [{k: r.get(k) for k in CAMPOS} for r in regs]
            f.write(json.dumps({"minuto_utc": minuto, "registros": regs}, ensure_ascii=False, separators=(",", ":")) + "\n")
            f.flush()
            total += len(regs)
            vazio = " | MINUTO VAZIO" if not regs else ""
            aviso = f" | fornecedores sem dado completo: {', '.join(pend)}" if pend else ""
            print(f"[{i + 1}/{a.minutos}] {minuto}: {len(regs)} registros{vazio}{aviso}", flush=True)
    print(f"Pronto. {total} registros em {a.saida}. Minutos com falha: {falhas}.")

if __name__ == "__main__":
    main()
