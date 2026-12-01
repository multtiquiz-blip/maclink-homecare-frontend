/* ============================================================
   MacLink HomeCare — Motor único de PDF
   Versão 3.0.0

   Responsabilidades deste arquivo:
   - transformar um objeto de dados (montado pelo index.html) em UM documento PDF;
   - oferecer as primitivas de prévia, download, impressão e compartilhamento
     sempre sobre esse mesmo documento.

   O que este arquivo NÃO faz (de propósito):
   - não lê window.D, pacAt, tipoRel nem nenhuma variável do index.html;
   - não faz getElementById, não liga eventos de clique, não mexe no DOM da tela.
   Quem decide quando gerar e com quais dados é o index.html.
   ============================================================ */
(function (global) {
"use strict";

var VERSAO = "3.0.0";
var URL_LOCAL = "/vendor/jspdf.umd.min.js";
var URL_CDN = "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js";

/* ---------- geometria (mm, A4 retrato) ---------- */
var PG = { W: 210, H: 297, ML: 14, MR: 14, TOPO_CONT: 19, BOT: 280 };
var LW = PG.W - PG.ML - PG.MR; /* largura útil: 182 mm */

var C = {
  esc: [8, 37, 33], prim: [19, 76, 68], sec: [26, 115, 101],
  texto: [23, 35, 32], cinza: [97, 116, 111], linha: [217, 208, 188],
  linhaClara: [229, 233, 231], faixa: [244, 249, 247], banda: [226, 239, 235],
  ok: [22, 107, 63], dg: [163, 28, 21], ag: [135, 86, 0], branco: [255, 255, 255],
  marca: [226, 234, 231]
};

/* ---------- texto seguro para as fontes padrão do PDF (WinAnsi) ---------- */
var SUBST = {
  "\u2082": "2", "\u2265": ">=", "\u2264": "<=", "\u2192": "->", "\u2190": "<-",
  "\u2713": "ok", "\u2717": "x", "\u2212": "-", "\u00A0": " ", "\u2009": " ",
  "\u202F": " ", "\u200B": "", "\u200D": "", "\uFE0F": "", "\u2022": "-"
};
function san(s) {
  s = String(s == null ? "" : s);
  s = s.replace(/[\u2082\u2265\u2264\u2192\u2190\u2713\u2717\u2212\u00A0\u2009\u202F\u200B\u200D\uFE0F\u2022]/g,
    function (c) { return SUBST[c]; });
  /* mantém Latin-1 e os sinais WinAnsi usados no português; remove o resto (emoji etc.) */
  return s.replace(/[^\u0009\u000A\u0020-\u007E\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2026\u20AC]/g, "");
}

/* ---------- utilidades ---------- */
function p2(n) { return String(n).padStart(2, "0"); }
function dataBR(ts) { var d = new Date(ts); return p2(d.getDate()) + "/" + p2(d.getMonth() + 1) + "/" + d.getFullYear(); }
function horaBR(ts) { var d = new Date(ts); return p2(d.getHours()) + ":" + p2(d.getMinutes()); }
function dataHoraBR(ts) { return dataBR(ts) + " " + horaBR(ts); }
function chaveBR(k) { return String(k || "").split("-").reverse().join("/"); }
function diaExtenso(k) {
  var d = new Date(String(k) + "T12:00:00");
  if (isNaN(d.getTime())) return chaveBR(k);
  var s = d.toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" });
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function numBR(v, dec) {
  if (v === null || v === undefined || v === "" || !isFinite(v)) return "-";
  return Number(v).toFixed(dec == null ? 0 : dec).replace(".", ",");
}
function slug(s) {
  return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "paciente";
}
function rgb(c) {
  if (Array.isArray(c) && c.length === 3) return c;
  var s = String(c || "").replace("#", "");
  if (/^[0-9a-fA-F]{6}$/.test(s)) return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
  return C.texto;
}
function lh(tam) { return tam * 0.3528 * 1.28; } /* altura de linha em mm */

var PAPEL = { cuidadora: "Cuidadora", enfermeiro: "Enfermeiro(a)", tecnico: "Técnico(a) de enfermagem",
  auxiliar: "Auxiliar de enfermagem", familia: "Família", coordenacao: "Coordenação", extra: "Contato extra" };
var TIPO_ARQ = { dia: "diario", semana: "semanal", mes: "mensal", plantao: "fechamento-plantao" };
var TITULO = { dia: "RELATÓRIO ASSISTENCIAL DIÁRIO", semana: "RELATÓRIO ASSISTENCIAL SEMANAL",
  mes: "RELATÓRIO ASSISTENCIAL MENSAL", plantao: "FECHAMENTO DE PLANTÃO" };

/* ---------- jsPDF ---------- */
function ctor() { return (global.jspdf && global.jspdf.jsPDF) ? global.jspdf.jsPDF : null; }
function temJsPDF() { return !!ctor(); }
var _carga = null;
function carregarScript(src) {
  return new Promise(function (ok, erro) {
    var s = document.createElement("script");
    s.src = src; s.async = true; s.onload = ok;
    s.onerror = function () { erro(new Error("falha ao carregar " + src)); };
    document.head.appendChild(s);
  });
}
/* Garante o jsPDF: já presente (CDN do index.html) -> cópia local -> CDN. */
function pronto() {
  if (ctor()) return Promise.resolve();
  if (_carga) return _carga;
  _carga = carregarScript(URL_LOCAL)
    .catch(function () { return carregarScript(URL_CDN); })
    .then(function () { if (!ctor()) throw new Error("jsPDF indisponível mesmo após o carregamento."); })
    .catch(function (e) { _carga = null; throw e; });
  return _carga;
}

/* ---------- normalização dos dados recebidos ---------- */
function arr(x) { return Array.isArray(x) ? x : []; }
function norm(d) {
  var o = {};
  o.tipo = TITULO[d.tipo] ? d.tipo : "dia";
  o.multi = !!d.multi;
  o.periodo = String(d.periodo || "");
  o.arquivoPeriodo = String(d.arquivoPeriodo || "");
  o.geradoEm = d.geradoEm || Date.now();
  o.emitidoPor = d.emitidoPor || null;
  o.finalidade = String(d.finalidade || "");
  o.marca = !!d.marca;
  o.docId = String(d.docId || "");
  o.paciente = d.paciente || {};
  o.responsaveis = arr(d.responsaveis);
  o.resumo = d.resumo || null;
  o.comparativo = arr(d.comparativo);
  o.evolucao = arr(d.evolucao);
  o.medicacao = arr(d.medicacao);
  o.sinais = arr(d.sinais);
  o.cuidados = arr(d.cuidados);
  o.ocorrencias = arr(d.ocorrencias);
  o.anotacoes = arr(d.anotacoes);
  o.obsProf = arr(d.obsProf);
  o.correcoes = arr(d.correcoes);
  o.pendencias = arr(d.pendencias);
  o.mostraPendencias = !!d.mostraPendencias;
  return o;
}

/* ============================================================
   GERAÇÃO DO DOCUMENTO
   ============================================================ */
function gerar(dados) {
  if (!dados || typeof dados !== "object") throw new Error("Dados do relatório ausentes.");
  var J = ctor();
  if (!J) throw new Error("Biblioteca jsPDF não carregada.");
  var d = norm(dados), p = d.paciente;
  var doc = new J({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
  var y = 0, pagina = 1, uso = {}, emit = {}, secoes = [], txt = [], zebra = 0;
  var titulo = TITULO[d.tipo];
  var geradoTxt = dataHoraBR(d.geradoEm);
  var BOT = PG.BOT;

  /* --- primitivas --- */
  function T(s, x, yy, o) { s = san(s); doc.text(s, x, yy, o); (emit[pagina] = emit[pagina] || []).push(s); }
  function fonte(est, tam, cor) {
    doc.setFont("helvetica", est || "normal"); doc.setFontSize(tam);
    var c = cor || C.texto; doc.setTextColor(c[0], c[1], c[2]);
  }
  function usa(yy) { if (yy > (uso[pagina] || 0)) uso[pagina] = yy; }
  function fill(c) { doc.setFillColor(c[0], c[1], c[2]); }
  function draw(c, w) { doc.setDrawColor(c[0], c[1], c[2]); doc.setLineWidth(w || 0.2); }
  function quebra(s, w, est, tam) { fonte(est || "normal", tam); return doc.splitTextToSize(san(s), w); }

  /* marca d'água: desenhada ANTES do conteúdo de cada página, em cinza muito claro */
  function marcaDagua() {
    if (!d.marca || !d.emitidoPor || !d.emitidoPor.nome) return;
    var s = san("Emitido por " + d.emitidoPor.nome + " - " + geradoTxt);
    fonte("bold", 17, C.marca);
    var ang = 54, rad = ang * Math.PI / 180, w = doc.getTextWidth(s);
    var cx = PG.W / 2, cy = PG.H / 2;
    doc.text(s, cx - (w / 2) * Math.cos(rad), cy + (w / 2) * Math.sin(rad), { angle: ang });
  }

  function cabecalhoP1() {
    fill(C.esc); doc.rect(0, 0, PG.W, 24, "F");
    fill(C.sec); doc.rect(0, 24, PG.W, 1.1, "F");
    fonte("bold", 17, C.branco); T("MacLink HomeCare", PG.ML, 12.5);
    fonte("normal", 8.5, [182, 218, 210]); T("cuidado registrado", PG.ML, 18);
    fonte("bold", 11.5, C.branco); T(titulo, PG.W - PG.MR, 11.5, { align: "right" });
    fonte("normal", 8.5, [182, 218, 210]); T(d.periodo, PG.W - PG.MR, 17.5, { align: "right", maxWidth: 120 });
    y = 31; usa(25);
  }
  function cabecalhoCont() {
    fonte("bold", 8, C.prim); T("MacLink HomeCare", PG.ML, 9.5);
    fonte("normal", 8, C.cinza);
    T((p.nome || "") + " - " + titulo.charAt(0) + titulo.slice(1).toLowerCase(), PG.W - PG.MR, 9.5, { align: "right" });
    draw(C.sec, 0.5); doc.line(PG.ML, 11.5, PG.W - PG.MR, 11.5);
    y = PG.TOPO_CONT; usa(y);
  }
  function novaPagina() {
    if (secoes.length) secoes[secoes.length - 1].fim = pagina;
    doc.addPage(); pagina++; marcaDagua(); cabecalhoCont();
  }
  function precisa(h) { if (y + h > BOT) { novaPagina(); return true; } return false; }

  /* --- blocos --- */
  function caixaInfo() {
    var colW = (LW - 4) / 2, pad = 3, tam = 8.6, L = lh(tam), rotW = 30;
    var perfil = d.emitidoPor ? (PAPEL[d.emitidoPor.perfil] || d.emitidoPor.perfil || "") : "";
    var esq = [["Paciente", p.nome], ["Idade", p.idade ? p.idade + " anos" : ""], ["Quarto", p.quarto],
      ["Alergias", p.alergia], ["Dieta", p.dieta], ["Situação", p.obs]];
    var dir = [["Período", d.periodo],
      ["Emitido por", d.emitidoPor ? d.emitidoPor.nome + (perfil ? " (" + perfil + ")" : "") : "Sem identificação"],
      ["Finalidade", d.finalidade], ["Gerado em", geradoTxt], ["ID do documento", d.docId]];
    function medir(lista) {
      return lista.filter(function (r) { return r[1]; }).map(function (r) {
        return { rot: r[0], ls: quebra(r[1], colW - 2 * pad - rotW, "normal", tam) };
      });
    }
    var a = medir(esq), b = medir(dir);
    function alt(l) { var h = 0; l.forEach(function (r) { h += r.ls.length * L + 0.9; }); return h; }
    var h = Math.max(alt(a), alt(b)) + 2 * pad - 0.9;
    precisa(h + 2);
    function coluna(l, x0) {
      var yy = y + pad + L * 0.8;
      l.forEach(function (r) {
        fonte("bold", tam, C.prim); T(r.rot + ":", x0 + pad, yy);
        fonte("normal", tam);
        r.ls.forEach(function (s, i) { T(s, x0 + pad + rotW, yy + i * L); });
        yy += r.ls.length * L + 0.9;
      });
    }
    fill(C.faixa); draw(C.linha, 0.25);
    doc.roundedRect(PG.ML, y, colW, h, 1.2, 1.2, "FD");
    doc.roundedRect(PG.ML + colW + 4, y, colW, h, 1.2, 1.2, "FD");
    coluna(a, PG.ML); coluna(b, PG.ML + colW + 4);
    txt.push(titulo, d.periodo, "Paciente: " + (p.nome || ""), "Emitido por: " + (d.emitidoPor ? d.emitidoPor.nome : "") +
      " | Finalidade: " + d.finalidade + " | Gerado em: " + geradoTxt + " | ID: " + d.docId);
    y += h + 4; usa(y);
  }

  function secao(nome, contagem, minimo) {
    precisa(10 + (minimo || 14));
    if (y > PG.TOPO_CONT + 1) y += 2.5;
    fill(C.sec); doc.rect(PG.ML, y - 3.6, 1.4, 5.2, "F");
    fonte("bold", 11, C.esc); T(nome, PG.ML + 3.2, y + 0.4);
    if (contagem != null) { fonte("normal", 8, C.cinza); T(contagem, PG.W - PG.MR, y + 0.4, { align: "right" }); }
    draw(C.linha, 0.25); doc.line(PG.ML, y + 2, PG.W - PG.MR, y + 2);
    y += 6; usa(y);
    secoes.push({ nome: nome, ini: pagina, fim: pagina });
    txt.push("", nome.toUpperCase() + (contagem != null ? " (" + contagem + ")" : ""));
  }

  function linhaTexto(s, o) {
    o = o || {}; var tam = o.tam || 8.6, L = lh(tam);
    var ls = quebra(s, LW - (o.recuo || 0), o.est, tam);
    ls.forEach(function (l) {
      precisa(L);
      fonte(o.est || "normal", tam, o.cor || C.cinza);
      T(l, PG.ML + (o.recuo || 0), y + L * 0.75); y += L; usa(y);
    });
    txt.push(s);
  }

  /* tabela: cols=[{t,w}] (w soma ~LW); rows=[{c:[cel...], sub?, band?}] cel = string | {t,cor,b} */
  function tabela(cols, rows) {
    var padX = 1.6, padY = 1.25, tam = 8.1, L = lh(tam), hCab = 6;
    var soma = 0; cols.forEach(function (c) { soma += c.w; });
    var ws = cols.map(function (c) { return c.w * LW / soma; });
    function cab() {
      fill(C.prim); doc.rect(PG.ML, y, LW, hCab, "F");
      fonte("bold", 7.6, C.branco);
      var cx = PG.ML;
      cols.forEach(function (c, i) { T(c.t, cx + padX, y + 4.1); cx += ws[i]; });
      y += hCab; usa(y); zebra = 0;
    }
    cab();
    rows.forEach(function (r) {
      if (r.band != null) {
        var hb = 5.4;
        if (y + hb + 9 > BOT) { novaPagina(); cab(); }
        fill(C.banda); doc.rect(PG.ML, y, LW, hb, "F");
        fonte("bold", 8, C.esc); T(r.band, PG.ML + padX, y + 3.8);
        y += hb; usa(y); zebra = 0; txt.push("-- " + r.band + " --");
        return;
      }
      var cel = r.c.map(function (c, i) {
        var o = (c && typeof c === "object") ? c : { t: c };
        return { ls: quebra(o.t, ws[i] - 2 * padX, o.b ? "bold" : "normal", tam), cor: o.cor, b: o.b };
      });
      var n = 1; cel.forEach(function (c) { if (c.ls.length > n) n = c.ls.length; });
      var h = n * L + 2 * padY, subLs = null, hs = 0, subTam = 7;
      if (r.sub) { subLs = quebra(r.sub, LW - 2 * padX, "normal", subTam); hs = subLs.length * lh(subTam) + 0.8; }
      if (y + h + hs > BOT) { novaPagina(); cab(); }
      if (zebra % 2 === 1) { fill(C.faixa); doc.rect(PG.ML, y, LW, h + hs, "F"); }
      var cx = PG.ML;
      cel.forEach(function (c, i) {
        fonte(c.b ? "bold" : "normal", tam, c.cor ? rgb(c.cor) : C.texto);
        c.ls.forEach(function (s, k) { T(s, cx + padX, y + padY + L * 0.78 + k * L); });
        cx += ws[i];
      });
      if (subLs) {
        fonte("normal", subTam, C.cinza);
        subLs.forEach(function (s, k) { T(s, PG.ML + padX, y + h + 2.4 + k * lh(subTam)); });
      }
      draw(C.linhaClara, 0.2); doc.line(PG.ML, y + h + hs, PG.ML + LW, y + h + hs);
      y += h + hs; usa(y); zebra++;
      txt.push(r.c.map(function (c) { return (c && typeof c === "object") ? c.t : c; }).join(" | ") + (r.sub ? "  [" + r.sub.replace(/\n/g, " / ") + "]" : ""));
    });
    y += 4;
  }

  /* ---------- conteúdo ---------- */
  marcaDagua(); cabecalhoP1(); caixaInfo();

  /* Responsáveis */
  if (d.responsaveis.length) {
    secao("Responsáveis pelo cuidado", String(d.responsaveis.length), 20);
    tabela([{ t: "Nome", w: 50 }, { t: "Função", w: 26 }, { t: "Telefone", w: 27 }, { t: "Turno de atuação", w: 29 },
      { t: "Reg.", w: 11 }, { t: "Situação", w: 39 }],
      d.responsaveis.map(function (r) {
        var sub = [];
        if (r.coren) sub.push("COREN: " + r.coren);
        if (r.hash) sub.push("Assinatura digital (SHA-256): " + r.hash.slice(0, 32) + "\n" + r.hash.slice(32));
        if (r.obs) sub.push("Observação da cuidadora sobre o cuidado: " + r.obs);
        if (r.antecipado) sub.push("Plantão encerrado antes da janela do plano. Motivo: " + (r.motivoTxt || "não informado") +
          (r.autorizou ? ". Autorizado por " + r.autorizou + (r.vinculo ? " (" + r.vinculo + ")" : "") : "") +
          (r.justificativa ? ". Justificativa: " + r.justificativa : ""));
        return { c: [{ t: r.nome || "-", b: true }, PAPEL[r.perfil] || r.perfil || "-", r.fone || "-", r.turno || "-",
          r.emAberto ? "-" : String(r.regs || 0),
          r.emAberto ? { t: "Plantão em aberto, sem assinatura", cor: C.ag } : { t: "Plantão assinado", cor: C.ok }],
          sub: sub.join("\n") };
      }));
  }

  /* Resumo */
  if (d.resumo) {
    var rs = d.resumo, caixas = [["Registros", rs.total, 0], ["Medições", rs.medicoes, 0],
      ["Fora do limite", rs.fora, rs.fora], ["Recusas / não realizadas", rs.recus, rs.recus]];
    if (d.mostraPendencias) caixas.push(["Pendentes agora", d.pendencias.length, d.pendencias.length]);
    if (d.multi) caixas.push(["Dias com registro", rs.dias, 0]);
    secao("Resumo do período", null, 14);
    var cw = (LW - 3 * (caixas.length - 1)) / caixas.length, hh = 12;
    precisa(hh + 2);
    caixas.forEach(function (c, i) {
      var x0 = PG.ML + i * (cw + 3);
      fill(c[2] > 0 ? [249, 224, 222] : C.faixa); draw(c[2] > 0 ? [226, 178, 174] : C.linha, 0.25);
      doc.roundedRect(x0, y, cw, hh, 1.2, 1.2, "FD");
      fonte("normal", 6.8, C.cinza); T(c[0], x0 + 2.2, y + 4.2);
      fonte("bold", 12, c[2] > 0 ? C.dg : C.esc); T(String(c[1] == null ? 0 : c[1]), x0 + 2.2, y + 10);
    });
    txt.push(caixas.map(function (c) { return c[0] + ": " + (c[1] == null ? 0 : c[1]); }).join(" | "));
    y += hh + 4; usa(y);
  }

  /* Comparativo e evolução (semanal / mensal) */
  if (d.comparativo.length) {
    secao("Comparativo por dia de cuidado", d.comparativo.length + " dias", 20);
    tabela([{ t: "Dia", w: 30 }, { t: "Registros", w: 22 }, { t: "Fora do limite", w: 28 }, { t: "Recusas / não realiz.", w: 36 },
      { t: "Dor máx.", w: 20 }, { t: "PA sist. média", w: 24 }, { t: "SpO2 média", w: 22 }],
      d.comparativo.map(function (b) {
        return { c: [chaveBR(b.dia), String(b.n), b.fora ? { t: String(b.fora), cor: C.dg, b: true } : "0",
          b.recus ? { t: String(b.recus), cor: C.dg, b: true } : "0", b.dor == null ? "-" : b.dor + "/10",
          numBR(b.sis, 0), b.spo == null ? "-" : numBR(b.spo, 0) + "%"] };
      }));
  }
  if (d.evolucao.length) {
    secao("Evolução dos indicadores", null, 20);
    tabela([{ t: "Indicador", w: 44 }, { t: "Un.", w: 16 }, { t: "Medições", w: 20 }, { t: "Mín.", w: 20 },
      { t: "Média", w: 22 }, { t: "Máx.", w: 20 }, { t: "Limite do plano", w: 40 }],
      d.evolucao.map(function (e) {
        var dec = (e.un === "°C") ? 1 : (e.un === "/10" || e.un === "/5" ? 1 : 0);
        var lim = e.lim == null ? "não definido" : (e.dir === "acima" ? "acima de " : "abaixo de ") + numBR(e.lim, dec) +
          (e.fora ? " (" + e.fora + " fora)" : "");
        return { c: [{ t: e.nome, b: true }, e.un, String(e.n), numBR(e.min, dec), numBR(e.med, dec), numBR(e.max, dec),
          e.fora ? { t: lim, cor: C.dg, b: true } : lim] };
      }));
  }

  var multi = d.multi;
  function linhasCom(lista, montar) {
    var out = [], diaAnt = null;
    lista.forEach(function (l) {
      if (multi && l.dia !== diaAnt) { out.push({ band: diaExtenso(l.dia) }); diaAnt = l.dia; }
      out.push(montar(l));
    });
    return out;
  }
  function descr(l) {
    var s = l.texto || "";
    if (l.detalhe) s += (s ? " - " : "") + l.detalhe;
    if (l.corrigido) s += " (corrigido)";
    return s || "-";
  }

  /* Medicação */
  secao("Medicação e situação da administração", String(d.medicacao.length), 20);
  if (!d.medicacao.length) linhaTexto("Nenhum registro de medicação no período. Ausência de registro não significa que a dose foi ou não foi dada.");
  else tabela([{ t: "Hora", w: 14 }, { t: "Registro", w: 84 }, { t: "Situação", w: 34 }, { t: "Registrado por", w: 50 }],
    linhasCom(d.medicacao, function (l) {
      return { c: [l.hora, descr(l), { t: l.resultado, cor: l.cor, b: true }, l.autor] };
    }));

  /* Sinais vitais */
  secao("Aferições e sinais vitais", String(d.sinais.length), 20);
  if (!d.sinais.length) linhaTexto("Nenhuma aferição registrada no período.");
  else tabela([{ t: "Hora", w: 14 }, { t: "Indicador", w: 28 }, { t: "Valor", w: 36 }, { t: "Situação", w: 66 }, { t: "Registrado por", w: 38 }],
    linhasCom(d.sinais, function (l) {
      return { c: [l.hora, l.indicador || l.atividade, { t: l.valor || l.detalhe, b: true },
        { t: l.situacao, cor: l.fora ? C.dg : (/n[ãa]o definido/i.test(l.situacao) ? C.ag : C.ok), b: !!l.fora }, l.autor] };
    }));

  /* Cuidados, alimentação, hidratação */
  secao("Cuidados, alimentação e hidratação", String(d.cuidados.length), 20);
  if (!d.cuidados.length) linhaTexto("Nenhum cuidado registrado no período.");
  else tabela([{ t: "Hora", w: 14 }, { t: "Categoria", w: 30 }, { t: "Registro", w: 68 }, { t: "Situação", w: 30 }, { t: "Registrado por", w: 40 }],
    linhasCom(d.cuidados, function (l) {
      return { c: [l.hora, l.atividade, descr(l), { t: l.resultado, cor: l.cor, b: true }, l.autor] };
    }));

  /* Ocorrências e observações */
  var ocoObs = d.ocorrencias.concat(d.anotacoes).sort(function (a, b) { return a.ts - b.ts; });
  if (ocoObs.length) {
    secao("Ocorrências e observações", String(ocoObs.length), 20);
    tabela([{ t: "Hora", w: 14 }, { t: "Tipo", w: 30 }, { t: "Registro", w: 98 }, { t: "Registrado por", w: 40 }],
      linhasCom(ocoObs, function (l) {
        var oc = ["incidente", "queda"].indexOf(l.tipo) >= 0;
        return { c: [l.hora, { t: l.atividade, cor: oc ? C.dg : null, b: oc }, descr(l), l.autor] };
      }));
  }
  if (d.obsProf.length) {
    secao("Observações de profissionais (visitas)", String(d.obsProf.length), 20);
    tabela([{ t: "Data", w: 22 }, { t: "Profissional", w: 40 }, { t: "Assunto", w: 34 }, { t: "Observação registrada", w: 86 }],
      d.obsProf.map(function (v) { return { c: [v.dia ? chaveBR(v.dia) : "-", v.quem || "-", v.que || "-", v.nota || "-"] }; }));
  }
  if (d.correcoes.length) {
    secao("Correções de registros", String(d.correcoes.length), 20);
    tabela([{ t: "Quando", w: 24 }, { t: "Por", w: 32 }, { t: "Motivo", w: 40 }, { t: "Antes e depois", w: 86 }],
      d.correcoes.map(function (c) { return { c: [c.quando, c.autor, c.motivo, "Antes: " + c.antes + "\nDepois: " + c.depois] }; }));
  }

  /* Pendências */
  if (d.mostraPendencias) {
    secao("Registros pendentes", String(d.pendencias.length), 16);
    if (!d.pendencias.length) linhaTexto("Nenhuma tarefa com hora marcada está sem registro neste momento.");
    else tabela([{ t: "Hora prevista", w: 22 }, { t: "Tarefa", w: 86 }, { t: "Tipo", w: 30 }, { t: "Situação", w: 44 }],
      d.pendencias.map(function (t) { return { c: [t.hora, { t: t.nome, b: true }, t.tipo, { t: t.situacao, cor: C.dg, b: true }] }; }));
  }

  /* Aviso + validação humana (mantidos juntos) */
  var avisoTxt = "Este documento reúne apenas o que foi registrado no MacLink HomeCare. O que não foi registrado não consta e não deve ser entendido como realizado. " +
    "Não é diagnóstico nem prescrição. A inteligência artificial do HomeCare é auxiliar do cuidador e nunca é autoridade clínica: os registros e as decisões relevantes permanecem sujeitos à validação humana.";
  var avisoLs = quebra(avisoTxt, LW - 6, "normal", 7.6);
  var hVal = 9 + avisoLs.length * lh(7.6) + 3 + 3 * 7 + 13;
  precisa(hVal + 4);
  secoes.push({ nome: "Observações e validação humana", ini: pagina, fim: pagina });
  y += 2;
  fill(C.sec); doc.rect(PG.ML, y - 3.6, 1.4, 5.2, "F");
  fonte("bold", 11, C.esc); T("Observações e validação humana", PG.ML + 3.2, y + 0.4);
  draw(C.linha, 0.25); doc.line(PG.ML, y + 2, PG.W - PG.MR, y + 2);
  y += 6.5;
  fonte("normal", 7.6, C.cinza);
  avisoLs.forEach(function (l) { T(l, PG.ML + 1, y + 2.4); y += lh(7.6); });
  y += 3;
  fonte("bold", 8.2, C.prim); T("Observações:", PG.ML + 1, y + 1);
  draw(C.linha, 0.3);
  for (var i = 0; i < 3; i++) { y += 7; doc.line(PG.ML, y, PG.W - PG.MR, y); }
  y += 8;
  fonte("normal", 8.2, C.texto);
  T("Validado por: ______________________________", PG.ML + 1, y);
  T("Função / registro: ________________________", PG.ML + 96, y);
  y += 8;
  T("Data: ____/____/________", PG.ML + 1, y);
  T("Assinatura: _________________________________", PG.ML + 96, y);
  y += 5; usa(y);
  txt.push("", "OBSERVAÇÕES E VALIDAÇÃO HUMANA", avisoTxt);

  /* ---------- rodapé em todas as páginas (uma única vez, com total real) ---------- */
  if (secoes.length) secoes[secoes.length - 1].fim = pagina;
  var total = doc.getNumberOfPages(), paginaFinal = pagina;
  for (var pg = 1; pg <= total; pg++) {
    doc.setPage(pg); pagina = pg;
    draw(C.linha, 0.25); doc.line(PG.ML, 285, PG.W - PG.MR, 285);
    fonte("normal", 7.2, C.cinza);
    T("MacLink HomeCare - registro de cuidado, não é diagnóstico - ID " + (d.docId || "-"), PG.ML, 289.2);
    T("página " + pg + "/" + total, PG.W - PG.MR, 289.2, { align: "right" });
  }
  doc.setPage(total); pagina = paginaFinal;

  doc.setProperties({
    title: "MacLink HomeCare - " + titulo + " - " + (p.nome || ""),
    subject: d.periodo, author: d.emitidoPor ? d.emitidoPor.nome : "MacLink HomeCare",
    creator: "MacLink HomeCare PDF " + VERSAO, keywords: "homecare, relatório assistencial"
  });

  var blob = doc.output("blob");
  var nome = "maclink-" + slug(p.nome) + "-" + TIPO_ARQ[d.tipo] + "-" + (d.arquivoPeriodo || new Date(d.geradoEm).toISOString().slice(0, 10)) + ".pdf";
  var usoArr = []; for (var k = 1; k <= total; k++) usoArr.push(Math.round((uso[k] || 0) * 10) / 10);
  var nReg = d.medicacao.length + d.sinais.length + d.cuidados.length + d.ocorrencias.length + d.anotacoes.length;

  return {
    doc: doc, blob: blob, nome: nome, bytes: blob.size, paginas: total, secoes: secoes,
    registros: nReg, texto: txt.join("\n"), emitidos: emit, uso: usoArr,
    areaUtil: [PG.TOPO_CONT, BOT], geradoEm: d.geradoEm, docId: d.docId,
    tipo: d.tipo, titulo: "MacLink HomeCare - " + titulo + " - " + (p.nome || ""), versao: VERSAO
  };
}

/* ============================================================
   PRIMITIVAS DE SAÍDA — sempre operam sobre o resultado de gerar()
   ============================================================ */
function visualizadorPdf() {
  var n = global.navigator || {};
  if (n.pdfViewerEnabled !== true) return false;
  var ua = String(n.userAgent || "");
  if (/iPhone|iPad|iPod|Android/i.test(ua)) return false;
  if (/Macintosh/i.test(ua) && n.maxTouchPoints > 1) return false;
  return true;
}
function urlPrevia(res) { return URL.createObjectURL(res.blob); }
function liberarUrl(u) { try { if (u) URL.revokeObjectURL(u); } catch (e) { } }

function salvarBlob(blob, nome) {
  var url = URL.createObjectURL(blob);
  var a = document.createElement("a");
  a.href = url; a.download = nome; a.rel = "noopener"; a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  /* 60 s: revogar cedo demais cancela o download em aparelhos lentos */
  setTimeout(function () { if (a.parentNode) a.parentNode.removeChild(a); URL.revokeObjectURL(url); }, 60000);
  return { ok: true, metodo: "download", nome: nome };
}

function arquivoPara(res) {
  try { return new File([res.blob], res.nome, { type: "application/pdf" }); } catch (e) { return null; }
}
function podeCompartilhar(res) {
  var n = global.navigator;
  if (!n || typeof n.share !== "function" || typeof n.canShare !== "function") return false;
  var f = arquivoPara(res);
  if (!f) return false;
  try { return n.canShare({ files: [f] }); } catch (e) { return false; }
}
function compartilhar(res, o) {
  o = o || {};
  var f = arquivoPara(res);
  return global.navigator.share({ files: [f], title: o.titulo || res.titulo, text: o.texto || "" })
    .then(function () { return { ok: true, metodo: "share" }; })
    .catch(function (e) {
      if (e && e.name === "AbortError") return { ok: false, cancelado: true };
      throw e;
    });
}

/* Impressão do PDF gerado (não da tela). Camadas: iframe oculto -> nova aba -> download. */
function imprimir(res) {
  return new Promise(function (resolve) {
    var url = URL.createObjectURL(res.blob), f = null, fim = false;
    function limpar() {
      setTimeout(function () { try { if (f && f.parentNode) f.parentNode.removeChild(f); } catch (e) { } URL.revokeObjectURL(url); }, 120000);
    }
    function aba() {
      if (fim) return; fim = true;
      var w = null; try { w = global.open(url, "_blank"); } catch (e) { }
      if (w) resolve({ ok: true, metodo: "aba" });
      else { salvarBlob(res.blob, res.nome); resolve({ ok: true, metodo: "download" }); }
      limpar();
    }
    if (!visualizadorPdf()) { aba(); return; }
    f = document.createElement("iframe");
    f.setAttribute("aria-hidden", "true");
    f.style.cssText = "position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none";
    f.onload = function () {
      if (fim) return;
      setTimeout(function () {
        if (fim) return;
        try { f.contentWindow.focus(); f.contentWindow.print(); fim = true; resolve({ ok: true, metodo: "iframe" }); limpar(); }
        catch (e) { aba(); }
      }, 400);
    };
    f.src = url;
    document.body.appendChild(f);
    setTimeout(function () { if (!fim) aba(); }, 5000);
  });
}

global.MacLinkPDF = {
  versao: VERSAO, gerar: gerar, pronto: pronto, temJsPDF: temJsPDF,
  visualizadorPdf: visualizadorPdf, urlPrevia: urlPrevia, liberarUrl: liberarUrl,
  salvarBlob: salvarBlob, podeCompartilhar: podeCompartilhar, compartilhar: compartilhar, imprimir: imprimir,
  _san: san
};

})(typeof window !== "undefined" ? window : this);
