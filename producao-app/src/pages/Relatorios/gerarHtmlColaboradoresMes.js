// Gera um arquivo HTML autocontido do relatório "Colaboradores por Mês".
// Usa <details>, então a hierarquia Contrato > Colaborador > Dia funciona sem JavaScript.

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]))

const moeda = v => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

function formatarData(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : (iso || '')
}

function formatarMes(mes) {
  const m = String(mes || '').match(/^(\d{4})-(\d{2})$/)
  return m ? `${m[2]}/${m[1]}` : (mes || '')
}

const CSS = `
*{box-sizing:border-box}
body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#1e2a3b;background:#f3f4f6;font-size:14px}
header{background:#fff;border-bottom:1px solid #e5e7eb;padding:20px 16px}
h1{margin:0 0 6px;font-size:20px}
.meta{margin:0;color:#6b7280;font-size:13px}
.resumo{margin:8px 0 0;font-size:14px;font-weight:600}
.acoes{margin-top:12px;display:flex;gap:8px;flex-wrap:wrap}
.acoes button{padding:6px 12px;border:1px solid #d1d5db;border-radius:6px;background:#fff;font-size:13px;cursor:pointer}
main{padding:16px;overflow-x:auto}
.tabela-min{min-width:940px;display:flex;flex-direction:column;gap:12px}
details.contrato{background:#fff;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden}
summary{list-style:none;cursor:pointer;position:relative}
summary::-webkit-details-marker{display:none}
summary::before{content:'▸';position:absolute;left:14px;top:50%;transform:translateY(-50%);color:#6b7280}
details[open]>summary::before{content:'▾'}
.cab-contrato{display:grid;grid-template-columns:1fr 170px 190px;gap:12px;align-items:center;padding:12px 14px 12px 36px;background:#eff6ff}
.cab-contrato .nome-contrato{font-size:15px;font-weight:700;color:#1e40af}
.cab-contrato .qtd{text-align:right;color:#374151}
.cab-contrato .total{text-align:right;font-weight:700}
.busca{margin-top:12px;display:flex;gap:12px;align-items:center;flex-wrap:wrap}
.busca input{padding:7px 12px;border:1px solid #d1d5db;border-radius:6px;font-size:14px;min-width:280px}
.busca span{color:#6b7280;font-size:13px}
.cabecalho-linha,summary.linha{display:grid;grid-template-columns:80px 100px minmax(200px,2fr) minmax(170px,2fr) 110px 150px 170px;gap:12px;align-items:center;padding:8px 14px 8px 36px}
.cabecalho-linha{background:#f9fafb;font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:#6b7280;border-top:1px solid #e5e7eb}
summary.linha{border-top:1px solid #f3f4f6}
summary.linha:hover{background:#f9fafb}
.num{text-align:right}
.muted{color:#9ca3af}
.nome{font-weight:500}
details.linha-colab>div{padding:8px 14px 14px 36px;background:#fafafa}
table{width:100%;border-collapse:collapse;font-size:13px}
th,td{padding:6px 8px;border-bottom:1px solid #e5e7eb;text-align:left}
th{font-size:12px;color:#6b7280;font-weight:600}
th.num,td.num{text-align:right}
.rodape{padding:0 16px 24px;color:#6b7280;font-size:12px}
@media print{.acoes{display:none}details{break-inside:avoid}details.linha-colab>div{display:block}}
`

// String.raw preserva as barras invertidas da regex que vai para dentro do HTML
const SCRIPT = String.raw`
function alternarTudo(aberto){document.querySelectorAll('details').forEach(function(d){d.open=aberto})}
function norm(s){return String(s).normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().trim()}
function filtrar(){
  var q=norm(document.getElementById('busca').value);
  var achados=0;
  document.querySelectorAll('details.contrato').forEach(function(c){
    var visiveis=0;
    c.querySelectorAll('details.linha-colab').forEach(function(l){
      var ok=!q||l.getAttribute('data-busca').indexOf(q)!==-1;
      l.style.display=ok?'':'none';
      if(ok)visiveis++;
    });
    c.style.display=visiveis?'':'none';
    if(q&&visiveis)c.open=true;
    achados+=visiveis;
  });
  document.getElementById('resultado').textContent=q?(achados+' resultado'+(achados!==1?'s':'')):'';
}
`

// Texto pesquisável (sem acento, minúsculo): matrícula + nome
const textoBusca = (matricula, nome) =>
  `${matricula} ${nome}`.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

// grupos: [{ contrato, colaboradores, valor_total, linhas: [{ mes, matricula, nome, equipe_principal,
//           dias_principal, valor_contrato, valor_outros, dias: [{ data, equipe, valor }] }] }]
export default function gerarHtmlColaboradoresMes({ grupos, dataInicio, dataFim, filtroContrato }) {
  const totalLinhas = grupos.reduce((s, g) => s + g.linhas.length, 0)
  const totalValor = grupos.reduce((s, g) => s + g.valor_total, 0)
  const gerado = new Date().toLocaleString('pt-BR')

  const blocos = grupos.map(g => `
<details class="contrato" open>
  <summary class="cab-contrato">
    <span class="nome-contrato">${esc(g.contrato)}</span>
    <span class="qtd">${g.colaboradores} colaborador${g.colaboradores !== 1 ? 'es' : ''}</span>
    <span class="total">${moeda(g.valor_total)}</span>
  </summary>
  <div class="cabecalho-linha">
    <span>Mês</span><span>Matrícula</span><span>Nome</span><span>Equipe (mais participou)</span>
    <span class="num">Dias na equipe</span><span class="num">Valor no contrato</span><span class="num">Outros contratos</span>
  </div>
  ${g.linhas.map(l => `
  <details class="linha-colab" data-busca="${esc(textoBusca(l.matricula, l.nome))}">
    <summary class="linha">
      <span>${esc(formatarMes(l.mes))}</span>
      <span>${esc(l.matricula)}</span>
      <span class="nome">${esc(l.nome)}</span>
      <span>${esc(l.equipe_principal)}</span>
      <span class="num">${l.dias_principal}</span>
      <span class="num">${moeda(l.valor_contrato)}</span>
      <span class="num muted">${l.valor_outros > 0 ? moeda(l.valor_outros) : '—'}</span>
    </summary>
    <div>
      <table>
        <thead><tr><th>Data</th><th>Equipe</th><th class="num">Valor produção</th></tr></thead>
        <tbody>
          ${l.dias.map(d => `<tr><td>${esc(formatarData(d.data))}</td><td>${esc(d.equipe)}</td><td class="num">${moeda(d.valor)}</td></tr>`).join('')}
        </tbody>
      </table>
    </div>
  </details>`).join('')}
</details>`).join('')

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Colaboradores por Mês ${esc(formatarData(dataInicio))} a ${esc(formatarData(dataFim))}</title>
<style>${CSS}</style>
</head>
<body>
<header>
  <h1>Colaboradores por Mês</h1>
  <p class="meta">Período: ${esc(formatarData(dataInicio))} a ${esc(formatarData(dataFim))} · Contrato: ${esc(filtroContrato)} · Gerado em ${esc(gerado)}</p>
  <p class="resumo">${totalLinhas} registro${totalLinhas !== 1 ? 's' : ''} colaborador/mês · Total no contrato: ${moeda(totalValor)}</p>
  <div class="busca">
    <input id="busca" type="search" placeholder="Buscar por nome ou matrícula" oninput="filtrar()" autocomplete="off">
    <span id="resultado"></span>
  </div>
  <div class="acoes">
    <button onclick="alternarTudo(true)">Expandir tudo</button>
    <button onclick="alternarTudo(false)">Recolher tudo</button>
  </div>
</header>
<main>
  <div class="tabela-min">${blocos || '<p class="meta">Nenhum dado para os filtros selecionados.</p>'}</div>
</main>
<p class="rodape">"Valor no contrato" considera só o contrato onde o colaborador mais participou no mês. "Outros contratos" é o valor que ele teve em outros contratos no mesmo mês (não somado nesta linha).</p>
<script>${SCRIPT}</script>
</body>
</html>
`
}
