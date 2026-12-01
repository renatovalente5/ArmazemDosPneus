#!/usr/bin/env node
/* AS MEDIÇÕES DE UMA _site (as do laboratório das propostas, sobre o site a sério; não se publica: o
 * .github/preparar-site.sh exclui /scripts).
 *
 *     node scripts/medir.mjs <_site> [--estado aberta|brevemente]
 *     (a _site do scripts/construir-site.sh; o estado, sem --estado, é o do data/settings.json dela)
 *
 * Serve a pasta sozinho (scripts/servir.mjs, na primeira porta livre a partir de 8890) e mede, em cada *.html da _site e
 * numa morada que não existe (/nao-existe/de-todo, que recebe a 404.html), a 320×568, 375×812, 390×844 e 414×896
 * (telemóvel, com toque) e a 1440×900 (computador), com movimento reduzido:
 *  · a mais    — largura a mais (a página rola de lado) ou um elemento que sai do ecrã, e quem;
 *  · consola   — erros, exceções, pedidos falhados ou ≥ 400, e qualquer pedido para fora (bloqueado e contado);
 *  · letra<12  — texto visível com menos de 12 px;
 *  · campos<16 — input/select/textarea com menos de 16 px no telemóvel (o iPhone aproxima a página);
 *  · após rodapé — espaço entre o fim do rodapé e o fim da página (tem de ser 0).
 * No início (index.html): a altura ≤ 3 500 px a 390 e a 1440 (com a loja aberta é só aviso); a 390×844 o fundo de
 * [data-medir="botoes-capa"] ≤ 844 (os botões no primeiro ecrã); a 1440×900, 1413×1000 e 1920×1080, do fundo do
 * cabeçalho ao cimo de [data-medir="titulo-capa"] ≤ 120 px. Com a loja aberta, na loja.html (a 320 e a 1440):
 * «Adicionar» abre a gaveta dentro do ecrã, com o artigo e o contador, e o Esc fecha-a (sem seguir «Finalizar»).
 * A obrigado.html mede-se sem ?session_id (assim não pede nada ao Worker).
 * O cabeçalho é [data-medir="cabecalho"] ou o primeiro <header> fora de secções; o rodapé é [data-rodape] ou o último
 * <footer> fora de secções, artigos, aside, nav, main e da gaveta. Imprime uma tabela; sai com 1 se algo falhar.
 * O Playwright: PLAYWRIGHT=<pasta>, ou o do ~/Websites/carimbo/node_modules/playwright. */
import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve, relative, sep } from 'node:path';
import { homedir } from 'node:os';
import { servir } from './servir.mjs';

const args = process.argv.slice(2);
const iEstado = args.indexOf('--estado');
const estadoPedido = iEstado >= 0 ? args[iEstado + 1] : null;
const SITE = args.find((a, i) => !a.startsWith('--') && (iEstado < 0 || i !== iEstado + 1));
if (!SITE || !existsSync(join(SITE, 'index.html')) || (iEstado >= 0 && !['aberta', 'brevemente'].includes(estadoPedido))) {
  console.error('Uso: node scripts/medir.mjs <_site> [--estado aberta|brevemente]   (ex.: scripts/construir-site.sh /tmp/x/b brevemente && node scripts/medir.mjs /tmp/x/b)');
  process.exit(2);
}
const RAIZ = resolve(SITE);
const estadoDaSite = (() => {
  try { return JSON.parse(readFileSync(join(RAIZ, 'data', 'settings.json'), 'utf8'))?.shop?.mode === 'brevemente' ? 'brevemente' : 'aberta'; } catch { return 'aberta'; }
})();
const ESTADO = estadoPedido || estadoDaSite;
if (estadoPedido && estadoPedido !== estadoDaSite) console.log(`Aviso: --estado ${estadoPedido}, mas o data/settings.json da _site diz «${estadoDaSite}».`);
const ABERTA = ESTADO === 'aberta';

const PW = resolve((process.env.PLAYWRIGHT || join(homedir(), 'Websites', 'carimbo', 'node_modules', 'playwright')).replace(/^~(?=\/)/, homedir()));
let chromium;
try { ({ chromium } = createRequire(import.meta.url)(PW)); } catch (e) {
  console.error(`Não encontrei o Playwright em ${PW} (${e.message.split('\n')[0]}). PLAYWRIGHT=<pasta do playwright> node scripts/medir.mjs …`);
  process.exit(2);
}

// As páginas: todos os *.html da _site (o início em /), e uma morada que não existe.
const htmls = [];
const andar = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) andar(p); else if (e.name.endsWith('.html')) htmls.push(relative(RAIZ, p).split(sep).join('/')); } };
andar(RAIZ);
htmls.sort((a, b) => (a === 'index.html' ? -1 : b === 'index.html' ? 1 : a.localeCompare(b)));
const PAGS = [
  ...htmls.map((rel) => ({ nome: rel === 'index.html' ? 'inicio' : rel.replace(/\.html$/, ''), caminho: rel === 'index.html' ? '/' : `/${rel}`, rel })),
  { nome: 'nao-existe', caminho: '/nao-existe/de-todo', e404: true },
];
const INICIO = PAGS[0];
const LOJA = PAGS.find((p) => p.rel === 'loja.html');
const ECRAS = [{ w: 320, h: 568, tel: true }, { w: 375, h: 812, tel: true }, { w: 390, h: 844, tel: true }, { w: 414, h: 896, tel: true }, { w: 1440, h: 900, tel: false }];
const ALTURA_MAX = 3500, ECRA_TEL = 844, TITULO_MAX = 120;

const srv = await servir(RAIZ);
const BASE = srv.base;
const curto = (u) => u.replace(/^https?:\/\/127\.0\.0\.1:\d+/, '');
const browser = await chromium.launch();

async function contexto({ w, h, tel }) {
  const ctx = await browser.newContext({
    viewport: { width: w, height: h }, deviceScaleFactor: tel ? 2 : 1, isMobile: tel, hasTouch: tel,
    reducedMotion: 'reduce', locale: 'pt-PT', timezoneId: 'Europe/Lisbon',
  });
  await ctx.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (/^https?:$/.test(u.protocol) && u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') return route.abort('blockedbyclient');
    return route.continue();
  });
  return ctx;
}

async function abrir(ctx, pag) {
  const page = await ctx.newPage();
  const erros = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) erros.push(`consola: ${m.text().slice(0, 200)}`); });
  page.on('pageerror', (e) => erros.push(`exceção: ${String(e?.message || e).slice(0, 200)}`));
  page.on('requestfailed', (r) => {
    const f = r.failure()?.errorText || '';
    erros.push(/BLOCKED_BY_CLIENT/i.test(f) ? `pedido para fora: ${r.url()}` : `falhou: ${curto(r.url())} (${f})`);
  });
  page.on('response', (r) => {
    if (r.status() >= 400 && !(pag.e404 && r.status() === 404 && r.request().isNavigationRequest())) erros.push(`HTTP ${r.status()}: ${curto(r.url())}`);
  });
  const resposta = await page.goto(BASE + pag.caminho, { waitUntil: 'load', timeout: 30000 });
  if (!pag.e404 && resposta && resposta.status() !== 200) erros.push(`a página respondeu ${resposta.status()}`);
  if (pag.e404 && resposta && resposta.status() !== 404) erros.push(`uma morada que não existe respondeu ${resposta.status()} (e não 404)`);
  return { page, erros };
}

// Desce a página toda (as imagens «lazy» carregam), espera pelas imagens, pelas letras e pelos produtos, volta ao topo.
async function preparar(page) {
  await page.waitForFunction(() => {
    const g = document.getElementById('catalog-grid');
    return !g || g.querySelector('.pcard') || /Sem resultados|Não foi possível|Nenhum/.test(g.textContent);
  }, null, { timeout: 8000 }).catch(() => {});
  await page.evaluate(async () => {
    const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
    document.querySelectorAll('img[loading="lazy"]').forEach((i) => { i.loading = 'eager'; });
    const alto = () => document.documentElement.scrollHeight;
    for (let y = 0; y < alto(); y += Math.max(200, innerHeight * 0.8)) { window.scrollTo({ top: y, behavior: 'instant' }); await dormir(30); }
    window.scrollTo({ top: alto(), behavior: 'instant' });
    await dormir(60);
    await Promise.all([...document.images].map((i) => (i.complete ? 0 : new Promise((r) => {
      i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); setTimeout(r, 4000);
    }))));
    await document.fonts.ready;
    window.scrollTo({ top: 0, behavior: 'instant' });
    await dormir(150);
  });
}

// Corre dentro da página. `dentro`: só os elementos dentro deste seletor (a gaveta aberta); sem ele, a página toda.
function medirNaPagina({ tel, dentro }) {
  const W = document.documentElement.clientWidth;
  const um = (e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + [...e.classList].slice(0, 2).map((c) => '.' + c).join('');
  const seletor = (e) => (e.parentElement && e.parentElement !== document.body ? um(e.parentElement) + ' > ' : '') + um(e);
  const visivel = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && e.checkVisibility({ visibilityProperty: true }); };
  const raiz = dentro ? document.querySelector(dentro) : document.body;
  const todos = raiz ? [...raiz.querySelectorAll('*')] : [];

  // Largura a mais e quem sai do ecrã (o que está dentro de uma fila que rola, de um recorte ou de um fixo não conta)
  const larguraMais = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - W;
  const sai = [];
  for (const el of todos) {
    if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || (r.right <= W + 1 && r.left >= -1) || r.right <= 0 || r.left >= W) continue;
    let cortado = false;
    for (let p = el; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (cs.position === 'fixed' && !dentro) { cortado = true; break; }
      if (p !== el && cs.overflowX !== 'visible') { cortado = true; break; }
    }
    if (!cortado && el.checkVisibility({ visibilityProperty: true })) sai.push({ el, sel: seletor(el), esq: Math.round(r.left), dir: Math.round(r.right) });
  }
  const quem = sai.filter((c) => !sai.some((o) => o !== c && o.el.contains(c.el))).map(({ sel, esq, dir }) => `${sel} (${esq} → ${dir} px)`);

  // Letra com menos de 12 px (só texto visível)
  const letra = [];
  for (const el of todos) {
    if (el.closest('svg, script, style, noscript, template')) continue;
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || !visivel(el)) continue;
    const px = parseFloat(getComputedStyle(el).fontSize);
    if (px < 12) letra.push(`${seletor(el)} ${Math.round(px * 10) / 10} px «${el.textContent.trim().replace(/\s+/g, ' ').slice(0, 40)}»`);
  }

  // Campos com menos de 16 px no telemóvel (todos, mesmo os de menus fechados: aproximam quando se abrem)
  const SEM = ['hidden', 'checkbox', 'radio', 'range', 'color', 'file', 'submit', 'button', 'image', 'reset'];
  const campos = !tel ? [] : todos.filter((c) => /^(input|select|textarea)$/i.test(c.tagName) && !SEM.includes(String(c.type).toLowerCase()))
    .map((c) => ({ c, px: parseFloat(getComputedStyle(c).fontSize) })).filter((o) => o.px < 16).map((o) => `${seletor(o.c)} ${o.px} px`);

  if (dentro) return { larguraMais, quem, letra, campos };

  const foraDeSeccoes = (e) => !e.closest('article, aside, nav, section, main, dialog, #cart');
  const rodape = document.querySelector('[data-rodape]') || [...document.querySelectorAll('footer')].filter(foraDeSeccoes).pop() || null;
  const altura = document.documentElement.scrollHeight;
  const aposRodape = rodape ? Math.round(altura - (rodape.getBoundingClientRect().bottom + scrollY)) : null;
  const cab = document.querySelector('[data-medir="cabecalho"]') || [...document.querySelectorAll('header')].find(foraDeSeccoes) || null;
  const tit = document.querySelector('[data-medir="titulo-capa"]');
  const bot = document.querySelector('[data-medir="botoes-capa"]');
  return {
    larguraMais, quem, letra, campos, altura, aposRodape,
    cabecalhoFundo: cab ? Math.round(cab.getBoundingClientRect().bottom + scrollY) : null,
    tituloTopo: tit ? Math.round(tit.getBoundingClientRect().top + scrollY) : null,
    botoesFundo: bot ? Math.round(bot.getBoundingClientRect().bottom + scrollY) : null,
  };
}

// As falhas juntam-se pela mensagem: a mesma falha em várias páginas e ecrãs é uma linha só, com onde acontece.
const falhas = new Map();
const falha = (onde, msg) => { if (!falhas.has(msg)) falhas.set(msg, []); falhas.get(msg).push(onde); };
const avisos = [];
const R = {};
let capaPC = {};
let loja = {};
try {
  for (const ecra of ECRAS) {
    const ctx = await contexto(ecra);
    for (const pag of PAGS) {
      const { page, erros } = await abrir(ctx, pag);
      await preparar(page);
      const m = await page.evaluate(medirNaPagina, { tel: ecra.tel });
      m.erros = erros;
      (R[pag.nome] ??= {})[ecra.w] = m;
      await page.close();
    }
    await ctx.close();
  }

  // A capa no computador, em mais dois ecrãs
  capaPC = { '1440×900': R[INICIO.nome][1440] };
  for (const [w, h] of [[1413, 1000], [1920, 1080]]) {
    const ctx = await contexto({ w, h, tel: false });
    const { page } = await abrir(ctx, INICIO);
    await preparar(page);
    capaPC[`${w}×${h}`] = await page.evaluate(medirNaPagina, { tel: false });
    await ctx.close();
  }

  // A loja aberta a funcionar: «Adicionar» abre a gaveta e o Esc fecha-a («Finalizar» não se segue: vai para o checkout).
  async function provarLoja(ecra) {
    const ctx = await contexto(ecra);
    const { page, erros } = await abrir(ctx, LOJA);
    await preparar(page);
    const r = { produtos: await page.locator('#catalog-grid .pcard').count(), vender: await page.locator('#catalog-grid [data-add]').count(), erros };
    if (r.vender) {
      await page.locator('#catalog-grid [data-add]').first().click({ timeout: 5000 }).catch((e) => erros.push(`não deu para carregar em «Adicionar»: ${e.message.split('\n')[0]}`));
      await page.waitForFunction(() => document.getElementById('cart')?.classList.contains('is-open'), null, { timeout: 3000 }).catch(() => {});
      await page.waitForTimeout(450);
      Object.assign(r, await page.evaluate(() => {
        const c = document.getElementById('cart');
        const p = c && (c.querySelector('.cart__panel') || c);
        const b = p?.getBoundingClientRect();
        const W = document.documentElement.clientWidth;
        return {
          aberta: !!c?.classList.contains('is-open'),
          visivel: !!p && b.width > 0 && b.height > 0 && p.checkVisibility({ visibilityProperty: true, opacityProperty: true }),
          dentro: !!b && b.left >= -1 && b.right <= W + 1 && b.top >= -1,
          itens: document.querySelectorAll('#cart-body .citem').length,
          conta: document.querySelector('[data-cart-count]')?.textContent?.trim() ?? null,
        };
      }));
      r.gaveta = await page.evaluate(medirNaPagina, { tel: ecra.tel, dentro: '#cart' });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      r.fecha = await page.evaluate(() => !document.getElementById('cart')?.classList.contains('is-open'));
    }
    await ctx.close();
    return r;
  }
  if (ABERTA && LOJA) loja = { 320: await provarLoja(ECRAS[0]), 1440: await provarLoja(ECRAS[4]) };
} finally {
  await browser.close();
  await srv.fechar();
}

// ── A tabela ──
const col = (v, n, mau) => (String(v ?? '—') + (mau ? ' ✗' : '')).padStart(n);
const LARG = Math.max(12, ...PAGS.map((p) => p.nome.length)) + 2;
console.log(`\n${RAIZ} · loja ${ESTADO === 'aberta' ? 'aberta' : 'em «Brevemente»'} · ${PAGS.length} páginas · servida em ${BASE}\n`);
console.log('página'.padEnd(LARG) + '  ecrã   altura   a mais  consola  letra<12  campos<16  após rodapé');
for (const pag of PAGS) {
  for (const { w, tel } of ECRAS) {
    const m = R[pag.nome][w];
    const maisMau = m.larguraMais > 0 || m.quem.length > 0;
    const alturaMau = pag === INICIO && (w === 390 || w === 1440) && m.altura > ALTURA_MAX;
    const rodapeMau = m.aposRodape === null || m.aposRodape > 1;
    console.log(pag.nome.padEnd(LARG) + col(w, 6) + col(m.altura, 9, alturaMau && !ABERTA)
      + col(m.larguraMais > 0 ? `+${m.larguraMais}` : m.quem.length ? 'sai' : 0, 9, maisMau)
      + col(m.erros.length, 9, m.erros.length > 0) + col(m.letra.length, 10, m.letra.length > 0)
      + col(tel ? m.campos.length : '', 11, m.campos.length > 0) + col(m.aposRodape === null ? 'sem rodapé' : m.aposRodape, 13, rodapeMau));
    const onde = `${pag.nome} ${w}`;
    if (alturaMau) {
      if (ABERTA) avisos.push(`${onde}: a página inicial passa de ${ALTURA_MAX} px (tem ${m.altura}) — com a loja aberta é só aviso`);
      else falha(onde, `a página inicial passa de ${ALTURA_MAX} px (tem ${m.altura})`);
    }
    if (maisMau) falha(onde, `${m.larguraMais > 0 ? 'largura a mais' : 'sai do ecrã'}${m.quem.length ? ' — ' + m.quem.slice(0, 3).map((q) => q.replace(/ \(.*\)$/, '')).join('; ') : ''}`);
    for (const e of [...new Set(m.erros)].slice(0, 6)) falha(onde, e);
    if (m.letra.length) falha(onde, `letra < 12 px — ${m.letra.slice(0, 3).join('; ')}${m.letra.length > 3 ? ` e mais ${m.letra.length - 3}` : ''}`);
    if (m.campos.length) falha(onde, `campos < 16 px — ${m.campos.slice(0, 3).join('; ')}`);
    if (rodapeMau) falha(onde, m.aposRodape === null ? 'não encontrei o rodapé (<footer> fora de secções, ou [data-rodape])' : 'espaço depois do rodapé (a coluna «após rodapé» diz quanto)');
  }
}

console.log('\nCapa (index.html)');
const i390 = R[INICIO.nome][390];
const botoesMau = i390.botoesFundo === null || i390.botoesFundo > ECRA_TEL;
if (botoesMau) falha(`${INICIO.nome} 390×844`, i390.botoesFundo === null ? 'falta [data-medir="botoes-capa"]' : `os botões da capa acabam a ${i390.botoesFundo} px, fora do primeiro ecrã (${ECRA_TEL})`);
console.log(`  botões da capa a 390×844: ${i390.botoesFundo === null ? 'sem [data-medir="botoes-capa"]' : `fundo a ${i390.botoesFundo} px (≤ ${ECRA_TEL})`}${botoesMau ? ' ✗' : ' ✓'}`);
const dist = Object.entries(capaPC).map(([e, m]) => {
  const d = m.tituloTopo === null || m.cabecalhoFundo === null ? null : m.tituloTopo - m.cabecalhoFundo;
  const mau = d === null || d > TITULO_MAX;
  if (mau) falha(`${INICIO.nome} ${e}`, d === null ? 'falta [data-medir="titulo-capa"] ou o cabeçalho' : `do cabeçalho ao título da capa passa de ${TITULO_MAX} px (${d})`);
  return `${e} ${d === null ? '—' : `${d} px`}${mau ? ' ✗' : ''}`;
});
console.log(`  cabeçalho → título: ${dist.join(' · ')}  (≤ ${TITULO_MAX})`);
console.log(`  altura da inicial: ${R[INICIO.nome][390].altura} px a 390 · ${R[INICIO.nome][1440].altura} px a 1440 (≤ ${ALTURA_MAX}${ABERTA ? '; com a loja aberta, só aviso' : ''})`);

if (ABERTA) {
  console.log('\nLoja aberta (loja.html)');
  if (!LOJA) falha('loja', 'a _site não tem a loja.html');
  for (const [w, r] of Object.entries(loja)) {
    const mal = [];
    if (!r.produtos) mal.push('sem produtos no #catalog-grid');
    else if (!r.vender) mal.push('nenhum produto com «Adicionar»');
    else {
      if (!r.aberta) mal.push('a gaveta (#cart) não abre');
      else if (!r.visivel || !r.dentro) mal.push('a gaveta abre mas não se vê inteira no ecrã');
      if (r.itens !== 1) mal.push(`${r.itens} artigos na gaveta (esperava 1)`);
      if (r.conta !== '1') mal.push(`o contador [data-cart-count] diz «${r.conta ?? 'nada'}»`);
      if (!r.fecha) mal.push('o Esc não fecha a gaveta');
      if (r.gaveta.quem.length) mal.push(`na gaveta, sai do ecrã: ${r.gaveta.quem.slice(0, 2).join('; ')}`);
      if (r.gaveta.letra.length) mal.push(`na gaveta, letra < 12 px: ${r.gaveta.letra.slice(0, 2).join('; ')}`);
      if (r.gaveta.campos.length) mal.push(`na gaveta, campos < 16 px: ${r.gaveta.campos.slice(0, 2).join('; ')}`);
    }
    for (const e of [...new Set(r.erros)].slice(0, 3)) mal.push(e);
    for (const m of mal) falha(`loja ${w} (gaveta)`, m);
    console.log(`  ${w}: ${r.produtos} produtos (${r.vender} com «Adicionar»)${r.vender ? `, gaveta ${r.aberta ? 'abre' : 'NÃO abre'} com ${r.itens ?? 0} artigo(s), contador ${r.conta ?? '—'}, Esc ${r.fecha ? 'fecha' : 'NÃO fecha'}` : ''}${mal.length ? ' ✗' : ' ✓'}`);
  }
}

if (avisos.length) {
  console.log(`\n${avisos.length} aviso(s):`);
  for (const a of avisos) console.log(`  · ${a}`);
}
if (falhas.size) {
  // «inicio 320, inicio 375, servicos 320» → «inicio 320/375 · servicos 320»
  const onde = (lista) => {
    const por = new Map();
    for (const o of lista) { const [p, ...r] = o.split(' '); if (!por.has(p)) por.set(p, []); por.get(p).push(r.join(' ')); }
    return [...por].map(([p, r]) => `${p} ${r.join('/')}`).join(' · ');
  };
  console.log(`\n${falhas.size} falha(s):`);
  for (const [msg, lista] of falhas) console.log(`  ✗ ${msg}\n      em: ${onde(lista)}`);
  process.exit(1);
}
console.log('\nTudo certo.');
