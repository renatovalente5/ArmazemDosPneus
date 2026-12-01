/* =============================================================
   Bateria do GRUPO 1 DA AUDITORIA LEGAL (22 out 2026) — corre dentro de
   test.mjs (mesma contagem).

   O email de confirmação ganhou, da biblioteca legal-comum: a nota do custo
   da chamada junto de cada telefone (DL 59/2021), a garantia de 3 anos e a
   dos usados por acordo (DL 84/2021), a retoma do usado nos pneus novos e nas
   baterias (DL 152-D/2017), os centros RAL (Lei 144/2015), o formulário de
   livre resolução e as condições gerais no corpo (DL 24/2014, art. 6.º; DL
   7/2004, art. 31.º), e o botão «Ver a minha encomenda» com o session_id.
   A 1 dez 2026 o texto legal saiu do corpo: de manhã para um PDF anexo, e à
   noite de vez (o Renato, depois de ver as duas versões: «só ligações, como
   as marcas grandes»). A confirmação diz o prazo para desistir e liga para os
   Termos, onde estão as peças (.github/test-guardas.mjs prova-as lá).

   1. comoAntes(): tira dos emails novos só estas peças, e devolve o email que
      o Worker de antes escrevia. É o que deixa a bateria W-dados continuar a
      provar «igual a antes, byte a byte» contra o mesmo commit: se mudasse
      mais alguma coisa, a comparação apanhava.
   2. O fecho da confirmação, no texto E no html (memória
      email-transaccional-texto-e-html): sem anexos, o prazo e a ligação para
      os Termos, quem vende; e as condições gerais guardadas no checkout (uma
      escrita por versão), que o email já não lê.
   ============================================================= */
import { GARANTIA_BENS, GARANTIA_USADOS_18 } from '../legal-comum/index.mjs';
import { link, separador, bloco, p } from '../src/email-html.js';
import { blocosDosTermos } from '../src/condicoes.js';
import worker from '../src/index.js';
import { kvFalso, redeFalsa, palco, eventos, SITE, TERMOS_DO_REPOSITORIO } from './palco.mjs';
import { ENV_HOJE, PRODUTOS, SETTINGS_HOJE, SITE_A2, EMPRESA_A2, PEDIDOS } from './dados.mjs';

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const escHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const GARANTIA_ANTIGA = 'Garantia legal de conformidade nos termos do DL 84/2021.';
const NOTA = / \(Chamada para a rede (?:móvel|fixa) nacional\)/g;
const ANEXOS_HTML = new RegExp(`\\n${escRe(separador())}\\n<tr><td class="p t2"[^>]*><h2[^>]*>Anexo 1 —[\\s\\S]*?</td></tr>`);

/** O email que o Worker de antes do grupo 1 escrevia, a partir do de agora. */
export function comoAntes(emails) {
  return emails.map((m) => {
    const o = { ...m };
    o.text = o.text
      .replace(NOTA, '')
      .replace('\n  (o modelo do formulário vai também no fim deste email, no Anexo 1).', '')
      .replace(`  ${GARANTIA_BENS}`, `  ${GARANTIA_ANTIGA}`)
      .replace(`\n  ${GARANTIA_USADOS_18}`, '')
      .replace(/\n\nRETOMA DO USADO\n {2}[^\n]*/, '')
      .replace(/\n\nRESOLUÇÃO ALTERNATIVA DE LITÍGIOS\n[\s\S]*?(?=\n\n)/,
        `\n  Em caso de litígio de consumo pode recorrer a uma entidade de resolução\n  alternativa de litígios. Ver ${SITE}/legal/termos.html`)
      .replace(/\n\n-{60}\nANEXO 1[\s\S]*$/, '');
    if (o.html) {
      o.html = o.html
        .replace(NOTA, '')
        .replace(' (o modelo vai também no fim deste email, no Anexo 1)', '')
        .replace(`<p style="margin:0 0 16px 0;">${escHtml(GARANTIA_BENS)}</p>`, `<p style="margin:0 0 16px 0;">${GARANTIA_ANTIGA}</p>`)
        .replace(`<p style="margin:0 0 16px 0;">${escHtml(GARANTIA_USADOS_18)}</p>`, '')
        .replace(/<h2[^>]*>Retoma do usado<\/h2><p[^>]*>[\s\S]*?<\/p>/, '')
        .replace(/\.<\/p><h2[^>]*>Resolução alternativa de litígios<\/h2>[\s\S]*?(?=<p style="margin:0 0 0 0;">)/,
          `. Em caso de litígio de consumo pode recorrer a uma entidade de resolução alternativa de litígios — ver os ${link(`${SITE}/legal/termos.html`, 'Termos e Condições')}.</p>`)
        .replace(/obrigado\.html\?session_id=cs_[A-Za-z0-9_]+/g, 'obrigado.html')
        .replace(ANEXOS_HTML, '');
    }
    /* A CONFIRMAÇÃO DESDE 1 DEZ 2026: o texto legal saiu do corpo (mail.js,
       confirmacaoCliente), e o que ficou no fim é o prazo para desistir, a
       ligação para os Termos e quem vende — sem anexos. O começo (artigos,
       entrega, prazo e o botão) ficou igual, e é só esse que se compara:
       corta-se a de antes e a de agora no mesmo sítio (por isso os chamadores
       passam as duas por aqui). O fecho prova-se em grupo1.mjs e garantia.mjs.
       O preheader de antes acabava em «Prazo de entrega e direito de livre
       resolução em baixo.»; o de agora acaba no total: junta-se-lhe a frase. */
    /* Os portes a combinar já não dizem «Grátis» na tabela (1 dez 2026). */
    if (o.html) o.html = o.html.replace(/(>Portes \([^<]*\)<\/td>\s*<td[^>]*>)A combinar(<)/, '$1Grátis$2');
    /* O aviso à loja ganhou HTML a 1 dez 2026 (antes só tinha texto, que
       ficou igual e continua a ser comparado); o HTML prova-se em aviso-loja.mjs. */
    if (/^\[Loja\]/.test(o.subject || '')) delete o.html;
    if (/confirmada/.test(o.subject || '')) {
      o.text = o.text.split(/\n\n(?=DIREITO DE LIVRE RESOLUÇÃO\n|Tem 14 dias para desistir da compra)/)[0];
      if (o.html) {
        const i = o.html.indexOf(separador());
        o.html = (i >= 0 ? o.html.slice(0, i) : o.html)
          .replace(/( confirmada — total \d+,\d{2} €\.)<\/div>/, '$1 Prazo de entrega e direito de livre resolução em baixo.</div>');
      }
    }
    return o;
  });
}

/** Uma encomenda inteira: /checkout e o pagamento (como o w-dados.mjs). */
async function conduzir({ pedido = PEDIDOS.ctt, termos, kv = kvFalso(), mb = false } = {}) {
  const dados = { 'products.json': PRODUTOS, 'settings.json': SETTINGS_HOJE, 'site.json': SITE_A2, 'empresa.json': EMPRESA_A2 };
  if (termos !== undefined) dados['legal/termos.html'] = termos;
  const rede = redeFalsa(dados);
  const p = palco(worker, { env: ENV_HOJE, kv, rede });
  const [log, error] = [console.log, console.error];
  const registo = [];
  console.log = (...a) => registo.push(a.join(' '));
  console.error = (...a) => registo.push(a.join(' '));
  try {
    const opsAntes = kv.ops.length;
    const checkout = await p.checkout(pedido);
    const escritasDoCheckout = kv.ops.slice(opsAntes).filter((o) => o.startsWith('put '));
    const r = JSON.parse(checkout.corpo);
    const e = { order_id: r.order_id, sessao: rede.stripe[0].id, total: r.total_cents, entrega: pedido.entrega };
    const encomenda = JSON.parse(kv.mapa.get(`order:${r.order_id}`));
    const evs = mb ? [eventos.sessaoConcluida(e, { pago: false }), eventos.referenciaMultibanco(e), eventos.pagamentoRecebido(e)] : [eventos.sessaoConcluida(e)];
    const opsAntesDoWebhook = kv.ops.length;
    for (const ev of evs) await p.webhook(ev);
    return { checkout, encomenda, escritasDoCheckout, kv, rede, registo, e,
      opsDoWebhook: kv.ops.slice(opsAntesDoWebhook),
      confirmacao: rede.resend.find((m) => /confirmada/.test(m.subject)),
      referencia: rede.resend.find((m) => /Referência Multibanco/.test(m.subject)) };
  } finally {
    [console.log, console.error] = [log, error];
  }
}

export async function correr({ ok }) {
  const eq = (nome, a, b) => ok(nome, JSON.stringify(a) === JSON.stringify(b), `\n     obtido:   ${JSON.stringify(a)}\n     esperado: ${JSON.stringify(b)}`);
  const TERMOS = `${SITE}/legal/termos.html`;
  const DESISTIR = 'Tem 14 dias para desistir da compra, a contar do dia em que recebe os artigos. As condições, a garantia e o formulário estão nos';
  const VENDIDO = 'Vendido por Motivar & Lucrar, Unipessoal, Lda. («Armazém dos Pneus»), NIF 516324950.';
  const MI = 'Da montagem imediata que pediu, deixa de poder desistir depois de feita; dos artigos, mantém os 14 dias.';
  const totalDe = (cents) => (cents / 100).toFixed(2).replace('.', ',');
  /* O fecho de uma encomenda sem montagem imediata nem seminovos: o do
     modelo que o Renato escolheu (1 dez 2026), com o endereço dos Termos por
     extenso no texto e a ligação no html. */
  const FECHO_TEXTO = `\n\n${DESISTIR} Termos e condições: ${TERMOS}\n\n${VENDIDO}\n\nQualquer dúvida, responda a este email.\n\nObrigado pela sua preferência.\nArmazém dos Pneus`;
  const FECHO_HTML = `${separador()}\n${bloco([
    p(`${escHtml(DESISTIR)} ${link(TERMOS, 'Termos e condições')}.`),
    p(escHtml(VENDIDO)),
    p('Qualquer dúvida, responda a este email.<br>Obrigado pela sua preferência.', 'last'),
  ].join(''), '24px 40px 32px 40px')}`;

  console.log('\nGrupo 1 — a confirmação: sem anexos, o prazo para desistir e a ligação para os Termos');
  const R = await conduzir({ mb: true });
  const { text, html } = R.confirmacao;
  /* Desde 1 dez 2026 (à noite) a confirmação não leva PDF nem anexo nenhum:
     o corpo leva a encomenda, o prazo para desistir com a ligação para os
     Termos (onde estão as condições, a garantia e o formulário) e quem vende. */
  ok('a confirmação vai sem anexos (nem o PDF das condições)', !('attachments' in R.confirmacao), (R.confirmacao.attachments || []).map((a) => a.filename));
  ok('nada fala de anexo nem de PDF (texto, html e preheader)', !/anexo|\bPDF\b/i.test(text + html), (text + html).match(/.{0,50}(anexo|\bPDF\b).{0,30}/i));
  ok('o preheader diz a encomenda e o total pago, e mais nada',
    html.includes(`>Encomenda ${R.encomenda.order_id} confirmada — total ${totalDe(R.encomenda.total_cents)} €.</div>`), (html.match(/<div style="display:none[^>]*>([^<]*)<\/div>/) || [])[1]);
  ok('texto: o fecho, por esta ordem — o prazo com o endereço dos Termos, quem vende, «Qualquer dúvida» e «Obrigado»',
    text.endsWith(FECHO_TEXTO), text.slice(-560));
  ok('html: o mesmo fecho, depois do botão — o prazo com a ligação «Termos e condições», quem vende, «Qualquer dúvida» e «Obrigado»',
    html.includes(FECHO_HTML) && html.indexOf(FECHO_HTML) > html.indexOf('>Ver a minha encomenda</a>'), html.slice(html.indexOf(separador())).slice(0, 1400));
  ok('o corpo é curto e não leva o texto legal (texto e html)',
    text.length < 2500 && !/RESOLUÇÃO ALTERNATIVA|Resolução alternativa|ANEXO 1|Anexo 1|ANEXO 2|CICAP|Formulário de livre resolução|Livro de Reclamações/.test(text + html), text.length);
  ok('o corpo diz quem vende (denominação, nome e NIF), no texto e no html',
    text.includes('\nVendido por Motivar & Lucrar, Unipessoal, Lda. («Armazém dos Pneus»), NIF 516324950.\n')
    && html.includes('Vendido por Motivar &amp; Lucrar, Unipessoal, Lda. («Armazém dos Pneus»), NIF 516324950.'));

  // Telefone com a nota (DL 59/2021), no email do Multibanco (a confirmação já não mostra o telefone).
  ok('Multibanco: «Dúvidas?» com a nota, no texto e no html',
    R.referencia.text.includes('\n  Dúvidas? 935 218 857 (Chamada para a rede móvel nacional)\n') && R.referencia.html.includes('Dúvidas? 935 218 857 (Chamada para a rede móvel nacional)</p>'));
  ok('nenhum telefone da loja fica sem a nota (texto e html dos dois emails)',
    ![text, html, R.referencia.text, R.referencia.html].some((t) => /935 218 857(?! \(Chamada)/.test(t)));

  // Garantia (DL 84/2021): está nos Termos; sem seminovos, nada dos 18 meses nem de garantia acordada.
  ok('sem seminovos, nada sobre os 18 meses nem sobre uma garantia acordada',
    !text.includes(GARANTIA_USADOS_18) && !html.includes(escHtml(GARANTIA_USADOS_18)) && !/garantia reduzida|seminovo/i.test(text + html));

  // Retoma (DL 152-D/2017): o aviso está na ficha do artigo, no checkout e nos Termos (test-guardas.mjs).
  ok('a retoma da bateria já não se repete no email (está na ficha, no checkout e nos Termos)',
    !/pode entregar-nos gratuitamente|RETOMA DO USADO|Retoma do usado/.test(text + html));
  eq('a linha da bateria leva a marca da retoma; a da jante não', R.encomenda.lines.map((l) => l.retoma ?? null), [null, 'baterias']);

  // RAL (Lei 144/2015): nos Termos; e no email, nem «aderimos» nem a plataforma ODR.
  ok('nem «aderimos» nem a plataforma ODR', !/aderimos|ec\.europa\.eu\/consumers\/odr/i.test(text + html));
  // A livre resolução diz o prazo e onde estão as condições, sem empurrar o cliente para desistir (22 nov 2026, o Renato).
  ok('livre resolução: o prazo, sem «sem indicar qualquer motivo», «basta comunicar-nos» nem «mudar de ideias»',
    text.includes(DESISTIR) && !/indicar qualquer motivo|basta comunicar|sem dar justifica|mudar de ideias/i.test(text + html));

  // A renúncia da montagem imediata (DL 24/2014, art. 17.º): só a quem a pediu EXPRESSAMENTE.
  const L = await conduzir({ pedido: PEDIDOS.loja });
  ok('montagem imediata pedida: uma linha logo a seguir aos Termos e antes de quem vende, no texto',
    L.confirmacao.text.includes(`${DESISTIR} Termos e condições: ${TERMOS}\n${MI}\n\n${VENDIDO}\n`), L.confirmacao.text.slice(-640));
  ok('   e no html, um parágrafo no mesmo sítio',
    L.confirmacao.html.includes(`${link(TERMOS, 'Termos e condições')}.</p>${p(escHtml(MI))}${p(escHtml(VENDIDO))}`));
  const SoMontagem = await conduzir({ pedido: { ...PEDIDOS.loja, montagem: true, montagem_imediata: false } });
  ok('só montagem, sem a imediata: nada sobre a montagem imediata (seria afirmar uma renúncia que não existiu)',
    SoMontagem.confirmacao && !/montagem imediata/i.test(SoMontagem.confirmacao.text + SoMontagem.confirmacao.html));
  ok('   e o fecho é o de sempre, no texto e no html', SoMontagem.confirmacao.text.endsWith(FECHO_TEXTO) && SoMontagem.confirmacao.html.includes(FECHO_HTML));

  // Condições gerais (DL 7/2004, art. 31.º): as do checkout, guardadas no KV — a prova do que o cliente aceitou.
  const hash = R.encomenda.condicoes_gerais;
  ok('a encomenda guarda o hash das condições gerais', /^[0-9a-f]{32}$/.test(hash), hash);
  const guardado = JSON.parse(R.kv.mapa.get(`termos:${hash}`) || 'null');
  ok('o KV tem o texto dessa versão (termos:<hash>)', guardado && guardado.v === 1 && Array.isArray(guardado.blocos) && guardado.blocos.length === 9, guardado);
  ok('   em texto limpo: nada dos marcadores, do SVG nem do texto só para leitores de ecrã',
    !/<!--|ap:atualizacao|abre numa nova janela|<path/.test(JSON.stringify(guardado && guardado.blocos)));
  eq('o /checkout grava a encomenda, a sessão e, por ser a primeira vez, os Termos — por esta ordem',
    R.escritasDoCheckout.map((o) => o.split(':')[0]), ['put order', 'put session', 'put termos']);
  const R2 = await conduzir({ kv: R.kv });
  eq('um segundo /checkout com os mesmos Termos não os grava outra vez', R2.escritasDoCheckout.map((o) => o.split(':')[0]), ['put order', 'put session']);
  ok('o email já não lê os Termos guardados: os webhooks não tocam em termos:<hash>',
    !R.opsDoWebhook.some((o) => o.includes('termos:')), R.opsDoWebhook.filter((o) => o.includes('termos:')));

  // O botão «Ver a minha encomenda» leva o session_id (sem ele, a página dizia que não conseguia confirmar).
  ok('o botão leva o session_id da encomenda', html.includes(`${SITE}/obrigado.html?session_id=${R.e.sessao}`) && !html.includes(`href="${SITE}/obrigado.html"`));

  // Os Termos não respondem no checkout: a venda segue, e o email leva a ligação (como sempre).
  const F = await conduzir({ termos: () => new Response('erro', { status: 500 }) });
  ok('Termos em 500 no checkout: a venda segue (200), sem hash e sem escrita a mais',
    F.checkout.status === 200 && !Object.hasOwn(F.encomenda, 'condicoes_gerais') && F.escritasDoCheckout.length === 2, F.checkout);
  ok('   o email sai na mesma, com a ligação para os Termos', F.confirmacao && F.confirmacao.text.endsWith(FECHO_TEXTO) && F.confirmacao.html.includes(FECHO_HTML));
  ok('   e fica registado', F.registo.some((l) => l.includes('condições gerais: os Termos não se leram no checkout')));
  const G = await conduzir({ termos: () => { throw new TypeError('fetch failed'); } });
  ok('Termos sem rede no checkout: a venda segue', G.checkout.status === 200 && !Object.hasOwn(G.encomenda, 'condicoes_gerais'));

  // comoAntes() sabe dizer «diferente» (memória afirmacao-vazia-nao-prova).
  const mexido = [{ ...R.confirmacao, text: R.confirmacao.text.replace('TOTAL PAGO', 'TOTAL') }];
  ok('comoAntes() não apaga uma mudança fora das peças do grupo 1', comoAntes(mexido)[0].text !== comoAntes([R.confirmacao])[0].text);
  const cortada = comoAntes([R.confirmacao])[0];
  ok('comoAntes() corta a confirmação depois da entrega e devolve o preheader de antes (é a parte que ficou igual)',
    !/Tem 14 dias|Vendido por|Termos e condições/.test(cortada.text + cortada.html) && /Prazo máximo de entrega/.test(cortada.text)
    && cortada.html.includes(`total ${totalDe(R.encomenda.total_cents)} €. Prazo de entrega e direito de livre resolução em baixo.</div>`));

  // Os Termos do repositório lêem-se inteiros.
  const blocos = blocosDosTermos(TERMOS_DO_REPOSITORIO(), `${SITE}/legal/`);
  ok(`os Termos do repositório dão ${blocos.length} blocos, com «Como se faz a encomenda», a retoma e os centros RAL`,
    blocos.length > 40 && blocos.some((b) => b.tipo === 'titulo' && b.texto === 'Como se faz a encomenda')
    && blocos.some((b) => b.texto.startsWith('Ao comprar pneus novos')) && blocos.some((b) => b.tipo === 'item' && b.texto.startsWith('CNIACC')));
  ok('   sem restos de HTML', !blocos.some((b) => /[<>]|-->/.test(b.texto)), blocos.filter((b) => /[<>]/.test(b.texto)));
}
