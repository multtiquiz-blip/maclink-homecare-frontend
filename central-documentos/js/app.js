/* MACLINK HOMECARE — Central de Documentos
   app.js — orquestração das 4 etapas */
(function () {
  'use strict';
  const MLCD = window.MLCD;
  const st = MLCD.state;

  const $ = function (id) { return document.getElementById(id); };

  let campos = [];
  let pdfBlob = null;
  let pdfUrl = null;

  const app = MLCD.app = {

    aviso(msg, tipo) {
      const alvos = { 1: 'aviso1', 2: 'aviso2', 3: 'aviso3', 4: 'aviso4' };
      const el = $(alvos[st.etapa]);
      if (!el) return;
      el.className = 'nt ' + (tipo || 'i');
      el.textContent = msg;
    },

    irPara(n) {
      st.etapa = n;
      document.querySelectorAll('#passos button').forEach(function (b) {
        b.classList.toggle('on', Number(b.dataset.etapa) === n);
      });
      document.querySelectorAll('section.et').forEach(function (s) {
        s.classList.toggle('on', Number(s.dataset.etapa) === n);
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      app.atualizar();
    },

    atualizar() {
      $('btnReconhecer').disabled = st.itens.length === 0;

      const prontos = st.itens.filter(function (i) { return i.status === 'pronto'; });
      $('btnConf').disabled = prontos.length === 0;

      const pend = MLCD.conferencia.pendencias(campos);
      $('btnPdf').disabled = campos.length > 0 && pend.length > 0;
      if (campos.length && pend.length) {
        $('aviso3').className = 'nt a';
        $('aviso3').textContent = pend.length + ' campo(s) ainda sem decisão. Confirme ou rejeite cada um.';
      } else if (campos.length) {
        $('aviso3').className = 'nt o';
        $('aviso3').textContent = 'Todos os campos preenchidos têm decisão registrada.';
      }

      $('btnBaixar').disabled = !pdfBlob;
    },

    renderReconhecimento() {
      const alvo = $('recLista');
      if (!st.itens.length) { alvo.innerHTML = '<div class="vazio">Nada para reconhecer.</div>'; return; }
      alvo.innerHTML = st.itens.map(function (it) {
        const rot = { aguardando: 'Aguardando', processando: 'Reconhecendo…', pronto: 'Reconhecido', erro: 'Erro' }[it.status];
        const cor = it.status === 'pronto' ? 'o' : it.status === 'erro' ? 'd' : 'a';
        return '<div class="doc"><div class="info"><b>' + MLCD.util.escapar(it.nome) + '</b>' +
          '<span class="tg2 ' + cor + '">' + rot + '</span>' +
          (it.erro ? '<span style="color:#A31C15;display:block;font-size:15px">' + MLCD.util.escapar(it.erro) + '</span>' : '') +
          (it.confianca != null ? '<span style="display:block;font-size:15px">Confiança média do OCR: ' + it.confianca + '%</span>' : '') +
          '<div class="prog"><i style="width:' + (it.progresso || 0) + '%"></i></div>' +
          '</div></div>';
      }).join('');
    }
  };

  /* ---------- relógio ---------- */
  function relogio() {
    const d = new Date();
    $('relogio').textContent = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    $('relDia').textContent = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }

  /* ---------- inicialização ---------- */
  document.addEventListener('DOMContentLoaded', function () {
    relogio();
    setInterval(relogio, 20000);

    document.querySelectorAll('#passos button').forEach(function (b) {
      b.addEventListener('click', function () { app.irPara(Number(b.dataset.etapa)); });
    });
    document.querySelectorAll('[data-etapa-voltar]').forEach(function (b) {
      b.addEventListener('click', function () { app.irPara(Number(b.dataset.etapaVoltar)); });
    });

    /* ETAPA 1 */
    $('btnArquivo').addEventListener('click', function () { $('arqInput').click(); });
    $('arqInput').addEventListener('change', function (ev) {
      MLCD.captura.adicionarArquivos(ev.target.files);
      ev.target.value = '';
    });
    $('btnCamera').addEventListener('click', function () { MLCD.captura.abrirCamera(); });
    $('btnFecharCam').addEventListener('click', function () { MLCD.captura.fecharCamera(); });
    $('btnCapturar').addEventListener('click', function () { MLCD.captura.capturar(); });

    $('listaDocs').addEventListener('click', function (ev) {
      const b = ev.target.closest('button[data-acao="remover"]');
      if (b) MLCD.captura.remover(b.dataset.id);
    });

    $('btnReconhecer').addEventListener('click', async function () {
      if (!st.itens.length) return;
      app.irPara(2);
      app.aviso('Carregando modelo de português. Na primeira vez pode levar alguns segundos.', 'i');
      app.renderReconhecimento();

      const r = await MLCD.reconhecimento.reconhecerTodos(st.itens, function () {
        app.renderReconhecimento();
      });
      app.renderReconhecimento();

      const prontos = r.filter(function (i) { return i.status === 'pronto'; });
      if (!prontos.length) {
        app.aviso('Nenhum texto foi reconhecido. Verifique a qualidade da foto ou tente outro arquivo.', 'd');
        app.atualizar();
        return;
      }

      const porItem = prontos.map(function (i) { return MLCD.interpretacao.extrair(i.texto, i.nome); });
      campos = MLCD.interpretacao.consolidar(porItem);

      MLCD.conferencia.render($('campos'), campos);
      MLCD.conferencia.ligar($('campos'), campos);
      MLCD.conferencia.onChange = function () { app.atualizar(); };

      app.aviso('Reconhecimento concluído em ' + prontos.length + ' documento(s). Nada foi confirmado ainda.', 'o');
      app.irPara(3);
    });

    /* ETAPA 3 */
    $('btnConfTodos').addEventListener('click', function () {
      const n = MLCD.conferencia.confirmarTodosPreenchidos(campos);
      MLCD.conferencia.render($('campos'), campos);
      app.aviso(n + ' campo(s) preenchidos foram marcados como confirmados. Revise os que ficaram em branco.', 'o');
      app.atualizar();
    });

    $('btnOrigem').addEventListener('click', async function () {
      const wrap = $('origemWrap');
      if (!wrap.classList.contains('hide')) { wrap.classList.add('hide'); return; }
      const alvo = $('origemImg');
      alvo.innerHTML = '<div class="vazio">Carregando documento original…</div>';
      wrap.classList.remove('hide');
      try {
        const item = st.itens.find(function (i) { return i.status === 'pronto'; });
        const paginas = await MLCD.reconhecimento.previewOriginal(item);
        alvo.innerHTML = paginas.map(function (u) { return '<img src="' + u + '" alt="Documento original">'; }).join('');
      } catch (e) {
        alvo.innerHTML = '<div class="vazio">Não foi possível exibir o original: ' +
          MLCD.util.escapar(e.message || e) + '</div>';
      }
    });

    $('btnPdf').addEventListener('click', function () {
      if (MLCD.conferencia.pendencias(campos).length) {
        app.aviso('Ainda há campos sem decisão.', 'a');
        return;
      }
      app.irPara(4);
    });

    /* ETAPA 4 */
    $('btnGerar').addEventListener('click', function () {
      const emitente = $('emitente').value.trim();
      if (!emitente) {
        app.aviso('Informe quem está emitindo o documento.', 'a');
        $('emitente').focus();
        return;
      }
      st.emitente = emitente;

      const selecionados = MLCD.conferencia.selecionados(campos);
      const textoOcr = st.itens.filter(function (i) { return i.texto; })
        .map(function (i) { return i.nome + ':\n' + i.texto; }).join('\n\n');

      pdfBlob = MLCD.gerador.montar({
        emitente: emitente,
        campos: selecionados,
        textoOcr: textoOcr,
        origens: st.itens.map(function (i) { return i.nome; })
      });

      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
      pdfUrl = URL.createObjectURL(pdfBlob);
      $('previa').src = pdfUrl;
      $('previaWrap').classList.remove('hide');
      app.aviso('PDF gerado com ' + selecionados.length + ' campo(s) confirmado(s). Use Baixar PDF.', 'o');
      app.atualizar();
    });

    $('btnBaixar').addEventListener('click', function () {
      if (!pdfBlob) return;
      const d = new Date();
      const nome = 'MacLink_Documento_' + d.getFullYear() +
        String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0') +
        '_' + String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0') + '.pdf';
      MLCD.gerador.baixar(pdfBlob, nome);
      app.aviso('Download iniciado: ' + nome, 'o');
    });

    app.atualizar();
  });
})();
