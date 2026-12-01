/* =============================================================
   O AVISO À LOJA EM HTML (1 dez 2026) — corre dentro de test.mjs.

   O Renato, ao ver no iPhone o texto simples do «[Loja] Pagamento confirmado»:
   «Que email é este? Tens de melhorar muito este email». Ganhou uma versão
   HTML como a folha de trabalho do ithos; o texto ficou igual (e continua a
   ser comparado com o Worker antigo, byte a byte). Aqui: os mesmos factos nas
   duas versões, os avisos só quando há o que fazer, e nada por escapar.
   ============================================================= */
import { montar, EV } from './estados.mjs';
import { ENV_HOJE, PEDIDOS } from './dados.mjs';

const lerHtml = (h) => String(h || '').replace(/<br>/g, '\n').replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/\s+/g, ' ');
const dono = (m) => m.rede.resend.find((x) => /^\[Loja\]/.test(x.subject));
const confirmacao = (m) => m.rede.resend.find((x) => /confirmada/.test(x.subject));

export async function correr({ ok }) {
  console.log('\nAviso à loja — o «Pagamento confirmado» em HTML, com os factos do texto');
  {
    const m = await montar();   // levantamento na loja, montagem imediata, notas
    await m.webhook(EV.sessao(m.e));
    const d = dono(m);
    const v = lerHtml(d.html);
    const c = m.encomenda().cliente;
    ok('tem HTML, com o título «Pagamento recebido» e o número da encomenda', /Pagamento recebido/.test(d.html) && v.includes(`N.º ${m.e.order_id}`));
    ok('o texto simples continua lá (o mesmo de antes)', /^PAGAMENTO CONFIRMADO — /.test(d.text));
    for (const [nome, facto] of [
      ['o nome', c.nome], ['o NIF', c.nif], ['o telemóvel', c.telefone], ['o email', c.email],
      ['a matrícula', c.matricula], ['as notas', c.notas], ['o artigo', 'Jante Liga Leve 16" 5x112 ET45'],
      ['a entrega', 'Levantar e montar na loja (grátis)'], ['o total', '249,80 €'],
      ['a montagem', 'combinar o dia e a hora por telefone'], ['a montagem imediata', 'renunciou à livre resolução quanto ao serviço'],
      ['a fatura com a data de hoje', 'com a data de hoje (a do pagamento, não a da encomenda), na série ONLINE'],
      ['as linhas da fatura', 'Linhas separadas: artigos (IVA 23%), portes (IVA 23%) e ecovalor.'], ['enviar a fatura', 'Enviar a fatura ao cliente.'],
      ['o pagamento na Stripe', `Stripe ${m.encomenda().payment_intent}`],
    ]) ok(`o HTML diz ${nome}`, v.includes(facto), facto);
    ok('o telefone e o email tocam-se (tel: e mailto:)', d.html.includes('href="tel:912000000"') && d.html.includes(`href="mailto:${c.email}"`));
    ok('responder escreve ao cliente', d.reply_to === c.email && v.includes('Responder a este email escreve ao cliente.'));
    ok('o rodapé é o da loja, não o do cliente', v.includes('Aviso interno da loja online armazemdospneus.pt') && !v.includes('Recebeu este email porque fez uma encomenda'));
    ok('sem avisos destacados quando não há nada a fazer', !/Portes por acordar|Atenção: foram cobrados/.test(v));
  }
  {
    const m = await montar({ pedido: PEDIDOS.ctt });   // envio CTT, portes a combinar
    await m.webhook(EV.sessao(m.e));
    const v = lerHtml(dono(m).html);
    ok('portes a combinar: o aviso destacado no topo, e a fatura sem linha de portes',
      v.includes('Portes por acordar: contacte o cliente com o valor do envio antes de despachar.')
      && v.includes('Sem linha de portes: ainda não foram cobrados') && v.indexOf('Portes por acordar') < v.indexOf('Jante'));
    ok('   e a morada de envio', v.includes('Rua do Ensaio, 10, 2.º Esq., 1000-001 Lisboa'));
    ok('a tabela já não diz «Grátis» nos portes a combinar (no aviso e na confirmação ao cliente)',
      [dono(m).html, confirmacao(m).html].every((h) => /Portes \(\d+(?:[.,]\d+)? kg\)<\/td>\s*<td[^>]*>A combinar</.test(h) && !/Portes \([^<]*\)<\/td>\s*<td[^>]*>Grátis</.test(h)));
  }
  {
    const m = await montar();
    const ev = EV.sessao(m.e);
    ev.data.object.amount_total = m.e.total - 500;   // a Stripe cobrou menos 5 € do que o esperado
    await m.webhook(ev);
    const d = dono(m);
    const v = lerHtml(d.html);
    ok('valor diferente: o assunto, o título e o aviso destacado dizem-no', /^\[Loja\] VERIFICAR VALOR/.test(d.subject) && /Verificar o valor/.test(d.html)
      && v.includes('Atenção: foram cobrados') && v.includes('Não emita a fatura sem confirmar o valor na Stripe.'), d.subject);
    ok('   e a fatura começa por confirmar o valor', v.includes('0. Confirmar o valor real na Stripe antes de faturar.'));
  }
  {
    const hostil = { ...PEDIDOS.loja, nome: '<script>alert(1)</script> Ana', notas: '<img src=x onerror=alert(1)> & ok' };
    const m = await montar({ pedido: hostil });
    await m.webhook(EV.sessao(m.e));
    const h = dono(m).html;
    ok('nome e notas com HTML: escapados no aviso', !/<script|<img src=x/.test(h) && h.includes('&lt;img src=x onerror=alert(1)&gt; &amp; ok'));
  }
}
