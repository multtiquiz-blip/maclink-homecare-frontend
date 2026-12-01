/* ============================================================
   MacLink HomeCare — Motor PDF único
   Versão 2.0.0 · 30/11/2026
   Substitui o motor antigo. Fonte única de verdade.
   ============================================================ */
(function(){
"use strict";

var CFG = {
  formato: "a4",
  orientacao: "portrait",
  unidade: "mm",
  margem: { esq: 15, dir: 15, topo: 22, rodape: 18 },
  fonte: "helvetica",
  cores: {
    primaria: [8, 37, 33],
    secundaria: [26, 115, 101],
    texto: [17, 17, 17],
    cinza: [102, 102, 102],
    linha: [191, 223, 216],
    fundo: [250, 252, 251]
  },
  tamanho: { titulo: 18, sub: 11, secao: 12, corpo: 10, pequeno: 8.5, rodape: 8 }
};

function getD() { return window.D || window.E || {}; }
function getPacAt() { return window.pacAt || (getD().pacientes && getD().pacientes[0] && getD().pacientes[0].id); }
function getTipoRel() { return window.tipoRel || "dia"; }
function getUsuarioAtual() {
  var D = getD();
  if (!D.sessao || !D.sessao.usuarioId) return null;
  var us = D.usuarios || [];
  for (var i=0;i<us.length;i++) if (us[i].id===D.sessao.usuarioId) return us[i];
  return null;
}
function getPaciente() {
  var D = getD(), p = D.pacientes || [], id = getPacAt();
  for (var i=0;i<p.length;i++) if (p[i].id===id) return p[i];
  return p[0] || null;
}
function getRegistros(tipo) {
  var D = getD(), p = getPaciente(), r = D.registros || [];
  if (!p) return [];
  r = r.filter(function(x){ return (x.paciente===p.id || x.idoso_id===p.id) && !x.excluido; });
  var agora = Date.now(), ini;
  if (tipo === "dia") {
    var d = new Date(); if (d.getHours()<6) d.setDate(d.getDate()-1);
    ini = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 6, 0, 0).getTime();
  } else if (tipo === "semana") {
    ini = agora - 7*24*3600*1000;
  } else if (tipo === "mes") {
    ini = agora - 30*24*3600*1000;
  } else {
    ini = agora - 24*3600*1000;
  }
  return r.filter(function(x){ return (x.ts||0) >= ini; }).sort(function(a,b){ return (a.ts||0)-(b.ts||0); });
}
function fmtData(ts) {
  if (!ts) return "—";
  var d = new Date(ts);
  return String(d.getDate()).padStart(2,"0")+"/"+String(d.getMonth()+1).padStart(2,"0")+"/"+d.getFullYear();
}
function fmtHora(ts) {
  if (!ts) return "—";
  var d = new Date(ts);
  return String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0");
}
function fmtPeriodo(tipo) {
  var hoje = fmtData(Date.now());
  if (tipo==="dia") return "Dia de cuidado · 06:00 de hoje às 06:00 de amanhã · "+hoje;
  if (tipo==="semana") return "Últimos 7 dias · até "+hoje;
  if (tipo==="mes") return "Últimos 30 dias · até "+hoje;
  return "Plantão encerrado · "+hoje;
}
function rotuloTipo(tipo) {
  if (tipo==="dia") return "RELATÓRIO DIÁRIO";
  if (tipo==="semana") return "RELATÓRIO SEMANAL";
  if (tipo==="mes") return "RELATÓRIO MENSAL";
  return "FECHAMENTO DE PLANTÃO";
}

function compor(tipo) {
  tipo = tipo || getTipoRel();
  if (!window.jspdf || !window.jspdf.jsPDF) throw new Error("jsPDF não carregado");
  var doc = new window.jspdf.jsPDF({ orientation: CFG.orientacao, unit: CFG.unidade, format: CFG.formato, compress: true });
  var pw = doc.internal.pageSize.getWidth();
  var ph = doc.internal.pageSize.getHeight();
  var x = CFG.margem.esq;
  var larg = pw - CFG.margem.esq - CFG.margem.dir;
  var y = CFG.margem.topo;
  var topoY = CFG.margem.topo;
  var fimY = ph - CFG.margem.rodape;
  var pagina = 1;

  var pac = getPaciente(), usr = getUsuarioAtual(), regs = getRegistros(tipo);
  var titulo = rotuloTipo(tipo);
  var periodo = fmtPeriodo(tipo);
  var gerado = new Date().toLocaleString("pt-BR");

  function cabecalho() {
    doc.setFillColor(8,37,33);
    doc.rect(x, 8, larg, 1.2, "F");
    doc.setFont(CFG.fonte, "bold");
    doc.setFontSize(CFG.tamanho.titulo);
    doc.setTextColor(8,37,33);
    doc.text("MacLink HomeCare", x, 17);
    doc.setFont(CFG.fonte, "normal");
    doc.setFontSize(CFG.tamanho.sub);
    doc.setTextColor(102,102,102);
    doc.text(titulo, x, 23);
    doc.text(periodo, x, 28);
    doc.setFontSize(CFG.tamanho.rodape);
    doc.text("Gerado em "+gerado, x + larg, 28, { align:"right" });
    y = topoY + 8;
  }

  function rodape(pg) {
    var yR = ph - CFG.margem.rodape + 4;
    doc.setDrawColor(191,223,216);
    doc.setLineWidth(0.3);
    doc.line(x, yR, x+larg, yR);
    doc.setFont(CFG.fonte, "normal");
    doc.setFontSize(CFG.tamanho.rodape);
    doc.setTextColor(102,102,102);
    doc.text("Registro de cuidado · não é diagnóstico médico", x, yR+4);
    doc.text("Página "+pg+" de "+paginaTotal, x+larg, yR+4, { align:"right" });
  }

  var paginaTotal = 1;
  var paginasConteudo = []; // guardaremos doc como está e atualizaremos no fim

  function novaPagina() {
    // footer da página atual antes de sair
    rodape(pagina);
    doc.addPage();
    pagina++;
    cabecalho();
  }

  function fit(h) {
    if (y + h > fimY) novaPagina();
  }

  function tituloSecao(txt) {
    fit(10);
    doc.setFont(CFG.fonte, "bold");
    doc.setFontSize(CFG.tamanho.secao);
    doc.setTextColor(8,37,33);
    doc.text(txt, x, y);
    y += 2;
    doc.setDrawColor(191,223,216);
    doc.setLineWidth(0.3);
    doc.line(x, y, x+larg, y);
    y += 5;
  }

  function par(chave, valor) {
    fit(6);
    doc.setFont(CFG.fonte, "bold");
    doc.setFontSize(CFG.tamanho.corpo);
    doc.setTextColor(8,37,33);
    doc.text(chave+":", x, y);
    doc.setFont(CFG.fonte, "normal");
    doc.setTextColor(17,17,17);
    doc.text(String(valor||"—"), x+42, y);
    y += 5;
  }

  function texto(t, opts) {
    opts = opts || {};
    var tam = opts.tamanho || CFG.tamanho.corpo;
    var cor = opts.cor || [17,17,17];
    var lh = opts.lh || 4.5;
    doc.setFont(CFG.fonte, opts.bold ? "bold" : "normal");
    doc.setFontSize(tam);
    doc.setTextColor(cor[0], cor[1], cor[2]);
    var lines = doc.splitTextToSize(String(t||""), larg);
    for (var i=0;i<lines.length;i++) {
      fit(lh);
      doc.text(lines[i], x, y);
      y += lh;
    }
  }

  function tabela(cols, rows, opts) {
    opts = opts || {};
    var totalCols = 0;
    cols.forEach(function(c){ totalCols += c.largura; });
    var escala = larg / totalCols;
    var larguras = cols.map(function(c){ return c.largura * escala; });
    var altCab = 7, altLinha = 6;

    function drawCab() {
      fit(altCab + altLinha);
      doc.setFillColor(26,115,101);
      doc.rect(x, y, larg, altCab, "F");
      doc.setFont(CFG.fonte, "bold");
      doc.setFontSize(CFG.tamanho.pequeno);
      doc.setTextColor(255,255,255);
      var cx = x;
      cols.forEach(function(c,i){
        doc.text(String(c.titulo||""), cx+1.5, y+altCab/2+1);
        cx += larguras[i];
      });
      y += altCab;
    }

    if (!rows.length) {
      texto("Nenhum registro no período.", { cor:[102,102,102], tamanho:CFG.tamanho.pequeno });
      return;
    }

    drawCab();
    var zebra = 0;
    rows.forEach(function(row){
      var alturas = [];
      var maxAlt = altLinha;
      cols.forEach(function(c,i){
        var ls = doc.splitTextToSize(String(row[i]||""), larguras[i]-3);
        alturas.push(ls);
        var ah = ls.length * 4 + 3;
        if (ah > maxAlt) maxAlt = ah;
      });
      if (y + maxAlt > fimY) { novaPagina(); drawCab(); }
      if (zebra%2===1) {
        doc.setFillColor(250,252,251);
        doc.rect(x, y, larg, maxAlt, "F");
      }
      doc.setFont(CFG.fonte, "normal");
      doc.setFontSize(CFG.tamanho.pequeno);
      doc.setTextColor(17,17,17);
      var cx = x;
      for (var i=0;i<cols.length;i++) {
        for (var k=0;k<alturas[i].length;k++) {
          doc.text(alturas[i][k], cx+1.5, y+4+k*4);
        }
        cx += larguras[i];
      }
      doc.setDrawColor(229,229,229);
      doc.setLineWidth(0.15);
      doc.line(x, y+maxAlt, x+larg, y+maxAlt);
      y += maxAlt;
      zebra++;
    });
    y += 5;
  }

  // ---------- COMPOSIÇÃO ----------
  cabecalho();

  if (pac) {
    tituloSecao("Paciente");
    par("Nome", pac.nome);
    if (pac.idade) par("Idade", pac.idade+" anos");
    if (pac.quarto) par("Quarto", pac.quarto);
    if (pac.alergia) par("Alergias", pac.alergia);
    if (pac.dieta) par("Dieta", pac.dieta);
  }

  if (usr) {
    tituloSecao("Profissional responsável");
    par("Nome", usr.nome);
    par("Telefone", usr.fone || "—");
    par("Turno", usr.turno || "—");
  }

  tituloSecao("Rotina assistencial");
  var rotinaRows = regs.filter(function(r){
    return r.tipo !== "anotacao" && !r.event;
  }).map(function(r){
    var desc = r.texto || r.tipo || "—";
    if (r.valor) desc += " · "+r.valor;
    if (r.dor !== null && r.dor !== undefined) desc += " (dor "+r.dor+"/10)";
    return [ fmtHora(r.ts), desc, r.autor || r.autor_nome || "—" ];
  });
  tabela(
    [{titulo:"Hora",largura:22},{titulo:"Cuidado",largura:100},{titulo:"Autor",largura:55}],
    rotinaRows
  );

  var sinaisRows = regs.filter(function(r){
    return ["pressao","oxigenio","temperatura","dextro"].indexOf(r.tipo)>=0;
  }).map(function(r){
    var nome = {pressao:"Pressão",oxigenio:"Oxigênio",temperatura:"Temperatura",dextro:"Dextro"}[r.tipo] || r.tipo;
    return [ fmtHora(r.ts), nome, r.valor || "—", r.autor || r.autor_nome || "—" ];
  });
  if (sinaisRows.length) {
    tituloSecao("Sinais vitais");
    tabela(
      [{titulo:"Hora",largura:22},{titulo:"Medida",largura:38},{titulo:"Valor",largura:60},{titulo:"Autor",largura:55}],
      sinaisRows
    );
  }

  tituloSecao("Observações");
  texto("Documento gerado automaticamente pelo MacLink HomeCare em "+gerado+".", { cor:[102,102,102], tamanho:CFG.tamanho.pequeno });
  texto("Este é um registro de cuidado. Não constitui diagnóstico médico. Não substitui avaliação profissional.", { cor:[102,102,102], tamanho:CFG.tamanho.pequeno });
  texto("Registros que não constam neste documento não foram registrados no período.", { cor:[102,102,102], tamanho:CFG.tamanho.pequeno });

  // rodapé de todas as páginas
  paginaTotal = doc.getNumberOfPages();
  for (var p=1; p<=paginaTotal; p++) {
    doc.setPage(p);
    rodape(p);
  }

  return doc;
}

function gerar(tipo) {
  try {
    var doc = compor(tipo || getTipoRel());
    var blob = doc.output("blob");
    var nome = "maclink-"+(tipo||getTipoRel())+"-"+new Date().toISOString().slice(0,10)+".pdf";
    var url = URL.createObjectURL(blob);
    return { doc: doc, blob: blob, url: url, nome: nome, bytes: blob.size };
  } catch (e) {
    console.error("MacLinkPDF gerar:", e);
    return null;
  }
}

var _ultimo = null;

function abrirPrevia() {
  var p = gerar();
  if (!p) return;
  if (_ultimo && _ultimo.url) URL.revokeObjectURL(_ultimo.url);
  _ultimo = p;
  var iframe = document.getElementById("pvFrame");
  if (iframe) iframe.src = p.url;
  var info = document.getElementById("pvInfo");
  if (info) info.textContent = "PDF pronto · "+Math.round(p.bytes/1024)+" KB · "+p.nome;
  var txt = document.getElementById("pvTxt");
  if (txt) txt.textContent = "";
  var modal = document.getElementById("mdPrevia");
  if (modal) modal.classList.add("on");
}

function baixar() {
  var p = gerar();
  if (!p) return;
  var a = document.createElement("a");
  a.href = p.url;
  a.download = p.nome;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  setTimeout(function(){
    if (a.parentNode) a.parentNode.removeChild(a);
    URL.revokeObjectURL(p.url);
  }, 2000);
}

function imprimir() {
  var p = gerar();
  if (!p) return;
  var f = document.createElement("iframe");
  f.style.cssText = "position:fixed;width:0;height:0;border:0;left:-9999px;top:0";
  f.src = p.url;
  document.body.appendChild(f);
  setTimeout(function(){
    try { f.contentWindow.focus(); f.contentWindow.print(); }
    catch(e){ window.open(p.url, "_blank"); }
    setTimeout(function(){
      if (f.parentNode) f.parentNode.removeChild(f);
      URL.revokeObjectURL(p.url);
    }, 60000);
  }, 800);
}

function religarBotoes() {
  var mapa = { bPrevia: abrirPrevia, bBaixar: baixar, bImprimir: imprimir, bBaixar2: baixar, bImprimir2: imprimir };
  Object.keys(mapa).forEach(function(id){
    var el = document.getElementById(id);
    if (el) el.onclick = function(ev){ ev.preventDefault(); mapa[id](); };
  });
}

// Expor
window.MacLinkPDF = {
  compor: compor, gerar: gerar,
  abrirPrevia: abrirPrevia, baixar: baixar, imprimir: imprimir,
  religarBotoes: religarBotoes,
  CFG: CFG
};

// Auto-wire com retry
function boot(){ try { religarBotoes(); } catch(e){ console.warn("MacLinkPDF boot:", e); } }
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
else boot();
setTimeout(boot, 400);
setTimeout(boot, 1200);
setTimeout(boot, 2500);

})();
