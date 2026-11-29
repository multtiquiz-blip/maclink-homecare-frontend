/* =====================================================================
   maclink-homecare-pdf.js  v1.0.0
   Módulo independente de geração de PDF do MacLink HomeCare.

   - NÃO lê o estado do HomeCare (D, pacAt, tipoRel...). Recebe um objeto
     "dados" já montado pelo HomeCare e devolve um PDF verdadeiro.
   - Prévia, download, impressão e compartilhamento usam SEMPRE o mesmo Blob.
   - Nada é omitido para reduzir páginas. Ausência de dado aparece como
     "não informado" ou "—", nunca como resultado normal.

   USO (navegador):
     <script src=".../jspdf.umd.min.js"></script>
     <script src="maclink-homecare-pdf.js"></script>
     MacLinkPDF.gerar(dados).then(function(res){
       MacLinkPDF.previa(res, document.getElementById("pvFrame"));
       MacLinkPDF.baixar(res);  MacLinkPDF.imprimir(res);
       MacLinkPDF.compartilhar(res,{titulo:"...",texto:"..."});
     });

   CONTRATO "dados" (tempos em milissegundos, hora local):
   {
     tipo: "dia" | "plantao" | "semana" | "mes",
     nomeRelatorio: "Relatório diário",
     paciente: { nome, idade, quarto, alergia, dieta },
     periodo:  { ini, fim, dias },        // fim é exclusivo; dias=1 para dia/plantão
     ds: "AAAA-MM-DD",                    // dia de cuidado de referência (nome do arquivo)
     emitidoPor, finalidade, marcaDagua: true|false,
     docId: "…",                          // identificador do documento (rodapé)
     planoEmAndamento: true|false,        // há plantão aberto: dados podem ser parciais
     responsaveis:   [{ nome, fone, turno, registro }],
     rotina:         [{ ts, atividade, resultado, cor, detalhe, autor, corrigido }],
     sinais:         [{ ts, indicador, valor, situacao, fora, autor }],
     comparativo:    [{ dia:"AAAA-MM-DD", n, fora, recus, dor, sis, spo }],   // médias ou null
     evolucao:       [{ nome, un, n, min, med, max, lim, dir, fora }],
     series:         [{ nome, cor, min, max, lim, pts:[{ts,v}] }],
     correcoes:      [{ quando, autor, motivo, antes, depois }],
     obsProfissional:[{ quando, quem, nota }],
     obsCuidadora:   [{ data, nome, turno, obs }],
     anotacoes:      [{ ts, texto, autor }],
     coberturas:     [{ data, nome, motivo, autorizou }],
     assinaturas:    [{ nome, turno, data, fone, regs, hash }],
     resumo:         { total, medicoes, fora, recus }   // opcional; se vier, é conferido
   }
   ===================================================================== */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(root);
  else root.MacLinkPDF = factory(root);
})(typeof self !== "undefined" ? self : globalThis, function (root) {
  "use strict";

  var VERSAO = "1.0.0";

  /* ---------- 1. CONFIGURAÇÃO CENTRALIZADA ---------- */
  var CFG = {
    pagina: { formato: "a4", orientacao: "portrait" },         // unidade: pt
    margem: { esq: 34, dir: 34, topo: 42, base: 46 },
    cores: { tinta: "#172320", suave: "#425651", fraco: "#61746F", marca: "#134C44", forte: "#082521",
             linha: "#D9D0BC", zebra: "#F7FAF9", alerta: "#875600", perigo: "#A31C15" },
    perfis: {
      compacto: { corpo: 7.4, peq: 6.4, sec: 9.2, tit: 14, tab: 7.0, lead: 1.14, pad: 1.8, gap: 3 },
      normal:   { corpo: 8.0, peq: 7.0, sec: 10.0, tit: 15, tab: 7.4, lead: 1.18, pad: 2.0, gap: 4 },
      denso:    { corpo: 7.2, peq: 6.2, sec: 9.0, tit: 14, tab: 6.6, lead: 1.10, pad: 1.4, gap: 2.5 }
    },
    limiteDenso: 110,                                          // nº de linhas de rotina a partir do qual usa perfil denso
    metas: { dia: [1, 2], plantao: [1, 2], semana: [2, 3], mes: [3, 4] }, // meta informativa; NUNCA trunca conteúdo
    graficoPorTipo: { dia: false, plantao: false, semana: true, mes: true },
    comparativoPorTipo: { dia: false, plantao: false, semana: true, mes: true },
    graficoAltura: 130,
    colunaAutorNaRotina: true,
    marcaDagua: { opacidade: 0.055, tamanho: 38, angulo: 30 },
    rodapeTexto: "Documento assistencial. Não é diagnóstico nem controle de jornada. Limites definidos pela enfermagem."
  };

  /* ---------- 2. UTILITÁRIOS ---------- */
  function p2(n) { return String(n).padStart(2, "0"); }
  function hora(ts) { var d = new Date(ts); return p2(d.getHours()) + ":" + p2(d.getMinutes()); }
  function dm(ts) { var d = new Date(ts); return p2(d.getDate()) + "/" + p2(d.getMonth() + 1); }
  function dmy(ts) { var d = new Date(ts); return p2(d.getDate()) + "/" + p2(d.getMonth() + 1) + "/" + d.getFullYear(); }
  function dh(ts) { return dm(ts) + " " + hora(ts); }
  function isoDM(s) { s = String(s || ""); return s.length >= 10 ? s.slice(8, 10) + "/" + s.slice(5, 7) : ""; }
  function rgb(h) { var s = String(h).replace("#", ""); return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)]; }
  function num1(v, d) { return (Math.round(v * Math.pow(10, d)) / Math.pow(10, d)).toFixed(d).replace(".", ","); }
  function fin(v) { return typeof v === "number" && isFinite(v); }
  function slug(t) {
    return String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  }

  /* Helvetica padrão do jsPDF só tem WinAnsi (Latin-1 + alguns símbolos). Qualquer outro
     caractere sairia corrompido. Troca o que tem equivalente e substitui o resto por "?",
     CONTANDO as substituições (nunca remove em silêncio). */
  function sanear(t, ctx) {
    var s = String(t == null ? "" : t).normalize("NFC");
    s = s.replace(/[\u2080-\u2089]/g, function (c) { return String(c.charCodeAt(0) - 0x2080); })
         .replace(/\u2265/g, ">=").replace(/\u2264/g, "<=").replace(/\u2192/g, "->").replace(/\u2190/g, "<-")
         .replace(/\u2212/g, "-").replace(/\u00A0/g, " ")
         .replace(/[\u200B-\u200D\uFEFF]/g, "")
         .replace(/\r\n?/g, "\n").replace(/\t/g, " ")
         .replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/g, "");
    return s.replace(/[^\n\u0020-\u007E\u00A1-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026\u20AC]/gu, function () {
      if (ctx) ctx.substituidos++;
      return "?";
    });
  }

  function obterJsPDF(opt) {
    var J = (opt && opt.jsPDF) || (root.jspdf && root.jspdf.jsPDF) || root.jsPDF;
    if (!J) throw new Error("jsPDF não está carregado.");
    return J;
  }

  /* ---------- 3. MOTOR DE LAYOUT E PAGINAÇÃO ---------- */
  function criarMotor(doc, perfil, ctx) {
    var F = CFG.perfis[perfil], K = CFG.cores, Mg = CFG.margem;
    var W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
    var iw = W - Mg.esq - Mg.dir, limite = H - Mg.base, y = Mg.topo, cur = null, secoes = [];

    function pg() { return doc.internal.getNumberOfPages(); }
    function setF(s, st, k) { doc.setFont("helvetica", st || "normal"); doc.setFontSize(s); var c = rgb(k || K.tinta); doc.setTextColor(c[0], c[1], c[2]); }
    function setD(k) { var c = rgb(k || K.linha); doc.setDrawColor(c[0], c[1], c[2]); }
    function setFill(k) { var c = rgb(k); doc.setFillColor(c[0], c[1], c[2]); }

    /* Único ponto de desenho de texto: mede, confere margens e registra no ledger. */
    function T(s, x, yy, o) {
      o = o || {};
      setF(o.size || F.corpo, o.estilo, o.cor);
      s = sanear(s, ctx);
      var w = doc.getTextWidth(s);
      var x0 = o.align === "right" ? x - w : o.align === "center" ? x - w / 2 : x;
      if (!o.livre) {
        if (x0 < Mg.esq - 0.6 || x0 + w > W - Mg.dir + 0.6) ctx.problemas.push("texto fora da margem na p." + pg() + ": " + s.slice(0, 40));
        if (yy > limite + 1) ctx.problemas.push("texto abaixo da área útil na p." + pg() + ": " + s.slice(0, 40));
      }
      doc.text(s, x, yy, o.align ? { align: o.align } : undefined);
      ctx.textos++;
      return w;
    }

    function marcaDagua() {
      if (!ctx.marca) return;
      try {
        doc.saveGraphicsState();
        doc.setGState(new doc.GState({ opacity: CFG.marcaDagua.opacidade }));
        setF(CFG.marcaDagua.tamanho, "bold", "#1A7365");
        doc.text(sanear("CÓPIA · " + ctx.marca.toUpperCase(), ctx), W / 2, H / 2, { align: "center", angle: CFG.marcaDagua.angulo });
        doc.restoreGraphicsState();
      } catch (e) { ctx.problemas.push("marca d'água não aplicada: " + e.message); }
    }

    function nova() { doc.addPage(); marcaDagua(); y = Mg.topo; if (cur && cur.aberta) cur.fim = pg(); }
    function ensure(h) { if (y + h > limite) { nova(); return true; } return false; }

    /* Quebra de texto. jsPDF 2.5.1 já parte palavras longas; a verificação extra abaixo é
       defensiva (outras versões ou fontes) e garante que nenhuma linha passe da coluna. */
    function quebra(t, fs, estilo, w) {
      doc.setFont("helvetica", estilo || "normal"); doc.setFontSize(fs);
      var s = sanear(t == null || t === "" ? "—" : t, ctx), out = [];
      s.split("\n").forEach(function (p) {
        if (p === "") { out.push(""); return; }
        doc.splitTextToSize(p, w).forEach(function (l) {
          if (doc.getTextWidth(l) <= w) { out.push(l); return; }
          var cur2 = "";
          Array.from(l).forEach(function (ch) {
            if (cur2 && doc.getTextWidth(cur2 + ch) > w) { out.push(cur2); cur2 = ch; } else cur2 += ch;
          });
          if (cur2) out.push(cur2);
        });
      });
      return out;
    }

    function txt(t, fs, estilo, cor) {
      fs = fs || F.corpo; var lh = fs * F.lead;
      quebra(t, fs, estilo, iw).forEach(function (l) { ensure(lh); T(l, Mg.esq, y + fs * 0.82, { size: fs, estilo: estilo, cor: cor }); y += lh; });
    }
    function sp(h) { y += (h === undefined ? F.gap : h); }
    function linha(k, esp) { ensure(3); setD(k); doc.setLineWidth(0.6); doc.line(Mg.esq, y, W - Mg.dir, y); y += esp === undefined ? 2.6 : esp; }

    function titulo(t, sub) {
      ensure(F.tit * 1.2 + (sub ? F.peq * F.lead : 0) + 8);
      T(t, Mg.esq, y + F.tit * 0.82, { size: F.tit, estilo: "bold", cor: K.forte }); y += F.tit * 1.2;
      if (sub) txt(sub, F.peq, "normal", K.suave);
      setD(K.marca); doc.setLineWidth(1.1); doc.line(Mg.esq, y, W - Mg.dir, y); y += 5;
    }
    function secao(nome, reserva) {
      if (cur) cur.aberta = false;
      ensure(F.sec * F.lead + F.gap + 4 + (reserva === undefined ? F.tab * F.lead * 2 + F.pad * 4 : reserva));
      y += F.gap * 0.6;
      cur = { nome: nome, ini: pg(), fim: pg(), aberta: true }; secoes.push(cur);
      T(nome.toUpperCase(), Mg.esq, y + F.sec * 0.82, { size: F.sec, estilo: "bold", cor: K.marca }); y += F.sec * F.lead;
      linha();
    }
    function fecha() { if (cur) { cur.fim = pg(); cur.aberta = false; } }

    function pares(L) {
      var cw = (iw - 10) / 2;
      for (var i = 0; i < L.length; i += 2) {
        var a = L[i], b = L[i + 1], la = quebra(a[0] + ": " + a[1], F.corpo, "normal", cw), lb = b ? quebra(b[0] + ": " + b[1], F.corpo, "normal", cw) : [];
        var lh = F.corpo * F.lead, n = Math.max(la.length, lb.length);
        ensure(n * lh + 0.6);
        la.forEach(function (l, j) { T(l, Mg.esq, y + F.corpo * 0.82 + j * lh, { size: F.corpo }); });
        lb.forEach(function (l, j) { T(l, Mg.esq + cw + 10, y + F.corpo * 0.82 + j * lh, { size: F.corpo }); });
        y += n * lh + 0.6;
      }
    }
    function faixa(it) {
      var n = it.length, cw = iw / n, hh = F.peq * 2.8;
      ensure(hh + 3);
      it.forEach(function (c, i) {
        var x = Mg.esq + i * cw;
        setFill("#E9F5F1"); setD("#B6DAD2"); doc.setLineWidth(0.5); doc.rect(x + 0.5, y, cw - 1, hh, "FD");
        T(String(c[0]).toUpperCase(), x + cw / 2, y + F.peq * 1.1, { size: F.peq, estilo: "bold", cor: K.fraco, align: "center" });
        T(String(c[1]), x + cw / 2, y + F.peq * 2.3, { size: F.corpo + 1.4, estilo: "bold", cor: K.forte, align: "center" });
      });
      y += hh + 2.5;
    }

    /* TABELA: colunas proporcionais, cabeçalho repetido em cada página, zebra e linha
       mais alta que uma página inteira dividida entre páginas sem perder texto. */
    function tabela(id, cols, rows, opt) {
      opt = opt || {};
      if (!rows.length) return 0;
      var fs = opt.size || F.tab, lh = fs * F.lead, pad = F.pad, tot = 0, xs = [], acc = Mg.esq;
      cols.forEach(function (c) { tot += c.w; });
      cols.forEach(function (c) { var w = iw * c.w / tot; xs.push({ x: acc, w: w }); acc += w; });
      var hh = lh + pad * 2;
      ctx.tabelas[id] = { esperadas: rows.length, desenhadas: 0 };

      function head() {
        ensure(hh);
        setFill(K.marca); doc.rect(Mg.esq, y, iw, hh, "F");
        cols.forEach(function (c, k) {
          var tam = fs, tx = sanear(c.t, ctx);
          doc.setFont("helvetica", "bold");
          while (tam > 5) { doc.setFontSize(tam); if (doc.getTextWidth(tx) <= xs[k].w - pad * 2) break; tam -= 0.2; }
          T(tx, c.al === "right" ? xs[k].x + xs[k].w - pad : xs[k].x + pad, y + pad + fs * 0.82, { size: tam, estilo: "bold", cor: "#FFFFFF", align: c.al === "right" ? "right" : null });
        });
        y += hh;
      }
      function medir(row) {
        var ls = [], mx = 1;
        cols.forEach(function (c, k) {
          var cell = row[k], t = cell && typeof cell === "object" ? cell.t : cell, b = c.b || (cell && cell.b);
          var L = quebra(t, fs, b ? "bold" : "normal", xs[k].w - pad * 2); ls.push(L); if (L.length > mx) mx = L.length;
        });
        return { ls: ls, mx: mx };
      }
      function desenha(m, row, off, n, idx) {
        var rh = n * lh + pad * 2;
        if (idx % 2 === 1) { setFill(K.zebra); doc.rect(Mg.esq, y, iw, rh, "F"); }
        cols.forEach(function (c, k) {
          var cell = row[k], b = c.b || (cell && cell.b), cor = cell && typeof cell === "object" && cell.cor ? cell.cor : K.tinta;
          for (var j = off; j < off + n && j < m.ls[k].length; j++)
            T(m.ls[k][j], c.al === "right" ? xs[k].x + xs[k].w - pad : xs[k].x + pad, y + pad + fs * 0.82 + (j - off) * lh,
              { size: fs, estilo: b ? "bold" : "normal", cor: cor, align: c.al === "right" ? "right" : null });
        });
        setD("#E2EBE8"); doc.setLineWidth(0.3); doc.line(Mg.esq, y + rh, W - Mg.dir, y + rh);
        y += rh;
      }

      head();
      var capNova = Math.floor((limite - Mg.topo - hh - pad * 2) / lh);
      rows.forEach(function (row, r) {
        var m = medir(row), rh = m.mx * lh + pad * 2;
        if (y + rh <= limite) { desenha(m, row, 0, m.mx, r); }
        else if (m.mx <= capNova) { nova(); head(); desenha(m, row, 0, m.mx, r); }
        else {
          var off = 0;
          while (off < m.mx) {
            var cap = Math.floor((limite - y - pad * 2) / lh);
            if (cap < 2) { nova(); head(); cap = Math.floor((limite - y - pad * 2) / lh); }
            var n = Math.min(m.mx - off, cap); desenha(m, row, off, n, r); off += n;
            if (off < m.mx) { nova(); head(); }
          }
          ctx.linhasDivididas++;
        }
        ctx.tabelas[id].desenhadas++;
      });
      y += 2;
      return rows.length;
    }
    function bloco(h, draw) { ensure(h); var y0 = y; draw(Mg.esq, y0, iw, h); y = y0 + h + 3; }

    /* Cabeçalho corrido (p.2 em diante) e rodapé com total real, feitos DEPOIS do conteúdo. */
    function acabamento(id, cabTxt) {
      var tot = pg();
      for (var p = 1; p <= tot; p++) {
        doc.setPage(p);
        if (p > 1) {
          T(cabTxt, Mg.esq, 22, { size: 6.4, cor: K.fraco, livre: true });
          setD("#BFDFD8"); doc.setLineWidth(0.5); doc.line(Mg.esq, 28, W - Mg.dir, 28);
        }
        setD("#BFDFD8"); doc.setLineWidth(0.5); doc.line(Mg.esq, H - 34, W - Mg.dir, H - 34);
        T(CFG.rodapeTexto, Mg.esq, H - 23, { size: 6.2, cor: K.fraco, livre: true });
        T("MacLink HomeCare · ID " + id + " · página " + p + "/" + tot, W - Mg.dir, H - 23, { size: 6.2, cor: K.fraco, align: "right", livre: true });
      }
      doc.setPage(tot);
    }

    marcaDagua();
    return { F: F, K: K, Mg: Mg, W: W, H: H, iw: iw, limite: limite, y: function () { return y; }, pg: pg, T: T, setF: setF, setD: setD, setFill: setFill,
             ensure: ensure, nova: nova, txt: txt, sp: sp, linha: linha, titulo: titulo, secao: secao, fecha: fecha, pares: pares, faixa: faixa,
             tabela: tabela, bloco: bloco, acabamento: acabamento, secoes: function () { return secoes; }, quebra: quebra };
  }

  /* ---------- 4. GRÁFICO (semanal e mensal) ---------- */
  function desenharGrafico(m, doc, series, P, altura) {
    var F = m.F, K = m.K, n = series.length, gap = 5, hh = (altura - gap * (n - 1) - 10) / n;
    var dias = Math.max(1, Math.round((P.fim - P.ini) / 864e5));
    m.bloco(altura, function (x0, y0, iw) {
      var PL = x0 + 58, PR = x0 + iw - 4, pw = PR - PL, sy = y0;
      function X(t) { return PL + Math.min(1, Math.max(0, (t - P.ini) / (P.fim - P.ini))) * pw; }
      series.forEach(function (s) {
        var vals = s.pts.map(function (p) { return p.v; }), lo = fin(s.min) ? s.min : Math.min.apply(null, vals), hi = fin(s.max) ? s.max : Math.max.apply(null, vals);
        lo = Math.min(lo, Math.min.apply(null, vals)); hi = Math.max(hi, Math.max.apply(null, vals));
        if (fin(s.lim)) { lo = Math.min(lo, s.lim); hi = Math.max(hi, s.lim); }
        if (hi === lo) { hi += 1; lo -= 1; }
        var b = sy + hh;
        function Y(v) { return b - 2 - (v - lo) / (hi - lo) * (hh - 4); }
        m.setFill("#FBF9F4"); m.setD("#D9D0BC"); doc.setLineWidth(0.4); doc.rect(PL, sy, pw, hh, "FD");
        m.setD("#EAE4D6"); doc.setLineWidth(0.3);
        for (var k = 1; k < dias; k++) doc.line(X(P.ini + k * 864e5), sy, X(P.ini + k * 864e5), b);
        m.T(s.nome, PL - 4, sy + hh / 2 + 2, { size: F.peq, estilo: "bold", cor: K.tinta, align: "right" });
        if (fin(s.lim)) {
          var yl = Y(s.lim); m.setD("#A31C15"); doc.setLineWidth(0.4); doc.setLineDashPattern([2, 1.5], 0); doc.line(PL, yl, PR, yl); doc.setLineDashPattern([], 0);
        }
        var pts = s.pts.slice().sort(function (a, c) { return a.ts - c.ts; });
        if (pts.length > 1) { m.setD(s.cor || "#175089"); doc.setLineWidth(0.9); for (var i = 1; i < pts.length; i++) doc.line(X(pts[i - 1].ts), Y(pts[i - 1].v), X(pts[i].ts), Y(pts[i].v)); }
        pts.forEach(function (p) { m.setFill(s.cor || "#175089"); m.setD("#FFFFFF"); doc.setLineWidth(0.3); doc.circle(X(p.ts), Y(p.v), 1.3, "FD"); });
        m.T(num1(hi, Math.abs(hi) < 20 && hi % 1 ? 1 : 0), PL - 2, sy + 5, { size: F.peq - 0.6, cor: K.fraco, align: "right" });
        m.T(num1(lo, Math.abs(lo) < 20 && lo % 1 ? 1 : 0), PL - 2, b - 1, { size: F.peq - 0.6, cor: K.fraco, align: "right" });
        sy += hh + gap;
      });
      var passo = Math.max(1, Math.ceil(dias / 8));
      for (var d = 0; d < dias; d += passo) m.T(dm(P.ini + d * 864e5), X(P.ini + d * 864e5) + 8, y0 + altura - 2, { size: F.peq - 0.6, cor: K.fraco, align: "center" });
    });
  }

  /* ---------- 5. VALIDAÇÃO DO CONTRATO DE DADOS ---------- */
  function validarDados(d) {
    var e = [];
    if (!d || typeof d !== "object") throw new Error("dados ausentes.");
    if (!CFG.metas[d.tipo]) e.push("tipo inválido: " + d.tipo);
    if (!d.paciente || !d.paciente.nome) e.push("paciente.nome ausente");
    if (!d.periodo || !fin(d.periodo.ini) || !fin(d.periodo.fim) || d.periodo.fim <= d.periodo.ini) e.push("periodo inválido");
    ["responsaveis", "rotina", "sinais", "comparativo", "evolucao", "series", "correcoes", "obsProfissional", "obsCuidadora", "anotacoes", "coberturas", "assinaturas"]
      .forEach(function (k) { if (d[k] != null && !Array.isArray(d[k])) e.push(k + " deve ser lista"); });
    (d.rotina || []).forEach(function (r, i) { if (!fin(r.ts)) e.push("rotina[" + i + "].ts inválido"); });
    if (e.length) throw new Error("Dados inválidos: " + e.join("; "));
  }
  function L(d, k) { return Array.isArray(d[k]) ? d[k] : []; }

  /* ---------- 6. COMPOSIÇÃO DO DOCUMENTO ---------- */
  function compor(doc, d, ctx) {
    var tipo = d.tipo, P = d.periodo, multi = (P.dias || 1) > 1, rot = L(d, "rotina"), sin = L(d, "sinais"), resp = L(d, "responsaveis");
    var perfil = (tipo === "dia" || tipo === "plantao") ? "compacto" : (rot.length > CFG.limiteDenso ? "denso" : "normal");
    var m = criarMotor(doc, perfil, ctx), F = m.F, K = m.K, nomeRel = d.nomeRelatorio || tipo;
    var perTxt = multi ? dmy(P.ini) + " a " + dmy(P.fim - 1) : dmy(P.ini);
    var pac = d.paciente, R = d.resumo || {};
    var medicoes = sin.length, fora = sin.filter(function (s) { return s.fora; }).length;
    var recus = rot.filter(function (r) { return r.resultado === "Recusada" || r.resultado === "Não realizada"; }).length;
    if (d.resumo) {
      if (fin(R.total) && R.total !== rot.length) ctx.problemas.push("resumo.total (" + R.total + ") difere da rotina (" + rot.length + ")");
    }
    var tot = rot.length, med = fin(R.medicoes) ? R.medicoes : medicoes, fr = fin(R.fora) ? R.fora : fora, rc = fin(R.recus) ? R.recus : recus;

    ctx.cabTxt = "RELATÓRIO ASSISTENCIAL · " + nomeRel + " · " + pac.nome + " · " + perTxt;
    m.titulo("RELATÓRIO ASSISTENCIAL", nomeRel + " · MacLink HomeCare");
    m.pares([
      ["Paciente", pac.nome + " · " + (fin(pac.idade) ? pac.idade + " anos" : "idade não informada") + " · " + (pac.quarto || "quarto não informado")],
      ["Período", perTxt + (multi ? " (" + P.dias + " dias de cuidado)" : " — dia de cuidado")],
      ["Alergias", pac.alergia || "não informado"], ["Dieta", pac.dieta || "não informado"],
      ["Finalidade", d.finalidade || "não informada"], ["Emitido por", d.emitidoPor || "não informado"]]);
    m.sp(1.5);
    m.faixa([["registros", tot], ["medições", med], ["fora do limite", fr], ["recusadas", rc]]);
    if (d.planoEmAndamento && tipo !== "plantao") m.txt("Há plantão em andamento. Os registros do período podem estar parciais.", F.peq, "bold", K.alerta);
    if (!tot) m.txt("Não há registros neste período.", F.corpo, "bold", K.alerta);

    if (resp.length) {
      m.secao("Responsáveis pelo cuidado");
      m.tabela("resp", [{ t: "Nome completo", w: 36, b: true }, { t: "Telefone", w: 22 }, { t: "Turno de atuação", w: 22 }, { t: "Registro profissional", w: 20 }],
        resp.map(function (r) { return [r.nome, r.fone || "não informado", r.turno || "não informado", r.registro || "—"]; }));
      m.fecha();
    }

    if (CFG.comparativoPorTipo[tipo]) {
      var cp = L(d, "comparativo");
      if (cp.length) {
        m.secao("Comparativo por dia");
        var av = function (v, dec) { return fin(v) ? num1(v, dec) : "—"; };
        m.tabela("comp", [{ t: "Dia", w: 12, b: true }, { t: "Registros", w: 13 }, { t: "Fora do limite", w: 16 }, { t: "Recusadas", w: 14 }, { t: "Dor média", w: 15 }, { t: "SIS média", w: 15 }, { t: "SpO2 média", w: 15 }],
          cp.map(function (b) { return [String(b.dia).length >= 10 ? isoDM(b.dia) : String(b.dia), String(b.n), { t: String(b.fora), cor: b.fora > 0 ? K.perigo : K.tinta }, String(b.recus), av(b.dor, 1), av(b.sis, 0), av(b.spo, 0)]; }));
        m.fecha();
      }
      var ev = L(d, "evolucao");
      if (ev.length) {
        m.secao("Evolução dos indicadores");
        m.tabela("evol", [{ t: "Indicador", w: 28, b: true }, { t: "Un.", w: 10 }, { t: "n", w: 8 }, { t: "Mín.", w: 12 }, { t: "Méd.", w: 12 }, { t: "Máx.", w: 12 }, { t: "Limite do plano", w: 20 }],
          ev.map(function (x) {
            return [x.nome, x.un, String(x.n), num1(x.min, 1), num1(x.med, 1), num1(x.max, 1),
              { t: fin(x.lim) ? (x.dir === "acima" ? "acima de " : "abaixo de ") + x.lim : "não definido", cor: x.fora > 0 ? K.perigo : K.tinta }];
          }));
        m.fecha();
      }
    }

    m.secao("Rotina de cuidados" + (multi ? " — período" : " — horários efetivos"));
    if (rot.length) {
      var cols = [{ t: "Horário", w: 12, b: true }, { t: "Atividade", w: 18 }, { t: "Resultado", w: 18, b: true }, { t: "Detalhe", w: CFG.colunaAutorNaRotina ? 34 : 52 }];
      if (CFG.colunaAutorNaRotina) cols.push({ t: "Registrado por", w: 18 });
      m.tabela("rotina", cols, rot.map(function (r) {
        var row = [multi ? dh(r.ts) : hora(r.ts), r.atividade, { t: r.resultado, cor: r.cor }, (r.detalhe || "—") + (r.corrigido ? " [corrigido]" : "")];
        if (CFG.colunaAutorNaRotina) row.push(r.autor || "não informado");
        return row;
      }));
    } else m.txt("Nenhum registro no período.", F.corpo, "normal", K.suave);
    m.fecha();

    if (sin.length && !multi) {
      m.secao("Sinais vitais");
      m.tabela("sinais", [{ t: "Horário", w: 12, b: true }, { t: "Indicador", w: 18 }, { t: "Valor", w: 22, b: true }, { t: "Situação", w: 28 }, { t: "Responsável", w: 20 }],
        sin.map(function (s) { return [hora(s.ts), s.indicador, s.valor || "não informado", { t: s.situacao, cor: s.fora ? K.perigo : K.tinta }, s.autor || "não informado"]; }));
      m.fecha();
    }
    var corr = L(d, "correcoes");
    if (corr.length) {
      m.secao("Correções de registro");
      m.tabela("corr", [{ t: "Quando", w: 13, b: true }, { t: "Autor", w: 22 }, { t: "Motivo", w: 25 }, { t: "Antes", w: 20 }, { t: "Depois", w: 20 }],
        corr.map(function (x) { return [x.quando, x.autor, x.motivo, x.antes, x.depois]; }));
      m.fecha();
    }
    var op = L(d, "obsProfissional");
    if (op.length) {
      m.secao("Observações do profissional");
      m.tabela("obsp", [{ t: "Quando", w: 14, b: true }, { t: "Profissional", w: 24 }, { t: "Registro", w: 62 }], op.map(function (v) { return [v.quando, v.quem, v.nota]; }));
      m.fecha();
    }
    var oc = L(d, "obsCuidadora");
    if (oc.length) {
      m.secao("Observações da cuidadora");
      m.tabela("obsc", [{ t: "Data", w: 10, b: true }, { t: "Profissional", w: 24 }, { t: "Turno", w: 14 }, { t: "Registro", w: 52 }], oc.map(function (r) { return [r.data || "—", r.nome, r.turno, r.obs]; }));
      m.fecha();
    }
    var an = L(d, "anotacoes");
    if (an.length) {
      m.secao("Anotações");
      m.tabela("anot", [{ t: "Horário", w: 12, b: true }, { t: "Anotação", w: 64 }, { t: "Responsável", w: 24 }], an.map(function (r) { return [multi ? dh(r.ts) : hora(r.ts), r.texto, r.autor]; }));
      m.fecha();
    }
    var cob = L(d, "coberturas");
    if (cob.length) {
      m.secao("Ocorrências de cobertura");
      m.tabela("cob", [{ t: "Data", w: 10, b: true }, { t: "Profissional", w: 24 }, { t: "Motivo", w: 32 }, { t: "Autorizou", w: 34 }], cob.map(function (r) { return [r.data || "—", r.nome, r.motivo, r.autorizou || "—"]; }));
      m.fecha();
    }
    var ass = L(d, "assinaturas");
    if (ass.length) {
      m.secao("Assinatura digital");
      m.txt("Declaração: os registros acima são verdadeiros e foram realizados pelas profissionais indicadas. O hash SHA-256 invalida qualquer alteração posterior.", F.peq, "normal", K.suave);
      ass.forEach(function (r) {
        var cab = r.nome + " · " + (r.turno || "turno não informado") + (r.data ? " · " + r.data : "") + " · Tel. " + (r.fone || "não informado") + " · " + r.regs + " registros assinados";
        m.ensure(F.corpo * F.lead * 3 + F.peq * F.lead * 2 + 4);
        m.txt(cab, F.corpo, "bold", K.forte);
        m.txt("SHA-256 " + r.hash, F.peq - 0.4, "normal", K.marca);
        ctx.assinaturasDesenhadas++;
      });
      m.fecha();
    }
    var series = L(d, "series").filter(function (s) { return s.pts && s.pts.length; });
    ctx.grafPag = null;
    if (CFG.graficoPorTipo[tipo] && series.length) {
      m.ensure(CFG.graficoAltura + F.sec * F.lead + F.peq * F.lead * 2 + 16);
      m.secao("Gráfico complementar", CFG.graficoAltura);
      m.txt("Complementa os registros acima. Não substitui o conteúdo textual.", F.peq, "normal", K.suave);
      ctx.grafPag = m.pg();
      desenharGrafico(m, doc, series, P, CFG.graficoAltura);
      m.fecha();
    }
    m.acabamento(d.docId || "—", ctx.cabTxt);
    return { perfil: perfil, secoes: m.secoes().map(function (s) { return { nome: s.nome, ini: s.ini, fim: s.fim }; }), registros: rot.length, geometria: { W: m.W, H: m.H, Mg: m.Mg, limite: m.limite } };
  }

  /* ---------- 7. GERAÇÃO ---------- */
  function nomeArquivo(d) {
    var p = d.paciente, n = slug(p.primeiro || String(p.nome || "").split(/\s+/).slice(0, 2).join(" ")) || "paciente";
    return "maclink-" + n + "-" + d.tipo + "-" + (d.ds || dmy(d.periodo.ini).split("/").reverse().join("-")) + ".pdf";
  }
  function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return b.toString(16).padStart(2, "0"); }).join(""); }
  function sha256(ab) {
    var c = root.crypto || (typeof require === "function" ? (function () { try { return require("crypto").webcrypto; } catch (e) { return null; } })() : null);
    if (!c || !c.subtle) return Promise.resolve(null);               // sem SubtleCrypto: não inventa hash
    return c.subtle.digest("SHA-256", ab).then(hex);
  }
  function verificarBytes(ab) {
    var u = new Uint8Array(ab), prob = [];
    if (!u.length) { prob.push("arquivo vazio"); return prob; }
    var cab = String.fromCharCode.apply(null, Array.prototype.slice.call(u.subarray(0, 5)));
    if (cab !== "%PDF-") prob.push("cabeçalho inválido: " + cab);
    var fim = String.fromCharCode.apply(null, Array.prototype.slice.call(u.subarray(Math.max(0, u.length - 1024))));
    if (fim.indexOf("%%EOF") < 0) prob.push("marcador %%EOF ausente");
    return prob;
  }

  /* Gera o PDF. Devolve Promise<{ blob, nome, mime, bytes, sha256, info }>. */
  function gerar(dados, opt) {
    opt = opt || {};
    return new Promise(function (resolve) {
      validarDados(dados);
      var J = obterJsPDF(opt);
      var doc = new J({ unit: "pt", format: CFG.pagina.formato, orientation: CFG.pagina.orientacao, compress: true });
      var ctx = { problemas: [], substituidos: 0, textos: 0, tabelas: {}, linhasDivididas: 0, assinaturasDesenhadas: 0, grafPag: null, marca: dados.marcaDagua ? (dados.emitidoPor || "") : "", cabTxt: "" };
      doc.setProperties({ title: "Relatório assistencial — " + dados.paciente.nome, subject: dados.nomeRelatorio || dados.tipo, author: dados.emitidoPor || "MacLink HomeCare", creator: "maclink-homecare-pdf " + VERSAO });
      var r = compor(doc, dados, ctx);
      Object.keys(ctx.tabelas).forEach(function (k) { var t = ctx.tabelas[k]; if (t.esperadas !== t.desenhadas) ctx.problemas.push("tabela " + k + ": " + t.desenhadas + " de " + t.esperadas + " linhas"); });
      var nAss = (dados.assinaturas || []).length;
      if (ctx.assinaturasDesenhadas !== nAss) ctx.problemas.push("assinaturas: " + ctx.assinaturasDesenhadas + " de " + nAss);
      var tot = doc.internal.getNumberOfPages(), meta = CFG.metas[dados.tipo];
      var ab = doc.output("arraybuffer");
      ctx.problemas = ctx.problemas.concat(verificarBytes(ab));
      var blob = new Blob([ab], { type: "application/pdf" });
      sha256(ab).then(function (h) {
        resolve({
          blob: blob, nome: nomeArquivo(dados), mime: "application/pdf", bytes: ab.byteLength, sha256: h, _url: null,
          info: {
            versao: VERSAO, paginas: tot, perfil: r.perfil, secoes: r.secoes, grafPag: ctx.grafPag, registros: r.registros, docId: dados.docId || null,
            formato: { largura: r.geometria.W, altura: r.geometria.H, orientacao: CFG.pagina.orientacao, unidade: "pt" },
            meta: meta[0], limite: meta[1], excedeu: tot > meta[1],
            motivoExcesso: tot > meta[1] ? r.registros + " registros exigem " + tot + " páginas. Nenhum registro foi omitido." : null,
            caracteresSubstituidos: ctx.substituidos, linhasDivididas: ctx.linhasDivididas,
            validacao: { ok: ctx.problemas.length === 0, problemas: ctx.problemas }
          }
        });
      });
    });
  }

  /* ---------- 8. PRÉVIA, DOWNLOAD, IMPRESSÃO, COMPARTILHAMENTO ---------- */
  /* Todas operam sobre res.blob. Nenhuma reconstrói o PDF. O ambiente é injetável (testes). */
  function amb(a) {
    a = a || {};
    return { document: a.document || root.document, window: a.window || root, navigator: a.navigator || root.navigator, URL: a.URL || root.URL, File: a.File || root.File };
  }
  function urlDe(res, A) { if (!res._url) res._url = A.URL.createObjectURL(res.blob); return res._url; }
  function liberar(res, A) { A = amb(A); if (res && res._url) { try { A.URL.revokeObjectURL(res._url); } catch (e) {} res._url = null; } }

  function previa(res, iframe, A) {
    A = amb(A);
    if (!res || !res.blob || !res.blob.size) return { ok: false, motivo: "sem-arquivo" };
    if (!iframe) return { ok: false, motivo: "sem-moldura" };
    var u = urlDe(res, A); iframe.src = u;
    return { ok: true, url: u };
  }

  function baixar(res, A) {
    A = amb(A);
    if (!res || !res.blob || !res.blob.size) return { ok: false, motivo: "sem-arquivo" };
    var d = A.document, a = d.createElement("a");
    if (!("download" in a)) {                                           // navegadores sem atributo download
      var w = null; try { w = A.window.open(urlDe(res, A), "_blank"); } catch (e) {}
      return { ok: !!w, modo: "aba", motivo: w ? null : "janela-bloqueada" };
    }
    var u = urlDe(res, A);
    a.href = u; a.download = res.nome; a.rel = "noopener"; a.style.display = "none";
    d.body.appendChild(a); a.click();
    A.window.setTimeout(function () { if (a.parentNode) a.parentNode.removeChild(a); }, 1000);
    /* ok = download SOLICITADO ao navegador. O navegador não informa se o usuário concluiu. */
    return { ok: true, modo: "download", nome: res.nome, bytes: res.bytes };
  }

  /* Impressão: moldura invisível com o MESMO blob; se falhar, abre em aba para imprimir pelo leitor. */
  function imprimir(res, A, opt) {
    A = amb(A); opt = opt || {};
    var espera = opt.esperaMs === undefined ? 4000 : opt.esperaMs;
    return new Promise(function (resolve) {
      if (!res || !res.blob || !res.blob.size) return resolve({ ok: false, motivo: "sem-arquivo" });
      var d = A.document, f = d.createElement("iframe"), feito = false, timer = null;
      function limpa() { if (timer) A.window.clearTimeout(timer); A.window.setTimeout(function () { if (f.parentNode) f.parentNode.removeChild(f); }, 60000); }
      function aba(motivo) {
        if (feito) return; feito = true; limpa();
        var w = null; try { w = A.window.open(urlDe(res, A), "_blank"); } catch (e) {}
        resolve({ ok: !!w, modo: "aba", motivo: w ? motivo : "janela-bloqueada" });
      }
      f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
      f.setAttribute("aria-hidden", "true");
      f.onload = function () {
        if (feito) return;
        try { f.contentWindow.focus(); f.contentWindow.print(); feito = true; limpa(); resolve({ ok: true, modo: "moldura" }); }
        catch (e) { aba("print-falhou"); }
      };
      timer = A.window.setTimeout(function () { aba("tempo-esgotado"); }, espera);
      f.src = urlDe(res, A);
      d.body.appendChild(f);
    });
  }

  function compartilhar(res, o, A) {
    A = amb(A); o = o || {};
    return new Promise(function (resolve) {
      if (!res || !res.blob || !res.blob.size) return resolve({ ok: false, motivo: "sem-arquivo" });
      var nav = A.navigator, fi = null;
      try { fi = new A.File([res.blob], res.nome, { type: "application/pdf" }); } catch (e) {}
      if (!fi || !nav || !nav.share || !nav.canShare || !nav.canShare({ files: [fi] })) return resolve({ ok: false, motivo: "sem-suporte" });
      nav.share({ files: [fi], title: o.titulo || res.nome, text: o.texto || "" })
        .then(function () { resolve({ ok: true, modo: "nativo" }); })
        .catch(function (e) { resolve(e && e.name === "AbortError" ? { ok: false, cancelado: true } : { ok: false, motivo: "erro", detalhe: e && e.message }); });
    });
  }

  return { VERSAO: VERSAO, CFG: CFG, gerar: gerar, previa: previa, baixar: baixar, imprimir: imprimir, compartilhar: compartilhar, liberar: liberar,
           _interno: { sanear: sanear, nomeArquivo: nomeArquivo, validarDados: validarDados } };
});
