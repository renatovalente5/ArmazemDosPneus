/* =============================================================
   O EMAIL PELA CLOUDFLARE (1 dez 2026) — corre dentro de test.mjs (mesma
   contagem).

   Desde 1 dez 2026 os emails saem pela ligação EMAIL (o Email Sending da
   Cloudflare) e o Resend fica de reserva (src/mail.js, send()). O resto da
   bateria continua a correr SEM a ligação, pelo Resend a fingir do palco: é
   assim que se prova, aqui, que os dois caminhos levam exactamente o mesmo
   email, e que uma falha da Cloudflare não deixa a confirmação por sair.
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
      enviados.push(structuredClone(m));   // os bytes do PDF ficam bytes
      return { messageId: `cf-ensaio-${enviados.length}` };
    },
  };
}

/* O que o Resend recebia, escrito como a Cloudflare o recebe: para comparar. */
const comoCloudflare = (r) => ({
  from: remetente(r.from), to: r.to[0], subject: r.subject, text: r.text,
  ...(r.html ? { html: r.html } : {}), ...(r.reply_to ? { replyTo: r.reply_to } : {}),
  ...(r.attachments ? { attachments: r.attachments.map((a) => ({
    filename: a.filename, content: Uint8Array.from(Buffer.from(a.content, 'base64')), type: a.content_type, disposition: 'attachment' })) } : {}),
});
const porOrdem = (xs) => [...xs].sort((a, b) => `${a.to}|${a.subject}`.localeCompare(`${b.to}|${b.subject}`));

const semResend = () => { const e = { ...ENV_HOJE }; delete e.RESEND_API_KEY; return e; };

export async function correr({ ok }) {
  const eq = (nome, a, b) => ok(nome, JSON.stringify(a) === JSON.stringify(b), `\n     obtido:   ${JSON.stringify(a)?.slice(0, 600)}\n     esperado: ${JSON.stringify(b)?.slice(0, 600)}`);

  console.log('\nEmail pela Cloudflare — o remetente na forma da ligação');
  eq('nome e endereço', remetente('Armazém dos Pneus <encomendas@armazemdospneus.pt>'), { email: 'encomendas@armazemdospneus.pt', name: 'Armazém dos Pneus' });
  eq('nome entre aspas', remetente('"Armazém dos Pneus" <encomendas@armazemdospneus.pt>'), { email: 'encomendas@armazemdospneus.pt', name: 'Armazém dos Pneus' });
  eq('só o endereço (sem nome, a ligação lançava um TypeError)', remetente('encomendas@armazemdospneus.pt'), 'encomendas@armazemdospneus.pt');
  eq('só o endereço, entre < >', remetente('<encomendas@armazemdospneus.pt>'), 'encomendas@armazemdospneus.pt');

  console.log('\nEmail pela Cloudflare — o mesmo pagamento, pelos dois caminhos');
  {
    const pelaResend = await montar();
    await pelaResend.webhook(EV.sessao(pelaResend.e));
    const cf = ligacao();
    const pelaCloudflare = await montar({ env: { ...ENV_HOJE, EMAIL: cf } });
    const r = await pelaCloudflare.webhook(EV.sessao(pelaCloudflare.e));
    eq('com a ligação: 200 à Stripe', r.status, 200);
    eq('com a ligação: nada vai ao Resend', pelaCloudflare.rede.resend.length, 0);
    eq('saem os mesmos dois emails (a confirmação e o aviso ao dono)', cf.enviados.length, 2);
    eq('palavra por palavra iguais aos do Resend: para, assunto, texto, HTML, «responder para» e o PDF (lido em texto)',
      semAcaso(porOrdem(cf.enviados)), semAcaso(porOrdem(pelaResend.rede.resend.map(comoCloudflare))));
    const pdfCf = cf.enviados.find((m) => /confirmada/.test(m.subject)).attachments;
    ok('o PDF vai pela ligação em BYTES e como «attachment» (provado a 1 dez 2026: base64 em texto chega estragado)',
      pdfCf.length === 1 && pdfCf[0].content instanceof Uint8Array && pdfCf[0].type === 'application/pdf' && pdfCf[0].disposition === 'attachment'
      && /^%PDF-1\.4/.test(Buffer.from(pdfCf[0].content.subarray(0, 8)).toString('latin1')));
    ok('o remetente é encomendas@ com o nome da loja', cf.enviados.every((m) => m.from.email === 'encomendas@armazemdospneus.pt' && m.from.name === 'Armazém dos Pneus'), cf.enviados.map((m) => m.from));
    ok('o cliente responde para a loja; o dono, para o cliente',
      cf.enviados.find((m) => /confirmada/.test(m.subject))?.replyTo === ENV_HOJE.STORE_EMAIL
      && cf.enviados.find((m) => /^\[Loja\]/.test(m.subject))?.replyTo === pelaCloudflare.encomenda().cliente.email,
      cf.enviados.map((m) => [m.subject, m.replyTo]));
    ok('a encomenda fica marcada como avisada', pelaCloudflare.encomenda().notified_paid === true);
  }
  {
    const pelaResend = await montar();
    await pelaResend.webhook(EV.multibanco(pelaResend.e));
    const cf = ligacao();
    const pelaCloudflare = await montar({ env: { ...ENV_HOJE, EMAIL: cf } });
    await pelaCloudflare.webhook(EV.multibanco(pelaCloudflare.e));
    eq('a referência Multibanco também, palavra por palavra',
      semAcaso(porOrdem(cf.enviados)), semAcaso(porOrdem(pelaResend.rede.resend.map(comoCloudflare))));
  }

  console.log('\nEmail pela Cloudflare — se ela falhar, o Resend de reserva; sem reserva, a Stripe volta a tentar');
  {
    const cf = ligacao({ falha: { code: 'E_INTERNAL_SERVER_ERROR', message: 'em baixo' } });
    const m = await montar({ env: { ...ENV_HOJE, EMAIL: cf } });
    const r = await m.webhook(EV.sessao(m.e));
    ok('a Cloudflare em baixo: os dois emails saem pelo Resend, 200 e a marca',
      r.status === 200 && m.rede.resend.length === 2 && m.encomenda().notified_paid === true, [r.status, m.rede.resend.length]);
  }
  {
    let emBaixo = true;
    const enviados = [];
    const cf = { async send(x) { if (emBaixo) { const e = new Error('limite do dia'); e.code = 'E_DAILY_LIMIT_EXCEEDED'; throw e; } enviados.push(x); return { messageId: 'cf' }; } };
    const m = await montar({ env: { ...semResend(), EMAIL: cf } });
    const ev = EV.sessao(m.e);
    const r1 = await m.webhook(ev);
    const o = m.encomenda();
    ok('sem o Resend: 500 para a Stripe reentregar, a encomenda paga e sem a marca',
      r1.status === 500 && o.status === 'paga' && !o.notified_paid, [r1.status, o.status, o.notified_paid]);
    emBaixo = false;
    const r2 = await m.webhook(ev);   // a Stripe reentrega o MESMO evento
    ok('   a reentrega, com a Cloudflare de volta: 200, saem os dois e fica a marca',
      r2.status === 200 && enviados.length === 2 && m.encomenda().notified_paid === true, [r2.status, enviados.length]);
  }
  {
    const cf = ligacao();
    const m = await montar({ env: { ...semResend(), EMAIL: cf } });
    const r = await m.webhook(EV.sessao(m.e));
    ok('sem o Resend e com a Cloudflare a funcionar: sai tudo pela Cloudflare', r.status === 200 && cf.enviados.length === 2, [r.status, cf.enviados.length]);
  }

  console.log('\nEmail pela Cloudflare — o /health diz por onde sai');
  const saude = async (env) => {
    const res = await calado(() => worker.fetch(new Request('https://pay.exemplo/health'), { ...env, ORDERS: kvFalso() }, { waitUntil() {}, passThroughOnException() {} }));
    return res.json();
  };
  {
    const a = await saude({ ...ENV_HOJE, EMAIL: ligacao() });
    ok('com a ligação e a chave: «cloudflare (reserva: resend)»', a.email === 'cloudflare (reserva: resend)' && a.has_mail === true, a);
    const b = await saude({ ...semResend(), EMAIL: ligacao() });
    ok('só com a ligação: «cloudflare», e há email', b.email === 'cloudflare' && b.has_mail === true, b);
    const c = await saude(ENV_HOJE);
    ok('só com a chave: «resend»', c.email === 'resend' && c.has_mail === true, c);
    const d = await saude(semResend());
    ok('sem nada: «nenhum», e não há email', d.email === 'nenhum' && d.has_mail === false, d);
  }
  {
    const sonda = async (comChave) => {
      const rede = redeFalsa({ 'products.json': PRODUTOS, 'settings.json': SETTINGS_HOJE });
      const base = rede.fetch;
      rede.fetch = async (u, init = {}) => (String(u).startsWith('https://cloudflare-dns.com/dns-query?name=cf-bounce._domainkey.armazemdospneus.pt&type=TXT')
        ? new Response(JSON.stringify({ Status: 0, Answer: comChave ? [{ data: '"v=DKIM1; h=sha256; k=rsa; p=MIIBIjANBgkq"' }] : [] }), { status: 200 })
        : base(u, init));
      const p = palco(worker, { env: { ...ENV_HOJE, EMAIL: ligacao() }, kv: kvFalso(), rede });
      return JSON.parse((await calado(() => p.sonda())).corpo);
    };
    const comChave = await sonda(true);
    ok('a sonda: com a chave DKIM cf-bounce no DNS, «ok»', /^ok — armazemdospneus\.pt está ligado/.test(comChave.email_probe_cloudflare || ''), comChave.email_probe_cloudflare);
    const semChave = await sonda(false);
    ok('a sonda: sem ela, «NÃO ENVIA»', /^NÃO ENVIA/.test(semChave.email_probe_cloudflare || ''), semChave.email_probe_cloudflare);
  }
}
