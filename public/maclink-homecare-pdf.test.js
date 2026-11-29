<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><title>Testar Calibração</title>
<style>body{font-family:system-ui;background:#0f1f1c;color:#e0f2ee;padding:20px}
h1{color:#6fb3a6}.card{background:#142a26;border-radius:10px;padding:14px;margin:10px 0}
svg{background:#0a1a17;border-radius:6px}.ln{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap}
.badge{padding:3px 9px;border-radius:99px;font-size:12px;font-weight:700}
.n{background:#1b4a3a;color:#6fdfa6}.q{background:#4a1b1b;color:#f9a0a0}
table{width:100%;border-collapse:collapse;font-size:12px}th,td{padding:4px 6px;text-align:left;border-bottom:1px solid #2a3e3a}
</style></head><body>
<h1>Teste de Calibração MacLink Vision</h1>
<div id="status" class="card">Carregando JSONs...</div>
<div id="resumo"></div><div id="graficos"></div>
<script>
Promise.all([
fetch('maclink-vision-experiments.json').then(r=>r.json()),
fetch('maclink-vision-normal-patterns.json').then(r=>r.json()),
fetch('maclink-vision-fall-patterns.json').then(r=>r.json()),
fetch('maclink-vision-safety-events.json').then(r=>r.json())
]).then(([exp,norm,fall,safe])=>{
document.getElementById('status').innerHTML='<b>Carregado:</b> '+exp.experimentos.length+' experimentos, '+norm.padroes.length+' normais, '+fall.padroes.length+' quedas, '+safe.eventos.length+' seguranca';
let r='<div class="card"><h2>Resumo dos 11 cenários</h2><table><tr><th>ID</th><th>Nome</th><th>Cat</th><th>Quadros</th><th>Conf</th><th>Y min–max</th><th>Tronco</th></tr>';
exp.experimentos.forEach(e=>{r+='<tr><td>'+e.id+'</td><td>'+e.nome_original.slice(0,40)+'</td><td><span class="badge '+(e.categoria==='queda'?'q':'n')+'">'+e.categoria+'</span></td><td>'+e.quadros_analisados+'/'+e.quadros_validos+'</td><td>'+e.confianca_media+'</td><td>'+e.quadril_y_min+'–'+e.quadril_y_max+'</td><td>'+e.tronco_min_graus+'° a '+e.tronco_max_graus+'°</td></tr>'});
r+='</table></div>';document.getElementById('resumo').innerHTML=r;
let g='';exp.experimentos.forEach(e=>{
let vals=e.serie_temporal.filter(p=>p.quadril_y!==null);if(!vals.length)return;
let minY=Math.min(...vals.map(p=>p.quadril_y)),maxY=Math.max(...vals.map(p=>p.quadril_y));
let minA=Math.min(...vals.filter(p=>p.tronco_graus!==null).map(p=>p.tronco_graus),-90);
let maxA=Math.max(...vals.filter(p=>p.tronco_graus!==null).map(p=>p.tronco_graus),90);
let w=580,h=120,tmax=e.duracao_s;
let pathY=vals.map((p,i)=>`${i===0?'M':'L'}${(p.t_s/tmax)*w},${h-((p.quadril_y-minY)/(maxY-minY||1))*h}`).join(' ');
let pathA=vals.filter(p=>p.tronco_graus!==null).map((p,i)=>`${i===0?'M':'L'}${(p.t_s/tmax)*w},${h-((p.tronco_graus-minA)/(maxA-minA||1))*h}`).join(' ');
g+='<div class="card"><div class="ln"><b>'+e.id+' — '+e.nome_original.slice(0,50)+'</b><span class="badge '+(e.categoria==='queda'?'q':'n')+'">'+e.categoria+'</span></div>';
g+='<svg width="'+w+'" height="'+h+'" style="margin-top:8px"><text x="4" y="12" fill="#6fb3a6" font-size="11">Quadril Y ('+minY.toFixed(2)+'–'+maxY.toFixed(2)+')</text><path d="'+pathY+'" stroke="#6fdfa6" stroke-width="2" fill="none"/></svg>';
g+='<svg width="'+w+'" height="'+h+'"><text x="4" y="12" fill="#6fb3a6" font-size="11">Tronco ° ('+minA.toFixed(1)+' a '+maxA.toFixed(1)+')</text><path d="'+pathA+'" stroke="#f9a0a0" stroke-width="2" fill="none"/></svg>';
g+='</div>'});
document.getElementById('graficos').innerHTML=g;
}).catch(e=>{document.getElementById('status').innerHTML='<b style="color:#f9a0a0">Erro:</b> '+e.message+'<br><br><b>Coloque os 4 JSONs na mesma pasta deste HTML e abra via servidor local (não file://).</b>'});
</script></body></html>
