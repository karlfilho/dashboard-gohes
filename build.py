#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Gera site/data.json do Painel GO/HES (só números agregados, nenhum nome).

Fontes:
  1. Banco "📊 Relatório Mensal GO — HES" no Notion (procedimentos, taxas e metas)
  2. Escala publicada em karlfilho.github.io/escala-hes-site/data.json (que já vem do Notion):
     daqui saem só a cobertura por setor e os períodos críticos do CO.

    NOTION_TOKEN=secret_xxx python3 build.py
    python3 build.py --relatorio teste/relatorio.json --escala teste/escala.json   # teste local

Falha em vez de publicar dado duvidoso: o site continua com a última versão boa.
"""
import argparse
import datetime as dt
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

RAIZ = Path(__file__).resolve().parent
SAIDA = RAIZ / "site" / "data.json"
METAS = RAIZ / "metas.json"
DS_RELATORIO = "43196f0a-3487-81b2-8651-000b0fa19229"
ESCALA_URL = "https://karlfilho.github.io/escala-hes-site/data.json"
NOTION_VERSION = "2025-09-03"
RESERVADO, RESIDENTES = "RESERVADO", "RESIDENTES"
SETORES = [("CO", "Centro Obstétrico"), ("PN", "Pré-natal"), ("CG", "Cirurgia ginecológica (amb.)"),
           ("GG", "Ginecologia geral"), ("AMB", "Ambulatório"), ("CC", "Centro Cirúrgico")]
PER = {"M": "Manhã", "T": "Tarde", "N": "Noite"}


# ── Notion ───────────────────────────────────────────────────────────────────
def notion_query(token, ds):
    url = f"https://api.notion.com/v1/data_sources/{ds}/query"
    hdr = {"Authorization": f"Bearer {token}", "Notion-Version": NOTION_VERSION, "Content-Type": "application/json"}
    corpo, saida = {"page_size": 100}, []
    while True:
        for tentativa in range(5):
            req = urllib.request.Request(url, json.dumps(corpo).encode(), hdr, method="POST")
            try:
                with urllib.request.urlopen(req, timeout=60) as r:
                    res = json.load(r)
                break
            except urllib.error.HTTPError as e:
                if e.code in (429, 500, 502, 503, 504) and tentativa < 4:
                    time.sleep(2 * (tentativa + 1))
                    continue
                if e.code == 404:
                    # diagnóstico: o mesmo token enxerga a escala?
                    try:
                        urllib.request.urlopen(urllib.request.Request(
                            "https://api.notion.com/v1/data_sources/3b296f0a-3487-80f4-85fb-000bba7de545",
                            headers=hdr), timeout=30)
                        print("ℹ️  o token enxerga a Escala GO HES: é a mesma integração, falta a conexão no banco do relatório")
                    except urllib.error.HTTPError as e2:
                        print(f"ℹ️  o token também não enxerga a Escala GO HES (HTTP {e2.code}): token de outra integração?")
                    sys.exit("❌ banco do relatório não encontrado: a integração do NOTION_TOKEN precisa ter acesso "
                             "a '📊 Relatório Mensal GO — HES' (menu ••• → Conexões)")
                raise
        saida += res["results"]
        if not res.get("has_more"):
            return saida
        corpo["start_cursor"] = res["next_cursor"]


def ler_relatorio_notion(token):
    """→ linhas no mesmo formato do SQL do Notion: {coluna: valor, 'date:Competência:start': ...}"""
    linhas = []
    for p in notion_query(token, DS_RELATORIO):
        lin = {}
        for nome, v in p["properties"].items():
            t = v["type"]
            if t == "number":
                lin[nome] = v["number"]
            elif t == "select":
                lin[nome] = (v["select"] or {}).get("name")
            elif t == "date":
                lin["date:Competência:start"] = (v["date"] or {}).get("start")
            elif t == "title":
                lin[nome] = "".join(x["plain_text"] for x in v["title"])
        linhas.append(lin)
    return linhas


# ── relatório mensal ─────────────────────────────────────────────────────────
def montar_relatorio(linhas, metas):
    meses = []
    for l in linhas:
        c = l.get("date:Competência:start")
        if not c:
            sys.exit(f"❌ linha '{l.get('Mês')}' do relatório sem Competência")
        meses.append({"id": c[:7], "situacao": l.get("Situação") or "",
                      "v": {i["campo"]: l.get(i["campo"]) for i in metas["taxas"] + metas["volumes"]}})
    meses.sort(key=lambda m: m["id"])
    ids = [m["id"] for m in meses]
    if len(ids) != len(set(ids)):
        sys.exit(f"❌ mês repetido no relatório: {ids}")
    faltam = [c for i in metas["taxas"] + metas["volumes"] for c in [i["campo"]]
              if linhas and c not in linhas[0]]
    if faltam:
        sys.exit(f"❌ colunas do metas.json que não existem no banco: {faltam}")
    return meses


# ── escala: cobertura e períodos críticos (sem nomes) ────────────────────────
def montar_escala(esc, minimo):
    hoje = dt.datetime.now(dt.timezone(dt.timedelta(hours=-3))).date().isoformat()
    meses = {}

    def conta(mid, setor, nomes):
        s = meses.setdefault(mid, {"setores": {}, "criticos": 0, "dias_criticos": set()})["setores"] \
                 .setdefault(setor, {"total": 0, "cobertos": 0, "reservas": 0, "vagas": 0})
        for n in nomes:
            s["total"] += 1
            if n is None:
                s["vagas"] += 1
            elif n == RESERVADO:
                s["reservas"] += 1
            else:
                s["cobertos"] += 1

    proximos = []
    for m in esc["meses"]:
        for d, pers in m["dias"].items():
            for s, lista in pers.items():
                conta(m["id"], "CO", lista)
                n = sum(1 for x in lista if x and x != RESERVADO)
                if lista and n < minimo:
                    mm = meses[m["id"]]
                    mm["criticos"] += 1
                    mm["dias_criticos"].add(int(d))
                    data = f"{m['id']}-{int(d):02d}"
                    if data >= hoje:
                        proximos.append({"data": data, "per": s, "n": n})
    for chave in ("amb", "cc"):
        for m in esc.get(chave, {}).get("meses", []):
            for pers in m["dias"].values():
                for lista in pers.values():
                    por_tipo = {}
                    for tipo, nome in lista:
                        por_tipo.setdefault(tipo, []).append(nome)
                    for tipo, nomes in por_tipo.items():
                        conta(m["id"], tipo, nomes)
    saida = []
    for mid in sorted(meses):
        x = meses[mid]
        saida.append({"id": mid, "setores": x["setores"], "criticos": x["criticos"],
                      "dias_criticos": len(x["dias_criticos"])})
    proximos.sort(key=lambda p: (p["data"], "MTN".index(p["per"])))
    return {"meses": saida, "proximos_criticos": proximos, "minimo_co": minimo,
            "setores": [{"id": s, "nome": n} for s, n in SETORES
                        if any(s in m["setores"] for m in saida)]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--relatorio", help="JSON com as linhas do relatório (teste local)")
    ap.add_argument("--escala", help="data.json da escala (arquivo local; padrão: site publicado)")
    ap.add_argument("--saida", type=Path, default=SAIDA)
    args = ap.parse_args()
    metas = json.loads(METAS.read_text(encoding="utf-8"))

    if args.relatorio:
        linhas = json.loads(Path(args.relatorio).read_text(encoding="utf-8"))
    else:
        token = os.environ.get("NOTION_TOKEN") or sys.exit("❌ defina NOTION_TOKEN (ou use --relatorio)")
        linhas = ler_relatorio_notion(token)
    if args.escala:
        esc = json.loads(Path(args.escala).read_text(encoding="utf-8"))
    else:
        with urllib.request.urlopen(ESCALA_URL, timeout=60) as r:
            esc = json.load(r)
    if not esc.get("meses"):
        sys.exit("❌ escala vazia: não vou publicar")

    novo = {"indicadores": {"taxas": metas["taxas"], "volumes": metas["volumes"]},
            "meta_cobertura": metas["escala"].get("meta_cobertura"),
            "relatorio": montar_relatorio(linhas, metas),
            "escala": montar_escala(esc, metas["escala"]["minimo_co"])}
    if args.saida.exists():
        antigo = json.loads(args.saida.read_text(encoding="utf-8"))
        if {k: v for k, v in antigo.items() if k != "alterado_em"} == novo:
            print("sem mudanças")
            return
    novo["alterado_em"] = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
    args.saida.parent.mkdir(parents=True, exist_ok=True)
    args.saida.write_text(json.dumps(novo, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"✅ {args.saida}: {len(novo['relatorio'])} meses de relatório, "
          f"{len(novo['escala']['meses'])} meses de escala, "
          f"{len(novo['escala']['proximos_criticos'])} períodos críticos à frente")


if __name__ == "__main__":
    main()
