/* =============================================================
   ARMAZÉM DOS PNEUS — emails transacionais (Cloudflare; Resend de reserva)
   -------------------------------------------------------------
   Três emails:
     1. avisoLoja        — ao dono, com TUDO o que ele precisa para emitir a
                           fatura certificada no mesmo dia (inclui o NIF, que
                           deliberadamente nunca é enviado para a Stripe).
     2. confirmacaoCliente — exigido pelo art. 6.º do DL 24/2014 ("suporte
                           duradouro") e pelo art. 29.º do DL 7/2004 (aviso de
                           receção). O recibo automático da Stripe NÃO cumpre
                           isto: não tem prazo de entrega, direito de livre
                           resolução, formulário, nem identificação do vendedor.
     3. referenciaMultibanco — entidade/referência por email, para o cliente
                           não depender de ter deixado o separador aberto.

   Prazos, custo da devolução, contactos e dados da empresa vêm do RETRATO
   guardado na encomenda no momento do checkout (termos.js): o email repete o
   que se prometeu antes do pagamento. Uma encomenda antiga, sem retrato, usa
   os valores de sempre. Com pneus seminovos de garantia reduzida, o retrato
   traz também a garantia que o cliente aceitou, artigo a artigo, e a
   confirmação e o aviso ao dono dizem-na (garantia.js).

   Por onde saem (send(), mais abaixo): pela ligação EMAIL, o Email Sending da
   Cloudflare (desde 1 dez 2026); se ela falhar, pelo Resend, que fica de
   reserva enquanto houver RESEND_API_KEY.
   Sem nenhum dos dois, as funções não falham: registam e seguem (conta como
   enviado — insistir não muda nada). Um envio que os dois recusam (429, 5xx)
   devolve { ok: false }, e o webhook responde 500 DE PROPÓSITO: a Stripe
   reentrega o evento (até 3 dias) e o envio repete-se. Com o 200 dado, a
   confirmação ao cliente nunca chegava a sair.
   ============================================================= */

import { documento, tabelaArtigos, caixaMultibanco, botao, separador, bloco, h2, p, link, aviso, ficha, esc } from './email-html.js';
import { termosDaEncomenda, moradaLinha, custoDevolucaoCentimos } from './termos.js';
/* As peças legais comuns aos sites do Renato (cópia em worker/legal-comum,
   instalada pelo _ferramentas/legal-comum/instalar.mjs; não se edita à mão):
   a garantia, a retoma, o formulário de livre resolução, os centros RAL e a
   nota do custo da chamada. Os textos são os mesmos dos Termos do site. */
import { GARANTIA_BENS, GARANTIA_USADOS_18, AVISO_RETOMA, formularioLivreResolucao, FORMULARIO_LIVRE_RESOLUCAO, ralTexto, notaChamada } from '../legal-comum/index.mjs';
import { condicoesDaEncomenda } from './condicoes.js';
import { novoPdf } from './pdf.js';

const RESEND = 'https://api.resend.com/emails';

/**
 * Constrói o HTML com rede de segurança: se o template lançar por qualquer
 * razão, o email sai só em texto em vez de não sair. Um email que falha nunca
 * pode impedir o webhook de responder 200 à Stripe.
 */
function seguro(fn, assunto) {
  try { return fn(); } catch (e) { console.error('HTML do email falhou, envio só texto:', assunto, e.message); return null; }
}

function eur(cents) { return (cents / 100).toFixed(2).replace('.', ',') + ' €'; }

/* A NOTA DO CUSTO DA CHAMADA (DL 59/2021, art. 3.º, n.º 3) junto de cada número
   que os emails mostram, na forma que o site usa («para a rede móvel»). Um
   número fora dos formatos nacionais sai sem nota: a biblioteca não a inventa. */
export function telefoneComNota(numero) {
  const n = String(numero ?? '').trim();
  if (!n) return '';
  let nota = null;
  try { nota = notaChamada(n, { frase: 'com-a' }); } catch { nota = null; }
  return nota ? `${n} (${nota})` : n;
}
const contactoComNota = (t) => [telefoneComNota(t.contactos.telefone), t.contactos.email].filter(Boolean).join(' · ');

/* A RETOMA GRATUITA DO USADO (DL 152-D/2017, art. 13.º): os tipos que estão na
   encomenda (o pricing.js marca as linhas de pneus novos e de baterias). Uma
   encomenda antiga, sem a marca, fica sem o aviso. */
export function tiposDeRetoma(order) {
  const tem = new Set((order.lines || []).map((l) => l && l.retoma).filter(Boolean));
  return ['pneus', 'baterias'].filter((x) => tem.has(x));
}

/* O BOTÃO «VER A MINHA ENCOMENDA»: a obrigado.html só sabe que encomenda é com
   o ?session_id= (sem ele, dizia «Não conseguimos confirmar a encomenda»). A
   chave session:<id> fica no KV os mesmos 400 dias da encomenda. */
export function ligacaoDaEncomenda(site, order) {
  const sid = order && order.session_id;
  return typeof sid === 'string' && /^cs_[A-Za-z0-9_]{10,}$/.test(sid)
    ? `${site}/obrigado.html?session_id=${encodeURIComponent(sid)}`
    : null;
}

/* O FORMULÁRIO DE LIVRE RESOLUÇÃO (DL 24/2014, Anexo, Parte B), já com o
   vendedor preenchido, para ir no PDF da confirmação e não só como ligação. */
function formularioDoVendedor(t) {
  try {
    return formularioLivreResolucao({ nome: `${t.empresa.denominacao} («${t.empresa.nome}»)`, morada: moradaLinha(t), email: t.contactos.email });
  } catch {
    return FORMULARIO_LIVRE_RESOLUCAO;
  }
}

/* OS CENTROS DE ARBITRAGEM (Lei 144/2015, art. 18.º): os de competência
   genérica, como nos Termos do site. */
const RAL = () => ralTexto({ ambito: 'nacional' });

/* MAIL_TO é para onde vai o aviso INTERNO de encomenda paga.
   O email PÚBLICO da loja (contactos.email do site.json, que o dono muda no
   painel; STORE_EMAIL de recurso) aparece no email ao cliente e é o reply-to
   das mensagens que ele recebe. São coisas diferentes — o aviso interno pode ir
   para quem gere as encomendas, mas o cliente tem de ver (e responder para) o
   email oficial da loja. */

/* O MAIL_FROM («Armazém dos Pneus <encomendas@…>») na forma que a ligação da
   Cloudflare pede: { email, name }. Sem nome, só o endereço (um objecto sem
   `name` faz o send() lançar um TypeError). */
export function remetente(mailFrom) {
  const s = String(mailFrom || '').trim();
  const m = s.match(/^\s*"?([^"<]*?)"?\s*<([^<>\s]+@[^<>\s]+)>\s*$/);
  if (m) return m[1].trim() ? { email: m[2], name: m[1].trim() } : m[2];
  return s;
}

/* Os bytes de um anexo em base64 (só o Resend o pede assim), aos bocados: um
   PDF com os Termos inteiros rebentava a pilha de argumentos de uma vez. */
function base64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}

/* `anexos`: [{ nome, tipo, bytes }] — o PDF das condições, na confirmação. Na
   ligação da Cloudflare vão em BYTES e como «attachment»: provado num envio a
   sério (1 dez 2026) que uma string base64 chega estragada e que o «inline»
   chega vazio. */
async function send(env, { to, subject, text, html, replyTo, anexos = [] }) {
  // 1. A Cloudflare. A ligação lança um erro com `code` (E_DAILY_LIMIT_EXCEEDED,
  // E_DELIVERY_FAILED…) quando não aceita o email; aí tenta-se o Resend. Se a
  // Cloudflare falhar DEPOIS de entregar, o cliente recebe dois emails iguais:
  // é o mal menor (ver enviarEMarcar em index.js).
  if (env.EMAIL) {
    try {
      await env.EMAIL.send({
        from: remetente(env.MAIL_FROM),
        to,
        subject,
        text,
        ...(html ? { html } : {}),
        ...(replyTo ? { replyTo } : {}),
        ...(anexos.length ? { attachments: anexos.map((a) => ({ filename: a.nome, content: a.bytes, type: a.tipo, disposition: 'attachment' })) } : {}),
      });
      return { ok: true, via: 'cloudflare' };
    } catch (e) {
      console.error('Cloudflare (Email Sending) falhou', (e && e.code) || '', (e && e.message) || e, '—', subject);
      if (!env.RESEND_API_KEY) return { ok: false };
    }
  }
  // 2. O Resend, de reserva.
  if (!env.RESEND_API_KEY) { console.log('email não enviado (sem a ligação EMAIL nem RESEND_API_KEY):', subject); return { skipped: true }; }
  // O `text` NUNCA é omitido. Se só se enviasse `html`, o Resend geraria a
  // versão de texto por heurística a partir das tabelas — e num email que é
  // documento com valor legal a versão de texto tem de ser deliberada, não um
  // subproduto. Enviando os dois, o Resend usa ambos (multipart).
  const res = await fetch(RESEND, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env.MAIL_FROM, to: [to], subject, text, html: html || undefined, reply_to: replyTo || undefined,
      ...(anexos.length ? { attachments: anexos.map((a) => ({ filename: a.nome, content: base64(a.bytes), content_type: a.tipo })) } : {}),
    }),
  });
  if (!res.ok) {
    // Não relançamos: quem decide é o webhook (ver nota no topo).
    console.error('Resend falhou', res.status, await res.text().catch(() => ''));
    return { ok: false };
  }
  return { ok: true };
}

/** Cêntimos da montagem prometidos no checkout (o retrato), ou 0. */
function precoMontagemDe(order, env) {
  const m = termosDaEncomenda(order, env).montagem;
  return m && typeof m.preco_eur === 'number' ? Math.round(m.preco_eur * 100) : 0;
}

function linhas(order) {
  return order.lines.map((l) => `  ${l.qty}× ${l.name} — ${eur(l.unit_cents * l.qty)}`).join('\n');
}

/* A garantia acordada dos pneus seminovos (DL 84/2021, art. 12.º), do retrato:
   o que o cliente aceitou na caixa do checkout (garantia.js). Só nas
   encomendas que os têm; vai no PDF da confirmação. */
const GARANTIA_ACORDADA = 'Pneus seminovos (bens usados), com a garantia reduzida por acordo que aceitou antes de pagar (art. 12.º do DL 84/2021):';
/* No aviso ao dono vai também o texto aceite, a versão e a hora do checkout: a
   encomenda só fica no KV 400 dias depois da última escrita (menos do que os 18
   meses da garantia), e este email é a prova que fica. */
function garantiaDono(order, g) {
  const quando = typeof order.created_at === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(order.created_at)
    ? ` em ${order.created_at.slice(0, 16).replace('T', ' ')} UTC` : '';
  return ['', 'GARANTIA DOS PNEUS SEMINOVOS (reduzida por acordo: o cliente aceitou-a antes de pagar)',
    ...g.artigos.map((a) => `  ${a.nome} — ${a.meses} meses`),
    `  Texto aceite no checkout${quando} (versão ${g.versao}): «${g.texto}»`];
}

function entregaTexto(order) {
  if (order.entrega !== 'ctt') return 'Levantar e montar na loja (grátis)';

  // A morada da Stripe (shipping_details) só existe se o evento
  // checkout.session.completed tiver sido aplicado. O email ao dono é muitas
  // vezes disparado por payment_intent.succeeded, que não a traz — e sem
  // recurso ao que o cliente escreveu no NOSSO formulário, o dono recebia uma
  // encomenda para enviar sem saber para onde.
  const c = order.cliente || {};
  const s = order.shipping_details || {};
  const a = s.address || {};
  const daStripe = [a.line1, a.line2, [a.postal_code, a.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const doFormulario = [c.morada, [c.cp, c.localidade].filter(Boolean).join(' ')].filter(Boolean).join(', ');

  const nome = s.name || c.nome || '';
  const morada = daStripe || doFormulario;
  // Com "portes a combinar", o cliente pagou só os artigos. Tem de ficar dito
  // aqui, porque estes emails são o suporte duradouro da encomenda — é neles
  // que o cliente confirma o que pagou e o que ainda falta acordar.
  const linhas = [order.shipping_quote_later
    ? `Envio CTT (${order.weight_kg} kg) — portes AINDA NÃO COBRADOS, a combinar`
    : `Envio CTT (${order.weight_kg} kg) — ${eur(order.shipping_cents)}`];
  if (nome) linhas.push('  ' + nome);
  if (morada) linhas.push('  ' + morada);
  else linhas.push('  ⚠ SEM MORADA — contactar o cliente antes de despachar');
  // Se as duas existirem e não coincidirem, quem despacha tem de saber.
  if (daStripe && doFormulario && daStripe.replace(/\s+/g, '') !== doFormulario.replace(/\s+/g, '')) {
    linhas.push('  ⚠ a morada indicada na Stripe difere da do formulário:');
    linhas.push('    formulário: ' + doFormulario);
  }
  return linhas.join('\n');
}

/* ---------- 1. Aviso ao dono da loja ---------- */
export function avisoLoja(env, order) {
  const c = order.cliente || {};
  // Se o valor cobrado divergir do nosso, o dono TEM de saber antes de faturar
  // — este email é o gatilho da fatura, e faturar o valor errado é um problema
  // fiscal, não um detalhe. Vai a abrir, não enterrado no fim.
  const mm = order.amount_mismatch;
  // A garantia que o cliente aceitou nos pneus seminovos: o dono tem de a
  // conhecer (e este email fica-lhe como prova do acordo).
  const g = termosDaEncomenda(order, env).garantia_usados;
  const text = [
    mm ? '*** ATENÇÃO: O VALOR COBRADO NÃO É O ESPERADO ***' : null,
    mm ? `    Esperávamos ${eur(mm.esperado)} e foram cobrados ${eur(mm.cobrado)}.` : null,
    mm ? '    NÃO emita a fatura sem confirmar o valor no dashboard da Stripe.' : null,
    mm ? '' : null,
    `PAGAMENTO CONFIRMADO — ${order.order_id}`,
    `Total recebido: ${eur(mm ? mm.cobrado : order.total_cents)}`,
    '',
    'ARTIGOS',
    linhas(order),
    `  Subtotal: ${eur(order.subtotal_cents)}`,
    `  Portes: ${order.shipping_quote_later ? 'A COMBINAR — não cobrados' : (order.shipping_cents ? eur(order.shipping_cents) : 'grátis')}`,
    `  TOTAL: ${eur(order.total_cents)}`,
    ...(g ? garantiaDono(order, g) : []),
    '',
    'ENTREGA',
    '  ' + entregaTexto(order),
    order.shipping_quote_later ? '' : null,
    order.shipping_quote_later ? '  ⚠ PORTES POR ACORDAR. Contacte o cliente com o valor do envio ANTES' : null,
    order.shipping_quote_later ? '    de despachar. Só pode cobrá-lo se ele aceitar — se não aceitar, fica' : null,
    order.shipping_quote_later ? '    o levantamento na loja ou o reembolso. Cobre-o à parte (link de' : null,
    order.shipping_quote_later ? '    pagamento da Stripe, MB WAY ou na loja) e facture-o à parte.' : null,
    '',
    'CLIENTE (para a fatura)',
    `  Nome: ${c.nome || '—'}`,
    `  NIF: ${c.nif || '(não indicado)'}`,
    `  Telemóvel: ${c.telefone || '—'}`,
    `  Email: ${c.email || '—'}`,
    c.matricula ? `  Matrícula (montagem): ${c.matricula}` : null,
    c.montagem ? `  QUER MONTAGEM na loja — combinar dia/hora por telefone${precoMontagemDe(order, env)
      ? ` (${eur(precoMontagemDe(order, env))}, a cobrar na oficina: o preço mostrado no checkout)` : ''}` : null,
    c.montagem_imediata ? '  Pediu montagem IMEDIATA: renunciou à livre resolução quanto ao serviço' : null,
    c.notas ? `  Notas: ${c.notas}` : null,
    '',
    'A FAZER HOJE',
    mm ? '  0. CONFIRMAR O VALOR REAL NA STRIPE ANTES DE FATURAR (ver aviso no topo).' : null,
    '  1. Emitir a fatura no programa certificado, com data de HOJE',
    '     (data do pagamento, não a da encomenda), na série ONLINE.',
    // Sem portes cobrados não há linha de portes para facturar. Mandar fazer
    // "linhas separadas: artigos, portes" numa encomenda sem portes só levava
    // a uma fatura errada.
    order.shipping_quote_later
      ? '  2. Linhas separadas: artigos (IVA 23%) e ecovalor. SEM linha de portes —'
      : '  2. Linhas separadas: artigos (IVA 23%), portes (IVA 23%), ecovalor.',
    order.shipping_quote_later
      ? '     ainda não foram cobrados. O envio é faturado depois, à parte.'
      : null,
    '  3. Enviar a fatura ao cliente.',
    '',
    `Método: ${order.payment_method || '—'} · Stripe: ${order.payment_intent || '—'}`,
  ].filter((l) => l !== null).join('\n');

  // Prefixo [Loja] constante para o dono poder criar um filtro no Gmail; a
  // diferença a seguir é o que o faz olhar.
  const subject = mm
    ? `[Loja] VERIFICAR VALOR — ${order.order_id} cobrou ${eur(mm.cobrado)}, esperado ${eur(mm.esperado)}`
    : `[Loja] Pagamento confirmado ${order.order_id} — ${eur(order.total_cents)}`;

  /* O MESMO EM HTML, para se ler no telemóvel (o Renato, 1 dez 2026, ao ver o
     texto simples no iPhone: «Que email é este? Tens de melhorar muito este
     email»). Como a folha de trabalho do ithos: os avisos destacados só quando
     há o que fazer, os artigos, o cliente em duas colunas (o telefone e o
     email tocam-se), a entrega e a fatura. Os mesmos factos do texto (memória
     email-transaccional-texto-e-html); o texto fica igual ao de antes, e os
     testes continuam a compará-lo com o Worker antigo. */
  const site = (env.SITE_URL || 'https://armazemdospneus.pt').replace(/\/+$/, '');
  const montagemCents = c.montagem ? precoMontagemDe(order, env) : 0;
  const quando = typeof order.created_at === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(order.created_at)
    ? ` em ${order.created_at.slice(0, 16).replace('T', ' ')} UTC` : '';
  const fatura = [
    mm ? '0. Confirmar o valor real na Stripe antes de faturar.' : null,
    '1. Emitir a fatura no programa certificado, com a data de hoje (a do pagamento, não a da encomenda), na série ONLINE.',
    order.shipping_quote_later
      ? '2. Linhas separadas: artigos (IVA 23%) e ecovalor. Sem linha de portes: ainda não foram cobrados, e o envio fatura-se depois, à parte.'
      : '2. Linhas separadas: artigos (IVA 23%), portes (IVA 23%) e ecovalor.',
    '3. Enviar a fatura ao cliente.',
  ].filter(Boolean);
  const html = seguro(() => documento({
    assunto: subject,
    preheader: mm
      ? `Verificar o valor: foram cobrados ${eur(mm.cobrado)} e esperávamos ${eur(mm.esperado)}.`
      : `Recebemos ${eur(order.total_cents)}${c.nome ? ` de ${c.nome}` : ''}. Emitir a fatura hoje.`,
    titulo: mm ? 'Verificar o valor' : 'Pagamento recebido',
    subtitulo: `N.º ${order.order_id}${order.payment_method ? ` · ${order.payment_method}` : ''}`,
    siteUrl: site,
    rodape: 'Aviso interno da loja online armazemdospneus.pt, só para a loja.',
    corpo: [
      mm ? aviso(`Atenção: foram cobrados ${esc(eur(mm.cobrado))} e esperávamos ${esc(eur(mm.esperado))}. Não emita a fatura sem confirmar o valor na Stripe.`) : '',
      order.shipping_quote_later
        ? aviso('Portes por acordar: contacte o cliente com o valor do envio antes de despachar. Só os pode cobrar se ele aceitar; se não aceitar, fica o levantamento na loja ou o reembolso. Cobre-os e fature-os à parte.')
        : '',
      tabelaArtigos(order),
      g ? bloco(h2('Garantia acordada (pneus seminovos)')
        + p(g.artigos.map((a) => `${esc(a.nome)} — <strong>${esc(a.meses)} meses</strong>`).join('<br>'))
        + p(`<span style="font-size:12px;line-height:18px;">Texto aceite no checkout${esc(quando)} (versão ${esc(g.versao)}): «${esc(g.texto)}»</span>`, 'last'),
      '24px 40px 8px 40px') : '',
      bloco(h2('Cliente') + ficha([
        ['Nome', esc(c.nome || '—')],
        ['NIF', esc(c.nif || '(não indicado)')],
        ['Telemóvel', c.telefone ? link(`tel:${String(c.telefone).replace(/[^\d+]/g, '')}`, c.telefone) : '—'],
        ['Email', c.email ? link(`mailto:${c.email}`, c.email) : '—'],
        c.matricula ? ['Matrícula', esc(c.matricula)] : null,
        c.montagem || c.montagem_imediata ? ['Montagem', [
          c.montagem ? `Sim — combinar o dia e a hora por telefone${montagemCents ? ` (${esc(eur(montagemCents))}, a cobrar na oficina: o preço mostrado no checkout)` : ''}.` : '',
          c.montagem_imediata ? 'Pediu-a imediata: renunciou à livre resolução quanto ao serviço.' : '',
        ].filter(Boolean).join(' ')] : null,
        c.notas ? ['Notas', esc(c.notas)] : null,
      ]), '24px 40px 8px 40px'),
      bloco(h2('Entrega') + p(esc(entregaTexto(order)).replace(/\n\s*/g, '<br>'), 'last'), '16px 40px 8px 40px'),
      bloco(h2('Fatura') + p(fatura.map(esc).join('<br>'), 'last'), '16px 40px 8px 40px'),
      bloco(p([
        order.payment_method ? `Pago por ${esc(order.payment_method)}` : null,
        order.payment_intent ? `Stripe ${esc(order.payment_intent)}` : null,
      ].filter(Boolean).join(' · ') + `${order.payment_method || order.payment_intent ? '<br>' : ''}Responder a este email escreve ao cliente.`, 'last'), '16px 40px 32px 40px'),
    ].join('\n'),
  }), subject);

  return send(env, { to: env.MAIL_TO, subject, text, html, replyTo: (order.cliente || {}).email });
}

/* ---------- 2. Confirmação ao cliente (suporte duradouro) ---------- */
/* O CORPO SÓ COM A ENCOMENDA (o Renato, 1 dez 2026: «os emails do Armazém dos
   Pneus estão gigantes e com uma data de informação desnecessária»; o ithos é
   assim desde 20 out 2026). O que a lei manda entregar em suporte duradouro
   (DL 24/2014, art. 6.º; DL 7/2004, art. 31.º) vai num PDF anexo, «Condições da
   sua compra», com as mesmas palavras que antes iam no corpo: a livre resolução
   (e a renúncia da montagem imediata, se a pediu), a garantia, a retoma, o
   vendedor, o Livro de Reclamações, os centros de arbitragem, os Termos que
   estavam publicados no checkout e o formulário.
   O começo (artigos, entrega e prazo) ficou igual ao de antes, byte a byte: os
   testes comparam-no com o Worker antigo (grupo1.mjs, comoAntes). */
export async function confirmacaoCliente(env, order) {
  const c = order.cliente || {};
  if (!c.email) return { skipped: true };
  // Ao cliente diz-se o que ele efetivamente pagou, não o que esperávamos
  // cobrar. Se divergir, o dono já foi alertado para conferir antes de faturar.
  const pago = order.amount_mismatch ? order.amount_mismatch.cobrado : order.total_cents;
  const t = termosDaEncomenda(order, env);
  // O custo da devolução segue o que o checkout mostrou (returns.return_cost_eur):
  // 0 = a loja paga, que era o que este email dizia sempre.
  const devolucao = custoDevolucaoCentimos(t);
  // O preço da montagem que o checkout mostrou, se o cliente a pediu.
  const montagemCents = c.montagem ? precoMontagemDe(order, env) : 0;
  const site = (env.SITE_URL || 'https://armazemdospneus.pt').replace(/\/+$/, '');
  const retoma = tiposDeRetoma(order);
  const formulario = formularioDoVendedor(t);
  const condicoes = await condicoesDaEncomenda(env, order);
  const anexo = pdfDaConfirmacao(order, { t, c, devolucao, retoma, formulario, condicoes, site });
  const direitos = direitosNoCorpo(t, c);
  const vendido = `Vendido por ${t.empresa.denominacao} («${t.empresa.nome}»), NIF ${t.empresa.nif}.`;
  const retomaTexto = retoma.length ? AVISO_RETOMA({ tipos: retoma }) : null;
  const text = [
    `Olá${c.nome ? ' ' + String(c.nome).split(' ')[0] : ''},`,
    '',
    `Recebemos o seu pagamento. A sua encomenda ${order.order_id} está confirmada.`,
    '',
    'ARTIGOS',
    linhas(order),
    `  Subtotal: ${eur(order.subtotal_cents)}`,
    `  Portes: ${order.shipping_quote_later ? 'não incluídos — a combinar consigo' : (order.shipping_cents ? eur(order.shipping_cents) : 'grátis (levantamento na loja)')}`,
    `  TOTAL PAGO: ${eur(pago)} (IVA 23% incluído)`,
    '',
    'ENTREGA',
    '  ' + entregaTexto(order),
    montagemCents ? `  Montagem na loja: ${eur(montagemCents)} — paga na oficina, não incluída no total pago.` : null,
    `  Prazo máximo de entrega: ${t.prazos.max_dias} dias a contar de hoje.`,
    order.shipping_quote_later ? '' : null,
    order.shipping_quote_later ? '  PORTES AINDA NÃO COBRADOS' : null,
    order.shipping_quote_later ? '  O valor que pagou cobre apenas os artigos. Contactamo-lo com o custo do' : null,
    order.shipping_quote_later ? '  envio e só despachamos depois de o aceitar. Se não concordar com o valor,' : null,
    order.shipping_quote_later ? '  pode levantar a encomenda na loja sem pagar portes, ou cancelá-la e ser' : null,
    order.shipping_quote_later ? '  reembolsado na totalidade.' : null,
    '',
    NOTA_DO_ANEXO,
    direitos,
    retomaTexto ? '' : null,
    retomaTexto,
    '',
    vendido,
    '',
    'Qualquer dúvida, responda a este email.',
    '',
    'Obrigado pela sua preferência.',
    'Armazém dos Pneus',
  ].filter((l) => l !== null).join('\n');

  const assunto = `Encomenda ${order.order_id} confirmada — Armazém dos Pneus`;
  const ligacao = ligacaoDaEncomenda(site, order);

  // O html diz o mesmo que o texto simples: nenhuma informação vive só num dos dois.
  const html = seguro(() => documento({
    assunto,
    preheader: `Encomenda ${order.order_id} confirmada — total ${(pago / 100).toFixed(2).replace('.', ',')} €. As condições da compra vão em anexo (PDF).`,
    titulo: 'Encomenda confirmada',
    subtitulo: `N.º ${order.order_id} · recebemos o seu pagamento`,
    siteUrl: site,
    corpo: [
      tabelaArtigos(order),
      bloco([
        h2('Entrega'),
        p(esc(entregaTexto(order)).replace(/\n\s*/g, '<br>')),
        montagemCents ? p(`Montagem na loja: <strong>${esc(eur(montagemCents))}</strong> — paga na oficina, não incluída no total pago.`) : '',
        p(`Prazo máximo de entrega: <strong>${esc(t.prazos.max_dias)} dias</strong> a contar de hoje.`,
          order.shipping_quote_later ? '' : 'last'),
        order.shipping_quote_later
          ? p('<strong>Portes ainda não cobrados.</strong> O valor que pagou cobre apenas os artigos. '
            + 'Contactamo-lo com o custo do envio e só despachamos depois de o aceitar. Se não concordar '
            + 'com o valor, pode levantar a encomenda na loja sem pagar portes, ou cancelá-la e ser '
            + 'reembolsado na totalidade.', 'last')
          : '',
      ].join(''), '24px 40px 8px 40px'),
      ligacao ? botao(ligacao, 'Ver a minha encomenda') : '',
      separador(),
      bloco([
        p(esc(NOTA_DO_ANEXO)),
        p(esc(direitos)),
        retomaTexto ? p(esc(retomaTexto)) : '',
        p(esc(vendido)),
        p(`${esc('Qualquer dúvida, responda a este email.')}<br>${esc('Obrigado pela sua preferência.')}`, 'last'),
      ].join(''), '24px 40px 32px 40px'),
    ].join('\n'),
  }), assunto);

  return send(env, { to: c.email, subject: assunto, text, html, replyTo: t.contactos.email, anexos: [anexo] });
}

const NOTA_DO_ANEXO = 'Em anexo vão as condições da compra, a garantia e o formulário de livre resolução (PDF).';

/* A linha dos direitos no corpo: o prazo e a garantia, sem empurrar ninguém a
   desistir (o Renato, 22 nov 2026). O resto está no PDF. */
function direitosNoCorpo(t, c) {
  const prazo = c.montagem_imediata
    ? 'Tem 14 dias para desistir dos artigos, a contar do dia em que os recebe; da montagem imediata que pediu, deixa de poder desistir depois de feita.'
    : 'Tem 14 dias para desistir da compra, a contar do dia em que recebe os artigos.';
  const garantia = t.garantia_usados
    ? 'A garantia de cada artigo está no PDF (nos pneus seminovos, a que aceitou antes de pagar).'
    : 'Os artigos têm 3 anos de garantia.';
  return `${prazo} ${garantia}`;
}

/* O PDF «Condições da sua compra»: o texto legal que antes enchia o corpo do
   email, com as mesmas palavras, por secções. */
const CINZA = [0.43, 0.39, 0.36];
function pdfDaConfirmacao(order, { t, c, devolucao, retoma, formulario, condicoes, site }) {
  const titulo = 'Condições da sua compra';
  const pdf = novoPdf({ titulo: `${titulo} · ${order.order_id}` });
  pdf.titulo(titulo).texto(`Encomenda ${order.order_id} · ${t.empresa.nome}`, { cor: CINZA }).filete();
  pdf.seccao('Direito de livre resolução')
    .texto(`Tem 14 dias, a contar da data em que recebe os bens, para resolver este contrato. Para o exercer, comunique-nos a sua decisão — por email, telefone, ou usando o formulário em ${site}/legal/livre-resolucao.html (o modelo do formulário vai também no fim deste documento).`)
    .texto('Reembolsamos em 14 dias, pelo mesmo meio de pagamento, incluindo os portes de entrega standard.')
    .texto(devolucao
      ? `Em caso de devolução, os custos de envio de retorno são suportados por si, no valor de ${eur(devolucao)}.`
      : 'Os custos de devolução dos bens são suportados pela loja.');
  // Só se ele pediu EXPRESSAMENTE a montagem imediata. Dizer isto a quem
  // apenas pediu montagem seria afirmar uma renúncia que não existiu.
  if (c.montagem_imediata) pdf.texto('Nota: pediu expressamente a montagem imediata. Uma vez prestado esse serviço, perde o direito de livre resolução quanto a ele — mantendo-o integralmente quanto aos bens.');
  pdf.seccao('Garantia').texto(GARANTIA_BENS);
  if (t.garantia_usados) {
    pdf.texto(GARANTIA_USADOS_18)
      .texto([GARANTIA_ACORDADA, ...t.garantia_usados.artigos.map((a) => `${a.nome} — ${a.meses} meses`)].join('\n'));
  }
  if (retoma.length) pdf.seccao('Retoma do usado').texto(AVISO_RETOMA({ tipos: retoma }));
  pdf.seccao('Vendedor').texto([
    `${t.empresa.denominacao} ("${t.empresa.nome}")`,
    `NIF ${t.empresa.nif} · ${moradaLinha(t)}`,
    contactoComNota(t),
  ].join('\n'));
  pdf.seccao('Reclamações').texto(`Livro de Reclamações eletrónico: ${t.empresa.livro_reclamacoes}`);
  pdf.seccao('Resolução alternativa de litígios').texto(RAL(), { tamanho: 9 });
  pdf.seccao('Termos e privacidade').texto(`Termos e Condições: ${site}/legal/termos.html\nPolítica de Privacidade: ${site}/legal/privacidade.html`);
  pdf.filete().seccao('Condições gerais (os Termos e Condições de Venda publicados quando fez a encomenda)');
  condicoesNoPdf(pdf, condicoes, site);
  pdf.filete().seccao('Formulário de livre resolução').texto(formulario, { tamanho: 9.5 });
  return { nome: `condicoes-${order.order_id}.pdf`, tipo: 'application/pdf', bytes: pdf.fim() };
}

/* AS CONDIÇÕES GERAIS no PDF (DL 7/2004, art. 31.º; DL 24/2014, art. 6.º): as
   que estavam publicadas quando o cliente carregou em «Pagar agora»
   (condicoes.js guarda-as no checkout). Sem elas (uma encomenda antiga, ou a
   página não respondeu nesse momento), vai a ligação. */
function condicoesNoPdf(pdf, blocos, site) {
  if (!blocos) { pdf.texto(`As condições gerais em vigor estão em ${site}/legal/termos.html (pode guardá-las e imprimi-las).`); return; }
  for (const b of blocos) {
    if (b.tipo === 'titulo') pdf.texto(b.texto, { negrito: true, tamanho: 9.5, depois: 3 });
    else pdf.texto(b.tipo === 'item' ? `• ${b.texto}` : b.texto, { tamanho: 9 });
  }
}

/* ---------- 4. Pagamento que chegou depois do reembolso ou da contestação ---------- */
/**
 * Só ao dono. A Stripe confirmou o pagamento de uma encomenda que já estava
 * reembolsada ou contestada (os eventos chegam por qualquer ordem, e uma
 * avaria do Worker junta-os). O «confirmada» ao cliente e o «A FAZER HOJE:
 * emitir a fatura» levavam a faturar e despachar o que já foi devolvido.
 */
export function avisoPagamentoTardio(env, order) {
  const estado = ({ reembolsada: 'reembolsada', parcialmente_reembolsada: 'parcialmente reembolsada', contestada: 'contestada pelo cliente' })[order.status] || order.status;
  const text = [
    `*** ATENÇÃO: A ENCOMENDA ${order.order_id} JÁ ESTÁ ${String(estado).toUpperCase()} ***`,
    '',
    'A Stripe confirmou agora o pagamento desta encomenda, mas o aviso chegou',
    `depois do ${order.status === 'contestada' ? 'aviso da contestação' : 'reembolso'} (a Stripe entrega os avisos por qualquer ordem).`,
    '',
    'NÃO emita a fatura nem prepare a encomenda sem confirmar o estado real no',
    'dashboard da Stripe. O cliente NÃO recebeu a confirmação da encomenda.',
    '',
    `Total da encomenda: ${eur(order.total_cents)}`,
    typeof order.refunded_cents === 'number' && order.refunded_cents > 0 ? `Já reembolsado: ${eur(order.refunded_cents)}` : null,
    order.dispute_id ? `Contestação: ${order.dispute_id}` : null,
    `Stripe: ${order.payment_intent || '—'}`,
  ].filter((l) => l !== null).join('\n');
  const subject = `[Loja] NÃO FATURAR — ${order.order_id} já está ${estado}`;
  /* O mesmo em HTML, com o desenho do «Pagamento recebido» (1 dez 2026); o
     texto ficou igual. */
  const site = (env.SITE_URL || 'https://armazemdospneus.pt').replace(/\/+$/, '');
  const quando = order.status === 'contestada' ? 'aviso da contestação' : 'reembolso';
  const html = seguro(() => documento({
    assunto: subject,
    preheader: `Não faturar: a encomenda ${order.order_id} já está ${estado}.`,
    titulo: 'Não faturar',
    subtitulo: `N.º ${order.order_id} · já está ${estado}`,
    siteUrl: site,
    rodape: 'Aviso interno da loja online armazemdospneus.pt, só para a loja.',
    corpo: [
      aviso(`A encomenda ${esc(order.order_id)} já está ${esc(estado)}. A Stripe confirmou agora o pagamento, mas o aviso chegou depois do ${esc(quando)} (a Stripe entrega os avisos por qualquer ordem).`),
      bloco(p('Não emita a fatura nem prepare a encomenda sem confirmar o estado real no dashboard da Stripe. O cliente não recebeu a confirmação da encomenda.'), '24px 40px 8px 40px'),
      bloco(ficha([
        ['Total da encomenda', esc(eur(order.total_cents))],
        typeof order.refunded_cents === 'number' && order.refunded_cents > 0 ? ['Já reembolsado', esc(eur(order.refunded_cents))] : null,
        order.dispute_id ? ['Contestação', esc(order.dispute_id)] : null,
        ['Stripe', order.payment_intent ? link(`https://dashboard.stripe.com/payments/${encodeURIComponent(order.payment_intent)}`, order.payment_intent) : '—'],
      ]), '16px 40px 32px 40px'),
    ].join('\n'),
  }), subject);
  return send(env, { to: env.MAIL_TO, subject, text, html, replyTo: (order.cliente || {}).email });
}

/* Os motivos das contestações da Stripe (dispute.reason), em português, para o
   HTML do aviso (o código vai ao lado, como no texto). */
const MOTIVOS_DA_CONTESTACAO = {
  bank_cannot_process: 'o banco não conseguiu processar o pagamento',
  credit_not_processed: 'o cliente diz que o reembolso prometido não foi feito',
  customer_initiated: 'pedido pelo cliente ao banco',
  debit_not_authorized: 'o cliente diz que não autorizou o débito',
  duplicate: 'o cliente diz que pagou duas vezes',
  fraudulent: 'o titular diz que não autorizou o pagamento',
  general: 'outro motivo',
  incorrect_account_details: 'dados da conta errados',
  insufficient_funds: 'saldo insuficiente',
  product_not_received: 'o cliente diz que não recebeu o artigo',
  product_unacceptable: 'o cliente diz que o artigo veio com defeito ou diferente do anunciado',
  subscription_canceled: 'subscrição cancelada',
  unrecognized: 'o cliente não reconhece o pagamento',
};

/* ---------- 5. Contestação sem encomenda ---------- */
/**
 * Só ao dono. Uma contestação (charge.dispute.created) de um pagamento que o
 * Worker não consegue ligar a uma encomenda — um pagamento feito fora do site,
 * ou cujo aviso se perdeu. Tem prazo de resposta (no MB WAY, 7 dias) e, se
 * ninguém responder, perde-se o valor e a comissão.
 */
export function avisoDisputaSemEncomenda(env, disputa) {
  const d = disputa || {};
  const valor = typeof d.amount === 'number' ? eur(d.amount) : '—';
  const text = [
    '*** UM CLIENTE CONTESTOU UM PAGAMENTO ***',
    '',
    'A Stripe abriu uma contestação de um pagamento que o site não consegue',
    'ligar a nenhuma encomenda (por isso não aparece no painel).',
    '',
    `Valor: ${valor}`,
    `Motivo indicado: ${d.reason || '—'}`,
    `Contestação: ${d.id || '—'}`,
    `Pagamento (Stripe): ${d.payment_intent || '—'} · Cobrança: ${d.charge || '—'}`,
    '',
    'Responda no dashboard da Stripe (Pagamentos → Contestações) ANTES do',
    'prazo que lá aparece. Sem resposta, a Stripe dá razão ao cliente.',
  ].join('\n');
  const subject = `[Loja] CONTESTAÇÃO — ${valor}, sem encomenda associada`;
  /* O mesmo em HTML, com o desenho do «Pagamento recebido» (1 dez 2026); o
     texto ficou igual. */
  const site = (env.SITE_URL || 'https://armazemdospneus.pt').replace(/\/+$/, '');
  const html = seguro(() => documento({
    assunto: subject,
    preheader: `Um cliente contestou um pagamento de ${valor}: responder na Stripe antes do prazo.`,
    titulo: 'Pagamento contestado',
    subtitulo: `${valor} · sem encomenda associada`,
    siteUrl: site,
    rodape: 'Aviso interno da loja online armazemdospneus.pt, só para a loja.',
    corpo: [
      aviso('Um cliente contestou um pagamento que o site não consegue ligar a nenhuma encomenda (por isso não aparece no painel).'),
      bloco(ficha([
        ['Valor', esc(valor)],
        ['Motivo indicado', d.reason && MOTIVOS_DA_CONTESTACAO[d.reason] ? `${esc(MOTIVOS_DA_CONTESTACAO[d.reason])} (${esc(d.reason)})` : esc(d.reason || '—')],
        ['Contestação', esc(d.id || '—')],
        ['Pagamento (Stripe)', esc(d.payment_intent || '—')],
        ['Cobrança', esc(d.charge || '—')],
      ]), '24px 40px 8px 40px'),
      bloco(p(`Responda no ${link('https://dashboard.stripe.com/disputes', 'dashboard da Stripe')} (Pagamentos → Contestações) antes do prazo que lá aparece. Sem resposta, a Stripe dá razão ao cliente.`, 'last'), '16px 40px 32px 40px'),
    ].join('\n'),
  }), subject);
  return send(env, { to: env.MAIL_TO, subject, text, html });
}

/* ---------- 3. Referência Multibanco ---------- */
export function referenciaMultibanco(env, order) {
  const c = order.cliente || {};
  const mb = order.multibanco || {};
  if (!c.email || !mb.reference) return Promise.resolve({ skipped: true });
  const validade = mb.expires_at ? new Date(mb.expires_at * 1000).toLocaleDateString('pt-PT') : null;
  const t = termosDaEncomenda(order, env);
  const text = [
    `Olá${c.nome ? ' ' + String(c.nome).split(' ')[0] : ''},`,
    '',
    `Guardámos a sua encomenda ${order.order_id}. Falta o pagamento.`,
    '',
    'PAGUE POR REFERÊNCIA MULTIBANCO',
    `  Entidade: ${mb.entity}`,
    `  Referência: ${mb.reference}`,
    `  Valor: ${eur(order.total_cents)}`,
    validade ? `  Válida até: ${validade}` : null,
    '',
    'Pode pagar no Multibanco, no homebanking ou na app do seu banco.',
    mb.hosted_voucher_url ? `Ver ou imprimir os dados: ${mb.hosted_voucher_url}` : null,
    '',
    'IMPORTANTE',
    '  A encomenda só é preparada depois de recebermos o pagamento, e não',
    '  reservamos stock até lá. Assim que o pagamento entrar, enviamos a',
    '  confirmação e a fatura.',
    '',
    '  Dúvidas? ' + telefoneComNota(t.contactos.telefone),
    '',
    'Armazém dos Pneus',
  ].filter((l) => l !== null).join('\n');

  const assunto = `Referência Multibanco para a encomenda ${order.order_id}`;
  const site = (env.SITE_URL || 'https://armazemdospneus.pt').replace(/\/+$/, '');

  // Este é o email onde o desenho tem retorno mais directo: o cliente vai
  // COPIAR a entidade e a referência, no telemóvel, provavelmente em dark mode.
  // Os números vão em texto vivo monoespaçado — nunca em imagem, que o Outlook
  // bloqueia por omissão e que não se consegue selecionar.
  const html = seguro(() => documento({
    assunto,
    preheader: `Entidade ${mb.entity}, referência ${mb.reference}, ${(order.total_cents / 100).toFixed(2).replace('.', ',')} €${validade ? ' — válida até ' + validade : ''}.`,
    titulo: 'Falta pagar a referência',
    subtitulo: `Guardámos a encomenda n.º ${order.order_id}`,
    siteUrl: site,
    corpo: [
      caixaMultibanco(mb, order.total_cents),
      bloco([
        p('Pode pagar no <strong>Multibanco</strong>, no <strong>homebanking</strong> ou na <strong>app do seu banco</strong>.'),
        h2('Importante'),
        p('A encomenda só é preparada depois de recebermos o pagamento, e <strong>não reservamos stock</strong> até lá. Assim que o pagamento entrar, enviamos a confirmação e a fatura.'),
        p(`Dúvidas? ${esc(telefoneComNota(t.contactos.telefone))}`, 'last'),
      ].join(''), '8px 40px 24px 40px'),
      // O link do voucher é COMPLEMENTO, nunca o único sítio onde a referência
      // existe: é alojado pela Stripe e pode expirar.
      mb.hosted_voucher_url ? botao(mb.hosted_voucher_url, 'Ver ou imprimir os dados') : '',
    ].join('\n'),
  }), assunto);

  return send(env, {
    to: c.email,
    subject: assunto,
    text,
    html,
    replyTo: t.contactos.email,
  });
}
