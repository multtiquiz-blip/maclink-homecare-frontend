/* MACLINK HOMECARE — Central de Documentos
   gerador-pdf.js — gerador de PDF próprio, sem biblioteca externa.
   Escreve PDF 1.4 com fontes padrão Helvetica / Helvetica-Bold e
   codificação WinAnsiEncoding (acentuação portuguesa preservada). */
(function () {
  'use strict';
  const MLCD = window.MLCD = window.MLCD || {};

  const M = 56, LARG = 595.28, ALT = 841.89, TOPO = 46;

  /* Larguras Helvetica (unidades/1000), ASCII 32..126 */
  const W1 = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,
    556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,
    1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,
    667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,
    333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,
    556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
  const W2 = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,
    556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,
    975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,
    667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,
    333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,
    611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];

  function largura(txt, tam, negrito) {
    const tab = negrito ? W2 : W1;
    let s = 0;
    for (let i = 0; i < txt.length; i++) {
      const c = txt.charCodeAt(i);
      s += (c >= 32 && c <= 126) ? tab[c - 32] : 556;
    }
    return s * tam / 1000;
  }

  function quebrar(txt, tam, negrito, max) {
    const linhas = [];
    String(txt == null ? '' : txt).split(/\n/).forEach(function (p) {
      let atual = '';
      p.split(/\s+/).filter(Boolean).forEach(function (palavra) {
        let w = palavra;
        while (largura(w, tam, negrito) > max && w.length > 1) {
          let corte = w.length;
          while (corte > 1 && largura(w.slice(0, corte), tam, negrito) > max) corte--;
          if (atual) { linhas.push(atual); atual = ''; }
          linhas.push(w.slice(0, corte));
          w = w.slice(corte);
        }
        if (!w) return;
        const teste = atual ? atual + ' ' + w : w;
        if (largura(teste, tam, negrito) <= max) atual = teste;
        else { if (atual) linhas.push(atual); atual = w; }
      });
      if (atual) linhas.push(atual);
      else if (!p.trim()) linhas.push('');
    });
    return linhas;
  }

  function latim(s) {
    s = String(s == null ? '' : s);
    let o = '';
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c <= 255) o += s[i];
      else if (c === 0x2018 || c === 0x2019) o += "'";
      else if (c === 0x201C || c === 0x201D) o += '"';
      else if (c === 0x2013 || c === 0x2014) o += '-';
      else if (c === 0x2026) o += '...';
      else o += '?';
    }
    return o;
  }
  function esc(s) {
    return latim(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  }
  function bytes(s) {
    const a = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i) & 0xFF;
    return a;
  }

  function Doc() { this.pag = []; this.nova(); }

  Doc.prototype._t = function (ops, t, x, y, tam, neg, cor) {
    ops.push('BT /' + (neg ? 'F2' : 'F1') + ' ' + tam + ' Tf ' + (cor || '0.09 0.14 0.13') +
      ' rg ' + x.toFixed(2) + ' ' + y.toFixed(2) + ' Td (' + esc(t) + ') Tj ET');
  };

  Doc.prototype.nova = function () {
    const ops = [];
    this.pag.push(ops);
    this.ops = ops;
    const y0 = ALT - TOPO;
    ops.push('q 0.031 0.145 0.129 rg 0 ' + y0.toFixed(2) + ' ' + LARG.toFixed(2) + ' ' + TOPO + ' re f Q');
    this._t(ops, 'MacLink HomeCare', M, y0 + 27, 15, true, '1 0.98 0.94');
    this._t(ops, 'Central de Documentos', M, y0 + 13, 9, false, '0.43 0.71 0.65');
    const emit = latim(MLCD.gerador.emitidoEm || '');
    this._t(ops, emit, LARG - M - largura(emit, 9, false), y0 + 13, 9, false, '0.43 0.71 0.65');
    this.y = y0 - 36;
  };

  Doc.prototype.garantir = function (h) { if (this.y - h < M + 36) this.nova(); };

  Doc.prototype.linha = function () {
    this.ops.push('q 0.6 w 0.85 0.82 0.74 RG ' + M + ' ' + this.y.toFixed(2) + ' m ' +
      (LARG - M).toFixed(2) + ' ' + this.y.toFixed(2) + ' l S Q');
  };

  Doc.prototype.titulo = function (t) {
    this.garantir(52);
    this._t(this.ops, t, M, this.y, 16, true, '0.03 0.20 0.17');
    this.y -= 10;
    this.linha();
    this.y -= 18;
  };

  Doc.prototype.paragrafo = function (t, o) {
    o = o || {};
    const tam = o.tam || 10.5, neg = !!o.neg, max = LARG - 2 * M;
    const lh = tam * 1.5;
    quebrar(t, tam, neg, max).forEach(function (l) {
      this.garantir(lh);
      this._t(this.ops, l, M, this.y, tam, neg, o.cor);
      this.y -= lh;
    }, this);
    this.y -= (o.depois != null ? o.depois : 4);
  };

  Doc.prototype.campo = function (rot, val, estado) {
    const max = LARG - 2 * M;
    this.garantir(40);
    this._t(this.ops, String(rot).toUpperCase(), M, this.y, 8, true, '0.25 0.34 0.31');
    if (estado) {
      const w = largura(estado, 7.5, false);
      this._t(this.ops, estado, LARG - M - w, this.y, 7.5, false, '0.42 0.30 0.00');
    }
    this.y -= 14;
    const linhas = quebrar(val && String(val).trim() ? val : '-', 10.5, false, max);
    linhas.forEach(function (l) {
      this.garantir(16);
      this._t(this.ops, l, M, this.y, 10.5, false, '0.09 0.14 0.13');
      this.y -= 15;
    }, this);
    this.y -= 7;
  };

  Doc.prototype.finais = function () {
    const total = this.pag.length;
    this.pag.forEach(function (ops, i) {
      const y = M - 16;
      ops.push('q 0.6 w 0.85 0.82 0.74 RG ' + M + ' ' + (y + 18).toFixed(2) + ' m ' +
        (LARG - M).toFixed(2) + ' ' + (y + 18).toFixed(2) + ' l S Q');
      const esq = 'Documento gerado pelo cuidador - nao substitui avaliacao profissional';
      Doc.prototype._t(ops, esq, M, y, 7.5, false, '0.40 0.45 0.43');
      const dir = 'Pagina ' + (i + 1) + ' de ' + total;
      Doc.prototype._t(ops, dir, LARG - M - largura(dir, 7.5, false), y, 7.5, false, '0.40 0.45 0.43');
    });
  };

  Doc.prototype.gerar = function () {
    this.finais();
    const n = this.pag.length;
    const objs = [];
    let kids = '';
    for (let i = 0; i < n; i++) kids += (5 + 2 * i) + ' 0 R ';
    objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
    objs[2] = '<< /Type /Pages /Kids [' + kids.trim() + '] /Count ' + n + ' >>';
    objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
    objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
    this.pag.forEach(function (ops, i) {
      const conteudo = ops.join('\n');
      objs[5 + 2 * i] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + LARG.toFixed(2) + ' ' + ALT.toFixed(2) +
        '] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + (6 + 2 * i) + ' 0 R >>';
      objs[6 + 2 * i] = '<< /Length ' + conteudo.length + ' >>\nstream\n' + conteudo + '\nendstream';
    });

    let out = '%PDF-1.4\n';
    const offsets = [];
    for (let i = 1; i < objs.length; i++) {
      offsets[i] = out.length;
      out += i + ' 0 obj\n' + objs[i] + '\nendobj\n';
    }
    const xref = out.length;
    out += 'xref\n0 ' + objs.length + '\n0000000000 65535 f \n';
    for (let i = 1; i < objs.length; i++) {
      out += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
    }
    out += 'trailer\n<< /Size ' + objs.length + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF';
    return new Blob([bytes(out)], { type: 'application/pdf' });
  };

  const gerador = MLCD.gerador = {
    emitidoEm: '',

    montar(dados) {
      const agora = new Date();
      gerador.emitidoEm = 'Emitido em ' + agora.toLocaleDateString('pt-BR') + ' às ' +
        agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

      const d = new Doc();

      d.titulo('Documento conferido pelo cuidador');

      d.campo('Emitido por', dados.emitente || 'Nao informado', 'declarado');
      d.campo('Paciente', (dados.campos.find(function (c) { return c.id === 'paciente'; }) || {}).valor || 'Nao informado', 'conferido');
      d.campo('Emissao', agora.toLocaleDateString('pt-BR') + ' ' +
        agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }), 'automatico');

      d.y -= 4;
      d.titulo('Dados confirmados');

      if (!dados.campos.length) {
        d.paragrafo('Nenhum campo foi confirmado pelo cuidador.', { cor: '0.64 0.11 0.08' });
      } else {
        dados.campos.forEach(function (c) {
          d.campo(c.rotulo, c.valor, c.confirmadoDe || 'confirmado');
        });
      }

      if (dados.textoOcr && dados.textoOcr.trim()) {
        d.nova();
        d.titulo('Anexo I - Texto reconhecido automaticamente');
        d.paragrafo('Texto bruto produzido pelo OCR. Pode conter erros de leitura. ' +
          'Serve apenas para rastrear a origem dos dados acima e NAO foi validado por profissional.',
          { tam: 9, cor: '0.42 0.30 0.00', depois: 8 });
        d.paragrafo(dados.textoOcr.slice(0, 12000), { tam: 9 });
      }

      d.nova();
      d.titulo('Responsabilidade');
      d.paragrafo('Este documento foi montado a partir de arquivos enviados pelo cuidador. ' +
        'Os dados passaram por conferencia humana antes de serem gravados. ' +
        'O reconhecimento automatico de texto nao constitui validacao medica e nao substitui ' +
        'avaliacao de profissional de saude habilitado.');
      d.paragrafo('Arquivos de origem: ' + (dados.origens.join('; ') || 'nao informado'), { tam: 9 });

      return d.gerar();
    },

    baixar(blob, nome) {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = nome;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
      return url;
    }
  };
})();
