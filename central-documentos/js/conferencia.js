/* MACLINK HOMECARE — Central de Documentos
   conferencia.js — conferência humana com estados rastreáveis.
   Estados: automatico -> corrigido -> confirmado | rejeitado
   O valor original do OCR NUNCA é sobrescrito: fica em campo.original. */
(function () {
  'use strict';
  const MLCD = window.MLCD = window.MLCD || {};
  const esc = function (s) { return MLCD.util.escapar(s); };

  const ROTULO_ESTADO = {
    automatico: { txt: 'Reconhecido — não conferido', cls: 'a' },
    corrigido: { txt: 'Corrigido por você', cls: 'i' },
    confirmado: { txt: 'Confirmado', cls: 'o' },
    rejeitado: { txt: 'Rejeitado', cls: 'd' }
  };

  const conferencia = MLCD.conferencia = {
    onChange: null,

    render(container, campos) {
      if (!campos || !campos.length) {
        container.innerHTML = '<div class="vazio">Nenhum campo foi identificado no texto reconhecido. ' +
          'Você pode voltar e tentar outro documento.</div>';
        return;
      }
      container.innerHTML = campos.map(function (c) {
        const r = ROTULO_ESTADO[c.estado] || ROTULO_ESTADO.automatico;
        const ehLongo = (c.valor || '').length > 60 || (c.valor || '').indexOf('\n') >= 0;
        const entrada = ehLongo
          ? '<textarea class="cp" data-campo="' + c.id + '">' + esc(c.valor) + '</textarea>'
          : '<input class="cp" data-campo="' + c.id + '" value="' + esc(c.valor) + '">';
        const trecho = c.trecho
          ? '<div class="trecho"><b>Trecho de origem:</b> “' + esc(c.trecho) + '”</div>'
          : '<div class="trecho"><b>Trecho de origem:</b> não localizado no texto — campo em branco.</div>';
        return '<div class="campo" data-id="' + c.id + '" data-estado="' + c.estado + '">' +
          '<div class="campo-top"><b>' + esc(c.rotulo) + '</b>' +
          '<span class="tg2 ' + r.cls + '">' + r.txt + '</span></div>' +
          entrada + trecho +
          '<div class="acoes">' +
          '<button class="ok" data-acao="confirmar" data-id="' + c.id + '">Confirmar</button>' +
          '<button class="no" data-acao="rejeitar" data-id="' + c.id + '">Rejeitar</button>' +
          '<button data-acao="restaurar" data-id="' + c.id + '">Restaurar original</button>' +
          '</div></div>';
      }).join('');
    },

    ligar(container, campos) {
      container.addEventListener('input', function (ev) {
        const alvo = ev.target.closest('[data-campo]');
        if (!alvo) return;
        const c = campos.find(function (x) { return x.id === alvo.dataset.campo; });
        if (!c) return;
        c.valor = alvo.value;
        if (c.estado !== 'rejeitado') {
          c.estado = (c.valor === c.original) ? 'automatico' : 'corrigido';
        }
        atualizarCartao(container, c);
        if (conferencia.onChange) conferencia.onChange();
      });

      container.addEventListener('click', function (ev) {
        const btn = ev.target.closest('button[data-acao]');
        if (!btn) return;
        const c = campos.find(function (x) { return x.id === btn.dataset.id; });
        if (!c) return;
        if (btn.dataset.acao === 'confirmar') {
          if (!c.valor.trim()) {
            MLCD.app.aviso('Campo vazio não pode ser confirmado. Preencha, ou use Rejeitar.', 'a');
            return;
          }
          c.estado = (c.valor === c.original) ? 'confirmado' : 'confirmado';
          c.confirmadoDe = (c.valor === c.original) ? 'texto reconhecido' : 'texto corrigido';
        } else if (btn.dataset.acao === 'rejeitar') {
          c.estado = 'rejeitado';
        } else if (btn.dataset.acao === 'restaurar') {
          c.valor = c.original;
          c.estado = 'automatico';
          const el = container.querySelector('[data-campo="' + c.id + '"]');
          if (el) el.value = c.valor;
        }
        atualizarCartao(container, c);
        if (conferencia.onChange) conferencia.onChange();
      });
    },

    confirmarTodosPreenchidos(campos) {
      let n = 0;
      campos.forEach(function (c) {
        if (c.valor.trim() && c.estado !== 'rejeitado') {
          c.estado = 'confirmado';
          n++;
        }
      });
      return n;
    },

    pendencias(campos) {
      return campos.filter(function (c) {
        return c.valor.trim() && (c.estado === 'automatico' || c.estado === 'corrigido');
      });
    },

    /* Campos que vão efetivamente para o PDF */
    selecionados(campos) {
      return campos.filter(function (c) { return c.estado === 'confirmado' && c.valor.trim(); });
    }
  };

  function atualizarCartao(container, c) {
    const cartao = container.querySelector('.campo[data-id="' + c.id + '"]');
    if (!cartao) return;
    const r = ROTULO_ESTADO[c.estado] || ROTULO_ESTADO.automatico;
    cartao.dataset.estado = c.estado;
    const chip = cartao.querySelector('.tg2');
    chip.className = 'tg2 ' + r.cls;
    chip.textContent = r.txt;
  }
})();
