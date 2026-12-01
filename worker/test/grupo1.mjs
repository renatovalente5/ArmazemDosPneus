/* =============================================================
   Bateria do GRUPO 1 DA AUDITORIA LEGAL (22 out 2026) — corre dentro de
   test.mjs (mesma contagem).

   O email de confirmação ganhou, da biblioteca legal-comum: a nota do custo
   da chamada junto de cada telefone (DL 59/2021), a garantia de 3 anos e a
   dos usados por acordo (DL 84/2021), a retoma do usado nos pneus novos e nas
   baterias (DL 152-D/2017), os centros RAL (Lei 144/2015), o formulário de
   livre resolução e as condições gerais no corpo (DL 24/2014, art. 6.º; DL
   7/2004, art. 31.º), e o botão «Ver a minha encomenda» com o session_id.

   1. comoAntes(): tira dos emails novos só estas peças, e devolve o email que
      o Worker de antes escrevia. É o que deixa a bateria W-dados continuar a
      provar «igual a antes, byte a byte» contra o mesmo commit: se mudasse
      mais alguma coisa, a comparação apanhava.
   2. Cada peça, no texto E no html (memória email-transaccional-texto-e-html),
      e as condições gerais guardadas no checkout (uma escrita por versão).
   ============================================================= */
import { GARANTIA_BENS, GARANTIA_USADOS_18, AVISO_RETOMA } from '../legal-comum/index.mjs';
import { link, separador } from '../src/email-html.js';
import { blocosDosTermos } from '../src/condicoes.js';
import worker from '../src/index.js';
import { kvFalso, redeFalsa, palco, eventos, SITE, TERMOS_DO_REPOSITORIO, pdfDoEmail, semQuebras } from './palco.mjs';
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
    /* A CONFIRMAÇÃO DESDE 1 DEZ 2026: o texto legal saiu do corpo para um PDF
       anexo (mail.js, confirmacaoCliente). O começo (artigos, entrega, prazo e
       o botão) ficou igual, e é só esse que se compara: corta-se a de antes e
       a de agora no mesmo sítio (por isso os chamadores passam as duas por
       aqui), e o anexo sai. O resto prova-se no PDF (grupo1.mjs). */
    /* Os portes a combinar já não dizem «Grátis» na tabela (1 dez 2026). */
    if (o.html) o.html = o.html.replace(/(>Portes \([^<]*\)<\/td>\s*<td[^>]*>)A combinar(<)/, '$1Grátis$2');
    /* O aviso à loja ganhou HTML a 1 dez 2026 (antes só tinha texto, que
       ficou igual e continua a ser comparado); o HTML prova-se em aviso-loja.mjs. */
    if (/^\[Loja\]/.test(o.subject || '')) delete o.html;
    if (/confirmada/.test(o.subject || '')) {
      o.text = o.text.split(/\n\n(?=DIREITO DE LIVRE RESOLUÇÃO\n|Em anexo vão as condições)/)[0];
      if (o.html) {
        const i = o.html.indexOf(separador());
        o.html = (i >= 0 ? o.html.slice(0, i) : o.html)
          .replace('As condições da compra vão em anexo (PDF).', 'Prazo de entrega e direito de livre resolução em baixo.');
      }
    }
    delete o.attachments;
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
    for (const ev of evs) await p.webhook(ev);
    return { checkout, encomenda, escritasDoCheckout, kv, rede, registo, e,
      confirmacao: rede.resend.find((m) => /confirmada/.test(m.subject)),
      referencia: rede.resend.find((m) => /Referência Multibanco/.test(m.subject)) };
  } finally {
    [console.log, console.error] = [log, error];
  }
}

function bloco(texto, titulo) {
  const ls = texto.split('\n');
  const i = ls.indexOf(titulo);
  if (i < 0) return null;
  const fim = ls.indexOf('', i);
  return ls.slice(i + 1, fim < 0 ? undefined : fim);
}

export async function correr({ ok }) {
  const eq = (nome, a, b) => ok(nome, JSON.stringify(a) === JSON.stringify(b), `\n     obtido:   ${JSON.stringify(a)}\n     esperado: ${JSON.stringify(b)}`);
  const SIGLAS = ['CICAP', 'CACCL', 'CIAB', 'TRIAVE', 'CACRC', 'CIMAAL', 'CACC RAM', 'CIMARA', 'CAUAL', 'CNIACC'];

  console.log('\nGrupo 1 — a confirmação: o corpo curto, e no PDF o telefone, a garantia, a retoma, a RAL, o formulário e as condições gerais');
  const R = await conduzir({ mb: true });
  const { text, html } = R.confirmacao;
  /* Desde 1 dez 2026 o texto legal vai num PDF anexo (mail.js,
     confirmacaoCliente): o corpo leva só a encomenda. As peças do grupo 1
     provam-se agora no PDF; as frases procuram-se sem as quebras de linha da
     página. */
  const pdfLinhas = pdfDoEmail(R.confirmacao) || '';
  const pdf = semQuebras(pdfLinhas);
  const anexo = (R.confirmacao.attachments || [])[0];
  ok('a confirmação leva um PDF, condicoes-<encomenda>.pdf, «Condições da sua compra»',
    (R.confirmacao.attachments || []).length === 1 && anexo.filename === `condicoes-${R.encomenda.order_id}.pdf` && anexo.content_type === 'application/pdf'
    && pdf.startsWith(`Condições da sua compra Encomenda ${R.encomenda.order_id} · Armazém dos Pneus`), anexo && anexo.filename);
  ok('o corpo é curto e já não leva o texto legal (texto e html)',
    text.length < 2500 && !/RESOLUÇÃO ALTERNATIVA|Resolução alternativa|ANEXO 1|Anexo 1|ANEXO 2|CICAP|Formulário de livre resolução|Livro de Reclamações/.test(text + html), text.length);
  const nota = 'Em anexo vão as condições da compra, a garantia e o formulário de livre resolução (PDF).';
  ok('o corpo diz que as condições vão em anexo, no texto e no html', text.includes(`\n${nota}\n`) && html.includes(nota));
  ok('o corpo diz quem vende (denominação, nome e NIF), no texto e no html',
    text.includes('\nVendido por Motivar & Lucrar, Unipessoal, Lda. («Armazém dos Pneus»), NIF 516324950.\n')
    && html.includes('Vendido por Motivar &amp; Lucrar, Unipessoal, Lda. («Armazém dos Pneus»), NIF 516324950.'));

  // Telefone com a nota (DL 59/2021), no Vendedor do PDF e no email do Multibanco.
  ok('PDF: o Vendedor com a nota do custo da chamada', pdf.includes('VENDEDOR Motivar & Lucrar, Unipessoal, Lda. ("Armazém dos Pneus") NIF 516324950 · Travessa do Navega, 436 F, 3885-183 Arada, Ovar 935 218 857 (Chamada para a rede móvel nacional) · loja@exemplo.pt'), pdf);
  ok('Multibanco: «Dúvidas?» com a nota, no texto e no html',
    R.referencia.text.includes('\n  Dúvidas? 935 218 857 (Chamada para a rede móvel nacional)\n') && R.referencia.html.includes('Dúvidas? 935 218 857 (Chamada para a rede móvel nacional)</p>'));
  ok('nenhum telefone da loja fica sem a nota (texto e html dos dois emails, e o PDF)',
    ![text, html, R.referencia.text, R.referencia.html, pdf].some((t) => /935 218 857(?! \(Chamada)/.test(t)));

  // Garantia (DL 84/2021): os 3 anos; sem seminovos, nada dos 18 meses.
  ok('PDF: a garantia é a de 3 anos (GARANTIA_BENS)', pdf.includes(`GARANTIA ${semQuebras(GARANTIA_BENS)}`));
  ok('corpo: «3 anos de garantia», no texto e no html', text.includes('Os artigos têm 3 anos de garantia.') && html.includes('Os artigos têm 3 anos de garantia.'));
  ok('sem seminovos, nada sobre os 18 meses', !pdf.includes(semQuebras(GARANTIA_USADOS_18)) && !text.includes(GARANTIA_USADOS_18) && !html.includes(escHtml(GARANTIA_USADOS_18)));

  // Retoma (DL 152-D/2017): a bateria do carrinho, no corpo e no PDF.
  const retoma = AVISO_RETOMA({ tipos: ['baterias'] });
  ok('corpo: a retoma da bateria, no texto e no html', text.includes(`\n${retoma}\n`) && html.includes(escHtml(retoma)));
  ok('PDF: a retoma, na sua secção', pdfLinhas.includes('\nRETOMA DO USADO\n') && pdf.includes(`RETOMA DO USADO ${semQuebras(retoma)}`));
  eq('a linha da bateria leva a marca da retoma; a da jante não', R.encomenda.lines.map((l) => l.retoma ?? null), [null, 'baterias']);
  const L = await conduzir({ pedido: PEDIDOS.loja });
  ok('sem pneus novos nem baterias (só jantes), não há retoma',
    !/RETOMA DO USADO|Retoma do usado|pode entregar-nos gratuitamente/.test(L.confirmacao.text + L.confirmacao.html + (pdfDoEmail(L.confirmacao) || '')));

  // RAL (Lei 144/2015): os 10 centros, no PDF, sem «aderimos» nem a plataforma ODR.
  ok('PDF: os 10 centros de competência genérica', pdfLinhas.includes('\nRESOLUÇÃO ALTERNATIVA DE LITÍGIOS\n') && SIGLAS.every((s) => pdfLinhas.includes(`\n- ${s} — `)));
  ok('nem «aderimos» nem a plataforma ODR', !/aderimos|ec\.europa\.eu\/consumers\/odr/i.test(text + html + pdf));
  // A livre resolução diz o prazo e como se exerce, sem empurrar o cliente para desistir (22 nov 2026, o Renato).
  ok('livre resolução: nem «sem indicar qualquer motivo», nem «basta comunicar-nos», nem «mudar de ideias»',
    pdfLinhas.includes('DIREITO DE LIVRE RESOLUÇÃO') && !/indicar qualquer motivo|basta comunicar|sem dar justifica|mudar de ideias/i.test(text + html + pdf));
  ok('livre resolução: o prazo e o reembolso, no PDF',
    pdf.includes(`Tem 14 dias, a contar da data em que recebe os bens, para resolver este contrato. Para o exercer, comunique-nos a sua decisão — por email, telefone, ou usando o formulário em ${SITE}/legal/livre-resolucao.html (o modelo do formulário vai também no fim deste documento). Reembolsamos em 14 dias, pelo mesmo meio de pagamento, incluindo os portes de entrega standard.`));

  // A renúncia da montagem imediata (DL 24/2014, art. 17.º): só a quem a pediu EXPRESSAMENTE.
  const notaMI = 'Nota: pediu expressamente a montagem imediata. Uma vez prestado esse serviço, perde o direito de livre resolução quanto a ele — mantendo-o integralmente quanto aos bens.';
  const frase = 'da montagem imediata que pediu, deixa de poder desistir depois de feita';
  ok('montagem imediata pedida: a nota no PDF, e a frase no corpo (texto e html)',
    semQuebras(pdfDoEmail(L.confirmacao)).includes(notaMI) && L.confirmacao.text.includes(frase) && L.confirmacao.html.includes(frase));
  const SoMontagem = await conduzir({ pedido: { ...PEDIDOS.loja, montagem: true, montagem_imediata: false } });
  ok('só montagem, sem a imediata: nem a nota nem a frase (seria afirmar uma renúncia que não existiu)',
    SoMontagem.confirmacao && !/montagem imediata/i.test(SoMontagem.confirmacao.text + SoMontagem.confirmacao.html + (pdfDoEmail(SoMontagem.confirmacao) || '')));

  // Formulário de livre resolução (DL 24/2014, Anexo, Parte B), com o vendedor, no fim do PDF.
  const para = '— Para Motivar & Lucrar, Unipessoal, Lda. («Armazém dos Pneus»), Travessa do Navega, 436 F, 3885-183 Arada, Ovar, loja@exemplo.pt:';
  ok('PDF: o formulário no fim, com o vendedor preenchido', pdfLinhas.includes('\nFORMULÁRIO DE LIVRE RESOLUÇÃO\nFormulário de livre resolução\n') && pdf.includes(semQuebras(para)));

  // Condições gerais (DL 7/2004, art. 31.º): as do checkout, guardadas no KV.
  const hash = R.encomenda.condicoes_gerais;
  ok('a encomenda guarda o hash das condições gerais', /^[0-9a-f]{32}$/.test(hash), hash);
  const guardado = JSON.parse(R.kv.mapa.get(`termos:${hash}`) || 'null');
  ok('o KV tem o texto dessa versão (termos:<hash>)', guardado && guardado.v === 1 && Array.isArray(guardado.blocos) && guardado.blocos.length === 9, guardado);
  eq('o /checkout grava a encomenda, a sessão e, por ser a primeira vez, os Termos — por esta ordem',
    R.escritasDoCheckout.map((o) => o.split(':')[0]), ['put order', 'put session', 'put termos']);
  const R2 = await conduzir({ kv: R.kv });
  eq('um segundo /checkout com os mesmos Termos não os grava outra vez', R2.escritasDoCheckout.map((o) => o.split(':')[0]), ['put order', 'put session']);
  ok('PDF: as condições gerais trazem os Termos do checkout, com os títulos, os itens e a ligação por extenso',
    pdfLinhas.includes('CONDIÇÕES GERAIS (OS TERMOS E CONDIÇÕES DE VENDA PUBLICADOS QUANDO FEZ A ENCOMENDA)') && pdfLinhas.includes('\n1. Objeto\n')
    && pdf.includes('Como se faz a encomenda • Escolhe os artigos. • Carrega em «Pagar agora».')
    && pdf.includes('modelo de formulário (https://armazemdospneus.pt/legal/livre-resolucao.html) & o seu uso é facultativo.'), pdf);
  ok('nada dos marcadores, do SVG nem do texto só para leitores de ecrã', !/<!--|ap:atualizacao|abre numa nova janela|<path/.test(text + pdf) && !/ap:atualizacao|abre numa nova janela/.test(html));

  // O botão «Ver a minha encomenda» leva o session_id (sem ele, a página dizia que não conseguia confirmar).
  ok('o botão leva o session_id da encomenda', html.includes(`${SITE}/obrigado.html?session_id=${R.e.sessao}`) && !html.includes(`href="${SITE}/obrigado.html"`));

  // Os Termos não respondem no checkout: a venda segue, e o email leva a ligação.
  const F = await conduzir({ termos: () => new Response('erro', { status: 500 }) });
  ok('Termos em 500 no checkout: a venda segue (200), sem hash e sem escrita a mais',
    F.checkout.status === 200 && !Object.hasOwn(F.encomenda, 'condicoes_gerais') && F.escritasDoCheckout.length === 2, F.checkout);
  ok('   o email sai na mesma, com a ligação para os Termos no PDF', F.confirmacao && semQuebras(pdfDoEmail(F.confirmacao)).includes(`As condições gerais em vigor estão em ${SITE}/legal/termos.html (pode guardá-las e imprimi-las).`));
  ok('   e fica registado', F.registo.some((l) => l.includes('condições gerais: os Termos não se leram no checkout')));
  const G = await conduzir({ termos: () => { throw new TypeError('fetch failed'); } });
  ok('Termos sem rede no checkout: a venda segue', G.checkout.status === 200 && !Object.hasOwn(G.encomenda, 'condicoes_gerais'));

  // comoAntes() sabe dizer «diferente» (memória afirmacao-vazia-nao-prova).
  const mexido = [{ ...R.confirmacao, text: R.confirmacao.text.replace('TOTAL PAGO', 'TOTAL') }];
  ok('comoAntes() não apaga uma mudança fora das peças do grupo 1', comoAntes(mexido)[0].text !== comoAntes([R.confirmacao])[0].text);
  const cortada = comoAntes([R.confirmacao])[0];
  ok('comoAntes() corta a confirmação depois da entrega e tira o PDF (é a parte que ficou igual à de antes)',
    !/Em anexo vão|Vendido por|ANEXO 1|Anexo 1/.test(cortada.text + cortada.html) && !('attachments' in cortada) && /Prazo máximo de entrega/.test(cortada.text));

  // Os Termos do repositório lêem-se inteiros.
  const blocos = blocosDosTermos(TERMOS_DO_REPOSITORIO(), `${SITE}/legal/`);
  ok(`os Termos do repositório dão ${blocos.length} blocos, com «Como se faz a encomenda», a retoma e os centros RAL`,
    blocos.length > 40 && blocos.some((b) => b.tipo === 'titulo' && b.texto === 'Como se faz a encomenda')
    && blocos.some((b) => b.texto.startsWith('Ao comprar pneus novos')) && blocos.some((b) => b.tipo === 'item' && b.texto.startsWith('CNIACC')));
  ok('   sem restos de HTML', !blocos.some((b) => /[<>]|-->/.test(b.texto)), blocos.filter((b) => /[<>]/.test(b.texto)));
}
