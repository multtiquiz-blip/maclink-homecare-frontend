/* MACLINK HOMECARE — Central de Documentos
   captura.js — entrada de arquivos, câmera e pré-visualização */
(function () {
  'use strict';
  const MLCD = window.MLCD = window.MLCD || {};
  const st = MLCD.state = MLCD.state || { itens: [], campos: [], emitente: '', etapa: 1, previaUrl: null };

  function uid() { return 'doc_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7); }

  const captura = MLCD.captura = {
    stream: null,

    adicionarArquivos(files) {
      const arr = Array.from(files || []);
      if (!arr.length) return;
      arr.forEach(function (file) {
        const ehPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
        const ehImg = /^image\//.test(file.type);
        if (!ehPdf && !ehImg) {
          MLCD.app.aviso('Arquivo ignorado: ' + file.name + ' (use imagem ou PDF).', 'a');
          return;
        }
        st.itens.push({
          id: uid(),
          nome: file.name || (ehPdf ? 'documento.pdf' : 'foto.jpg'),
          tipo: ehPdf ? 'pdf' : 'imagem',
          arquivo: file,
          url: ehImg ? URL.createObjectURL(file) : null,
          status: 'aguardando',   // aguardando | processando | pronto | erro
          progresso: 0,
          texto: '',
          confianca: null,
          erro: null
        });
      });
      captura.render();
      MLCD.app.atualizar();
    },

    remover(id) {
      const i = st.itens.findIndex(function (x) { return x.id === id; });
      if (i < 0) return;
      const item = st.itens[i];
      if (item.url) URL.revokeObjectURL(item.url);
      st.itens.splice(i, 1);
      captura.render();
      MLCD.app.atualizar();
    },

    async abrirCamera() {
      const wrap = document.getElementById('camWrap');
      const video = document.getElementById('camVideo');
      try {
        captura.stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 } },
          audio: false
        });
        video.srcObject = captura.stream;
        wrap.classList.remove('hide');
        MLCD.app.aviso('Câmera aberta. Enquadre o documento inteiro, com boa luz.', 'i');
      } catch (e) {
        MLCD.app.aviso('Não foi possível abrir a câmera: ' + (e && e.message ? e.message : e) +
          '. A câmera exige HTTPS ou localhost e permissão do navegador.', 'd');
      }
    },

    fecharCamera() {
      if (captura.stream) {
        captura.stream.getTracks().forEach(function (t) { t.stop(); });
        captura.stream = null;
      }
      document.getElementById('camVideo').srcObject = null;
      document.getElementById('camWrap').classList.add('hide');
    },

    capturar() {
      const video = document.getElementById('camVideo');
      if (!video || !video.videoWidth) {
        MLCD.app.aviso('A câmera ainda não está pronta.', 'a');
        return;
      }
      const cv = document.createElement('canvas');
      cv.width = video.videoWidth;
      cv.height = video.videoHeight;
      cv.getContext('2d').drawImage(video, 0, 0);
      cv.toBlob(function (blob) {
        if (!blob) { MLCD.app.aviso('Falha ao capturar a imagem.', 'd'); return; }
        const file = new File([blob], 'foto_' + Date.now() + '.jpg', { type: 'image/jpeg' });
        captura.adicionarArquivos([file]);
        captura.fecharCamera();
      }, 'image/jpeg', 0.92);
    },

    render() {
      const alvo = document.getElementById('listaDocs');
      if (!alvo) return;
      if (!st.itens.length) {
        alvo.innerHTML = '<div class="vazio">Nenhum documento selecionado ainda.</div>';
        return;
      }
      alvo.innerHTML = st.itens.map(function (it) {
        const thumb = it.tipo === 'imagem' && it.url
          ? '<img src="' + it.url + '" alt="">'
          : '<span class="ico"><svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg></span>';
        const rotulo = it.tipo === 'pdf' ? 'PDF' : 'Imagem';
        return '<div class="doc" data-id="' + it.id + '">' + thumb +
          '<div class="info"><b>' + escapar(it.nome) + '</b><span>' + rotulo + ' · ' + rotuloStatus(it.status) + '</span></div>' +
          '<div class="acoes">' +
          '<button class="dg" data-acao="remover" data-id="' + it.id + '">Remover</button>' +
          '</div></div>';
      }).join('');
    }
  };

  function rotuloStatus(s) {
    return ({ aguardando: 'aguardando', processando: 'processando', pronto: 'reconhecido', erro: 'erro' })[s] || s;
  }
  function escapar(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  MLCD.util = MLCD.util || {};
  MLCD.util.escapar = escapar;
})();
