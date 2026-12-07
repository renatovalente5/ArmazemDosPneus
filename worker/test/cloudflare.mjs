/* =============================================================
   O EMAIL PELA CLOUDFLARE — corre dentro de test.mjs (mesma contagem).

   Desde 1 dez 2026 os emails saem pela ligação EMAIL (o Email Sending da
   Cloudflare), e desde 7 dez 2026 só por ela: o Resend, que ficou de reserva
   essa semana, saiu (src/mail.js, send()). O resto da bateria conduz o Worker
   com a ligação a fingir do palco (redeFalsa().email). Aqui prova-se o que é
   só dela: o remetente, o que a ligação recebe, o que acontece quando ela
   recusa, e que nada vai ao Resend, nem com uma chave antiga no ambiente.
   ============================================================= */
import worker from '../src/index.js';
import { remetente } from '../src/mail.js';
import { montar, EV, calado } from './estados.mjs';
import { kvFalso, redeFalsa, palco, semAcaso } from './palco.mjs';
import { ENV_HOJE, PRODUTOS, SETTINGS_HOJE } from './dados.mjs';

/* Uma ligação EMAIL a fingir: guarda o que lhe pedem, ou lança como a
   verdadeira (um Error com `code`). */
function ligacao({ falha = null } = {}) {
  const enviados = [];
  return {
    enviados,
    async send(m) {
      if (falha) { const e = new Error(falha.message || 'falhou'); e.code = falha.code; throw e; }
      enviados.push(structuredClone(m));
      return { messageId: `cf-ensaio-${enviados.length}` };
    },
  };
}

/* O que o palco guarda (na forma dos Workers de antes) escrito como a ligação
   o recebe: para provar que o resto da bateria lê o mesmo que sai. */
const comoALigacao = (r) => ({
  from: remetente(r.from), to: r.to[0], subject: r.subject, text: r.text,
  ...(r.html ? { html: r.html } : {}), ...(r.reply_to ? { replyTo: r.reply_to } : {}),
});
const porOrdem = (xs) => [...xs].sort((a, b) => `${a.to}|${a.subject}`.localeCompare(`${b.to}|${b.subject}`));
const aoResend = (rede) => rede.chamadas.filter((c) => /resend/i.test(c.url)).map((c) => `${c.method} ${c.url}`);

export async function correr({ ok }) {
  const eq = (nome, a, b) => ok(nome, JSON.stringify(a) === JSON.stringify(b), `\n     obtido:   ${JSON.stringify(a)?.slice(0, 600)}\n     esperado: ${JSON.stringify(b)?.slice(0, 600)}`);

  console.log('\nEmail pela Cloudflare — o remetente na forma da ligação');
  eq('nome e endereço', remetente('Armazém dos Pneus <encomendas@armazemdospneus.pt>'), { email: 'encomendas@armazemdospneus.pt', name: 'Armazém dos Pneus' });
  eq('nome entre aspas', remetente('"Armazém dos Pneus" <encomendas@armazemdospneus.pt>'), { email: 'encomendas@armazemdospneus.pt', name: 'Armazém dos Pneus' });
  eq('só o endereço (sem nome, a ligação lançava um TypeError)', remetente('encomendas@armazemdospneus.pt'), 'encomendas@armazemdospneus.pt');
  eq('só o endereço, entre < >', remetente('<encomendas@armazemdospneus.pt>'), 'encomendas@armazemdospneus.pt');

  console.log('\nEmail pela Cloudflare — o que a ligação recebe');
  {
    const cf = ligacao();
    const m = await montar({ env: { ...ENV_HOJE, EMAIL: cf } });
    const r = await m.webhook(EV.sessao(m.e));
    eq('200 à Stripe', r.status, 200);
    eq('saem dois emails (a confirmação e o aviso ao dono)', cf.enviados.length, 2);
    ok('nenhum pedido ao Resend, nem com uma RESEND_API_KEY antiga no ambiente',
      Boolean(ENV_HOJE.RESEND_API_KEY) && aoResend(m.rede).length === 0, aoResend(m.rede));
    // Desde 1 dez 2026 (à noite) a confirmação não leva o PDF: nenhum email leva anexos.
    ok('sem anexos (a confirmação já não leva o PDF)', cf.enviados.every((x) => !('attachments' in x)),
      cf.enviados.filter((x) => 'attachments' in x).map((x) => x.subject));
    ok('texto e HTML nos dois', cf.enviados.every((x) => typeof x.text === 'string' && x.text.length > 100 && typeof x.html === 'string' && x.html.length > 100),
      cf.enviados.map((x) => [x.subject, typeof x.text, typeof x.html]));
    ok('o remetente é encomendas@ com o nome da loja', cf.enviados.every((x) => x.from.email === 'encomendas@armazemdospneus.pt' && x.from.name === 'Armazém dos Pneus'), cf.enviados.map((x) => x.from));
    ok('o cliente responde para a loja; o dono, para o cliente',
      cf.enviados.find((x) => /confirmada/.test(x.subject))?.replyTo === ENV_HOJE.STORE_EMAIL
      && cf.enviados.find((x) => /^\[Loja\]/.test(x.subject))?.replyTo === m.encomenda().cliente.email,
      cf.enviados.map((x) => [x.subject, x.replyTo]));
    ok('a encomenda fica marcada como avisada', m.encomenda().notified_paid === true);

    // O resto da bateria lê os emails no palco: têm de ser estes, palavra por palavra.
    const p = await montar();
    await p.webhook(EV.sessao(p.e));
    eq('o palco guarda o mesmo que a ligação recebe: para, assunto, texto, HTML e «responder para»',
      semAcaso(porOrdem(p.rede.emails.map(comoALigacao))), semAcaso(porOrdem(cf.enviados)));
  }
  {
    const cf = ligacao();
    const m = await montar({ env: { ...ENV_HOJE, EMAIL: cf } });
    await m.webhook(EV.multibanco(m.e));
    const p = await montar();
    await p.webhook(EV.multibanco(p.e));
    ok('a referência Multibanco também sai pela ligação', cf.enviados.length === 1 && /Multibanco/.test(cf.enviados[0].subject), cf.enviados.map((x) => x.subject));
    eq('   e o palco guarda-a palavra por palavra', semAcaso(porOrdem(p.rede.emails.map(comoALigacao))), semAcaso(porOrdem(cf.enviados)));
  }

  console.log('\nEmail pela Cloudflare — se ela recusar, a Stripe volta a tentar (já sem reserva)');
  {
    const cf = ligacao({ falha: { code: 'E_INTERNAL_SERVER_ERROR', message: 'em baixo' } });
    const m = await montar({ env: { ...ENV_HOJE, EMAIL: cf } });
    const r = await m.webhook(EV.sessao(m.e));
    ok('a Cloudflare em baixo: 500, a encomenda sem a marca, e nada vai ao Resend (mesmo com a chave antiga no ambiente)',
      r.status === 500 && !m.encomenda().notified_paid && m.rede.emails.length === 0 && aoResend(m.rede).length === 0,
      [r.status, m.encomenda().notified_paid, m.rede.emails.length, aoResend(m.rede)]);
  }
  {
    let emBaixo = true;
    const enviados = [];
    const cf = { async send(x) { if (emBaixo) { const e = new Error('limite do dia'); e.code = 'E_DAILY_LIMIT_EXCEEDED'; throw e; } enviados.push(x); return { messageId: 'cf' }; } };
    const m = await montar({ env: { ...ENV_HOJE, EMAIL: cf } });
    const ev = EV.sessao(m.e);
    const r1 = await m.webhook(ev);
    const o = m.encomenda();
    ok('o limite do dia: 500 para a Stripe reentregar, a encomenda paga e sem a marca',
      r1.status === 500 && o.status === 'paga' && !o.notified_paid, [r1.status, o.status, o.notified_paid]);
    emBaixo = false;
    const r2 = await m.webhook(ev);   // a Stripe reentrega o MESMO evento
    ok('   a reentrega, com a Cloudflare de volta: 200, saem os dois e fica a marca',
      r2.status === 200 && enviados.length === 2 && m.encomenda().notified_paid === true, [r2.status, enviados.length]);
  }
  {
    const m = await montar({ env: { ...ENV_HOJE, EMAIL: null } });
    const r = await m.webhook(EV.sessao(m.e));
    ok('sem a ligação EMAIL: não sai nada nem vai nada ao Resend (o /health diz «nenhum»)',
      r.status === 200 && m.rede.emails.length === 0 && aoResend(m.rede).length === 0, [r.status, m.rede.emails.length, aoResend(m.rede)]);
  }

  console.log('\nEmail pela Cloudflare — o /health diz por onde sai');
  const saude = async (env) => {
    const res = await calado(() => worker.fetch(new Request('https://pay.exemplo/health'), { ...env, ORDERS: kvFalso() }, { waitUntil() {}, passThroughOnException() {} }));
    return res.json();
  };
  {
    const a = await saude({ ...ENV_HOJE, EMAIL: ligacao() });
    ok('com a ligação: «cloudflare», e há email (a chave antiga do Resend não muda nada)', a.email === 'cloudflare' && a.has_mail === true, a);
    const b = await saude({ ...ENV_HOJE });
    ok('sem a ligação: «nenhum», e não há email (nem com a chave antiga do Resend)', b.email === 'nenhum' && b.has_mail === false, b);
  }
  {
    const sonda = async (comChave) => {
      const rede = redeFalsa({ 'products.json': PRODUTOS, 'settings.json': SETTINGS_HOJE });
      const base = rede.fetch;
      rede.fetch = async (u, init = {}) => (String(u).startsWith('https://cloudflare-dns.com/dns-query?name=cf-bounce._domainkey.armazemdospneus.pt&type=TXT')
        ? new Response(JSON.stringify({ Status: 0, Answer: comChave ? [{ data: '"v=DKIM1; h=sha256; k=rsa; p=MIIBIjANBgkq"' }] : [] }), { status: 200 })
        : base(u, init));
      const p = palco(worker, { env: { ...ENV_HOJE, EMAIL: ligacao() }, kv: kvFalso(), rede });
      return { corpo: JSON.parse((await calado(() => p.sonda())).corpo), rede };
    };
    const comChave = await sonda(true);
    ok('a sonda: com a chave DKIM cf-bounce no DNS, «ok»', /^ok — armazemdospneus\.pt está ligado/.test(comChave.corpo.email_probe_cloudflare || ''), comChave.corpo.email_probe_cloudflare);
    ok('   e já não pergunta nada ao Resend', !('email_probe' in comChave.corpo) && aoResend(comChave.rede).length === 0, [comChave.corpo.email_probe, aoResend(comChave.rede)]);
    const semChave = await sonda(false);
    ok('a sonda: sem ela, «NÃO ENVIA»', /^NÃO ENVIA/.test(semChave.corpo.email_probe_cloudflare || ''), semChave.corpo.email_probe_cloudflare);
  }
}
