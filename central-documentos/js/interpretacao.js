/* MACLINK HOMECARE — Central de Documentos
   interpretacao.js — organização heurística do texto reconhecido em campos.
   REGRA: nada é inventado. Campo sem evidência no texto nasce vazio. */
(function () {
  'use strict';
  const MLCD = window.MLCD = window.MLCD || {};

  function limpar(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }

  function primeiroTrecho(texto, re) {
    const m = texto.match(re);
    return m ? limpar(m[0]).slice(0, 220) : '';
  }

  const TIPOS = [
    [/receit/i, 'Receita'],
    [/prescri[çc]/i, 'Prescrição'],
    [/atestado/i, 'Atestado'],
    [/laudo/i, 'Laudo'],
    [/exame/i, 'Resultado de exame'],
    [/relat[óo]rio/i, 'Relatório'],
    [/declara[çc]/i, 'Declaração'],
    [/orienta[çc]/i, 'Orientações'],
    [/evolu[çc]/i, 'Evolução']
  ];

  const interpretacao = MLCD.interpretacao = {

    extrair(texto, nomeArquivo) {
      const t = String(texto || '').replace(/\r/g, '');
      const campos = [];
      const push = function (id, rotulo, valor, trecho, confianca) {
        campos.push({
          id: id,
          rotulo: rotulo,
          valor: valor || '',
          original: valor || '',
          trecho: trecho || '',
          confianca: confianca || 'baixa',
          estado: 'automatico'   // automatico | corrigido | confirmado | rejeitado
        });
      };

      /* Tipo de documento — procura pistas no início do texto */
      let tipo = '';
      const cabeca = t.slice(0, 600);
      for (let i = 0; i < TIPOS.length; i++) {
        if (TIPOS[i][0].test(cabeca)) { tipo = TIPOS[i][1]; break; }
      }
      push('tipo', 'Tipo de documento', tipo,
        tipo ? primeiroTrecho(cabeca, TIPOS.filter(function (x) { return x[1] === tipo; })[0][0]) : '',
        tipo ? 'media' : 'baixa');

      /* Nome do paciente */
      const mPac = t.match(/(?:paciente|nome\s+do\s+paciente|sr\.?\(?a?\)?)\s*[:\-]\s*([A-ZÁÉÍÓÚÂÊÔÃÕÇ][^\n]{2,70})/i);
      push('paciente', 'Nome do paciente', mPac ? limpar(mPac[1]) : '',
        mPac ? limpar(mPac[0]) : '', mPac ? 'media' : 'baixa');

      /* Data do documento — primeira data encontrada */
      const datas = t.match(/\b\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4}\b/g) || [];
      push('data', 'Data do documento', datas[0] || '',
        datas[0] || '', datas[0] ? 'alta' : 'baixa');

      /* Validade */
      const mVal = t.match(/(?:validade|v[áa]lido\s+at[ée])\s*[:\-]?\s*([^\n]{0,60})/i);
      push('validade', 'Validade', mVal ? limpar(mVal[1]) : '',
        mVal ? limpar(mVal[0]) : '', mVal ? 'media' : 'baixa');

      /* Medicamentos — linhas com indício de fármaco */
      const linhas = t.split('\n').map(limpar).filter(Boolean);
      const meds = linhas.filter(function (l) {
        return /\b\d+\s?(mg|ml|mcg|g|ui|gotas?|comprimidos?|c[áa]psulas?|ampolas?)\b/i.test(l) && l.length < 140;
      }).slice(0, 8);
      push('medicamentos', 'Medicamentos', meds.join('\n'),
        meds.join(' | ').slice(0, 220), meds.length ? 'media' : 'baixa');

      /* Dosagens */
      const dosagens = Array.from(new Set((t.match(/\b\d+([.,]\d+)?\s?(mg|ml|mcg|g|UI)\b/gi) || [])
        .map(function (s) { return s.trim(); }))).slice(0, 12);
      push('dosagens', 'Dosagens identificadas', dosagens.join(', '),
        dosagens.join(', '), dosagens.length ? 'media' : 'baixa');

      /* Orientações e observações */
      const ori = linhas.filter(function (l) {
        return /^(observa|orienta|recomend|importante|aten[çc]|n[ãa]o\s)/i.test(l);
      }).slice(0, 8);
      push('orientacoes', 'Orientações e observações', ori.join('\n'),
        ori.join(' | ').slice(0, 220), ori.length ? 'media' : 'baixa');

      /* Informações médicas gerais — diagnóstico/hipótese/alergia */
      const mMed = t.match(/(?:diagn[óo]stico|hip[óo]tese|alergia|queixa)\s*[:\-]\s*([^\n]{2,120})/i);
      push('medicas', 'Informações médicas', mMed ? limpar(mMed[1]) : '',
        mMed ? limpar(mMed[0]) : '', mMed ? 'media' : 'baixa');

      return campos;
    },

    /* Junta os campos de vários documentos sem sobrescrever em silêncio. */
    consolidar(listaPorItem) {
      const mapa = {};
      const ordem = [];
      listaPorItem.forEach(function (lista) {
        (lista || []).forEach(function (c) {
          if (!mapa[c.id]) {
            mapa[c.id] = Object.assign({}, c, { fontes: 1 });
            ordem.push(c.id);
          } else {
            const atual = mapa[c.id];
            atual.fontes++;
            if (!atual.valor && c.valor) {
              atual.valor = c.valor;
              atual.original = c.original;
              atual.trecho = c.trecho;
              atual.confianca = c.confianca;
            } else if (c.valor && c.valor !== atual.valor && atual.valor.indexOf(c.valor) === -1) {
              atual.valor = atual.valor + '\n' + c.valor;
              atual.trecho = (atual.trecho ? atual.trecho + ' | ' : '') + c.trecho;
            }
          }
        });
      });
      return ordem.map(function (id) { return mapa[id]; });
    }
  };
})();
