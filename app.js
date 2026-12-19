/* Diagrama de Ishikawa (fishbone) das novas fases de RSL — RQ1.
   Dados: window.FISHBONE_DATA, gerado por build_data.py a partir de ../output/*.json. */
(function () {
  "use strict";
  const DADOS = window.FISHBONE_DATA;
  const SVGNS = "http://www.w3.org/2000/svg";

  const CONTEXTOS = {
    proposed_approach: { rotulo: "Abordagem proposta pelo estudo", cor: "var(--c-proposed)", hex: "#1f6feb" },
    own_methodology: { rotulo: "Metodologia usada pelo próprio estudo", cor: "var(--c-own)", hex: "#bc4c00" },
    subject_of_study: { rotulo: "Processo analisado/descrito pelo estudo", cor: "var(--c-subject)", hex: "#1a7f37" },
  };
  const OUTRO = { rotulo: "Sem contexto", cor: "var(--c-outro)", hex: "#6e7781" };
  const ASSOC = { explicit: "associação explícita", structural: "associação estrutural (figura/estrutura do texto)",
    indirect: "associação indireta", ambiguous: "associação ambígua" };

  // Geometria
  const ANG = 60 * Math.PI / 180;
  const K = 1 / Math.tan(ANG);          // deslocamento horizontal por unidade de altura
  const RIB_INI = 26, RIB_GAP = 21, OSSO_MIN = 64;
  const ROT_MAX = 190, ROT_LINHA = 15, ROT_PAD = 7;
  const MARGEM = 30, PASSO_MIN = 34;

  const el = (id) => document.getElementById(id);
  const svg = el("diagrama"), palco = el("palco"), dica = el("dica");
  const estado = { escala: 1, w: 0, h: 0, ativo: null, marcadoAtiv: null };

  if (!DADOS || !Array.isArray(DADOS.phases)) {
    el("vazio").hidden = false;
    el("vazio").textContent = "data.js não encontrado ou inválido. Rode: python build_data.py";
    return;
  }

  // ---------- medição de texto ----------
  const ctxMed = document.createElement("canvas").getContext("2d");
  const FONTE = '"Segoe UI", system-ui, -apple-system, Roboto, Arial, sans-serif';
  function largura(txt, px, peso) { ctxMed.font = (peso || 400) + " " + px + "px " + FONTE; return ctxMed.measureText(txt).width; }
  function quebrar(txt, max, px, peso) {
    const palavras = txt.split(/\s+/), linhas = [];
    let atual = "";
    for (const p of palavras) {
      const t = atual ? atual + " " + p : p;
      if (largura(t, px, peso) <= max || !atual) atual = t; else { linhas.push(atual); atual = p; }
    }
    if (atual) linhas.push(atual);
    if (linhas.length > 3) { linhas.length = 3; linhas[2] = linhas[2].replace(/\s*\S*$/, "") + "…"; }
    return linhas;
  }

  // ---------- utilidades ----------
  function no(tag, attrs, pai) {
    const n = document.createElementNS(SVGNS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (pai) pai.appendChild(n);
    return n;
  }
  function h(tag, cls, txt, pai) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt != null) n.textContent = txt;
    if (pai) pai.appendChild(n);
    return n;
  }
  const estudo = (id) => DADOS.studies[id] || { id, title: id, authors: [], year: null };
  const anoDe = (id) => estudo(id).year;
  const ctxInfo = (c) => CONTEXTOS[c] || OUTRO;
  function autoresTxt(a) {
    if (!a || !a.length) return "Autor(es) não informado(s)";
    return a.join(", ");
  }
  function autorCurto(s) {
    const a = s.authors || [];
    if (!a.length) return s.id;
    const sob = (n) => n.trim().split(/\s+/).pop();
    return a.length === 1 ? sob(a[0]) : a.length === 2 ? sob(a[0]) + " & " + sob(a[1]) : sob(a[0]) + " et al.";
  }

  // ---------- controles ----------
  const anos = [...new Set(Object.values(DADOS.studies).map((s) => s.year).filter(Boolean))].sort((a, b) => a - b);
  for (const [sel, idx] of [[el("anoIni"), 0], [el("anoFim"), anos.length - 1]]) {
    for (const a of anos) { const o = h("option", null, String(a), sel); o.value = a; }
    sel.value = anos[idx];
  }
  const ctxPresentes = [...new Set(DADOS.phases.map((p) => p.context))];
  for (const c of Object.keys(CONTEXTOS).concat(ctxPresentes.filter((c) => !CONTEXTOS[c]))) {
    if (!ctxPresentes.includes(c)) continue;
    const lab = h("label", null, null, el("contextos"));
    const cb = h("input", null, null, lab); cb.type = "checkbox"; cb.checked = true; cb.value = c;
    const n = DADOS.phases.filter((p) => p.context === c).length;
    lab.appendChild(document.createTextNode(" " + ctxInfo(c).rotulo.split(" ").slice(0, 2).join(" ") + " (" + n + ")"));
    lab.title = ctxInfo(c).rotulo;
  }
  const leg = el("legenda");
  for (const c of Object.keys(CONTEXTOS)) {
    const s = h("span", null, null, leg); const i = h("i", null, null, s); i.style.background = CONTEXTOS[c].cor;
    s.appendChild(document.createTextNode(CONTEXTOS[c].rotulo));
  }
  h("span", null, "Clique no nome da fase para ver autor(es) e artigo · passe o mouse nas ramificações para ver a atividade completa · arraste para navegar · Ctrl + roda = zoom", leg);

  // ---------- montagem dos itens (fases) ----------
  function filtrar() {
    const ctxOk = new Set([...el("contextos").querySelectorAll("input:checked")].map((i) => i.value));
    const a0 = +el("anoIni").value, a1 = +el("anoFim").value;
    const termo = el("busca").value.trim().toLowerCase();
    return DADOS.phases.filter((p) => {
      if (!ctxOk.has(p.context)) return false;
      const a = anoDe(p.study);
      if (a && (a < Math.min(a0, a1) || a > Math.max(a0, a1))) return false;
      if (termo) {
        const alvo = [p.name].concat(p.activities.map((x) => x.name)).join(" | ").toLowerCase();
        if (!alvo.includes(termo)) return false;
      }
      return true;
    });
  }

  function itens() {
    const fases = filtrar();
    const agrupar = el("agrupar").checked;
    const grupos = new Map();
    for (const p of fases) {
      const k = agrupar ? p.key : p.uid;
      if (!grupos.has(k)) grupos.set(k, []);
      grupos.get(k).push(p);
    }
    const ordemFase = (p) => [anoDe(p.study) || 9999, p.study, parseInt(p.id.replace(/\D/g, ""), 10) || 0];
    const cmp = (x, y) => { const a = ordemFase(x), b = ordemFase(y); for (let i = 0; i < 3; i++) { if (a[i] < b[i]) return -1; if (a[i] > b[i]) return 1; } return 0; };
    const lista = [];
    for (const [k, ps] of grupos) {
      ps.sort(cmp);
      const prim = ps[0];
      // atividades únicas pelo rótulo curto
      const ativ = new Map();
      for (const p of ps) for (const a of p.activities) {
        const ch = a.short.toLowerCase().replace(/…$/, "");
        if (!ativ.has(ch)) ativ.set(ch, { short: a.short, nomes: [], estudos: [] });
        const r = ativ.get(ch);
        if (!r.nomes.includes(a.name)) r.nomes.push(a.name);
        if (!r.estudos.includes(p.study)) r.estudos.push(p.study);
        r.assoc = r.assoc || a.association;
      }
      const estudos = [...new Set(ps.map((p) => p.study))];
      lista.push({ chave: k, fases: ps, nome: prim.name, ano: anoDe(prim.study), contexto: prim.context,
        estudos, atividades: [...ativ.values()] });
    }
    lista.sort((a, b) => (a.ano || 9999) - (b.ano || 9999) || cmp(a.fases[0], b.fases[0]));
    return lista;
  }

  // ---------- desenho ----------
  function desenhar() {
    const lista = itens();
    const maxR = +el("maxRamos").value;
    svg.textContent = "";
    el("vazio").hidden = lista.length > 0;
    svg.style.display = lista.length ? "block" : "none";
    if (!lista.length) { atualizarSub(lista); return; }

    // medidas de cada osso
    for (const it of lista) {
      const ramos = maxR && it.atividades.length > maxR ? it.atividades.slice(0, maxR) : it.atividades.slice();
      it.ramos = ramos.map((r) => ({ ...r, w: largura(r.short, 11) + 14 }));
      it.resto = it.atividades.length - ramos.length;
      if (it.resto > 0) it.ramos.push({ mais: true, short: "+ " + it.resto + " atividade(s)…", w: largura("+ " + it.resto + " atividade(s)…", 11) + 14 });
      it.ribW = it.ramos.reduce((m, r) => Math.max(m, r.w), 0);
      it.H = Math.max(OSSO_MIN, RIB_INI + it.ramos.length * RIB_GAP + 6);
      it.selo = it.estudos.length > 1 ? largura("×" + it.estudos.length, 10, 700) + 12 : 0;
      const extra = it.selo ? it.selo + 6 : 0;
      it.linhas = quebrar(it.nome, ROT_MAX - 2 * ROT_PAD - extra, 12, 600);
      it.lw = Math.max(...it.linhas.map((l) => largura(l, 12, 600))) + 2 * ROT_PAD + extra + 2;
      it.lh = it.linhas.length * ROT_LINHA + 2 * ROT_PAD - 2;
    }

    // posições ao longo da espinha (alternando cima/baixo)
    const ultimo = { cima: null, baixo: null };
    let xAnt = -Infinity;
    lista.forEach((it, i) => {
      it.lado = i % 2 === 0 ? "cima" : "baixo";
      let x = Math.max(MARGEM + it.H * K + Math.max(it.ribW, it.lw / 2) + 10, xAnt + PASSO_MIN);
      const ant = ultimo[it.lado];
      if (ant) {
        const gap = Math.max(it.ribW + ant.lw / 2, (it.lw + ant.lw) / 2, it.ribW) + 18
          + Math.max(0, (ant.H - it.H)) * 0; // ossos inclinados paralelos: distância horizontal constante
        x = Math.max(x, ant.x + gap);
      }
      it.x = x; xAnt = x; ultimo[it.lado] = it;
    });

    const altCima = Math.max(0, ...lista.filter((i) => i.lado === "cima").map((i) => i.H + i.lh));
    const altBaixo = Math.max(0, ...lista.filter((i) => i.lado === "baixo").map((i) => i.H + i.lh));
    const yS = MARGEM + altCima + 20;
    const xFim = lista[lista.length - 1].x + 60;
    const cabW = 210;
    const W = xFim + cabW + MARGEM, H = yS + altBaixo + 20 + MARGEM;
    estado.w = W; estado.h = H;
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);

    // fundo branco (para o SVG exportado)
    no("rect", { x: 0, y: 0, width: W, height: H, fill: "#ffffff" }, svg);

    // faixas por ano
    const gAnos = no("g", {}, svg);
    const inicioAno = [];
    lista.forEach((it, i) => { if (i === 0 || it.ano !== lista[i - 1].ano) inicioAno.push(i); });
    inicioAno.forEach((idx, j) => {
      const it = lista[idx];
      const x0 = idx === 0 ? 0 : (lista[idx - 1].x + it.x) / 2 - 4;
      const prox = inicioAno[j + 1];
      const x1 = prox == null ? xFim : (lista[prox - 1].x + lista[prox].x) / 2 - 4;
      if (j % 2 === 0) no("rect", { class: "faixa-ano", x: x0, y: 0, width: x1 - x0, height: H }, gAnos);
      it.xAno = x0;
    });

    // espinha e cabeça
    no("line", { class: "espinha", x1: 12, y1: yS, x2: xFim, y2: yS }, svg);
    no("path", { class: "cabeca", d: `M${xFim - 2},${yS - 34} L${xFim + cabW - 30},${yS - 34} Q${xFim + cabW},${yS} ${xFim + cabW - 30},${yS + 34} L${xFim - 2},${yS + 34} Z` }, svg);
    const tc = no("text", { class: "cabeca-texto", x: xFim + 12, y: yS - 6 }, svg); tc.textContent = "Novas fases de RSL";
    const tc2 = no("text", { class: "cabeca-texto", x: xFim + 12, y: yS + 12, style: "font-weight:400;font-size:11px" }, svg);
    tc2.textContent = "≠ Planning · Conducting · Reporting";
    // cauda
    no("path", { class: "cabeca", d: `M12,${yS} L-6,${yS - 22} L-6,${yS + 22} Z`, transform: "translate(6,0)" }, svg);

    // ossos
    const gOssos = no("g", {}, svg);
    lista.forEach((it) => {
      const s = it.lado === "cima" ? -1 : 1;
      const cor = ctxInfo(it.contexto).hex;
      const g = no("g", { class: "grupo-fase", "data-chave": it.chave }, gOssos);
      it.g = g;
      const xTopo = it.x - it.H * K, yTopo = yS + s * it.H;
      no("line", { class: "osso", x1: it.x, y1: yS, x2: xTopo, y2: yTopo, stroke: cor }, g);
      it.ramos.forEach((r, j) => {
        const hh = RIB_INI + j * RIB_GAP;
        const xr = it.x - hh * K, yr = yS + s * hh;
        no("line", { class: "ramo", x1: xr - r.w, y1: yr, x2: xr, y2: yr }, g);
        const t = no("text", { class: r.mais ? "ramo-mais" : "ramo-texto", x: xr - r.w + 3, y: yr - 3 }, g);
        t.textContent = r.short;
        if (r.mais) {
          t.addEventListener("click", () => abrirPainel(it));
        } else {
          r.el = t;
          t.addEventListener("mouseenter", (ev) => mostrarDica(ev, r));
          t.addEventListener("mousemove", posDica);
          t.addEventListener("mouseleave", esconderDica);
          t.addEventListener("click", () => abrirPainel(it, r));
        }
      });
      // rótulo da fase (clicável)
      const bx = xTopo - it.lw / 2, by = s < 0 ? yTopo - it.lh : yTopo;
      const f = no("g", { class: "fase", tabindex: 0, role: "button" }, g);
      f.setAttribute("aria-label", "Fase " + it.nome + " — ver autor(es) e artigo");
      no("rect", { x: bx, y: by, width: it.lw, height: it.lh, rx: 6, stroke: cor }, f);
      it.linhas.forEach((l, j) => {
        const t = no("text", { x: bx + ROT_PAD, y: by + ROT_PAD + 10 + j * ROT_LINHA }, f); t.textContent = l;
      });
      if (it.estudos.length > 1) {
        const bw = it.selo, cy = by + it.lh / 2, x0 = bx + it.lw - ROT_PAD + 2 - bw;
        no("rect", { x: x0, y: cy - 9, width: bw, height: 18, rx: 9, fill: cor, stroke: "none" }, f);
        const t = no("text", { class: "selo", x: x0 + bw / 2, y: cy + 3.5, "text-anchor": "middle" }, f);
        t.textContent = "×" + it.estudos.length;
        const tb = no("title", {}, t); tb.textContent = it.estudos.length + " estudos usam esta fase";
      }
      const tt = no("title", {}, f);
      tt.textContent = it.nome + " — " + it.estudos.map((id) => autorCurto(estudo(id)) + " (" + (anoDe(id) || "s.d.") + ")").join("; ");
      f.addEventListener("click", () => abrirPainel(it));
      f.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); abrirPainel(it); } });
      it.f = f;
    });

    // pílulas de ano sobre a espinha
    inicioAno.forEach((idx) => {
      const it = lista[idx];
      const txt = it.ano ? String(it.ano) : "s.d.";
      const w = largura(txt, 12, 700) + 16, x = Math.max(4, it.xAno + 6);
      no("rect", { class: "pilula-ano", x, y: yS - 11, width: w, height: 22, rx: 11 }, svg);
      const t = no("text", { class: "rotulo-ano", x: x + w / 2, y: yS + 4, "text-anchor": "middle" }, svg); t.textContent = txt;
    });

    estado.lista = lista;
    aplicarEscala();
    atualizarSub(lista);
    if (estado.ativo) {
      const it = lista.find((i) => i.chave === estado.ativo);
      if (it) marcar(it); else fecharPainel();
    }
  }

  function atualizarSub(lista) {
    const nf = lista.reduce((n, i) => n + i.fases.length, 0);
    const ne = new Set(lista.flatMap((i) => i.estudos)).size;
    el("subtitulo").textContent = `Diagrama de Ishikawa em linha do tempo · ${lista.length} ossos (${nf} ocorrências de fase, ${ne} estudos) · fases e atividades com evidence_quality "explicit" e nomes diferentes de Planning / Conducting / Reporting (Kitchenham)`;
  }

  // ---------- dica ----------
  function mostrarDica(ev, r) {
    dica.textContent = "";
    h("div", null, r.nomes.join(" / "), dica);
    const est = r.estudos.map((id) => autorCurto(estudo(id)) + " (" + (anoDe(id) || "s.d.") + ")").join("; ");
    h("small", null, est + (r.assoc ? " · " + (ASSOC[r.assoc] || r.assoc) + " com a fase" : ""), dica);
    dica.hidden = false; posDica(ev);
  }
  function posDica(ev) {
    const x = Math.min(ev.clientX + 14, window.innerWidth - dica.offsetWidth - 8);
    const y = Math.min(ev.clientY + 16, window.innerHeight - dica.offsetHeight - 8);
    dica.style.left = x + "px"; dica.style.top = y + "px";
  }
  function esconderDica() { dica.hidden = true; }

  // ---------- painel ----------
  function marcar(it) {
    for (const i of estado.lista) {
      i.g.classList.toggle("esmaecido", i !== it);
      i.f.classList.toggle("ativa", i === it);
      for (const r of i.ramos) if (r.el) r.el.classList.toggle("marcado", i === it && estado.marcadoAtiv && r.nomes.includes(estado.marcadoAtiv));
    }
  }
  function abrirPainel(it, ramo) {
    estado.ativo = it.chave;
    estado.marcadoAtiv = ramo ? ramo.nomes[0] : null;
    marcar(it);
    const c = el("painelConteudo"); c.textContent = "";
    h("h2", null, it.nome, c);
    const nomes = [...new Set(it.fases.map((p) => p.name))];
    h("p", "meta", (it.estudos.length > 1 ? it.estudos.length + " estudos · " : "") + "primeira ocorrência: " + (it.ano || "s.d.")
      + (nomes.length > 1 ? " · nomes nos estudos: " + nomes.join("; ") : ""), c);

    for (const id of it.estudos) {
      const s = estudo(id);
      const ps = it.fases.filter((p) => p.study === id);
      const box = h("div", "estudo", null, c);
      box.style.borderLeftColor = ctxInfo(ps[0].context).hex;
      h("p", "autores", autoresTxt(s.authors), box);
      h("p", "titulo-artigo", s.title, box);
      const tags = h("div", "tags", null, box);
      h("span", "tag", (s.year || "s.d.") + (s.year_from_spreadsheet ? " (ano da planilha)" : ""), tags);
      h("span", "tag", s.id, tags);
      for (const p of ps) {
        h("span", "tag", ctxInfo(p.context).rotulo, tags);
        if (p.analogue) h("span", "tag", "Equivale a " + p.analogue + " (Kitchenham)", tags);
      }
      for (const p of ps) {
        if (ps.length > 1 || p.name !== it.nome) h("h3", null, p.id + " · " + p.name, box);
        if (p.activities.length) {
          h("div", null, "Atividades (" + p.activities.length + "):", box);
          const ul = h("ul", null, null, box);
          for (const a of p.activities) {
            const li = h("li", estado.marcadoAtiv && a.name === estado.marcadoAtiv ? "marcado" : null, a.name, ul);
            if (a.short !== a.name) { li.appendChild(document.createTextNode(" ")); h("small", null, "[" + a.short + "]", li); }
          }
        } else h("div", "meta", "Nenhuma atividade explícita associada a esta fase.", box);
        const det = h("details", null, null, box);
        h("summary", null, "Evidência(s) explícita(s) da fase (" + p.evidence.length + ")", det);
        for (const e of p.evidence) {
          const q = h("blockquote", null, "“" + e.text + "”", det);
          q.appendChild(document.createElement("br"));
          h("small", null, e.id + " · " + e.page, q);
        }
      }
      if (s.file) h("div", "meta", "PDF: " + s.file, box);
    }
    el("painel").hidden = false;
    const marcado = c.querySelector("li.marcado");
    if (marcado) marcado.scrollIntoView({ block: "center" });
    else el("painel").scrollTop = 0;
  }
  function fecharPainel() {
    estado.ativo = null; estado.marcadoAtiv = null;
    el("painel").hidden = true;
    for (const i of estado.lista || []) { i.g.classList.remove("esmaecido"); i.f.classList.remove("ativa"); for (const r of i.ramos) if (r.el) r.el.classList.remove("marcado"); }
  }
  el("fecharPainel").addEventListener("click", fecharPainel);
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") fecharPainel(); });
  svg.addEventListener("click", (ev) => { if (ev.target === svg || ev.target.classList.contains("faixa-ano")) fecharPainel(); });

  // ---------- zoom e navegação ----------
  function aplicarEscala() {
    svg.setAttribute("width", Math.round(estado.w * estado.escala));
    svg.setAttribute("height", Math.round(estado.h * estado.escala));
    el("zoomValor").textContent = Math.round(estado.escala * 100) + "%";
  }
  function zoom(f, cx, cy) {
    const antes = estado.escala;
    estado.escala = Math.min(3, Math.max(0.15, antes * f));
    const r = palco.getBoundingClientRect();
    cx = cx == null ? r.width / 2 : cx; cy = cy == null ? r.height / 2 : cy;
    const px = (palco.scrollLeft + cx) / antes, py = (palco.scrollTop + cy) / antes;
    aplicarEscala();
    palco.scrollLeft = px * estado.escala - cx; palco.scrollTop = py * estado.escala - cy;
  }
  el("zoomMais").addEventListener("click", () => zoom(1.25));
  el("zoomMenos").addEventListener("click", () => zoom(0.8));
  el("zoomAjustar").addEventListener("click", () => {
    estado.escala = Math.min(1.5, Math.max(0.15, (palco.clientHeight - 20) / estado.h)); aplicarEscala();
  });
  palco.addEventListener("wheel", (ev) => {
    if (!ev.ctrlKey) return;
    ev.preventDefault();
    const r = palco.getBoundingClientRect();
    zoom(ev.deltaY < 0 ? 1.12 : 0.89, ev.clientX - r.left, ev.clientY - r.top);
  }, { passive: false });
  let arr = null;
  palco.addEventListener("mousedown", (ev) => {
    if (ev.button !== 0 || ev.target.closest(".fase, .ramo-texto, .ramo-mais")) return;
    arr = { x: ev.clientX, y: ev.clientY, l: palco.scrollLeft, t: palco.scrollTop, moveu: false };
    palco.classList.add("arrastando");
  });
  window.addEventListener("mousemove", (ev) => {
    if (!arr) return;
    palco.scrollLeft = arr.l - (ev.clientX - arr.x); palco.scrollTop = arr.t - (ev.clientY - arr.y);
  });
  window.addEventListener("mouseup", () => { arr = null; palco.classList.remove("arrastando"); });

  // ---------- exportar SVG ----------
  el("baixarSvg").addEventListener("click", () => {
    const clone = svg.cloneNode(true);
    clone.removeAttribute("style");
    clone.setAttribute("width", estado.w); clone.setAttribute("height", estado.h);
    const css = [...document.styleSheets].flatMap((ss) => { try { return [...ss.cssRules].map((r) => r.cssText); } catch (e) { return []; } }).join("\n");
    const raiz = getComputedStyle(document.documentElement);
    const vars = ["--faixa", "--espinha", "--tinta", "--tinta-2", "--papel", "--destaque"].map((v) => v + ":" + raiz.getPropertyValue(v)).join(";");
    const st = document.createElementNS(SVGNS, "style");
    st.textContent = "svg{" + vars + ";font-family:" + FONTE + "}\n" + css;
    clone.insertBefore(st, clone.firstChild);
    const blob = new Blob([new XMLSerializer().serializeToString(clone)], { type: "image/svg+xml" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "ishikawa_RQ1_novas_fases.svg";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });

  // ---------- critérios ----------
  (function criterios() {
    const c = el("criterios"), n = DADOS.counts;
    h("p", null, `Gerado em ${DADOS.generated_at} a partir de ${n.json} extrações (../output). Fases lidas: ${n.fases_total}; com evidência "explicit": ${n.fases_explicit}; no diagrama: ${DADOS.phases.length}. Atividades no diagrama: ${n.atividades_explicit}.`, c);
    h("p", null, "Regras: uma fase entra se ao menos uma das evidências ligadas a ela tem evidence_quality = explicit e se o nome, sem numeração (Phase 1, Stage II…) e sem palavras genéricas (the, review, SLR, mapping, phase, stage…), não se resume a planning / conducting / reporting. Uma atividade entra se está associada à fase (activity_phase_relationships, exceto not_established) e tem evidência explicit. As ramificações mostram o nome da atividade com no máximo 5 palavras (artigos removidos e, se preciso, cortado com …); o nome completo aparece na dica e no painel. Com o agrupamento ligado, fases de mesmo nome (ex.: Execution, Execution phase) viram um único osso posicionado no ano da primeira ocorrência.", c);
    if (n.duplicados && n.duplicados.length) h("p", null, "Estudos duplicados ignorados: " + n.duplicados.map((d) => d[0] + " (= " + d[1] + ")").join(", ") + ".", c);
    const semAno = Object.values(DADOS.studies).filter((s) => s.year_from_spreadsheet).map((s) => s.id);
    if (semAno.length) h("p", null, "Ano obtido da planilha (o JSON não traz o ano): " + semAno.join(", ") + ".", c);
    for (const [k, tit] of [["kitchenham", "Excluídas por terem nome de fase de Kitchenham"], ["sem_nome", "Excluídas por terem só numeração no nome"]]) {
      const lst = DADOS.excluded[k] || [];
      h("h4", null, tit + " (" + lst.reduce((s, x) => s + x.studies.length, 0) + ")", c);
      const ul = h("ul", null, null, c);
      for (const x of lst) h("li", null, x.name + " — " + [...new Set(x.studies)].join(", "), ul);
    }
  })();

  // ---------- eventos ----------
  for (const id of ["agrupar", "anoIni", "anoFim", "maxRamos"]) el(id).addEventListener("change", desenhar);
  el("contextos").addEventListener("change", desenhar);
  let tBusca; el("busca").addEventListener("input", () => { clearTimeout(tBusca); tBusca = setTimeout(desenhar, 200); });

  desenhar();
})();
