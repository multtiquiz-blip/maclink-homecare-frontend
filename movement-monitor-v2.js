/* MacLink HomeCare · MovementMonitorV2 v2.1.1
 * Modulo independente de analise temporal de keypoints.
 * NAO conhece TensorFlow, nao toca DOM, nao abre camera, nao faz OCR.
 * NAO altera MoveNet, model.json, shards, teste-movenet.html nem movement-monitor.js.
 * PRINCIPIO: sinaliza necessidade de verificacao. Nunca confirma queda.
 * Emergencia automatica nao existe neste codigo.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.MovementMonitorV2 = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  var VERSAO = "2.1.1", SCHEMA = "maclink.homecare.event.v1";

  var KEYPOINTS = { nariz:0, olho_esq:1, olho_dir:2, orelha_esq:3, orelha_dir:4,
    ombro_esq:5, ombro_dir:6, cotovelo_esq:7, cotovelo_dir:8, pulso_esq:9, pulso_dir:10,
    quadril_esq:11, quadril_dir:12, joelho_esq:13, joelho_dir:14, tornozelo_esq:15, tornozelo_dir:16 };

  var CONTRATO = {
    entrada:{
      formato:"{ ts:number(ms), keypoints:Array(17) de [y,x,score], width:number, height:number, mono?:number, wallTs?:number }",
      ts:"relogio de analise em ms; pode comecar em 0; ordem estritamente crescente exigida",
      mono:"opcional; relogio monotonicos explicito (ex.: performance.now). Nunca vira data de calendario",
      wallTs:"opcional; epoch ms real do evento. Unico campo que produz createdAt",
      keypoints:"17 pares [y,x,score]; y e x normalizados 0..1; score 0..1",
      width_height:"pixels reais; sem eles o angulo NAO e calculado",
      ordem:"tolerancia aceita jitter do relogio de origem, mas o relogio de calculo (mono) e sempre estritamente crescente",
      lacuna:"salto maior que janela.gap_maximo_ms inicia novo segmento" },
    saida:{
      estado:"0 normal | 1 observar | 2 solicitar verificacao humana",
      score:"soma ponderada dos seis sinais; nunca e probabilidade clinica",
      sinais:"cada sinal traz disponivel:boolean; sem dado o valor e null, nunca 0",
      indisponiveis:"lista de sinais sem dado suficiente",
      suprimidos:"sinais calculados e reportados, mas nao pontuados por postura inicial mantida",
      evento:"emitido apenas na transicao para estado 2, com cooldown",
      createdAt:"ISO somente se wallTs foi informado; caso contrario null",
      emergenciaAutomatica:"sempre false" },
    limites:["nao confirma queda","nao diagnostica","nao aciona emergencia",
      "nao escreve no historico clinico",
      "quadril_y_minimo e referencia configuravel, nao constante universal",
      "postura estavel desde o inicio nao gera alerta por sinais estaticos isolados"] };

  var PADRAO = {
    entrada:{ keypoints_esperados:17, exigir_dimensoes:false, tolerancia_ordem_ms:0, passo_mono_min_ms:1 },
    janela:{ frames_maximo:80, frames_minimo_para_decisao:8, tempo_maximo_segundos:20, gap_maximo_ms:2000 },
    confianca:{ keypoint_minimo:0.30, keypoints_minimos_por_frame:3, perda_tracking_frames_consecutivos:3, perda_tracking_entra_no_score:true },
    sinais:{
      direcao_quadril:{ peso:3, limiar_queda:0.04, limiar_estavel:0.02, amostras_minimas:3 },
      velocidade_queda_quadril:{ peso:2, limiar_suspeito:0.08, limiar_critico:0.15, janela_min_ms:500, amostras_minimas:3, deslocamento_minimo:0.03 },
      angulo_tronco:{ peso:2, limiar_atencao_graus:40, limiar_suspeito_graus:60, limiar_critico_graus:75, frames_minimos:3 },
      persistencia_angulo:{ peso:2, tempo_minimo_segundos:1.5, tempo_critico_segundos:2.5 },
      persistencia_baixa:{ peso:3, modo:"absoluto", quadril_y_minimo:0.60, offset_relativo:0.12, baseline_frames:12, tempo_minimo_segundos:2.0, tempo_critico_segundos:4.0 },
      perda_tracking:{ peso:1, frames_minimo:3, tempo_minimo_segundos:0.5 } },
    postura_estavel:{ habilitado:true, frames_iniciais:3 },
    classificacao:{ estagio_0_normal:{score_maximo:2}, estagio_1_observar:{score_minimo:3,score_maximo:5,acao:"nenhuma"},
      estagio_2_verificar:{score_minimo:6,acao:"solicitar_verificacao_cuidador"}, estagio_3_emergencia:{habilitado:false} },
    mensagens:{ estagio_2:"Por favor, verifique o idoso. Foi observada uma alteracao importante em sua movimentacao." },
    contexto:{ reduzir_score_se_quadril_sobe:true, fator_reducao_contexto_normal:0.5 },
    eventos:{ maximo_por_paciente:200, cooldown_ms:15000 } };

  function num(v,d){ var n=typeof v==="number"?v:parseFloat(v); return Number.isFinite(n)?n:d; }
  function isNum(v){ return typeof v==="number"&&Number.isFinite(v); }

  function clonar(o){ if(Array.isArray(o)) return o.map(clonar);
    if(o&&typeof o==="object"){ var r={},k; for(k in o) if(Object.prototype.hasOwnProperty.call(o,k)) r[k]=clonar(o[k]); return r; } return o; }

  function mesclar(base,extra){ var out=clonar(base),k; if(!extra||typeof extra!=="object") return out;
    for(k in extra){ if(!Object.prototype.hasOwnProperty.call(extra,k)) continue; var b=out[k],e=extra[k];
      if(b&&typeof b==="object"&&!Array.isArray(b)&&e&&typeof e==="object"&&!Array.isArray(e)) out[k]=mesclar(b,e);
      else if(e!==undefined&&e!==null) out[k]=clonar(e); } return out; }

  function mediana(a0){ if(!a0.length) return null; var a=a0.slice().sort(function(x,y){return x-y;});
    var m=Math.floor(a.length/2); return a.length%2?a[m]:(a[m-1]+a[m])/2; }

  function validarConfig(c){
    var av=[],e=c.entrada;
    if(e.keypoints_esperados!==17){ e.keypoints_esperados=17; av.push("keypoints_esperados fixado em 17 (contrato MoveNet SinglePose)"); }
    if(e.tolerancia_ordem_ms<0){ e.tolerancia_ordem_ms=0; av.push("tolerancia_ordem_ms negativa ajustada para 0"); }
    if(!(e.passo_mono_min_ms>0)){ e.passo_mono_min_ms=1; av.push("passo_mono_min_ms invalido; usando 1"); }
    var j=c.janela;
    if(j.frames_maximo<4){ j.frames_maximo=4; av.push("frames_maximo ajustado para 4"); }
    if(j.frames_minimo_para_decisao<2){ j.frames_minimo_para_decisao=2; av.push("frames_minimo_para_decisao ajustado para 2"); }
    if(j.frames_minimo_para_decisao>j.frames_maximo){ j.frames_minimo_para_decisao=j.frames_maximo; av.push("frames_minimo_para_decisao limitado ao maximo da janela"); }
    if(!(j.tempo_maximo_segundos>0)){ j.tempo_maximo_segundos=20; av.push("tempo_maximo_segundos invalido; usando 20"); }
    if(!(j.gap_maximo_ms>0)){ j.gap_maximo_ms=2000; av.push("gap_maximo_ms invalido; usando 2000"); }
    var cf=c.confianca;
    if(!(cf.keypoint_minimo>0&&cf.keypoint_minimo<1)){ cf.keypoint_minimo=0.30; av.push("keypoint_minimo fora de faixa; usando 0.30"); }
    if(cf.keypoints_minimos_por_frame<1) cf.keypoints_minimos_por_frame=1;
    if(cf.perda_tracking_frames_consecutivos<1) cf.perda_tracking_frames_consecutivos=1;
    var s=c.sinais;
    if(s.direcao_quadril.amostras_minimas<2){ s.direcao_quadril.amostras_minimas=2; av.push("direcao amostras_minimas ajustada para 2"); }
    var v=s.velocidade_queda_quadril;
    if(v.limiar_critico<v.limiar_suspeito){ var t=v.limiar_critico; v.limiar_critico=v.limiar_suspeito; v.limiar_suspeito=t; av.push("limiares de velocidade invertidos; reordenados"); }
    if(!(v.janela_min_ms>0)){ v.janela_min_ms=500; av.push("velocidade janela_min_ms invalida; usando 500"); }
    if(v.amostras_minimas<2){ v.amostras_minimas=2; av.push("velocidade amostras_minimas ajustada para 2"); }
    if(!(v.deslocamento_minimo>0)){ v.deslocamento_minimo=0.03; av.push("velocidade deslocamento_minimo invalido; usando 0.03"); }
    var a=s.angulo_tronco;
    if(a.limiar_critico_graus<a.limiar_suspeito_graus){ a.limiar_critico_graus=a.limiar_suspeito_graus; av.push("limiar critico de angulo abaixo do suspeito; igualado"); }
    if(a.frames_minimos<2){ a.frames_minimos=2; av.push("angulo frames_minimos ajustado para 2 (evita inclinacao isolada)"); }
    var pb=s.persistencia_baixa;
    if(pb.modo!=="absoluto"&&pb.modo!=="relativo_baseline"){ pb.modo="absoluto"; av.push("persistencia_baixa.modo invalido; usando absoluto"); }
    if(!(pb.quadril_y_minimo>0&&pb.quadril_y_minimo<1)){ pb.quadril_y_minimo=0.60; av.push("quadril_y_minimo fora de faixa; usando 0.60"); }
    if(pb.baseline_frames<3){ pb.baseline_frames=3; av.push("baseline_frames ajustado para 3"); }
    if(pb.tempo_critico_segundos<pb.tempo_minimo_segundos){ pb.tempo_critico_segundos=pb.tempo_minimo_segundos; av.push("persistencia baixa: critico igualado ao minimo"); }
    var pa=s.persistencia_angulo;
    if(pa.tempo_critico_segundos<pa.tempo_minimo_segundos){ pa.tempo_critico_segundos=pa.tempo_minimo_segundos; av.push("persistencia angulo: critico igualado ao minimo"); }
    var pe=c.postura_estavel;
    if(typeof pe.habilitado!=="boolean"){ pe.habilitado=true; av.push("postura_estavel.habilitado invalido; usando true"); }
    if(pe.frames_iniciais<2){ pe.frames_iniciais=2; av.push("postura_estavel.frames_iniciais ajustado para 2"); }
    var cl=c.classificacao;
    if(cl.estagio_2_verificar.score_minimo<=cl.estagio_1_observar.score_minimo){ cl.estagio_2_verificar.score_minimo=cl.estagio_1_observar.score_minimo+1; av.push("estagio 2 precisava ser maior que estagio 1; ajustado"); }
    cl.estagio_3_emergencia.habilitado=false;
    var f=c.contexto.fator_reducao_contexto_normal;
    if(!(f>0&&f<=1)){ c.contexto.fator_reducao_contexto_normal=0.5; av.push("fator de reducao invalido; usando 0.5"); }
    if(!(c.eventos.cooldown_ms>=0)){ c.eventos.cooldown_ms=15000; av.push("cooldown_ms invalido; usando 15000"); }
    if(c.eventos.maximo_por_paciente<1) c.eventos.maximo_por_paciente=1;
    return av; }

  function validarFrame(frame,cfg){
    if(!frame||typeof frame!=="object"||Array.isArray(frame)) return {ok:false,motivo:"frame_nao_objeto"};
    if(!isNum(frame.ts)) return {ok:false,motivo:"timestamp_invalido"};
    var kps=frame.keypoints;
    if(!Array.isArray(kps)) return {ok:false,motivo:"keypoints_nao_array"};
    if(kps.length!==cfg.entrada.keypoints_esperados) return {ok:false,motivo:"quantidade_keypoints_invalida"};
    var i,k;
    for(i=0;i<kps.length;i++){ k=kps[i];
      if(!Array.isArray(k)||k.length<3) return {ok:false,motivo:"keypoint_malformado"};
      if(!isNum(k[0])||!isNum(k[1])||!isNum(k[2])) return {ok:false,motivo:"keypoint_nao_numerico"};
      if(k[2]<0||k[2]>1) return {ok:false,motivo:"score_fora_de_faixa"}; }
    var w=frame.width,h=frame.height,dims=isNum(w)&&isNum(h)&&w>0&&h>0;
    if(!dims&&cfg.entrada.exigir_dimensoes) return {ok:false,motivo:"dimensoes_ausentes"};
    return {ok:true,dimensoesValidas:dims}; }

  function kpValido(kp,min){ return !!kp&&isNum(kp[0])&&isNum(kp[1])&&num(kp[2],0)>=min; }

  function contarValidos(kps,min){ var n=0,i; for(i=0;i<kps.length;i++) if(kpValido(kps[i],min)) n++; return n; }

  function medioPar(kps,i1,i2,eixo,min){ var a=kps[i1],b=kps[i2],va=kpValido(a,min),vb=kpValido(b,min);
    if(va&&vb) return (a[eixo]+b[eixo])/2; if(va) return a[eixo]; if(vb) return b[eixo]; return null; }

  function quadrilY(kps,min){ return medioPar(kps,KEYPOINTS.quadril_esq,KEYPOINTS.quadril_dir,0,min); }

  /* Angulo do tronco a partir da vertical, em graus.
   * MoveNet normaliza y e x separadamente: sem voltar a pixels o angulo e falso.
   * Sem dimensoes validas retorna null — nunca substitui por 1x1. */
  function anguloTronco(kps,w,h,min){
    if(!(isNum(w)&&isNum(h)&&w>0&&h>0)) return null;
    var oy=medioPar(kps,KEYPOINTS.ombro_esq,KEYPOINTS.ombro_dir,0,min);
    var ox=medioPar(kps,KEYPOINTS.ombro_esq,KEYPOINTS.ombro_dir,1,min);
    var qy=medioPar(kps,KEYPOINTS.quadril_esq,KEYPOINTS.quadril_dir,0,min);
    var qx=medioPar(kps,KEYPOINTS.quadril_esq,KEYPOINTS.quadril_dir,1,min);
    if(oy===null||ox===null||qy===null||qx===null) return null;
    var dx=(qx-ox)*w,dy=(qy-oy)*h;
    if(dx===0&&dy===0) return null;
    return Math.atan2(dx,dy)*180/Math.PI; }

  function normalizarFrame(frame,cfg,val,mono){
    var min=cfg.confianca.keypoint_minimo,kps=frame.keypoints;
    var w=val.dimensoesValidas?frame.width:null,h=val.dimensoesValidas?frame.height:null;
    var validos=contarValidos(kps,min);
    return { ts:frame.ts, mono:mono, wallTs:isNum(frame.wallTs)?frame.wallTs:null,
      keypoints:kps, width:w, height:h, dimensoesValidas:val.dimensoesValidas,
      validos:validos, quadrilY:quadrilY(kps,min), angulo:anguloTronco(kps,w,h,min),
      rastreavel:validos>=cfg.confianca.keypoints_minimos_por_frame }; }

  /* SINAL 1 — direcao do quadril.
   * `valor` preservado (primeiro vs ultimo) para compatibilidade com a V2.1.0.
   * V2.1.1 acrescenta excursao interna e perfil: descida+retorno nao fica escondida. */
  function sinalDirecao(frames,cfg){
    var s=cfg.sinais.direcao_quadril,com=[],i;
    for(i=0;i<frames.length;i++) if(frames[i].quadrilY!==null) com.push(frames[i]);
    if(com.length<s.amostras_minimas) return {disponivel:false,valor:null,delta:null,n:com.length,
      motivo:"amostras_insuficientes",perfil:null,maiorQueda:null,maiorSubida:null,retornoAposQueda:null};
    var d=com[com.length-1].quadrilY-com[0].quadrilY,v;
    if(d>=s.limiar_queda) v="desce"; else if(d<=-s.limiar_queda) v="sobe";
    else if(Math.abs(d)<=s.limiar_estavel) v="estavel"; else v="oscila";
    var minY=com[0].quadrilY,maxY=com[0].quadrilY,queda=0,subida=0,idxQ=0,j;
    for(j=0;j<com.length;j++){ var y=com[j].quadrilY;
      if(y-minY>queda){ queda=y-minY; idxQ=j; }
      if(maxY-y>subida) subida=maxY-y;
      if(y<minY) minY=y; if(y>maxY) maxY=y; }
    var ret=0;
    for(j=idxQ+1;j<com.length;j++){ var r=com[idxQ].quadrilY-com[j].quadrilY; if(r>ret) ret=r; }
    var perfil;
    if(queda>=s.limiar_queda&&ret>=s.limiar_queda) perfil=(ret>=queda-s.limiar_estavel)?"descida_e_retorno":"descida_e_retorno_parcial";
    else if(queda>=s.limiar_queda) perfil="descida_sustentada";
    else if(subida>=s.limiar_queda) perfil="subida";
    else if(Math.abs(d)<=s.limiar_estavel) perfil="estavel";
    else perfil="oscilacao";
    return {disponivel:true,valor:v,delta:d,n:com.length,perfil:perfil,
      maiorQueda:queda,maiorSubida:subida,retornoAposQueda:ret}; }

  /* SINAL 2 — velocidade sustentada. Usa mono, nunca ts bruto. */
  function sinalVelocidade(frames,cfg){
    var s=cfg.sinais.velocidade_queda_quadril,com=[],i,k;
    for(i=0;i<frames.length;i++) if(frames[i].quadrilY!==null) com.push(frames[i]);
    if(com.length<s.amostras_minimas) return {disponivel:false,valor:null,n:com.length,motivo:"amostras_insuficientes"};
    var maior=null,jan=0;
    for(i=0;i<com.length;i++){ for(k=i+s.amostras_minimas-1;k<com.length;k++){
      var dtms=com[k].mono-com[i].mono; if(dtms<s.janela_min_ms) continue;
      var dy=com[k].quadrilY-com[i].quadrilY; if(dy<s.deslocamento_minimo) continue;
      var vv=dy/(dtms/1000); if(maior===null||vv>maior){ maior=vv; jan=dtms; } } }
    if(maior===null) return {disponivel:false,valor:null,n:com.length,motivo:"sem_janela_com_deslocamento_suficiente"};
    return {disponivel:true,valor:maior,janelaMs:jan,n:com.length}; }

  /* SINAL 3 — angulo sustentado. Pico isolado e reportado, nao pontua. */
  function sinalAngulo(frames,cfg){
    var s=cfg.sinais.angulo_tronco,com=[],i;
    for(i=0;i<frames.length;i++) if(frames[i].angulo!==null) com.push({mono:frames[i].mono,a:Math.abs(frames[i].angulo)});
    if(!com.length) return {disponivel:false,valor:null,pico:null,sustentado:null,n:0,motivo:"sem_angulo_calculavel"};
    var pico=0; for(i=0;i<com.length;i++) if(com[i].a>pico) pico=com[i].a;
    var melhor=null,ini=null,cnt=0;
    for(i=0;i<com.length;i++){
      if(com[i].a>=s.limiar_suspeito_graus){ if(ini===null){ ini=i; cnt=0; } cnt++;
        if(cnt>=s.frames_minimos){ var j; for(j=ini;j<=i;j++) if(melhor===null||com[j].a>melhor) melhor=com[j].a; } }
      else { ini=null; cnt=0; } }
    return {disponivel:true,valor:melhor,pico:pico,sustentado:melhor,n:com.length,corridaMinima:s.frames_minimos}; }

  function maiorSequencia(frames,pred){
    var melhor=null,ini=null,i,d;
    for(i=0;i<frames.length;i++){
      if(pred(frames[i])){ if(ini===null) ini=frames[i].mono; }
      else if(ini!==null){ d=(frames[i].mono-ini)/1000; if(melhor===null||d>melhor) melhor=d; ini=null; } }
    if(ini!==null&&frames.length){ d=(frames[frames.length-1].mono-ini)/1000; if(melhor===null||d>melhor) melhor=d; }
    return melhor; }

  /* SINAL 4 — persistencia do angulo. */
  function sinalPersistenciaAngulo(frames,cfg){
    var s=cfg.sinais.angulo_tronco,tem=false,i;
    for(i=0;i<frames.length;i++) if(frames[i].angulo!==null){ tem=true; break; }
    if(!tem) return {disponivel:false,valor:null,motivo:"sem_angulo_calculavel"};
    var seg=maiorSequencia(frames,function(f){ return f.angulo!==null&&Math.abs(f.angulo)>=s.limiar_suspeito_graus; });
    return {disponivel:true,valor:seg===null?0:seg}; }

  function referenciaQuadril(st,cfg){
    var pb=cfg.sinais.persistencia_baixa;
    if(pb.modo==="absoluto") return {modo:"absoluto",referencia:pb.quadril_y_minimo,baselinePronta:true,baseline:null};
    var b=st.baselineAmostras;
    if(b.length<pb.baseline_frames) return {modo:"relativo_baseline",referencia:null,baselinePronta:false,baseline:null,amostras:b.length};
    var med=mediana(b),ref=med+pb.offset_relativo; if(ref>0.98) ref=0.98;
    return {modo:"relativo_baseline",referencia:ref,baselinePronta:true,baseline:med,amostras:b.length}; }

  /* SINAL 5 — persistencia em posicao baixa. Referencia configuravel. */
  function sinalPersistenciaBaixa(frames,cfg,st){
    var r=referenciaQuadril(st,cfg);
    if(!r.baselinePronta||r.referencia===null) return {disponivel:false,valor:null,referencia:null,modo:r.modo,motivo:"baseline_insuficiente"};
    var tem=false,i; for(i=0;i<frames.length;i++) if(frames[i].quadrilY!==null){ tem=true; break; }
    if(!tem) return {disponivel:false,valor:null,referencia:r.referencia,modo:r.modo,motivo:"sem_quadril_observavel"};
    var ref=r.referencia;
    var seg=maiorSequencia(frames,function(f){ return f.quadrilY!==null&&f.quadrilY>=ref; });
    return {disponivel:true,valor:seg===null?0:seg,referencia:ref,modo:r.modo,baseline:r.baseline}; }

  /* SINAL 6 — perda de tracking. */
  function sinalPerdaTracking(frames,cfg){
    if(!frames.length) return {disponivel:false,valor:null,frames:0,segundos:null};
    var need=cfg.confianca.perda_tracking_frames_consecutivos,consec=0,maxC=0,ini=null,melhor=0,i,d;
    for(i=0;i<frames.length;i++){
      if(!frames[i].rastreavel){ consec++; if(ini===null) ini=frames[i].mono; if(consec>maxC) maxC=consec; }
      else { if(ini!==null){ d=(frames[i].mono-ini)/1000; if(d>melhor) melhor=d; ini=null; } consec=0; } }
    if(ini!==null){ d=(frames[frames.length-1].mono-ini)/1000; if(d>melhor) melhor=d; }
    return {disponivel:true,valor:maxC>=need&&melhor>=cfg.sinais.perda_tracking.tempo_minimo_segundos,frames:maxC,segundos:melhor}; }

  /* V2.1.1 — menor correcao para postura estavel.
   * Se a postura ja estava estabelecida no inicio da janela, se mantem no fim,
   * e nao houve excursao nem velocidade significativa, os sinais ESTATICOS
   * nao pontuam. Continuam calculados e reportados integralmente. */
  function posturaInicialMantida(frames,cfg,sd,sv,ref){
    var pe=cfg.postura_estavel;
    if(!pe.habilitado) return {ativo:false,motivo:"desabilitado"};
    var n=pe.frames_iniciais;
    if(frames.length<n*2) return {ativo:false,motivo:"janela_curta"};
    if(sd.disponivel&&(sd.valor==="desce"||sd.valor==="sobe")) return {ativo:false,motivo:"houve_deslocamento_liquido"};
    if(sd.disponivel&&sd.perfil&&sd.perfil!=="estavel"&&sd.perfil!=="oscilacao") return {ativo:false,motivo:"houve_excursao"};
    if(sv.disponivel&&sv.valor>=cfg.sinais.velocidade_queda_quadril.limiar_suspeito) return {ativo:false,motivo:"houve_velocidade"};
    var ang=[],hip=[],i;
    for(i=0;i<frames.length;i++){ if(frames[i].angulo!==null) ang.push(Math.abs(frames[i].angulo)); if(frames[i].quadrilY!==null) hip.push(frames[i].quadrilY); }
    var lim=cfg.sinais.angulo_tronco.limiar_suspeito_graus,angMant=false,hipMant=false;
    if(ang.length>=n*2){ var ai=true,af=true;
      for(i=0;i<n;i++){ if(ang[i]<lim) ai=false; if(ang[ang.length-n+i]<lim) af=false; }
      angMant=ai&&af; }
    if(ref!==null&&hip.length>=n*2){ var hi=true,hf=true;
      for(i=0;i<n;i++){ if(hip[i]<ref) hi=false; if(hip[hip.length-n+i]<ref) hf=false; }
      hipMant=hi&&hf; }
    if(!angMant&&!hipMant) return {ativo:false,motivo:"postura_nao_estabelecida_no_inicio"};
    return {ativo:true,motivo:"postura_inicial_mantida",anguloMantido:angMant,quadrilMantido:hipMant}; }

  function novoId(p){ return p+Date.now().toString(36)+Math.random().toString(36).slice(2,10); }

  var estados={},configGlobal=null,configAvisos=[],configFonte="padrao";
  function cfgAtual(){ return configGlobal||PADRAO; }

  function criarEstado(id,cfg){ return { patientId:String(id),cfg:cfg,frames:[],estado:0,score:0,
    eventos:[],ultimoEventoEm:null,ultimaAnalise:null,configAvisos:configAvisos.slice(),configFonte:configFonte,
    totalFrames:0,framesRejeitados:0,rejeicoes:{},ultimoTs:null,ultimoMono:null,segmentos:1,baselineAmostras:[] }; }

  function baseResultado(st){ return { ok:true,paciente:st.patientId,estado:0,score:0,motivos:[],
    sinais:{},indisponiveis:[],suprimidos:[],qualidade:null,aguardando:false,motivoEspera:null,
    frames:st.frames.length,janelaSegundos:0,evento:null,humanReviewRequired:false,
    emergenciaAutomatica:false,mensagem:null,configFonte:st.configFonte,monitorVersao:VERSAO }; }

  function montarEvento(st,est,score,motivos,out){
    var frames=st.frames,ult=frames[frames.length-1],sg=out.sinais;
    /* Nao converte relogio monotonicos em data de calendario. */
    var criado=null,fonteTempo="monotonico_sem_epoch";
    if(ult.wallTs!==null){ criado=new Date(ult.wallTs).toISOString(); fonteTempo="wallTs"; }
    return { schema:SCHEMA,id:novoId("ev"),patientId:st.patientId,
      createdAt:criado,
      clock:{ fonte:fonteTempo, mono:ult.mono, ts:ult.ts, wallTs:ult.wallTs, epochDisponivel:criado!==null },
      eventType:"movement_pattern_change",source:"movenet_keypoints",classification:"unclassified_suspected_event",
      description:"Alteracao temporal de postura observada por keypoints. Nao e diagnostico de queda.",
      observation:{ estado:est,score:score,motivos:motivos.slice(),
        direcaoQuadril:sg.direcao_quadril.valor,deltaQuadrilY:sg.direcao_quadril.delta,
        perfilMovimento:sg.direcao_quadril.perfil,maiorQueda:sg.direcao_quadril.maiorQueda,
        maiorSubida:sg.direcao_quadril.maiorSubida,retornoAposQueda:sg.direcao_quadril.retornoAposQueda,
        velocidadeSustentada:sg.velocidade_queda_quadril.valor,
        anguloSustentadoGraus:sg.angulo_tronco.sustentado,anguloPicoGraus:sg.angulo_tronco.pico,
        persistenciaAnguloSegundos:sg.persistencia_angulo.valor,persistenciaBaixaSegundos:sg.persistencia_baixa.valor,
        referenciaQuadril:sg.persistencia_baixa.referencia,modoReferenciaQuadril:sg.persistencia_baixa.modo,
        perdaTrackingFrames:sg.perda_tracking.frames,perdaTrackingSegundos:sg.perda_tracking.segundos,
        sinaisIndisponiveis:out.indisponiveis.slice(),sinaisSuprimidos:out.suprimidos.slice(),
        posturaInicialMantida:out.posturaInicialMantida||null,
        janelaSegundos:out.janelaSegundos,framesAnalisados:frames.length },
      evidence:{ keypointSource:"MoveNet SinglePose Lightning v4",keypointCount:17,
        framesSnapshot:frames.map(function(f){ return {ts:f.ts,mono:f.mono,quadrilY:f.quadrilY,angulo:f.angulo,validos:f.validos}; }),
        imagemArmazenada:false,audioArmazenado:false },
      confidence:null,monitorVersion:VERSAO,configFonte:st.configFonte,
      humanReviewRequired:true,reviewStatus:"pending",reviewedBy:null,reviewedAt:null,reviewNote:null,
      emergenciaAutomatica:false }; }

  function analisar(st){
    var cfg=st.cfg,frames=st.frames,out=baseResultado(st);
    if(!cfg){ out.aguardando=true; out.motivoEspera="config_ausente"; return out; }
    if(frames.length<cfg.janela.frames_minimo_para_decisao){ out.aguardando=true; out.motivoEspera="dados_insuficientes";
      out.faltam=cfg.janela.frames_minimo_para_decisao-frames.length; return out; }
    out.janelaSegundos=(frames[frames.length-1].mono-frames[0].mono)/1000;
    var sd=sinalDirecao(frames,cfg),sv=sinalVelocidade(frames,cfg),sa=sinalAngulo(frames,cfg);
    var spa=sinalPersistenciaAngulo(frames,cfg),spb=sinalPersistenciaBaixa(frames,cfg,st),spt=sinalPerdaTracking(frames,cfg);
    out.sinais={ direcao_quadril:sd,velocidade_queda_quadril:sv,angulo_tronco:sa,
      persistencia_angulo:spa,persistencia_baixa:spb,perda_tracking:spt };
    var nomes=Object.keys(out.sinais),i;
    for(i=0;i<nomes.length;i++) if(!out.sinais[nomes[i]].disponivel) out.indisponiveis.push(nomes[i]);
    var gate=posturaInicialMantida(frames,cfg,sd,sv,spb.disponivel?spb.referencia:null);
    out.posturaInicialMantida=gate;
    var s=cfg.sinais,score=0,motivos=[];
    if(sd.disponivel&&sd.valor==="desce"){ score+=s.direcao_quadril.peso; motivos.push("quadril_desce"); }
    if(sd.disponivel&&sd.perfil&&sd.perfil.indexOf("descida_e_retorno")===0) motivos.push("sequencia_descida_retorno");
    if(sv.disponivel){
      if(sv.valor>=s.velocidade_queda_quadril.limiar_critico){ score+=s.velocidade_queda_quadril.peso; motivos.push("velocidade_critica"); }
      else if(sv.valor>=s.velocidade_queda_quadril.limiar_suspeito){ score+=1; motivos.push("velocidade_suspeita"); } }
    if(gate.ativo){ out.suprimidos=["angulo_tronco","persistencia_angulo","persistencia_baixa"]; motivos.push("postura_inicial_mantida"); }
    else {
      if(sa.disponivel&&sa.sustentado!==null){
        if(sa.sustentado>=s.angulo_tronco.limiar_critico_graus){ score+=s.angulo_tronco.peso; motivos.push("angulo_sustentado_critico"); }
        else if(sa.sustentado>=s.angulo_tronco.limiar_suspeito_graus){ score+=1; motivos.push("angulo_sustentado_suspeito"); } }
      if(spa.disponivel&&spa.valor>=s.persistencia_angulo.tempo_critico_segundos){ score+=s.persistencia_angulo.peso; motivos.push("angulo_persistente"); }
      if(spb.disponivel){
        if(spb.valor>=s.persistencia_baixa.tempo_critico_segundos){ score+=s.persistencia_baixa.peso; motivos.push("quadril_baixo_persistente"); }
        else if(spb.valor>=s.persistencia_baixa.tempo_minimo_segundos){ score+=2; motivos.push("quadril_baixo"); } } }
    if(spt.disponivel&&spt.valor&&cfg.confianca.perda_tracking_entra_no_score){ score+=s.perda_tracking.peso; motivos.push("perda_tracking"); }
    if(sd.disponivel&&sd.valor==="sobe"&&cfg.contexto.reduzir_score_se_quadril_sobe){
      score=Math.round(score*cfg.contexto.fator_reducao_contexto_normal); motivos.push("contexto_quadril_sobe"); }
    var est=0;
    if(score>=cfg.classificacao.estagio_2_verificar.score_minimo) est=2;
    else if(score>=cfg.classificacao.estagio_1_observar.score_minimo) est=1;
    /* Estagio 3 nao existe. Emergencia e sempre manual. */
    var ev=null,agora=frames[frames.length-1].mono;
    if(est===2&&st.estado!==2){
      var livre=(st.ultimoEventoEm===null)||(agora-st.ultimoEventoEm>=cfg.eventos.cooldown_ms);
      if(livre){ ev=montarEvento(st,est,score,motivos,out); st.eventos.push(ev);
        if(st.eventos.length>cfg.eventos.maximo_por_paciente) st.eventos.shift(); st.ultimoEventoEm=agora; } }
    st.estado=est; st.score=score;
    var comQ=0,comT=0;
    for(i=0;i<frames.length;i++){ if(frames[i].quadrilY!==null) comQ++; if(frames[i].angulo!==null) comT++; }
    out.estado=est; out.score=score; out.motivos=motivos;
    out.qualidade={ framesNaJanela:frames.length,framesAceitos:st.totalFrames,framesRejeitados:st.framesRejeitados,
      coberturaQuadril:comQ/frames.length,coberturaTronco:comT/frames.length,segmentos:st.segmentos };
    out.evento=ev; out.humanReviewRequired=est===2;
    out.mensagem=est===2?cfg.mensagens.estagio_2:null;
    st.ultimaAnalise=out; return out; }

  var API={ versao:VERSAO,SCHEMA:SCHEMA,KEYPOINTS:KEYPOINTS,CONTRATO:CONTRATO,

    carregarConfig:function(url,fetchImpl){
      var f=fetchImpl||(typeof fetch==="function"?fetch:null),alvo=url||"/movement-config.json";
      function falha(msg){ var c=mesclar(PADRAO,null),av=validarConfig(c);
        av.push("Falha ao carregar "+alvo+": "+msg+". Usando padrao interno.");
        configGlobal=c; configAvisos=av; configFonte="padrao_por_falha"; API._propagar();
        return {ok:false,fonte:configFonte,avisos:av}; }
      if(!f) return Promise.resolve(falha("fetch indisponivel"));
      return Promise.resolve().then(function(){ return f(alvo,{cache:"no-store"}); })
        .then(function(r){ if(!r||!r.ok) throw new Error("HTTP "+(r?r.status:"?")); return r.json(); })
        .then(function(j){ return API.definirConfig(j,"arquivo"); })
        .catch(function(e){ return falha(e&&e.message?e.message:"erro"); }); },

    definirConfig:function(obj,fonte){ var c=mesclar(PADRAO,obj||null),av=validarConfig(c);
      configGlobal=c; configAvisos=av; configFonte=fonte||(obj?"override":"padrao"); API._propagar();
      return {fonte:configFonte,avisos:av}; },

    _propagar:function(){ for(var k in estados) if(Object.prototype.hasOwnProperty.call(estados,k)){
      estados[k].cfg=configGlobal; estados[k].configAvisos=configAvisos.slice(); estados[k].configFonte=configFonte; } },

    paraPaciente:function(id){
      var key=String(id==null?"sem_paciente":id);
      if(!estados[key]) estados[key]=criarEstado(key,cfgAtual());
      var st=estados[key];
      return { patientId:key,

        push:function(frame){
          var cfg=st.cfg,val=validarFrame(frame,cfg);
          if(!val.ok){ st.framesRejeitados++; st.rejeicoes[val.motivo]=(st.rejeicoes[val.motivo]||0)+1;
            var r=baseResultado(st); r.ok=false; r.motivoRejeicao=val.motivo; r.estado=st.estado; r.score=st.score; return r; }
          if(st.ultimoTs!==null){
            if(frame.ts<=st.ultimoTs-cfg.entrada.tolerancia_ordem_ms){
              st.framesRejeitados++;
              var mot=frame.ts===st.ultimoTs?"timestamp_duplicado":"fora_de_ordem";
              st.rejeicoes[mot]=(st.rejeicoes[mot]||0)+1;
              var rr=baseResultado(st); rr.ok=false; rr.motivoRejeicao=mot; rr.estado=st.estado; rr.score=st.score; return rr; }
            if(frame.ts-st.ultimoTs>cfg.janela.gap_maximo_ms){ st.frames=[]; st.segmentos++; st.estado=0; st.score=0; st.ultimoMono=null; } }
          /* V2.1.1 — relogio de calculo estritamente crescente, mesmo com tolerancia. */
          var passo=cfg.entrada.passo_mono_min_ms,mono;
          if(isNum(frame.mono)) mono=frame.mono; else mono=frame.ts;
          if(st.ultimoMono!==null&&mono<=st.ultimoMono) mono=st.ultimoMono+passo;
          st.ultimoTs=frame.ts; st.ultimoMono=mono;
          var f=normalizarFrame(frame,cfg,val,mono); st.totalFrames++;
          if(f.quadrilY!==null&&st.baselineAmostras.length<cfg.sinais.persistencia_baixa.baseline_frames) st.baselineAmostras.push(f.quadrilY);
          st.frames.push(f);
          while(st.frames.length>cfg.janela.frames_maximo) st.frames.shift();
          var lim=cfg.janela.tempo_maximo_segundos*1000,ult=st.frames[st.frames.length-1].mono;
          while(st.frames.length>1&&ult-st.frames[0].mono>lim) st.frames.shift();
          return analisar(st); },

        analisar:function(){ return analisar(st); },
        getEstado:function(){ return st.estado; },
        getScore:function(){ return st.score; },
        getUltima:function(){ return st.ultimaAnalise; },
        getEventos:function(){ return st.eventos.slice(); },
        getPendentes:function(){ return st.eventos.filter(function(e){ return e.reviewStatus==="pending"; }); },
        getConfigAvisos:function(){ return st.configAvisos.slice(); },
        getFrames:function(){ return st.frames.map(function(f){ return {ts:f.ts,mono:f.mono,wallTs:f.wallTs,quadrilY:f.quadrilY,angulo:f.angulo}; }); },
        getDiagnostico:function(){ return { patientId:key,frames:st.frames.length,estado:st.estado,score:st.score,
          totalFrames:st.totalFrames,framesRejeitados:st.framesRejeitados,rejeicoes:clonar(st.rejeicoes),
          eventos:st.eventos.length,segmentos:st.segmentos,ultimoTs:st.ultimoTs,ultimoMono:st.ultimoMono,
          ultimoEventoEm:st.ultimoEventoEm,configFonte:st.configFonte,baselineAmostras:st.baselineAmostras.length,
          configAvisos:st.configAvisos.slice() }; },

        revisar:function(eventoId,acao,usuarioId,nota){
          if(["confirmed","discarded","complemented"].indexOf(acao)<0) return {ok:false,motivo:"acao_invalida"};
          if(!usuarioId) return {ok:false,motivo:"exige_pessoa_identificada"};
          if(acao==="complemented"&&(!nota||!String(nota).trim())) return {ok:false,motivo:"complementacao_exige_nota"};
          var ev=null,i; for(i=0;i<st.eventos.length;i++) if(st.eventos[i].id===eventoId) ev=st.eventos[i];
          if(!ev) return {ok:false,motivo:"evento_nao_encontrado"};
          if(ev.reviewStatus!=="pending") return {ok:false,motivo:"ja_revisado"};
          ev.reviewStatus=acao; ev.reviewedBy=String(usuarioId); ev.reviewedAt=new Date().toISOString();
          ev.reviewNote=nota?String(nota):null; ev.humanReviewRequired=false; return {ok:true,evento:ev}; },

        reset:function(){ st.frames=[]; st.estado=0; st.score=0; st.ultimaAnalise=null;
          st.ultimoTs=null; st.ultimoMono=null; st.ultimoEventoEm=null; st.segmentos=1; st.baselineAmostras=[]; },
        limparEventos:function(){ var n=st.eventos.length; st.eventos=[]; return n; } }; },

    pacientes:function(){ return Object.keys(estados); },
    removerPaciente:function(id){ return delete estados[String(id)]; },
    resetTudo:function(){ estados={}; },
    _internal:{ PADRAO:PADRAO,mesclar:mesclar,validarConfig:validarConfig,validarFrame:validarFrame,
      normalizarFrame:normalizarFrame,quadrilY:quadrilY,anguloTronco:anguloTronco,
      sinalDirecao:sinalDirecao,sinalVelocidade:sinalVelocidade,sinalAngulo:sinalAngulo,
      sinalPersistenciaAngulo:sinalPersistenciaAngulo,sinalPersistenciaBaixa:sinalPersistenciaBaixa,
      sinalPerdaTracking:sinalPerdaTracking,mediana:mediana,referenciaQuadril:referenciaQuadril,
      posturaInicialMantida:posturaInicialMantida } };
  return API;
});
