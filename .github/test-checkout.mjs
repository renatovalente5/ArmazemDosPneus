#!/usr/bin/env node
/* A BATERIA DO CHECKOUT NO BROWSER (Chromium, pelo Playwright).
 *
 *     PYTHON=<python com Pillow> PLAYWRIGHT=<pasta do playwright> node .github/test-checkout.mjs
 *     (ex.: PLAYWRIGHT=~/Websites/carimbo/node_modules/playwright)
 *
 * Constrói a _site como o CI a constrói (.github/preparar-site.sh: a injecção
 * do conteúdo, as fotografias e a cópia neutralizada do products.json) a partir
 * de uma cópia da árvore de trabalho com os dois pneus seminovos à venda, serve-a
 * em http://localhost:8891 (ou na primeira porta livre acima de 8890), e conduz
 * a loja e o checkout num Chromium. O /checkout (http://localhost:8787) é
 * respondido pelo Worker VERDADEIRO (worker/src/index.js), com a rede a fingir
 * do worker/test/palco.mjs: os data/*.json são os da _site, e a Stripe e a
 * ligação EMAIL são de faz-de-conta. Nada sai para a rede (qualquer outro pedido é
 * recusado e conta como falha).
 *
 * O que prova (decisões do dono de 1 out 2026):
 *   · sem pneus seminovos, a caixa da garantia não aparece e o pedido é o de
 *     sempre;
 *   · com um pneu seminovo de garantia reduzida, a caixa aparece com o texto do
 *     acordo (igual ao que o Worker guarda), é obrigatória — a mensagem aparece
 *     ao pé dela, com aria-invalid, aria-describedby e o foco —, e com ela
 *     marcada o pagamento segue, o acordo fica no retrato da encomenda e os
 *     emails dizem-no;
 *   · com meses diferentes, a garantia de cada artigo; e se o dono os mudar com
 *     a página aberta, o Worker recusa (400) e a página mostra os novos;
 *   · os pneus novos sem a etiqueta UE não aparecem na loja (com ?teste=1
 *     ficam «Sob consulta», sem preço e sem «Adicionar») e o Worker recusa-os;
 *   · os Termos publicados: o §6 novo (18 meses, por acordo; montagem por
 *     terceiros) e o §9 sem foro;
 *   · a loja em «Brevemente» (shop.mode, 30 nov 2026), noutra _site: com um
 *     carrinho guardado no browser, nenhuma página o mostra nem chega ao
 *     checkout, a Loja e o checkout dizem «Brevemente» com o WhatsApp e o
 *     telefone, e nada dá erro na consola. As outras secções conduzem a loja
 *     aberta, como sempre (o settings.json do repositório pode estar em
 *     «Brevemente»). */
import { createRequire } from 'node:module';
import http from 'node:http';
import net from 'node:net';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync, statSync, readdirSync } from 'node:fs';
import { join, dirname, resolve, extname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import worker from '../worker/src/index.js';
import * as GW from '../worker/src/garantia.js';
import { kvFalso, redeFalsa, palco, eventos } from '../worker/test/palco.mjs';
import { ENV_HOJE } from '../worker/test/dados.mjs';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PY = process.env.PYTHON || 'python3';
if (!process.env.PLAYWRIGHT) {
  console.error('Preciso do Playwright: PLAYWRIGHT=<pasta do playwright> node .github/test-checkout.mjs (ex.: ~/Websites/carimbo/node_modules/playwright)');
  process.exit(2);
}
const pw = createRequire(import.meta.url)(resolve(process.env.PLAYWRIGHT.replace(/^~(?=\/)/, process.env.HOME)));

let passou = 0; let falhou = 0;
const certo = (c, d, extra = '') => {
  if (c) { passou++; console.log(`  ✓ ${d}`); } else { falhou++; console.log(`  ✗ ${d}${extra ? `  — ${typeof extra === 'string' ? extra : JSON.stringify(extra)}` : ''}`); }
};
const secao = (t) => console.log(`\n— ${t}`);

/* ---------------------------------------------------------------- a _site */
const TMP = mkdtempSync(join(tmpdir(), 'ap-checkout-'));
const REPO = join(TMP, 'repo');
const SITE = join(TMP, '_site');
const SITE_BREVE = join(TMP, '_site-brevemente');
const SEMI_CONTI = 'pneu-seminovo-continental-205-55-r16';
const SEMI_GOODYEAR = 'pneu-seminovo-goodyear-195-65-r15';
const MICHELIN = 'michelin-primacy-4';
const JANTE = 'jante-liga-leve-16-5x112-et45';

/* O estado da loja no site (shop.mode) na cópia do repositório. */
function definirLoja(modo) {
  const caminho = join(REPO, 'data', 'settings.json');
  const texto = readFileSync(caminho, 'utf8');
  const s = JSON.parse(texto);
  s.shop = { mode: modo };
  writeFileSync(caminho, JSON.stringify(s, null, 2) + (texto.endsWith('\n') ? '\n' : ''));
}
function construirSite() {
  // A árvore de trabalho (e não o último commit): o que se testa é o que lá está.
  const r = spawnSync('rsync', ['-a', '--exclude', '.git', '--exclude', 'node_modules', '--exclude', '_site', '--exclude', '_source',
    '--exclude', '.wrangler', '--exclude', '__pycache__', `${RAIZ}/`, `${REPO}/`], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`rsync: ${r.stderr}`);
  // Os dois pneus seminovos à venda, com os dados todos: 18 e 24 meses de garantia.
  const caminho = join(REPO, 'data', 'products.json');
  const texto = readFileSync(caminho, 'utf8');
  const doc = JSON.parse(texto);
  const p = (sku) => doc.products.find((x) => x.sku === sku);
  Object.assign(p(SEMI_CONTI), { available: true, dot: '3221', tread_mm: 6, warranty_months: 18 });
  Object.assign(p(SEMI_GOODYEAR), { available: true, dot: '0122', tread_mm: 5.5, warranty_months: 24 });
  writeFileSync(caminho, JSON.stringify(doc, null, 2) + (texto.endsWith('\n') ? '\n' : ''));
  // A loja aberta: é ela que estas secções conduzem.
  definirLoja('aberta');
  const prep = spawnSync('bash', [join(REPO, '.github', 'preparar-site.sh'), SITE], { cwd: REPO, encoding: 'utf8', env: { ...process.env, PYTHON: PY } });
  if (prep.status !== 0) throw new Error(`preparar-site.sh parou:\n${(prep.stdout + prep.stderr).slice(-2000)}`);
  return prep.stdout;
}
/* A mesma cópia, com a loja em «Brevemente», publicada noutra _site. */
function construirSiteBrevemente() {
  definirLoja('brevemente');
  const prep = spawnSync('bash', [join(REPO, '.github', 'preparar-site.sh'), SITE_BREVE], { cwd: REPO, encoding: 'utf8', env: { ...process.env, PYTHON: PY } });
  if (prep.status !== 0) throw new Error(`preparar-site.sh parou (Brevemente):\n${(prep.stdout + prep.stderr).slice(-2000)}`);
  return prep.stdout;
}

/* ---------------------------------------------------------------- o servidor */
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml' };
async function portaLivre(desde = 8891) {
  for (let p = desde; p < 8990; p++) {
    const livre = await new Promise((ok) => { const s = net.createServer().once('error', () => ok(false)).once('listening', () => s.close(() => ok(true))).listen(p, '127.0.0.1'); });
    if (livre) return p;
  }
  throw new Error('nenhuma porta livre entre 8891 e 8989');
}
async function servir(raiz, porta) {
  const srv = http.createServer((q, r) => {
    let rel = decodeURIComponent(new URL(q.url, 'http://x').pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const f = join(raiz, rel);
    if (!f.startsWith(raiz + '/') || !existsSync(f) || !statSync(f).isFile()) {
      r.writeHead(404, { 'content-type': 'text/html; charset=utf-8' });
      return r.end(readFileSync(join(raiz, '404.html')));
    }
    r.writeHead(200, { 'content-type': TIPOS[extname(f).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
    r.end(readFileSync(f));
  });
  await new Promise((ok) => srv.listen(porta, '127.0.0.1', ok));
  return () => new Promise((ok) => { srv.closeAllConnections(); srv.close(ok); });
}

/* ---------------------------------------------------------------- o Worker */
/* Um Worker por cenário: a rede a fingir com os data/*.json da _site (ou o que
   o cenário lá puser), o KV em memória, a Stripe e a ligação EMAIL de faz-de-conta. */
function novoWorker(origem, site = SITE) {
  const dados = {};
  for (const f of ['products.json', 'settings.json', 'site.json', 'empresa.json']) dados[f] = readFileSync(join(site, 'data', f), 'utf8');
  const rede = redeFalsa(dados);
  const kv = kvFalso();
  const env = { ...ENV_HOJE, ALLOWED_ORIGINS: `${ENV_HOJE.ALLOWED_ORIGINS},${origem}` };   // como o `npm run dev` (--var)
  const respostas = [];
  let nIp = 0;
  const responder = async (route) => {
    const q = route.request();
    const antes = globalThis.fetch;
    globalThis.fetch = rede.fetch;
    const [log, error] = [console.log, console.error];
    console.log = () => {}; console.error = () => {};
    try {
      const pendentes = [];
      const res = await worker.fetch(new Request(q.url(), {
        method: q.method(), headers: { ...q.headers(), 'cf-connecting-ip': `10.8.0.${++nIp}` }, body: q.method() === 'POST' ? q.postData() : undefined,
      }), { ...env, ORDERS: kv }, { waitUntil: (p) => pendentes.push(p), passThroughOnException() {} });
      await Promise.all(pendentes);
      const corpo = await res.text();
      respostas.push({ metodo: q.method(), status: res.status, pedido: q.method() === 'POST' ? JSON.parse(q.postData()) : null, corpo: corpo ? JSON.parse(corpo) : null });
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: corpo });
    } finally {
      globalThis.fetch = antes;
      [console.log, console.error] = [log, error];
    }
  };
  const encomenda = (id) => JSON.parse(kv.mapa.get(`order:${id}`) || 'null');
  // O pagamento por cartão: o webhook da Stripe, assinado, ao mesmo Worker.
  const pagar = async (r) => {
    const [log, error] = [console.log, console.error];
    console.log = () => {}; console.error = () => {};
    try {
      await palco(worker, { env, kv, rede }).webhook(eventos.sessaoConcluida({ order_id: r.corpo.order_id, sessao: rede.stripe[rede.stripe.length - 1].id, total: r.corpo.total_cents, entrega: r.pedido.entrega }));
    } finally { [console.log, console.error] = [log, error]; }
    return rede.emails;
  };
  return { rede, kv, respostas, responder, encomenda, pagar };
}

/* ---------------------------------------------------------------- o browser */
let browser;
async function novaPagina(base, w, { largura = 1280, altura = 900, fuso } = {}) {
  const ctx = await browser.newContext({ viewport: { width: largura, height: altura }, locale: 'pt-PT', ...(fuso ? { timezoneId: fuso } : {}) });
  const fora = [];
  await ctx.route('**/*', (route) => {
    const u = route.request().url();
    if (u.startsWith(base)) return route.continue();
    if (u.startsWith('http://localhost:8787/')) return w.responder(route);
    if (u.startsWith('https://checkout.stripe.com/')) return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<!doctype html><title>Stripe (ensaio)</title><h1>Página da Stripe (ensaio)</h1>' });
    fora.push(u);
    return route.abort();
  });
  // O aviso de cookies: recusado, como faria quem não quer cookies que não são precisos.
  await ctx.addInitScript(() => { try { localStorage.setItem('ap-consent', 'rejected'); } catch (e) { /* sem armazenamento */ } });
  const page = await ctx.newPage();
  const erros = [];
  page.on('pageerror', (e) => erros.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') erros.push(m.text()); });
  return { ctx, page, fora, erros };
}

/* A morada que não existe responde 404 com a 404.html (como deve), e o Chromium escreve-o na consola como erro: esse
   não conta. Os outros pedidos ≥ 400 (uma folha, um script, uma letra que falte) contam, pela resposta. */
function vigiarRespostas(page) {
  const mas = [];
  page.on('response', (r) => { if (r.status() >= 400 && !(r.request().isNavigationRequest() && /\/nao-existe\//.test(r.url()))) mas.push(`${r.status()} ${r.url()}`); });
  return mas;
}
const semO404DaPagina = (erros) => erros.filter((e) => !/^Failed to load resource: the server responded with a status of 404 \(Not Found\)$/.test(e));

/* O carrinho, como o cart.js o grava. */
const noCarrinho = (doc, ...linhas) => linhas.map(([sku, qty = 1]) => {
  const p = doc.products.find((x) => x.sku === sku);
  return { sku, name: p.name, price_cents: Math.round(p.price_eur * 100), image: '', weight: p.weight_kg, stock: p.stock, qty };
});
async function preencher(page) {
  await page.fill('#c-nome', 'Maria Ensaio da Silva');
  await page.fill('#c-tel', '912 000 000');
  await page.fill('#c-email', 'cliente@exemplo.pt');
  await page.check('#c-termos');
}
const sobre = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, visivel: !e.hidden && r.height > 0 }; }, sel);

let fecharServidor = null;
let fecharServidorBreve = null;
try {
  secao('a _site, construída como o CI a constrói (com os dois pneus seminovos à venda)');
  const saida = construirSite();
  const publicado = JSON.parse(readFileSync(join(SITE, 'data', 'products.json'), 'utf8'));
  const pub = (sku) => publicado.products.find((x) => x.sku === sku);
  certo(pub(SEMI_CONTI).available === true && pub(SEMI_CONTI).warranty_months === 18 && pub(SEMI_GOODYEAR).available === true && pub(SEMI_GOODYEAR).warranty_months === 24,
    'preparar-site.sh: os dois seminovos ficam à venda na cópia publicada (18 e 24 meses), sem nada a neutralizar', saida.slice(-400));
  certo(pub(MICHELIN).available === false, 'e o pneu novo sem a etiqueta UE continua fora de venda');
  const porta = await portaLivre();
  const BASE = `http://localhost:${porta}`;
  fecharServidor = await servir(SITE, porta);
  certo(porta > 8890, `servida em ${BASE}`);
  browser = await pw.chromium.launch();

  /* ============================================================ 1 */
  secao('sem pneus seminovos: tudo como antes');
  {
    const w = novoWorker(BASE);
    const { ctx, page, fora, erros } = await novaPagina(BASE, w);
    await page.goto(`${BASE}/loja.html`);
    await page.evaluate((c) => localStorage.setItem('ap-cart-v2', JSON.stringify(c)), noCarrinho(publicado, [JANTE, 1]));
    await page.goto(`${BASE}/checkout.html`);
    await page.waitForSelector('#co-form:not([hidden])');
    certo(await page.isHidden('#co-garantia'), 'uma jante: a caixa da garantia não aparece');
    await preencher(page);
    await Promise.all([page.waitForURL(/checkout\.stripe\.com/), page.click('#co-submit')]);
    const r = w.respostas.find((x) => x.metodo === 'POST');
    certo(r && r.status === 200 && !('garantia_usados' in r.pedido), 'paga: o pedido não leva garantia nenhuma, e o Worker responde 200', r && r.pedido);
    const o = w.encomenda(r.corpo.order_id);
    certo(o && !('garantia_usados' in o.termos) && !/seminovo/.test(new URLSearchParams(w.rede.stripe[0].corpo).get('custom_text[submit][message]')),
      '   a encomenda sem acordo de garantia, e a página da Stripe sem a frase dos seminovos');
    certo(fora.length === 0 && erros.length === 0, '   nenhum pedido para fora e nenhum erro na consola', [...fora, ...erros]);
    await ctx.close();
  }

  /* ============================================================ 2 */
  secao('um pneu seminovo (18 meses), posto no carrinho pela loja');
  {
    const w = novoWorker(BASE);
    const { ctx, page, fora, erros } = await novaPagina(BASE, w);
    await page.goto(`${BASE}/loja.html`);
    const cartao = page.locator('article.pcard', { hasText: pub(SEMI_CONTI).name });
    await cartao.locator('[data-add]').click();
    await page.goto(`${BASE}/checkout.html`);
    await page.waitForSelector('#co-form:not([hidden])');
    const caixa = page.getByRole('checkbox', { name: /^Aceito que a garantia de conformidade deste pneu seminovo/ });
    const texto = (await page.textContent('#c-garantia-texto')).trim();
    const esperado = GW.garantiaDoCarrinho([{ sku: SEMI_CONTI, nome: pub(SEMI_CONTI).name, meses: 18, qty: 1 }]).texto;
    certo(await page.isVisible('#co-garantia') && texto === esperado, 'a caixa aparece, com o texto do acordo', texto);
    certo(await caixa.count() === 1 && !(await caixa.isChecked()), '   é uma caixa com a etiqueta ligada (o nome dela é o texto), por marcar');
    await preencher(page);
    await page.click('#co-submit');
    await page.waitForSelector('#co-error:not([hidden])');
    const msg = (await page.textContent('#co-error')).trim();
    const at = await page.evaluate(() => { const c = document.getElementById('c-garantia'); return { invalid: c.getAttribute('aria-invalid'), desc: c.getAttribute('aria-describedby'), foco: document.activeElement && document.activeElement.id }; });
    certo(!w.respostas.some((x) => x.metodo === 'POST') && /confirme na caixa acima que aceita a garantia do pneu seminovo/.test(msg),
      'sem a caixa marcada, não paga (nada vai para o Worker) e diz porquê', msg);
    certo(at.invalid === 'true' && at.desc === 'co-error' && at.foco === 'c-garantia', '   aria-invalid, aria-describedby para a mensagem, e o foco na caixa', at);
    const [cx, er] = [await sobre(page, '#co-garantia'), await sobre(page, '#co-error')];
    certo(er.visivel && er.top >= cx.bottom && er.top - cx.bottom < 40, `   a mensagem aparece logo por baixo da caixa (${Math.round(er.top - cx.bottom)} px)`, { cx, er });
    await page.click('#c-garantia-texto');   // carregar no texto marca a caixa: a etiqueta está ligada
    certo(await caixa.isChecked(), '   carregar no texto marca a caixa');
    await Promise.all([page.waitForURL(/checkout\.stripe\.com/), page.click('#co-submit')]);
    const r = w.respostas.find((x) => x.metodo === 'POST');
    certo(r.status === 200 && JSON.stringify(r.pedido.garantia_usados) === JSON.stringify({ aceita: true, versao: GW.GARANTIA_VERSAO, artigos: [{ sku: SEMI_CONTI, meses: 18 }] }),
      'marcada: segue para a Stripe, e o pedido leva a aceitação', r.pedido.garantia_usados);
    const o = w.encomenda(r.corpo.order_id);
    certo(JSON.stringify(o.termos.garantia_usados) === JSON.stringify({ versao: GW.GARANTIA_VERSAO, texto, artigos: [{ sku: SEMI_CONTI, nome: pub(SEMI_CONTI).name, meses: 18 }] }),
      '   o retrato da encomenda guarda o acordo com o MESMO texto que a página mostrou', o.termos.garantia_usados);
    const msgStripe = new URLSearchParams(w.rede.stripe[0].corpo).get('custom_text[submit][message]');
    certo(msgStripe.endsWith(' Inclui um pneu seminovo (bem usado) com a garantia reduzida que aceitou: 18 meses.'), '   e a página da Stripe leva a frase da garantia', msgStripe);
    const emails = await w.pagar(r);
    const conf = emails.find((m) => /confirmada/.test(m.subject));
    const dono = emails.find((m) => /^\[Loja\]/.test(m.subject));
    const linha = `${pub(SEMI_CONTI).name} — 18 meses`;
    // Desde 1 dez 2026 a confirmação não leva PDF: a garantia acordada vai numa linha do fecho (texto e html).
    certo(conf && conf.text.includes(`\nPneus seminovos, com a garantia reduzida que aceitou antes de pagar: ${linha}.\n`)
      && conf.html.includes(`${pub(SEMI_CONTI).name} — <strong>18 meses</strong>.`) && !('attachments' in conf) && dono && dono.text.includes(`  ${linha}`),
      'pago: a confirmação (texto e html, sem anexos) e o aviso ao dono dizem a garantia acordada do artigo');
    certo(fora.length === 0 && erros.length === 0, '   nenhum pedido para fora e nenhum erro na consola', [...fora, ...erros]);
    await ctx.close();
  }

  /* ============================================================ 3 */
  secao('dois pneus seminovos com meses diferentes (18 e 24), no telemóvel');
  {
    const w = novoWorker(BASE);
    const { ctx, page, fora, erros } = await novaPagina(BASE, w, { largura: 375, altura: 812 });
    await page.goto(`${BASE}/loja.html`);
    await page.evaluate((c) => localStorage.setItem('ap-cart-v2', JSON.stringify(c)), noCarrinho(publicado, [SEMI_CONTI, 1], [SEMI_GOODYEAR, 1], [JANTE, 1]));
    await page.goto(`${BASE}/checkout.html`);
    await page.waitForSelector('#co-form:not([hidden])');
    const texto = (await page.textContent('#c-garantia-texto')).trim();
    certo(texto === `Aceito que a garantia de conformidade destes pneus seminovos, por serem bens usados, é a indicada a seguir, em vez de 3 anos (DL n.º 84/2021, art. 12.º): ${pub(SEMI_CONTI).name} — 18 meses; ${pub(SEMI_GOODYEAR).name} — 24 meses.`,
      'a caixa diz a garantia de cada artigo', texto);
    await preencher(page);
    await page.click('#co-submit');
    await page.waitForSelector('#co-error:not([hidden])');
    certo(/garantia dos pneus seminovos/.test(await page.textContent('#co-error')) && await page.evaluate(() => document.activeElement.id) === 'c-garantia',
      '   sem a caixa marcada: a mensagem (no plural) e o foco na caixa');
    const largura = await page.evaluate(() => document.documentElement.scrollWidth);
    certo(largura <= 375, `   no telemóvel, sem deslocamento para o lado (${largura} px)`);
    await page.check('#c-garantia');
    await Promise.all([page.waitForURL(/checkout\.stripe\.com/), page.click('#co-submit')]);
    const r = w.respostas.find((x) => x.metodo === 'POST' && x.status === 200);
    const o = w.encomenda(r.corpo.order_id);
    certo(JSON.stringify(o.termos.garantia_usados.artigos) === JSON.stringify([{ sku: SEMI_CONTI, nome: pub(SEMI_CONTI).name, meses: 18 }, { sku: SEMI_GOODYEAR, nome: pub(SEMI_GOODYEAR).name, meses: 24 }]) && o.termos.garantia_usados.texto === texto,
      'paga: o retrato tem os dois artigos, cada um com os seus meses, e o texto que a página mostrou');
    certo(new URLSearchParams(w.rede.stripe[0].corpo).get('custom_text[submit][message]').endsWith('aceitou: de 18 a 24 meses, conforme o pneu.'), '   e a Stripe diz «de 18 a 24 meses»');
    certo(fora.length === 0 && erros.length === 0, '   nenhum pedido para fora e nenhum erro na consola', [...fora, ...erros]);
    await ctx.close();
  }

  /* ============================================================ 4 */
  secao('o dono muda a garantia com a página aberta: o Worker recusa (400) e a página mostra a nova');
  {
    const w = novoWorker(BASE);
    const { ctx, page, fora, erros } = await novaPagina(BASE, w);
    await page.goto(`${BASE}/loja.html`);
    await page.evaluate((c) => localStorage.setItem('ap-cart-v2', JSON.stringify(c)), noCarrinho(publicado, [SEMI_CONTI, 1]));
    await page.goto(`${BASE}/checkout.html`);
    await page.waitForSelector('#co-form:not([hidden])');
    // O products.json que o Worker lê passa a dizer 24 meses (a página leu 18).
    const mudado = JSON.parse(w.rede.dados['products.json']);
    mudado.products.find((x) => x.sku === SEMI_CONTI).warranty_months = 24;
    w.rede.dados['products.json'] = JSON.stringify(mudado);
    await preencher(page);
    await page.check('#c-garantia');
    await page.click('#co-submit');
    await page.waitForFunction(() => /24 meses/.test(document.getElementById('c-garantia-texto').textContent));
    const r1 = w.respostas.find((x) => x.metodo === 'POST');
    const texto = (await page.textContent('#c-garantia-texto')).trim();
    certo(r1.status === 400 && r1.corpo.codigo === GW.CODIGO_GARANTIA && texto === r1.corpo.garantia_usados.texto && /é de 24 meses/.test(texto),
      'o Worker responde 400 com o código, e a caixa passa a mostrar o texto dele (24 meses)', texto);
    certo(!(await page.isChecked('#c-garantia')) && (await page.textContent('#co-error')).includes('24 meses') && await page.evaluate(() => document.activeElement.id) === 'c-garantia' && !/stripe/.test(page.url()),
      '   por marcar, com a mensagem do Worker e o foco na caixa — e não foi para a Stripe');
    await page.check('#c-garantia');
    await Promise.all([page.waitForURL(/checkout\.stripe\.com/), page.click('#co-submit')]);
    const r2 = w.respostas.filter((x) => x.metodo === 'POST')[1];
    certo(r2.status === 200 && r2.pedido.garantia_usados.artigos[0].meses === 24 && w.encomenda(r2.corpo.order_id).termos.garantia_usados.texto === texto,
      '   marcada outra vez: paga, e fica guardado o acordo dos 24 meses, com o texto que a página mostrou');
    // O Chromium escreve na consola a resposta 400 — é a deste cenário, e só essa.
    const outros = erros.filter((e) => !/responded with a status of 400/.test(e));
    certo(fora.length === 0 && outros.length === 0 && erros.length === 1, '   nenhum pedido para fora, e na consola só o aviso do Chromium sobre o 400', [...fora, ...erros]);
    await ctx.close();
  }

  /* ============================================================ 5 */
  secao('os pneus novos sem a etiqueta UE: fora da loja (o Renato, 9 nov 2026; de 1 out a 9 nov ficavam «Sob consulta»)');
  {
    const w = novoWorker(BASE);
    const { ctx, page, fora } = await novaPagina(BASE, w);
    await page.goto(`${BASE}/loja.html`);
    await page.locator('article.pcard').first().waitFor();
    const novos = await page.$$eval('article.pcard', (as) => as.filter((a) => a.getAttribute('data-cat') === 'Pneus Novos').length);
    const consulta = await page.$$eval('.pcard__price', (ps) => ps.filter((x) => x.textContent.trim() === 'Sob consulta').length);
    certo(novos === 0 && consulta === 0, `nenhum pneu novo sem etiqueta na loja, e nenhum «Sob consulta» (${novos} / ${consulta})`, [novos, consulta]);
    await page.goto(`${BASE}/loja.html?teste=1`);
    const cartao = page.locator('article.pcard', { hasText: pub(MICHELIN).name });
    await cartao.waitFor();
    const preco = (await cartao.locator('.pcard__price').textContent()).trim();
    certo(preco === 'Sob consulta' && await cartao.locator('[data-add]').count() === 0 && await cartao.locator('.pcard__label').count() === 0,
      `   com ?teste=1, ${pub(MICHELIN).name} aparece sem preço, sem «Adicionar» e sem letras soltas da etiqueta`, preco);
    // Um carrinho forjado com o pneu: o Worker recusa-o (fora de venda na cópia publicada).
    await page.evaluate((c) => localStorage.setItem('ap-cart-v2', JSON.stringify(c)), noCarrinho(publicado, [MICHELIN, 1]));
    await page.goto(`${BASE}/checkout.html`);
    await page.waitForSelector('#co-removed:not([hidden])');
    certo(/deixou de estar disponível/.test(await page.textContent('#co-removed')), '   num carrinho, o checkout tira-o («deixou de estar disponível»)');
    const corpo = { items: [{ sku: MICHELIN, qty: 1 }], entrega: 'loja', nome: 'Maria Ensaio', email: 'cliente@exemplo.pt', telefone: '912000000', aceita_termos: true };
    const r = await page.evaluate(async (b) => { const x = await fetch('http://localhost:8787/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: x.status, d: await x.json() }; }, corpo);
    certo(r.status === 400 && /já não está disponível/.test(r.d.error), '   e um pedido forjado ao Worker é recusado (400)', r);
    certo(fora.length === 0, '   nenhum pedido para fora', fora);
    await ctx.close();
  }

  /* ============================================================ 6 */
  secao('os Termos publicados (§6 e §9)');
  {
    const w = novoWorker(BASE);
    const { ctx, page, fora, erros } = await novaPagina(BASE, w);
    await page.goto(`${BASE}/legal/termos.html`);
    const s6 = await page.locator('h2:has-text("6. Garantia") + p').textContent();
    const s9 = await page.locator('h2:has-text("9. Lei aplicável") + p').textContent();
    certo(/3 anos para os bens novos/.test(s6) && /nunca inferior a 18 meses/.test(s6) && /aceite expressamente pelo cliente antes de concluir a compra/.test(s6) && /art\. 12\.º do DL n\.º 84\/2021/.test(s6),
      '§6: 3 anos nos novos; nos seminovos o prazo de cada artigo, nunca menos de 18 meses, aceite antes da compra (art. 12.º)', s6);
    certo(/montagem indevida feita por terceiros/.test(s6) && !/segunda mão/.test(s6), '   e «montagem indevida feita por terceiros»', s6);
    certo(s9.trim() === 'Aos presentes termos aplica-se a lei portuguesa, sem prejuízo das normas imperativas de proteção do consumidor.', '§9: a lei portuguesa, sem foro', s9);
    const tudo = await page.textContent('body');
    certo(!/comarca|tribunais/i.test(tudo), '   e nenhuma «comarca» nem «tribunais» na página');
    certo(fora.length === 0 && erros.length === 0, '   nenhum pedido para fora e nenhum erro na consola', [...fora, ...erros]);
    await ctx.close();
  }

  /* ============================================================ 6b */
  /* FR2 (a aparência C, dez 2026): com a loja aberta, o carrinho do cabeçalho também nas páginas novas da raiz. */
  for (const pagina of ['index.html', 'servicos.html', 'contactos.html']) {
    secao(`a loja aberta: o carrinho do cabeçalho em ${pagina}`);
    const w = novoWorker(BASE);
    const carrinho = noCarrinho(publicado, [JANTE, 1], [SEMI_CONTI, 1]);
    for (const [largura, altura] of [[1280, 900], [375, 812]]) {
      const { ctx, page, fora, erros } = await novaPagina(BASE, w, { largura, altura });
      await page.goto(`${BASE}/${pagina}`);
      await page.evaluate((c) => localStorage.setItem('ap-cart-v2', JSON.stringify(c)), carrinho);
      await page.goto(`${BASE}/${pagina}`);
      await page.waitForFunction(() => { const c = document.querySelector('[data-cart-count]'); return c && !c.hidden; }, null, { timeout: 5000 }).catch(() => {});
      const conta = await page.evaluate(() => document.querySelector('[data-cart-count]')?.textContent.trim() ?? null);
      certo(conta === '2', `${pagina} a ${largura}: o contador do cabeçalho diz 2 (uma jante e um pneu seminovo)`, conta);
      await page.click('[data-cart-open]');
      await page.waitForSelector('#cart.is-open', { timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(350);
      const g = await page.evaluate(() => {
        const p = document.querySelector('#cart .cart__panel'); const r = p ? p.getBoundingClientRect() : null;
        return {
          aberta: !!document.querySelector('#cart.is-open'), itens: document.querySelectorAll('#cart-body .citem').length,
          finalizar: document.querySelector('#cart-foot .cart__checkout')?.getAttribute('href') ?? null,
          dentro: !!r && r.left >= -1 && r.right <= document.documentElement.clientWidth + 1 && r.width > 0,
        };
      });
      certo(g.aberta && g.itens === 2 && g.finalizar === 'checkout.html' && g.dentro, `${pagina} a ${largura}: [data-cart-open] abre a gaveta, dentro do ecrã, com os 2 artigos e «Finalizar encomenda» → checkout.html`, g);
      await page.click('#cart-foot [data-clear]');
      const ver = await page.evaluate(() => { const a = document.querySelector('#cart-body .cart__empty a'); return a ? [a.textContent.trim(), a.getAttribute('href')] : null; });
      certo(JSON.stringify(ver) === '["Ver pneus","loja.html#loja"]', `${pagina} a ${largura}: com o carrinho vazio, «Ver pneus» leva à loja (loja.html#loja)`, ver);
      certo(fora.length === 0 && erros.length === 0, `${pagina} a ${largura}: nenhum pedido para fora e nenhum erro na consola`, [...fora, ...erros]);
      await ctx.close();
    }
  }

  /* ============================================================ 6b′ */
  secao('o início da C: as moradas antigas (FR3), o «Aberto agora» e, com a loja aberta, «Ver a loja» (FR2)');
  {
    const w = novoWorker(BASE);
    const { ctx, page, fora, erros } = await novaPagina(BASE, w);
    for (const [hash, fim] of [['#servicos', '/servicos.html'], ['#contactos', '/contactos.html'], ['#loja', '/loja.html']]) {
      await page.goto(`${BASE}/${hash}`);
      await page.waitForURL((u) => u.pathname === fim, { timeout: 5000 }).catch(() => {});
      certo(new URL(page.url()).pathname === fim, `/${hash} (a morada antiga) leva a ${fim}`, page.url());
    }
    await page.goto(`${BASE}/#sobre`);
    await page.waitForTimeout(400);
    const sobre = await page.evaluate(() => { const s = document.getElementById('sobre'); const r = s ? s.getBoundingClientRect() : null; return { onde: location.pathname + location.hash, cimo: r ? Math.round(r.top) : null, alto: innerHeight }; });
    certo(sobre.onde === '/#sobre' && sobre.cimo !== null && sobre.cimo >= 0 && sobre.cimo < sobre.alto, '/#sobre fica no início, com «Visite-nos» à vista', sobre);
    await page.goto(`${BASE}/`);
    await page.waitForTimeout(300);
    const inicio = await page.evaluate(() => {
      const ver = document.querySelector('section.pneus .seccao__cabeca a[href="loja.html"]'); const r = ver ? ver.getBoundingClientRect() : null;
      return {
        produtos: document.querySelectorAll('#catalog-grid, .pcard, [data-add]').length, carrinho: document.querySelectorAll('header.topo [data-cart-open]').length,
        ver: ver ? [ver.textContent.trim(), r.width > 0 && r.height >= 44] : null,
      };
    });
    certo(inicio.produtos === 0 && inicio.carrinho === 1 && JSON.stringify(inicio.ver) === '["Ver a loja",true]',
      'com a loja aberta, o início não tem produtos (sem fila): «Ver a loja» ao lado do título dos Pneus e o carrinho no cabeçalho', inicio);
    certo(fora.length === 0 && erros.length === 0, '   nenhum pedido para fora e nenhum erro na consola', [...fora, ...erros]);
    await ctx.close();
    const p = await novaPagina(BASE, w, { fuso: 'America/New_York' });
    await p.page.clock.setFixedTime(new Date('2026-12-07T10:00:00Z'));
    await p.page.goto(`${BASE}/`);
    const e = await p.page.evaluate(() => { const x = document.querySelector('#sobre .horario[data-horario] [data-aberto]'); return x ? [x.textContent.trim(), x.getAttribute('data-aberto')] : null; });
    certo(JSON.stringify(e) === JSON.stringify(['Aberto agora · fecha às 19:00', 'sim']), 'o «Aberto agora» também no início (Visite-nos), pela hora de Lisboa num browser em Nova Iorque', e);
    certo(p.erros.length === 0 && p.fora.length === 0, '   nenhum erro nem pedido para fora', [...p.erros, ...p.fora]);
    await p.ctx.close();
  }

  /* ============================================================ 6c */
  secao('os Contactos: o pedido de orçamento, o mapa que não pede nada e o «Aberto agora» pela hora de Lisboa');
  {
    const w = novoWorker(BASE);
    const { ctx, page, fora, erros } = await novaPagina(BASE, w);
    // O window.open apanhado: o que o pedido de orçamento abriria (o WhatsApp), sem abrir nada.
    await page.addInitScript(() => { window.__abertos = []; window.open = (u, alvo, extra) => { window.__abertos.push([String(u), alvo, extra]); return null; }; });
    await page.goto(`${BASE}/contactos.html`);
    await page.click('#quote-form button[type="submit"]');
    const vazio = await page.evaluate(() => ({ invalido: document.getElementById('q-nome')?.getAttribute('aria-invalid'), foco: document.activeElement?.id, abertos: window.__abertos.length }));
    certo(vazio.invalido === 'true' && vazio.foco === 'q-nome' && vazio.abertos === 0, 'o pedido de orçamento sem nome: o campo fica marcado (aria-invalid) e com o foco, e nada se abre', vazio);
    await page.fill('#q-nome', 'Ana');
    await page.selectOption('#q-servico', 'Travões');
    await page.fill('#q-medida', '205/55 R16');
    await page.fill('#q-mensagem', 'Duas rodas.');
    await page.click('#quote-form button[type="submit"]');
    const abertos = await page.evaluate(() => window.__abertos);
    const esperado = 'https://wa.me/351935218857?text=' + encodeURIComponent('Olá! Sou Ana. Preciso de: Travões. Medida do pneu: 205/55 R16. Duas rodas. Podem dar-me um orçamento?');
    certo(abertos.length === 1 && abertos[0][0] === esperado && abertos[0][1] === '_blank' && /noopener/.test(abertos[0][2] || ''),
      '   com o nome: abre o WhatsApp (num separador novo) com a mensagem escrita — nome, serviço, medida e mensagem', abertos);
    certo((await page.getAttribute('#q-nome', 'aria-invalid')) === null, '   e a marca de erro do nome sai');
    const mapa = await page.evaluate(() => {
      const s = document.querySelector('.mapa-c__desenho'); const r = s ? s.getBoundingClientRect() : null;
      const l = document.querySelector('.mapa-c__ligacao'); const cc = document.querySelector('.onde__texto a.botao');
      const credito = document.querySelector('.mapa-c__credito a');
      if (credito) credito.scrollIntoView({ block: 'center' });
      const c = credito ? credito.getBoundingClientRect() : null;
      const noCredito = c ? document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2)?.closest('a')?.getAttribute('href') : null;
      const m = l ? l.getBoundingClientRect() : null;
      const noMapa = m ? document.elementFromPoint(m.left + m.width / 2, m.top + m.height / 2)?.closest('a')?.className : null;
      return {
        visivel: !!r && r.width > 200 && r.height > 150, iframes: document.querySelectorAll('iframe').length,
        ligacao: l && [l.getAttribute('href'), l.target, l.rel], credito: credito?.getAttribute('href'), noCredito, noMapa,
        chegar: cc && [cc.getAttribute('href'), cc.target, cc.rel],
      };
    });
    certo(mapa.visivel && mapa.iframes === 0 && fora.length === 0, 'o mapa vê-se logo, sem iframe e sem nenhum pedido para fora (nada à Google nem ao OpenStreetMap)', { ...mapa, fora });
    certo(JSON.stringify(mapa.ligacao) === JSON.stringify(['https://maps.app.goo.gl/7zmkjQksjeACTZBy6', '_blank', 'noopener']) && mapa.noMapa === 'mapa-c__ligacao',
      '   tocar no mapa abre a loja no Google Maps (o mapa do painel), num separador novo', mapa);
    certo(mapa.credito === 'https://www.openstreetmap.org/copyright' && mapa.noCredito === mapa.credito, '   e o crédito «© OpenStreetMap» fica por cima do mapa e liga à licença', mapa);
    certo(JSON.stringify(mapa.chegar) === JSON.stringify(['https://www.google.com/maps/dir/?api=1&destination=40.8992781,-8.6205027', '_blank', 'noopener']),
      '«Como chegar» dá o caminho no Google Maps até às coordenadas da loja, num separador novo', mapa.chegar);
    certo(erros.length === 0, '   nenhum erro na consola', erros);
    await ctx.close();
    /* O «Aberto agora» num browser noutro fuso (Nova Iorque): a hora que conta é a de Lisboa. */
    for (const [quando, texto, sim] of [['2026-12-07T10:00:00Z', 'Aberto agora · fecha às 19:00', 'sim'], ['2026-12-06T12:00:00Z', 'Fechado · abre segunda às 9:00', 'nao']]) {
      const p = await novaPagina(BASE, w, { fuso: 'America/New_York' });
      await p.page.clock.setFixedTime(new Date(quando));
      await p.page.goto(`${BASE}/contactos.html`);
      const e = await p.page.evaluate(() => { const x = document.querySelector('.horario[data-horario] [data-aberto]'); return x ? [x.textContent.trim(), x.getAttribute('data-aberto'), Intl.DateTimeFormat().resolvedOptions().timeZone] : null; });
      certo(e && e[0] === texto && e[1] === sim && e[2] === 'America/New_York', `«Aberto agora» num browser em Nova Iorque, a ${quando}: «${texto}» (data-aberto="${sim}")`, e);
      certo(p.erros.length === 0 && p.fora.length === 0, '   nenhum erro nem pedido para fora', [...p.erros, ...p.fora]);
      await p.ctx.close();
    }
  }

  /* ============================================================ 6d */
  /* FR2: com a loja aberta, o carrinho do cabeçalho só onde o cart.js carrega — o checkout (que tem o seu resumo), o
     obrigado, a 404 e as legais levam o cabeçalho da C sem ele; o checkout continua a mostrar o formulário. */
  secao('a loja aberta: o checkout, o obrigado, a 404 e as legais sem carrinho no cabeçalho');
  {
    const w = novoWorker(BASE);
    const carrinho = noCarrinho(publicado, [JANTE, 1]);
    for (const [largura, altura] of [[1280, 900], [375, 812]]) {
      const { ctx, page, fora, erros } = await novaPagina(BASE, w, { largura, altura });
      const mas = vigiarRespostas(page);
      await ctx.addInitScript((c) => { try { localStorage.setItem('ap-cart-v2', JSON.stringify(c)); } catch (e) { /* sem armazenamento */ } }, carrinho);
      for (const pagina of ['checkout.html', 'obrigado.html', 'nao-existe/de-todo', 'legal/termos.html', 'legal/privacidade.html', 'legal/cookies.html', 'legal/livre-resolucao.html']) {
        await page.goto(`${BASE}/${pagina}`);
        if (pagina === 'checkout.html') await page.waitForSelector('#co-form:not([hidden])', { timeout: 5000 }).catch(() => {});
        await page.waitForTimeout(250);
        const v = await page.evaluate(() => ({
          cabecalho: document.querySelectorAll('header.topo').length,
          carrinho: document.querySelectorAll('[data-cart-open], [data-cart-count], #cart').length,
          etiqueta: document.querySelectorAll('header.topo .etiqueta').length,
          formulario: !!document.querySelector('#co-form:not([hidden])'),
          guardado: localStorage.getItem('ap-cart-v2'),
        }));
        // O checkout realinha o carrinho com o catálogo (checkout.js, resync): fica o mesmo artigo, com a mesma quantidade.
        const intacto = pagina === 'checkout.html'
          ? JSON.stringify((JSON.parse(v.guardado || '[]')).map((x) => [x.sku, x.qty])) === JSON.stringify([[JANTE, 1]])
          : v.guardado === JSON.stringify(carrinho);
        certo(v.cabecalho === 1 && v.carrinho === 0 && v.etiqueta === 0 && v.formulario === (pagina === 'checkout.html') && intacto,
          `${pagina} a ${largura}: o cabeçalho da C sem carrinho (a «Loja» sem «Brevemente»)${pagina === 'checkout.html' ? ', e o formulário à vista' : ''}; o carrinho guardado intacto`, v);
      }
      certo(fora.length === 0 && semO404DaPagina(erros).length === 0 && mas.length === 0, `a ${largura}: nenhum pedido para fora, nenhum erro na consola e nenhum pedido ≥ 400 (fora a própria 404)`, [...fora, ...erros, ...mas]);
      await ctx.close();
    }
  }

  /* ============================================================ 7 */
  secao('a loja em «Brevemente» (shop.mode): um carrinho guardado no browser não aparece nem chega ao checkout');
  {
    construirSiteBrevemente();
    const settingsB = JSON.parse(readFileSync(join(SITE_BREVE, 'data', 'settings.json'), 'utf8'));
    certo(settingsB.shop?.mode === 'brevemente' && JSON.parse(readFileSync(join(SITE, 'data', 'settings.json'), 'utf8')).shop?.mode === 'aberta',
      'a mesma cópia publicada outra vez, com shop.mode = brevemente (e a das outras secções continua aberta)');
    const portaB = await portaLivre(porta + 1);
    const BASE_B = `http://localhost:${portaB}`;
    fecharServidorBreve = await servir(SITE_BREVE, portaB);
    const w = novoWorker(BASE_B, SITE_BREVE);
    const carrinho = noCarrinho(publicado, [JANTE, 2], [SEMI_CONTI, 1]);
    for (const [largura, altura] of [[1280, 900], [375, 812]]) {
      const { ctx, page, fora, erros } = await novaPagina(BASE_B, w, { largura, altura });
      const mas = vigiarRespostas(page);
      await ctx.addInitScript((c) => { try { localStorage.setItem('ap-cart-v2', JSON.stringify(c)); } catch (e) { /* sem armazenamento */ } }, carrinho);
      // Todas as páginas: também o obrigado (sem ?session_id não pergunta nada ao Worker), a 404 e as legais.
      for (const pagina of ['index.html', 'servicos.html', 'contactos.html', 'loja.html', 'checkout.html', 'obrigado.html', 'nao-existe/de-todo', 'legal/termos.html', 'legal/privacidade.html', 'legal/cookies.html', 'legal/livre-resolucao.html']) {
        await page.goto(`${BASE_B}/${pagina}`);
        await page.waitForLoadState('load');
        await page.waitForTimeout(300);
        const v = await page.evaluate(() => ({
          loja: document.querySelectorAll('[data-cart-open], [data-cart-count], #cart, #catalog-grid, #co-form, #co-submit, [data-add]').length,
          titulo: [...document.querySelectorAll('main h1')].map((h) => h.textContent.trim()),
          botoes: [...document.querySelectorAll('main .acoes a')].map((a) => [a.textContent.trim(), a.getAttribute('href')]),
          etiqueta: document.querySelector('header.topo .topo__nav a[href$="loja.html"] .etiqueta')?.textContent.trim() ?? null,
          carrinho: localStorage.getItem('ap-cart-v2'),
        }));
        certo(v.loja === 0 && v.etiqueta === 'Brevemente', `${pagina} a ${largura}: nenhum carrinho, contador, produto nem formulário; a «Loja» do cabeçalho com «Brevemente»`, v);
        if (pagina === 'loja.html' || pagina === 'checkout.html') {
          certo(JSON.stringify(v.titulo) === '["Brevemente"]' && v.botoes.length === 2 && v.botoes[0][0] === 'WhatsApp' && /^https:\/\/wa\.me\/351935218857\?text=/.test(v.botoes[0][1])
            && v.botoes[1][0] === 'Ligar 935 218 857' && v.botoes[1][1] === 'tel:+351935218857', `${pagina} a ${largura}: «Brevemente», com o WhatsApp e «Ligar 935 218 857»`, v);
        }
        certo(v.carrinho === JSON.stringify(carrinho), `${pagina} a ${largura}: o carrinho guardado fica como estava (nada o lê, mostra ou manda)`);
      }
      certo(!w.respostas.length, `a ${largura}: nenhum pedido ao Worker dos pagamentos`, w.respostas);
      certo(fora.length === 0 && semO404DaPagina(erros).length === 0 && mas.length === 0, `a ${largura}: nenhum pedido para fora, nenhum erro na consola e nenhum pedido ≥ 400 (fora a própria 404)`, [...fora, ...erros, ...mas]);
      await ctx.close();
    }
    /* E um pedido forjado ao Worker (o carrinho guardado, mandado à mão): o
       Worker lê o settings.json publicado em «Brevemente» e recusa-o. */
    const { ctx, page, fora } = await novaPagina(BASE_B, w);
    await page.goto(`${BASE_B}/checkout.html`);
    const corpo = { items: [{ sku: JANTE, qty: 1 }], entrega: 'loja', nome: 'Maria Ensaio', email: 'cliente@exemplo.pt', telefone: '912000000', aceita_termos: true };
    const r = await page.evaluate(async (b) => { const x = await fetch('http://localhost:8787/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: x.status, d: await x.json() }; }, corpo);
    certo(r.status === 503 && r.d.error === 'A loja online abre brevemente. Ligue-nos ou fale connosco pelo WhatsApp.' && w.rede.stripe.length === 0 && ![...w.kv.mapa.keys()].some((k) => k.startsWith('order:')),
      'um pedido forjado ao Worker: 503 com «A loja online abre brevemente…», sem sessão na Stripe nem encomenda gravada', r);
    certo(fora.length === 0, '   nenhum pedido para fora', fora);
    await ctx.close();
  }
} catch (e) {
  certo(false, 'a bateria correu até ao fim', String(e && e.stack || e).slice(0, 1500));
} finally {
  if (browser) await browser.close();
  if (fecharServidor) await fecharServidor();
  if (fecharServidorBreve) await fecharServidorBreve();
  rmSync(TMP, { recursive: true, force: true });
}

console.log(`\n${passou} passaram, ${falhou} falharam\n`);
process.exit(falhou ? 1 : 0);
