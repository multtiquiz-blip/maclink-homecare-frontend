/* MACLINK HOMECARE — Central de Documentos
   reconhecimento.js — OCR (Tesseract.js) + rasterização de PDF (pdf.js)
   OCR roda 100% no navegador (WebAssembly). Nenhuma imagem sai do aparelho. */
(function () {
  'use strict';
  const MLCD = window.MLCD = window.MLCD || {};
  const st = MLCD.state;

  const CDN_TESS = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.0/dist/tesseract.min.js';
  const CDN_PDF = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js';
  const CDN_PDF_WORKER = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
  const LOCAL_PDF_WORKER = 'js/vendor/pdf.worker.min.js';

  function carregarScript(url) {
    return new Promise(function (res, rej) {
      const s = document.createElement('script');
      s.src = url;
      s.async = true;
      s.onload = function () { res(); };
      s.onerror = function () { rej(new Error('Falha ao carregar ' + url)); };
      document.head.appendChild(s);
    });
  }

  let _worker = null;
  let _pdfjs = null;

  async function obterWorker(onLog) {
    if (_worker) return _worker;
    if (!window.Tesseract) await carregarScript(CDN_TESS);
    if (!window.Tesseract) throw new Error('Tesseract.js não disponível.');
    _worker = await window.Tesseract.createWorker('por', 1, {
      logger: function (m) { if (onLog) onLog(m); }
    });
    return _worker;
  }

  async function obterPdfJs() {
    if (_pdfjs) return _pdfjs;
    if (!window.pdfjsLib) await carregarScript(CDN_PDF);
    if (!window.pdfjsLib) throw new Error('pdf.js não disponível.');

    // Tenta worker local (rápido, mesmo domínio). Se não existir, usa CDN.
    let workerSrc = LOCAL_PDF_WORKER;
    try {
      const res = await fetch(LOCAL_PDF_WORKER, { method: 'HEAD' });
      if (!res.ok) workerSrc = CDN_PDF_WORKER;
    } catch (e) {
      workerSrc = CDN_PDF_WORKER;
    }
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(workerSrc, location.href).href;
    _pdfjs = window.pdfjsLib;
    return _pdfjs;
  }

  async function paginasDePdf(file) {
    const lib = await obterPdfJs();
    const buffer = await file.arrayBuffer();
    const pdf = await lib.getDocument({ data: buffer }).promise;
    const total = Math.min(pdf.numPages, 3);
    const paginas = [];
    for (let n = 1; n <= total; n++) {
      const page = await pdf.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const escala = Math.min(2.2, 1600 / base.width);
      const vp = page.getViewport({ scale: escala });
      const cv = document.createElement('canvas');
      cv.width = Math.round(vp.width);
      cv.height = Math.round(vp.height);
      await page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
      paginas.push(cv.toDataURL('image/png'));
    }
    return paginas;
  }

  async function dataUrlDeItem(item) {
    if (item.tipo === 'imagem') {
      return await new Promise(function (res, rej) {
        const fr = new FileReader();
        fr.onload = function () { res(fr.result); };
        fr.onerror = function () { rej(new Error('Falha ao ler a imagem.')); };
        fr.readAsDataURL(item.arquivo);
      });
    }
    const paginas = await paginasDePdf(item.arquivo);
    if (!paginas.length) throw new Error('PDF sem páginas legíveis.');
    return paginas;
  }

  MLCD.reconhecimento = {
    async reconhecerTodos(itens, aoAtualizar) {
      const resultados = [];
      for (let i = 0; i < itens.length; i++) {
        const item = itens[i];
        item.status = 'processando';
        item.progresso = 0;
        aoAtualizar();
        try {
          const fonte = await dataUrlDeItem(item);
          const fontes = Array.isArray(fonte) ? fonte : [fonte];
          const worker = await obterWorker(function (m) {
            if (m && m.status === 'recognizing text') {
              item.progresso = Math.round((m.progress || 0) * 100);
              aoAtualizar();
            }
          });
          const textos = [];
          let somaConf = 0, nConf = 0;
          for (let p = 0; p < fontes.length; p++) {
            const r = await worker.recognize(fontes[p]);
            textos.push((r.data && r.data.text) || '');
            if (r.data && typeof r.data.confidence === 'number') {
              somaConf += r.data.confidence;
              nConf++;
            }
            item.progresso = Math.round(((p + 1) / fontes.length) * 100);
            aoAtualizar();
          }
          item.texto = textos.join('\n\n').trim();
          item.confianca = nConf ? Math.round(somaConf / nConf) : null;
          item.status = item.texto ? 'pronto' : 'erro';
          item.erro = item.texto ? null : 'Nenhum texto legível encontrado.';
        } catch (e) {
          item.status = 'erro';
          item.erro = (e && e.message) ? e.message : String(e);
        }
        resultados.push(item);
        aoAtualizar();
      }
      return resultados;
    },

    async encerrar() {
      if (_worker) {
        try { await _worker.terminate(); } catch (e) { /* ignore */ }
        _worker = null;
      }
    },

    async previewOriginal(item) {
      if (item.tipo === 'imagem' && item.url) return [item.url];
      return await paginasDePdf(item.arquivo);
    }
  };
})();
