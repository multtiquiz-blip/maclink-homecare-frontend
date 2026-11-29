/* Testes independentes de maclink-homecare-pdf.js
   Executar:  TZ=America/Sao_Paulo NODE_PATH=<pasta com node_modules> node maclink-homecare-pdf.test.js
   Requer: jspdf@2.5.1, pdfjs-dist@3.11.x  (pdf.js relê o PDF gerado: validação externa ao módulo). */
process.env.TZ = process.env.TZ || "America/Sao_Paulo";
const { jsPDF } = require("jspdf");
const pdfjs = require("pdfjs-dist/legacy/build/pdf.js");
const crypto = require("crypto");
const MP = require("./maclink-homecare-pdf.js");

const A4 = { w: 595.28, h: 841.89 };
const resultados = [];
const pad = (n, k) => String(n).padStart(k || 6, "0");

/* ---------- dados de TESTE (rotulados como teste; não vêm do HomeCare) ---------- */
function dados(o) {
  o = o || {};
  const tipo = o.tipo || "dia", n = o.n == null ? 8 : o.n, dias = { dia: 1, plantao: 1, semana: 7, mes: 30 }[tipo];
  const fim = new Date(2026, 10, 29, 6, 0, 0).getTime() + 864e5, ini = fim - dias * 864e5;
  const ativ = ["Higiene", "Alimentação", "Medicação", "Hidratação", "Mudança de decúbito"];
  const rotina = [], sinais = [], pts = { sis: [], dia: [], spo: [], dor: [] };
  for (let i = 0; i < n; i++) {
    const ts = ini + Math.floor((i + 0.5) * (fim - ini) / Math.max(n, 1));
    rotina.push({ ts, atividade: ativ[i % 5], resultado: "Realizada", cor: "#166B3F", detalhe: o.detalhe ? o.detalhe(i) : "ID-" + pad(i), autor: "Ana Souza", corrigido: false });
    if (i % 5 === 2) {
      const sis = 120 + (i % 40), dia = 80 + (i % 20);
      sinais.push({ ts, indicador: "Pressão arterial", valor: sis + "/" + dia, situacao: i % 10 === 2 ? "FORA — pressão acima do limite do plano" : "dentro do limite", fora: i % 10 === 2, autor: "Ana Souza" });
      pts.sis.push({ ts, v: sis }); pts.dia.push({ ts, v: dia });
    }
    if (i % 7 === 0) pts.spo.push({ ts, v: 93 + (i % 6) });
  }
  const comparativo = [];
  for (let k = 0; k < dias; k++) { const t = ini + k * 864e5, d = new Date(t); comparativo.push({ dia: d.getFullYear() + "-" + pad(d.getMonth() + 1, 2) + "-" + pad(d.getDate(), 2), n: Math.round(n / dias), fora: k % 3 === 0 ? 1 : 0, recus: 0, dor: k % 2 ? 3 : null, sis: 130 + k, spo: 94 }); }
  return {
    tipo, nomeRelatorio: { dia: "Relatório diário", plantao: "Fechamento de plantão", semana: "Relatório semanal", mes: "Relatório mensal" }[tipo],
    paciente: { nome: o.paciente || "Dona Maria Aparecida", primeiro: o.primeiro || "Dona Maria", idade: 82, quarto: "Quarto 2", alergia: "Dipirona", dieta: "Pastosa, sem sal" },
    periodo: { ini, fim, dias }, ds: "2026-11-29", emitidoPor: o.emitidoPor || "Enf. Carla Lima", finalidade: "Para o médico", marcaDagua: o.marca !== false, docId: "abc123def4567890",
    planoEmAndamento: false,
    responsaveis: [{ nome: "Joana Pereira dos Santos", fone: "31988771234", turno: "Noturno", registro: "cuidadora" }],
    rotina: o.rotina || rotina, sinais: o.sinais || sinais, comparativo: o.semComp ? [] : comparativo,
    evolucao: [{ nome: "Pressão sistólica", un: "mmHg", n: pts.sis.length, min: 120, med: 135.5, max: 159, lim: 150, dir: "acima", fora: 1 }],
    series: o.series || [{ nome: "Sistólica", cor: "#A31C15", min: 60, max: 200, lim: 150, pts: pts.sis }, { nome: "Diastólica", cor: "#175089", min: 40, max: 130, lim: 90, pts: pts.dia }, { nome: "SpO2", cor: "#0A6273", min: 80, max: 100, lim: 92, pts: pts.spo }],
    correcoes: [], obsProfissional: [], obsCuidadora: [], anotacoes: [], coberturas: [], assinaturas: o.assinaturas || [],
    resumo: o.resumo
  };
}

/* ---------- leitura externa do PDF com pdf.js ---------- */
async function ler(res) {
  const bytes = new Uint8Array(await res.blob.arrayBuffer());
  const doc = await pdfjs.getDocument({ data: bytes, verbosity: 0, disableFontFace: true, useSystemFonts: false }).promise;
  const paginas = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const pg = await doc.getPage(p), vp = pg.getViewport({ scale: 1 }), tc = await pg.getTextContent();
    paginas.push({ w: vp.width, h: vp.height, itens: tc.items.map(i => ({ s: i.str, x: i.transform[4], y: i.transform[5], b: i.transform[1], wd: i.width })) });
  }
  const texto = paginas.map(pg => pg.itens.map(i => i.s).join(" ").replace(/\s+/g, " "));
  return { doc, paginas, texto, tudo: texto.join(" ") };
}
const conta = (txt, token) => txt.split(token).length - 1;
function foraDeMargem(L) {
  const Mg = MP.CFG.margem, probs = [];
  L.paginas.forEach((pg, i) => pg.itens.forEach(it => {
    if (!it.s.trim() || Math.abs(it.b) > 0.01) return;               // ignora marca d'água (girada)
    const tol = 1 + it.wd * 0.015;   // pdf.js usa fonte substituta (~0,7% mais larga que a Helvetica do jsPDF)
    if (it.x < Mg.esq - 1 || it.x + it.wd > pg.w - Mg.dir + tol) probs.push("p" + (i + 1) + " horizontal: " + it.s.slice(0, 30));
    const corpo = it.y >= 40 && it.y <= pg.h - 30;                    // exclui rodapé (y<40) e cabeçalho corrido (y>h-30)
    if (corpo && it.y < Mg.base - 1) probs.push("p" + (i + 1) + " invade rodapé: " + it.s.slice(0, 30));
  }));
  return probs;
}

/* ---------- ambiente simulado (sem navegador) ---------- */
function ambiente(o) {
  o = o || {};
  const log = { urls: [], revogadas: [], blobs: {}, cliques: [], abertas: [], prints: 0, anexados: [], compart: null };
  let seq = 0;
  const URLx = { createObjectURL(b) { const u = "blob:teste/" + (++seq); log.blobs[u] = b; log.urls.push(u); return u; }, revokeObjectURL(u) { log.revogadas.push(u); } };
  const win = {
    open(u) { log.abertas.push(u); return o.bloqueia ? null : {}; },
    setTimeout(fn, ms) { return setTimeout(fn, ms); }, clearTimeout(t) { clearTimeout(t); }
  };
  const doc = {
    body: { appendChild(el) { log.anexados.push(el); if (el.tag === "iframe" && el.onload && !o.semOnload) setImmediate(() => el.onload()); } },
    createElement(tag) {
      if (tag === "a") { const a = { tag, style: {}, parentNode: null, click() { log.cliques.push({ href: a.href, download: a.download }); } }; if (!o.semDownload) a.download = ""; return a; }
      const f = { tag, style: {}, parentNode: null, setAttribute() {}, contentWindow: { focus() {}, print() { if (o.printFalha) throw new Error("bloqueado"); log.prints++; } } };
      return f;
    }
  };
  return { log, amb: { document: doc, window: win, URL: URLx, navigator: o.nav, File: o.File === undefined ? class { constructor(p, n, op) { this.parts = p; this.name = n; this.type = op.type; } } : o.File } };
}

/* ---------- execução ---------- */
async function t(nome, fn) {
  const t0 = Date.now();
  try { const r = await fn(); resultados.push({ nome, ok: r === undefined || r === true, d: r === undefined || r === true ? "ok" : String(r), ms: Date.now() - t0 }); }
  catch (e) { resultados.push({ nome, ok: false, d: (e && e.stack || e).toString().split("\n").slice(0, 2).join(" | "), ms: Date.now() - t0 }); }
}
const ok = (c, msg) => { if (!c) throw new Error(msg); };

(async () => {
  const gerar = (d) => MP.gerar(d, { jsPDF });

  /* 1. GERAÇÃO */
  await t("01 geração: PDF diário com validação interna ok", async () => {
    const r = await gerar(dados({ n: 8 }));
    ok(r.blob instanceof Blob, "não é Blob"); ok(r.info.paginas >= 1, "sem páginas");
    ok(r.info.validacao.ok, "validação interna: " + r.info.validacao.problemas.join("; "));
  });
  await t("01b dados inválidos são recusados com mensagem clara", async () => {
    let msg = null; try { await gerar({ tipo: "xx", paciente: {}, periodo: {} }); } catch (e) { msg = e.message; }
    ok(msg && /tipo inválido/.test(msg) && /paciente\.nome/.test(msg) && /periodo/.test(msg), "mensagem: " + msg);
  });

  /* 2. INTEGRIDADE DO BLOB */
  await t("02 integridade: %PDF-, %%EOF, tamanho, SHA-256 e releitura por pdf.js", async () => {
    const r = await gerar(dados({ n: 30 })), b = Buffer.from(await r.blob.arrayBuffer());
    ok(b.slice(0, 5).toString() === "%PDF-", "cabeçalho"); ok(b.slice(-1024).toString("latin1").includes("%%EOF"), "EOF");
    ok(b.length === r.bytes && r.blob.size === r.bytes, "tamanho divergente");
    ok(crypto.createHash("sha256").update(b).digest("hex") === r.sha256, "sha256 divergente");
    const L = await ler(r); ok(L.doc.numPages === r.info.paginas, "pdf.js=" + L.doc.numPages + " info=" + r.info.paginas);
  });

  /* 3. MIME */
  await t("03 tipo MIME application/pdf", async () => {
    const r = await gerar(dados({ n: 3 })); ok(r.blob.type === "application/pdf" && r.mime === "application/pdf", "type=" + r.blob.type);
  });

  /* 4. PRÉVIA */
  await t("04 prévia usa o MESMO blob (identidade) e libera a URL", async () => {
    const r = await gerar(dados({ n: 5 })), E = ambiente(), fr = { src: "" };
    const a = MP.previa(r, fr, E.amb), b = MP.previa(r, fr, E.amb);
    ok(a.ok && fr.src === a.url, "src não definido"); ok(E.log.blobs[a.url] === r.blob, "blob da prévia != blob gerado");
    ok(a.url === b.url && E.log.urls.length === 1, "reconstruiu URL: " + E.log.urls.length);
    MP.liberar(r, E.amb); ok(E.log.revogadas.length === 1 && r._url === null, "URL não liberada");
    ok(MP.previa(null, fr, E.amb).ok === false, "aceitou resultado vazio");
  });

  /* 5. DOWNLOAD */
  await t("05 download: <a download=nome.pdf> com o mesmo blob e clique disparado", async () => {
    const r = await gerar(dados({ n: 5 })), E = ambiente();
    const x = MP.baixar(r, E.amb);
    ok(x.ok && x.modo === "download", JSON.stringify(x)); ok(E.log.cliques.length === 1, "cliques=" + E.log.cliques.length);
    ok(/^maclink-donamaria-dia-2026-11-29\.pdf$/.test(E.log.cliques[0].download), "nome=" + E.log.cliques[0].download);
    ok(E.log.blobs[E.log.cliques[0].href] === r.blob, "href aponta para outro blob");
  });
  await t("05b download sem atributo download abre aba; bloqueio é reportado", async () => {
    const r = await gerar(dados({ n: 3 }));
    let E = ambiente({ semDownload: true }); let x = MP.baixar(r, E.amb); ok(x.ok && x.modo === "aba" && E.log.abertas.length === 1, JSON.stringify(x));
    E = ambiente({ semDownload: true, bloqueia: true }); x = MP.baixar(r, E.amb); ok(!x.ok && x.motivo === "janela-bloqueada", JSON.stringify(x));
  });
  await t("05c nome do arquivo sem acento quebrado (João → joao)", async () => {
    ok(MP._interno.nomeArquivo(dados({ paciente: "João Pereira", primeiro: "João" })) === "maclink-joao-dia-2026-11-29.pdf", MP._interno.nomeArquivo(dados({ primeiro: "João" })));
  });

  /* 6. IMPRESSÃO */
  await t("06 impressão: moldura com o mesmo blob e print() chamado", async () => {
    const r = await gerar(dados({ n: 5 })), E = ambiente(), x = await MP.imprimir(r, E.amb);
    ok(x.ok && x.modo === "moldura" && E.log.prints === 1, JSON.stringify(x)); ok(E.log.blobs[E.log.anexados[0].src] === r.blob, "moldura com outro blob");
  });
  await t("06b impressão: print() falha → cai para aba; bloqueio é reportado", async () => {
    const r = await gerar(dados({ n: 5 }));
    let E = ambiente({ printFalha: true }); let x = await MP.imprimir(r, E.amb); ok(x.ok && x.modo === "aba" && x.motivo === "print-falhou", JSON.stringify(x));
    E = ambiente({ printFalha: true, bloqueia: true }); x = await MP.imprimir(r, E.amb); ok(!x.ok && x.motivo === "janela-bloqueada", JSON.stringify(x));
  });
  await t("06c impressão: moldura que nunca carrega → tempo esgotado → aba", async () => {
    const r = await gerar(dados({ n: 5 })), E = ambiente({ semOnload: true }), x = await MP.imprimir(r, E.amb, { esperaMs: 50 });
    ok(x.modo === "aba" && x.motivo === "tempo-esgotado", JSON.stringify(x));
  });
  await t("06d compartilhar: nativo, cancelado e sem suporte", async () => {
    const r = await gerar(dados({ n: 3 }));
    let E = ambiente({ nav: { canShare: () => true, share: async (o) => { E.log.compart = o; } } }); let x = await MP.compartilhar(r, { titulo: "T", texto: "X" }, E.amb);
    ok(x.ok && E.log.compart.files[0].name === r.nome && E.log.compart.files[0].parts[0] === r.blob, "arquivo diferente do gerado");
    E = ambiente({ nav: { canShare: () => true, share: async () => { const e = new Error("c"); e.name = "AbortError"; throw e; } } }); x = await MP.compartilhar(r, {}, E.amb); ok(x.cancelado === true, JSON.stringify(x));
    E = ambiente({ nav: {} }); x = await MP.compartilhar(r, {}, E.amb); ok(!x.ok && x.motivo === "sem-suporte", JSON.stringify(x));
  });

  /* 7. PAGINAÇÃO */
  await t("07 paginação: 420 registros — nenhum omitido, nenhum duplicado, total/rodapé corretos", async () => {
    const r = await gerar(dados({ n: 420 })), L = await ler(r);
    ok(r.info.validacao.ok, r.info.validacao.problemas.join("; ")); ok(L.doc.numPages === r.info.paginas, "páginas divergem");
    for (let i = 0; i < 420; i++) if (conta(L.tudo, "ID-" + pad(i)) !== 1) throw new Error("ID-" + pad(i) + " aparece " + conta(L.tudo, "ID-" + pad(i)) + "x");
    for (let p = 1; p <= L.doc.numPages; p++) ok(L.texto[p - 1].includes("página " + p + "/" + L.doc.numPages), "rodapé p" + p);
    const sec = r.info.secoes.find(s => /^Rotina/.test(s.nome)); const real = L.texto.findIndex(tx => tx.includes("ROTINA DE CUIDADOS")) + 1;
    ok(sec.ini === real, "seção Rotina: info=" + sec.ini + " real=" + real);
    const ultima = L.texto.map((tx, i) => tx.includes("ID-" + pad(419)) ? i + 1 : 0).reduce((a, b) => Math.max(a, b), 0);
    ok(sec.fim === ultima, "seção Rotina termina em p" + sec.fim + "; último registro está na p" + ultima);
    return true;
  });
  await t("07b seções não apontam para páginas inexistentes nem se sobrepõem fora de ordem", async () => {
    const r = await gerar(dados({ tipo: "mes", n: 200, assinaturas: [] })); let ant = 0;
    r.info.secoes.forEach(s => { ok(s.ini >= 1 && s.fim <= r.info.paginas && s.ini <= s.fim, "faixa inválida " + s.nome); ok(s.ini >= ant, "ordem " + s.nome); ant = s.ini; });
  });
  await t("07c cabeçalho de tabela repetido em todas as páginas da rotina", async () => {
    const r = await gerar(dados({ n: 420 })), L = await ler(r), s = r.info.secoes.find(x => /^Rotina/.test(x.nome));
    for (let p = s.ini; p <= s.fim; p++) ok(L.texto[p - 1].includes("Registrado por"), "sem cabeçalho na p" + p);
  });
  await t("07d meta de páginas é informativa: excedeu é sinalizado, nada é cortado", async () => {
    const r = await gerar(dados({ n: 420 })); ok(r.info.excedeu === true && r.info.motivoExcesso && /Nenhum registro foi omitido/.test(r.info.motivoExcesso), JSON.stringify(r.info.excedeu));
  });

  /* 8. DIMENSÕES E ORIENTAÇÃO */
  await t("08 todas as páginas A4 retrato 595,28 × 841,89 pt (conferido por pdf.js)", async () => {
    const r = await gerar(dados({ n: 120 })), L = await ler(r);
    L.paginas.forEach((pg, i) => ok(Math.abs(pg.w - A4.w) < 0.6 && Math.abs(pg.h - A4.h) < 0.6, "p" + (i + 1) + " = " + pg.w + "×" + pg.h));
    ok(r.info.formato.orientacao === "portrait", "orientação");
  });
  await t("08b configuração em paisagem produz 841,89 × 595,28", async () => {
    const o = MP.CFG.pagina.orientacao; MP.CFG.pagina.orientacao = "landscape";
    try { const r = await gerar(dados({ n: 20 })), L = await ler(r); ok(Math.abs(L.paginas[0].w - A4.h) < 0.6 && Math.abs(L.paginas[0].h - A4.w) < 0.6, L.paginas[0].w + "×" + L.paginas[0].h); ok(foraDeMargem(L).length === 0, "margens em paisagem: " + foraDeMargem(L).slice(0, 2)); }
    finally { MP.CFG.pagina.orientacao = o; }
  });
  await t("08c nenhum texto fora das margens nem dentro da faixa do rodapé (semana, 90 registros)", async () => {
    const r = await gerar(dados({ tipo: "semana", n: 90 })), L = await ler(r), pr = foraDeMargem(L); ok(pr.length === 0, pr.slice(0, 3).join(" | "));
  });

  /* 9. POUCO CONTEÚDO */
  await t("09 um registro: 1 página, sem seções vazias", async () => {
    const r = await gerar(dados({ n: 1, sinais: [] })), L = await ler(r);
    ok(r.info.paginas === 1, "páginas=" + r.info.paginas); ok(!/SINAIS VITAIS|CORREÇÕES|COMPARATIVO|GRÁFICO/.test(L.tudo), "seção vazia presente");
  });
  await t("09b zero registros: aviso explícito, nada inventado", async () => {
    const r = await gerar(dados({ n: 0, sinais: [], series: [] })), L = await ler(r);
    ok(L.tudo.includes("Não há registros neste período.") && L.tudo.includes("Nenhum registro no período."), "sem aviso"); ok(r.info.paginas === 1 && r.info.registros === 0, "info");
    ok(!/Realizada/.test(L.tudo), "inventou resultado");
  });

  /* 10. EXTENSOS */
  await t("10 mensal com 3000 registros: todos presentes uma vez, tempo e validação", async () => {
    const t0 = Date.now(), r = await gerar(dados({ tipo: "mes", n: 3000 })), ger = Date.now() - t0, L = await ler(r);
    ok(r.info.validacao.ok, r.info.validacao.problemas.join("; ")); ok(r.info.perfil === "denso", "perfil=" + r.info.perfil);
    for (let i = 0; i < 3000; i++) if (conta(L.tudo, "ID-" + pad(i)) !== 1) throw new Error("ID-" + pad(i) + " ≠ 1x");
    ok(foraDeMargem(L).length === 0, "margens"); console.log("      · 3000 registros: " + r.info.paginas + " páginas, " + Math.round(r.bytes / 1024) + " KB, geração " + ger + " ms");
  });

  /* 11. QUEBRAS DE PÁGINA EM TABELAS */
  await t("11 linha maior que uma página é dividida sem perder texto; cabeçalho repetido", async () => {
    const palavras = Array.from({ length: 1500 }, (_, i) => "p" + pad(i, 4)).join(" ");
    const r = await gerar(dados({ n: 3, detalhe: (i) => i === 1 ? "INICIO " + palavras + " FIMDOTEXTO" : "ID-" + pad(i) })), L = await ler(r);
    ok(r.info.linhasDivididas >= 1, "linha não foi dividida"); ok(r.info.paginas >= 2, "páginas=" + r.info.paginas);
    ok(conta(L.tudo, "INICIO") === 1 && conta(L.tudo, "FIMDOTEXTO") === 1, "extremos"); for (let i = 0; i < 1500; i++) if (conta(L.tudo, "p" + pad(i, 4)) !== 1) throw new Error("palavra " + i + " perdida/duplicada");
    const s = r.info.secoes.find(x => /^Rotina/.test(x.nome)); for (let p = s.ini; p <= s.fim; p++) ok(L.texto[p - 1].includes("Registrado por"), "sem cabeçalho p" + p);
    ok(foraDeMargem(L).length === 0, "margens");
  });
  await t("11b palavra sem espaços (hash de 64 caracteres) em coluna estreita não vaza da margem", async () => {
    const h = crypto.createHash("sha256").update("x").digest("hex");
    const r = await gerar(dados({ n: 2, detalhe: () => h + h })), L = await ler(r); ok(foraDeMargem(L).length === 0, foraDeMargem(L).slice(0, 2).join(" | "));
    const colado = L.tudo.replace(/\s+/g, ""); ok(colado.includes(h + h), "hash perdido");
  });
  await t("11c diagnóstico: jsPDF 2.5.1 já parte palavra longa (a proteção do módulo é defensiva)", async () => {
    const d = new jsPDF({ unit: "pt", format: "a4" }); d.setFontSize(7);
    const ls = d.splitTextToSize("a".repeat(120), 40), larg = Math.max.apply(null, ls.map(l => d.getTextWidth(l)));
    ok(larg <= 40.5, "splitTextToSize NÃO parte a palavra (larg=" + larg + ") — a proteção do módulo é necessária");
  });

  /* 12. ACENTUAÇÃO E CARACTERES ESPECIAIS */
  await t("12 acentos, travessão, aspas, bullet, euro, NFD; ₂ vira 2; emoji vira ? e é CONTADO", async () => {
    const frases = ["ação coração órgão pão", "açúcar pressão arterial", "travessão — fim", "“aspas” e ‘simples’", "marcador • item 1,5 mg…", "ÀÉÎÕÜ Ç ñ ü € 10", "SpO₂ 95 ≥ 92", "João NFD e\u0301 a\u0303", "sem emoji 😀 fim"];
    const r = await gerar(dados({ n: frases.length, detalhe: i => frases[i] })), L = await ler(r), tx = L.tudo;
    const esp = ["ação coração órgão pão", "açúcar pressão arterial", "travessão — fim", "“aspas” e ‘simples’", "marcador • item 1,5 mg…", "ÀÉÎÕÜ Ç ñ ü € 10", "SpO2 95 >= 92", "João NFD é ã", "sem emoji ? fim"];
    esp.forEach(e => ok(tx.includes(e), "ausente/corrompido: «" + e + "»"));
    ok(r.info.caracteresSubstituidos === 1, "substituídos=" + r.info.caracteresSubstituidos + " (esperado 1: o emoji)");
  });

  /* GRÁFICOS, MARCA D'ÁGUA, SINAIS, ASSINATURA, NÃO INVENTAR */
  await t("13 gráfico só em semanal/mensal, depois do texto, título e gráfico na mesma página", async () => {
    for (const tp of ["semana", "mes"]) {
      const r = await gerar(dados({ tipo: tp, n: 90 })), L = await ler(r), g = L.texto.findIndex(x => x.includes("GRÁFICO COMPLEMENTAR")) + 1, ro = r.info.secoes.find(s => /^Rotina/.test(s.nome));
      ok(r.info.grafPag && g === r.info.grafPag, tp + ": título p" + g + " gráfico p" + r.info.grafPag); ok(g >= ro.fim, tp + ": gráfico antes do fim da rotina");
    }
    for (const tp of ["dia", "plantao"]) { const r = await gerar(dados({ tipo: tp, n: 20 })), L = await ler(r); ok(r.info.grafPag === null && !L.tudo.includes("GRÁFICO"), tp + " com gráfico"); }
  });
  await t("13b séries sem pontos não geram seção de gráfico", async () => {
    const r = await gerar(dados({ tipo: "semana", n: 20, series: [{ nome: "Dor", cor: "#734413", pts: [] }] })), L = await ler(r); ok(r.info.grafPag === null && !L.tudo.includes("GRÁFICO"), "seção vazia");
  });
  await t("14 marca d'água em TODAS as páginas quando ligada; ausente quando desligada", async () => {
    let r = await gerar(dados({ n: 120, emitidoPor: "Enf. Carla Lima" })), L = await ler(r);
    L.texto.forEach((tx, i) => ok(tx.includes("CÓPIA · ENF. CARLA LIMA"), "sem marca na p" + (i + 1)));
    r = await gerar(dados({ n: 120, marca: false })); L = await ler(r); ok(!/CÓPIA/.test(L.tudo), "marca presente");
  });
  await t("15 sinais vitais: tabela só no diário; valor fora do limite marcado; ausência não vira normal", async () => {
    let r = await gerar(dados({ n: 20 })), L = await ler(r); ok(L.tudo.includes("SINAIS VITAIS") && L.tudo.includes("FORA — pressão acima do limite do plano"), "sinais ausentes");
    r = await gerar(dados({ tipo: "semana", n: 20 })); L = await ler(r); ok(!L.tudo.includes("SINAIS VITAIS"), "tabela de sinais no semanal");
    r = await gerar(dados({ n: 3, sinais: [{ ts: Date.now(), indicador: "Glicemia", valor: "", situacao: "limite não definido", fora: false, autor: "" }] })); L = await ler(r);
    ok(L.tudo.includes("não informado") && L.tudo.includes("limite não definido") && !/dentro do limite/.test(L.tudo), "inventou normalidade");
  });
  await t("16 comparativo e evolução (semana): dado ausente aparece como —, não como zero", async () => {
    const r = await gerar(dados({ tipo: "semana", n: 40 })), L = await ler(r); ok(L.tudo.includes("COMPARATIVO POR DIA") && L.tudo.includes("EVOLUÇÃO DOS INDICADORES"), "seções"); ok(/ — /.test(L.tudo.replace(/\s+/g, " ")) || L.tudo.includes("—"), "sem travessão de ausência");
  });
  await t("17 assinaturas: todas as pessoas/plantões e hashes completos", async () => {
    const mk = (i) => ({ nome: "Pessoa " + i, turno: "Diurno", data: "2" + i + "/11", fone: "3198877000" + i, regs: 10 + i, hash: crypto.createHash("sha256").update("h" + i).digest("hex") });
    const ass = [0, 1, 2, 3, 4, 5, 6].map(mk), r = await gerar(dados({ tipo: "semana", n: 30, assinaturas: ass })), L = await ler(r), colado = L.tudo.replace(/\s+/g, "");
    ass.forEach(a => ok(colado.includes(a.hash), "hash de " + a.nome + " ausente")); ok(r.info.validacao.ok, r.info.validacao.problemas.join("; "));
  });
  await t("18 conferência do resumo: divergência vira problema de validação", async () => {
    const r = await gerar(dados({ n: 10, resumo: { total: 99, medicoes: 0, fora: 0, recus: 0 } })); ok(!r.info.validacao.ok && /resumo\.total/.test(r.info.validacao.problemas.join()), "não detectou");
  });
  await t("19 mesmo resultado serve prévia, download, impressão e compartilhamento (um único blob)", async () => {
    const r = await gerar(dados({ n: 15 })), E = ambiente({ nav: { canShare: () => true, share: async () => {} } }), fr = {};
    MP.previa(r, fr, E.amb); MP.baixar(r, E.amb); await MP.imprimir(r, E.amb); await MP.compartilhar(r, {}, E.amb);
    ok(E.log.urls.length === 1, "criou " + E.log.urls.length + " URLs para o mesmo arquivo"); ok(E.log.blobs[E.log.urls[0]] === r.blob, "blob diferente");
  });

  /* ---------- relatório ---------- */
  const falhas = resultados.filter(x => !x.ok);
  resultados.forEach(x => console.log((x.ok ? "  PASS " : "  FAIL ") + x.nome + (x.ok ? "" : "\n         → " + x.d) + "  (" + x.ms + " ms)"));
  console.log("\n" + (resultados.length - falhas.length) + " de " + resultados.length + " testes passaram.");
  process.exit(falhas.length ? 1 : 0);
})();
