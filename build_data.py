# -*- coding: utf-8 -*-
"""
Gera chart/data.js para o diagrama de Ishikawa (fishbone) da RQ1.

Le os JSON de extracao em ../output e mantem:
  - fases com pelo menos uma evidencia "evidence_quality": "explicit";
  - so fases cujo nome difere das fases do modelo de Kitchenham
    (Planning / Conducting / Reporting the review);
  - atividades associadas a essas fases (activity_phase_relationships com
    phase_id preenchido) que tambem tenham evidencia "explicit".
Os rotulos das atividades no diagrama tem no maximo 5 palavras; o nome
completo fica no painel de detalhes e na dica ao passar o mouse.

Uso (na pasta RQ1\\chart):   python build_data.py
Depois abra index.html no navegador.
"""
import glob
import json
import os
import re
import unicodedata
from datetime import datetime

AQUI = os.path.dirname(os.path.abspath(__file__))
RQ_DIR = os.path.dirname(AQUI)
OUTPUT_DIR = os.path.join(RQ_DIR, "output")
SAIDA = os.path.join(AQUI, "data.js")

# Palavras que, sozinhas, formam os nomes das fases de Kitchenham.
KITCHENHAM = {"plan", "planning", "conduct", "conducting", "conducted", "conduction",
              "report", "reporting"}
# Palavras genericas ignoradas ao comparar com Kitchenham.
GENERICAS = {"the", "of", "for", "a", "an", "and", "or", "how", "was", "review", "reviews",
             "slr", "slrs", "systematic", "literature", "mapping", "map", "study", "studies",
             "phase", "phases", "stage", "stages", "process", "project", "pp", "results",
             "result", "mode", "step", "steps"}
SUFIXOS_CHAVE = {"phase", "phases", "stage", "stages", "step", "steps"}
NUMERO = r"(?:\d+(?:\.\d+)*|[ivx]+)"
STOP_ROTULO = {"the", "a", "an"}
MAX_PALAVRAS = 5


def sem_acento(s):
    return "".join(c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c))


def nome_base(nome):
    """Tira numeracao ('Phase 2:', 'Stage II', '(Stage 2.2)') e devolve o nome util."""
    n = sem_acento(nome).strip()
    fora = re.sub(r"\([^)]*\)", " ", n)
    dentro = " ".join(re.findall(r"\(([^)]*)\)", n))
    pref = re.compile(r"^\s*(?:phase|stage|step)\s*" + NUMERO + r"\b\s*[:\-–—.]?\s*", re.I)
    fora = pref.sub("", fora).strip(" :-–—.")
    if not re.search(r"[a-z]", fora, re.I) or re.fullmatch(r"(?:phase|stage|step)s?", fora, re.I):
        fora = pref.sub("", dentro).strip(" :-–—.")
    return fora


def tokens(s):
    return re.findall(r"[a-z0-9]+", s.lower())


def classificar_nome(nome):
    """'kitchenham', 'sem_nome' (so numeracao) ou 'nova'."""
    base = nome_base(nome)
    t = [w for w in tokens(base) if w not in GENERICAS]
    uteis = [w for w in tokens(base) if w not in SUFIXOS_CHAVE and not re.fullmatch(NUMERO, w)]
    if not uteis:
        return "sem_nome"
    if not t:
        return "nova"
    if all(w in KITCHENHAM for w in t):
        return "kitchenham"
    return "nova"


def chave_fase(nome):
    t = tokens(nome_base(nome).replace("&", " and "))
    while t and t[-1] in SUFIXOS_CHAVE:
        t.pop()
    t = [w for w in t if w not in {"the", "of", "a", "an"}]
    return " ".join(t)


def rotulo_curto(nome):
    s = re.sub(r"\([^)]*\)", " ", nome)
    s = re.sub(r"\s+", " ", s).strip(" .;,:")
    palavras = s.split()
    if palavras and palavras[0].lower() == "to" and len(palavras) > 1:
        palavras = palavras[1:]
    if len(palavras) > MAX_PALAVRAS:
        palavras = [p for p in palavras if p.lower() not in STOP_ROTULO]
    if len(palavras) > MAX_PALAVRAS:
        palavras = palavras[:MAX_PALAVRAS]
        palavras[-1] = palavras[-1].rstrip(",;:") + "…"
    r = " ".join(palavras)
    return r[:1].upper() + r[1:]


def anos_planilhas():
    """Ano das planilhas, para estudos cujo JSON nao traz o ano."""
    anos = {}
    try:
        import openpyxl
    except ImportError:
        return anos
    fontes = [("preselectionV2.xlsx", None, "SS", "{:02d}", "Year"),
              ("snowballing_API_OK.xlsx", "Planilha4", "SB", "{:03d}", "Ano (chave)")]
    for arq, aba, pref, fmt, col in fontes:
        cam = os.path.join(RQ_DIR, arq)
        if not os.path.exists(cam):
            continue
        try:
            wb = openpyxl.load_workbook(cam, read_only=True, data_only=True)
            ws = wb[aba] if aba and aba in wb.sheetnames else wb.worksheets[0]
            cab = None
            for i, linha in enumerate(ws.iter_rows(values_only=True), start=1):
                if cab is None:
                    cab = [str(c).strip() if c is not None else "" for c in linha]
                    if col not in cab:
                        break
                    j = cab.index(col)
                    continue
                v = linha[j] if j < len(linha) else None
                m = re.search(r"(19|20)\d\d", str(v or ""))
                if m:
                    anos[pref + fmt.format(i)] = int(m.group(0))
        except Exception as e:  # planilha opcional
            print("Aviso: nao foi possivel ler", arq, "-", e)
    return anos


def norm_titulo(s):
    return re.sub(r"[^a-z0-9]", "", sem_acento(s or "").lower())


def main():
    anos_xlsx = anos_planilhas()
    estudos, fases = {}, []
    excluidas = {"kitchenham": {}, "sem_nome": {}}
    cont = {"json": 0, "fases_total": 0, "fases_explicit": 0, "atividades_explicit": 0,
            "duplicados": []}
    vistos = {}

    arquivos = sorted(f for f in glob.glob(os.path.join(OUTPUT_DIR, "*.json"))
                      if not os.path.basename(f).startswith("_"))
    # estudos da search string primeiro, para que sejam mantidos em duplicatas
    def ordem(f):
        try:
            sid = json.load(open(f, encoding="utf-8"))["source_record"]["study_id"]
        except Exception:
            sid = "ZZ"
        return (0 if sid.startswith("SS") else 1, sid)
    arquivos.sort(key=ordem)

    for arq in arquivos:
        with open(arq, encoding="utf-8") as fh:
            d = json.load(fh)
        sr = d.get("source_record") or {}
        sid = sr.get("study_id")
        if not sid:
            continue
        cont["json"] += 1
        meta = d.get("study_metadata") or {}
        titulo = meta.get("title") or sr.get("spreadsheet_title") or ""
        ano = meta.get("year") or anos_xlsx.get(sid)
        nt = norm_titulo(titulo)
        if nt in vistos:
            cont["duplicados"].append([sid, vistos[nt]])
            continue
        vistos[nt] = sid
        estudos[sid] = {
            "id": sid,
            "title": titulo,
            "authors": meta.get("authors") or [],
            "year": ano,
            "year_from_spreadsheet": bool(not meta.get("year") and ano),
            "file": sr.get("filename"),
        }
        ev = {e.get("evidence_id"): e for e in d.get("evidences") or []}

        def explicitas(ids):
            return [ev[i] for i in ids or [] if i in ev and ev[i].get("evidence_quality") == "explicit"]

        atividades = {a.get("activity_id"): a for a in d.get("activities") or []}
        rel = {}
        for r in d.get("activity_phase_relationships") or []:
            if r.get("phase_id") and r.get("association_status") != "not_established":
                rel.setdefault(r["phase_id"], []).append(r)

        for p in d.get("phases") or []:
            cont["fases_total"] += 1
            evp = explicitas(p.get("evidence_ids"))
            if not evp:
                continue
            cont["fases_explicit"] += 1
            classe = classificar_nome(p.get("name", ""))
            if classe != "nova":
                excluidas[classe].setdefault(p["name"], []).append(sid)
                continue
            acts = []
            for r in rel.get(p.get("phase_id"), []):
                a = atividades.get(r["activity_id"])
                if not a or not explicitas(a.get("evidence_ids")):
                    continue
                acts.append({
                    "id": a["activity_id"],
                    "name": a.get("name", ""),
                    "short": rotulo_curto(a.get("name", "")),
                    "association": r.get("association_status"),
                    "analogue": a.get("main_activity_analogue"),
                })
            acts.sort(key=lambda x: int(re.sub(r"\D", "", x["id"]) or 0))
            cont["atividades_explicit"] += len(acts)
            fases.append({
                "uid": sid + ":" + p["phase_id"],
                "study": sid,
                "id": p["phase_id"],
                "name": p.get("name", ""),
                "key": chave_fase(p.get("name", "")),
                "context": p.get("context"),
                "analogue": p.get("main_phase_analogue"),
                "evidence": [{"id": e["evidence_id"], "text": e.get("original_text", ""),
                              "page": e.get("page_citation", "")} for e in evp],
                "activities": acts,
            })

    dados = {
        "generated_at": datetime.now().strftime("%Y-%m-%d %H:%M"),
        "criteria": {
            "evidence_quality": "explicit",
            "max_words_activity": MAX_PALAVRAS,
            "kitchenham_words": sorted(KITCHENHAM),
        },
        "counts": cont,
        "excluded": {k: [{"name": n, "studies": s} for n, s in sorted(v.items(), key=lambda x: x[0].lower())]
                     for k, v in excluidas.items()},
        "studies": estudos,
        "phases": fases,
    }
    with open(SAIDA, "w", encoding="utf-8") as fh:
        fh.write("// Gerado por build_data.py em " + dados["generated_at"] + "\n")
        fh.write("window.FISHBONE_DATA = ")
        json.dump(dados, fh, ensure_ascii=False, indent=1)
        fh.write(";\n")
    print("Estudos lidos:", cont["json"], "| duplicados ignorados:", cont["duplicados"])
    print("Fases: total", cont["fases_total"], "| explicit", cont["fases_explicit"],
          "| novas no diagrama", len(fases), "| chaves distintas", len({f["key"] for f in fases}))
    print("Excluidas como Kitchenham:", sum(len(v) for v in excluidas["kitchenham"].values()),
          "| so numeracao:", sum(len(v) for v in excluidas["sem_nome"].values()))
    print("Atividades no diagrama:", cont["atividades_explicit"])
    print("Gravado:", SAIDA)


if __name__ == "__main__":
    main()
