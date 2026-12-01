#!/usr/bin/env node
/* AS CAPTURAS DE UMA _site (as do laboratório das propostas, sem a barrinha; não se publica: o
 * .github/preparar-site.sh exclui /scripts).
 *
 *     node scripts/capturar.mjs <_site> <pasta>
 *
 * Serve a _site sozinho (scripts/servir.mjs, na primeira porta livre a partir de 8890) e escreve em <pasta>:
 *  · <página>-{pc,tel}.jpg — cada *.html da _site, inteira (inicio = index.html; as legais «legal-termos»…; a 404 na
 *    morada /nao-existe/de-todo, como quem lá chega a vê); pc = 1440×900, tel = 390×844 (com toque, imagem a 2×);
 *  · inicio-{pc,tel}-ecra.jpg — o primeiro ecrã do início.
 * Antes de cada captura inteira: desce a página toda (as imagens «lazy» carregam), espera pelas imagens, pelas letras e
 * pelos produtos, e volta ao topo. A página inteira com movimento reduzido e pelo protocolo do Chrome
 * (captureBeyondViewport, sem mudar o ecrã: o fullPage do Playwright perde o toque no telemóvel); o primeiro ecrã com
 * movimento, ao fim de 2,5 s. Nenhum pedido sai para fora (o mapa só carrega com um clique; as letras são da casa).
 * O Playwright: PLAYWRIGHT=<pasta>, ou o do ~/Websites/carimbo/node_modules/playwright. */
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve, relative, sep } from 'node:path';
import { homedir } from 'node:os';
import { servir } from './servir.mjs';

const [SITE, PASTA] = process.argv.slice(2);
if (!SITE || !PASTA || !existsSync(join(SITE, 'index.html'))) {
  console.error('Uso: node scripts/capturar.mjs <_site> <pasta>   (ex.: scripts/construir-site.sh /tmp/x/b brevemente && node scripts/capturar.mjs /tmp/x/b /tmp/x/capturas)');
  process.exit(2);
}
const RAIZ = resolve(SITE);
const PW = resolve((process.env.PLAYWRIGHT || join(homedir(), 'Websites', 'carimbo', 'node_modules', 'playwright')).replace(/^~(?=\/)/, homedir()));
let chromium;
try { ({ chromium } = createRequire(import.meta.url)(PW)); } catch (e) {
  console.error(`Não encontrei o Playwright em ${PW} (${e.message.split('\n')[0]}). PLAYWRIGHT=<pasta do playwright> node scripts/capturar.mjs …`);
  process.exit(2);
}

const htmls = [];
const andar = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) andar(p); else if (e.name.endsWith('.html')) htmls.push(relative(RAIZ, p).split(sep).join('/')); } };
andar(RAIZ);
htmls.sort((a, b) => (a === 'index.html' ? -1 : b === 'index.html' ? 1 : a.localeCompare(b)));
const PAGS = htmls.map((rel) => (rel === 'index.html' ? ['inicio', '/']
  : rel === '404.html' ? ['404', '/nao-existe/de-todo']
    : [rel.replace(/\.html$/, '').split('/').join('-'), `/${rel}`]));
const DISP = [{ nome: 'pc', w: 1440, h: 900, tel: false }, { nome: 'tel', w: 390, h: 844, tel: true }];
const ALTURA_MAX = 16000;   // px da página; acima disto a imagem fica cortada (e diz-se)

mkdirSync(PASTA, { recursive: true });
const srv = await servir(RAIZ);
const browser = await chromium.launch();
async function contexto(d, movimento) {
  const ctx = await browser.newContext({
    viewport: { width: d.w, height: d.h }, deviceScaleFactor: d.tel ? 2 : 1, isMobile: d.tel, hasTouch: d.tel,
    reducedMotion: movimento ? 'no-preference' : 'reduce', locale: 'pt-PT', timezoneId: 'Europe/Lisbon',
  });
  await ctx.route('**/*', (route) => {
    const u = new URL(route.request().url());
    return /^https?:$/.test(u.protocol) && u.hostname !== '127.0.0.1' && u.hostname !== 'localhost' ? route.abort() : route.continue();
  });
  return ctx;
}
async function esperarProdutos(page) {
  await page.waitForFunction(() => {
    const g = document.getElementById('catalog-grid');
    return !g || g.querySelector('.pcard') || /Sem resultados|Não foi possível|Nenhum/.test(g.textContent);
  }, null, { timeout: 8000 }).catch(() => {});
}

try {
  for (const d of DISP) {
    const ctx = await contexto(d, false);
    for (const [nome, caminho] of PAGS) {
      const page = await ctx.newPage();
      await page.goto(srv.base + caminho, { waitUntil: 'load', timeout: 30000 });
      await esperarProdutos(page);
      await page.evaluate(async () => {
        const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
        document.querySelectorAll('img[loading="lazy"]').forEach((i) => { i.loading = 'eager'; });
        const alto = () => document.documentElement.scrollHeight;
        for (let y = 0; y < alto(); y += innerHeight * 0.8) { window.scrollTo({ top: y, behavior: 'instant' }); await dormir(100); }
        await Promise.all([...document.images].map((i) => (i.complete ? 0 : new Promise((r) => {
          i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); setTimeout(r, 5000);
        }))));
        await document.fonts.ready;
        window.scrollTo({ top: 0, behavior: 'instant' });
      });
      await page.waitForTimeout(700);
      const alto = await page.evaluate(() => document.documentElement.scrollHeight);
      const H = Math.min(alto, ALTURA_MAX);
      const cdp = await ctx.newCDPSession(page);
      // Com clip, o Chrome não aplica a densidade do ecrã: a escala do clip é ela (2× no telemóvel).
      const escala = d.tel ? 2 : 1;
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 80, captureBeyondViewport: true, clip: { x: 0, y: 0, width: d.w, height: H, scale: escala } });
      const f = join(PASTA, `${nome}-${d.nome}.jpg`);
      writeFileSync(f, Buffer.from(data, 'base64'));
      console.log('✓', f, `${d.w}×${H} px da página${escala > 1 ? ` (imagem a ${escala}×)` : ''}${alto > H ? ` — cortada: a página tem ${alto} px` : ''}`);
      await page.close();
    }
    await ctx.close();

    const ctx2 = await contexto(d, true);
    const page = await ctx2.newPage();
    await page.goto(srv.base + '/', { waitUntil: 'load', timeout: 30000 });
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await page.waitForTimeout(2500);
    const f = join(PASTA, `inicio-${d.nome}-ecra.jpg`);
    await page.screenshot({ path: f, type: 'jpeg', quality: 85 });
    console.log('✓', f, `${d.w}×${d.h} (primeiro ecrã${d.tel ? ', imagem a 2×' : ''})`);
    await ctx2.close();
  }
} finally {
  await browser.close();
  await srv.fechar();
}
