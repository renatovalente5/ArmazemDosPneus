#!/usr/bin/env node
/* SERVE UMA _site EM LOCAL, COMO A CLOUDFLARE A SERVE (para ver, medir e capturar; não se publica: o
 * .github/preparar-site.sh exclui /scripts).
 *
 *     node scripts/servir.mjs <_site> <porta>          (ex.: node scripts/servir.mjs /tmp/x/b 8897)
 *
 *  · o _redirects da _site (o .github/preparar-cloudflare.sh gera-o das páginas que existem), pela ordem: 200 reescreve
 *    (/ → /index.html), 301 e 302 reencaminham (/servicos → /servicos.html, /admin → o painel); «/pasta/*» casa o
 *    resto da morada;
 *  · depois, os ficheiros tal e qual (como o html_handling «none» do wrangler: a morada é /loja.html);
 *  · o resto recebe a 404.html, com o código 404;
 *  · nada fica em cache (Cache-Control: no-store). Só escuta em 127.0.0.1.
 * O scripts/medir.mjs e o scripts/capturar.mjs usam este mesmo servidor (servir()). */
import { createServer } from 'node:http';
import net from 'node:net';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.woff': 'font/woff', '.webmanifest': 'application/manifest+json', '.pdf': 'application/pdf',
};

/** As regras do _redirects da _site: [{ origem, destino, codigo, resto }] («resto» = a origem acaba em /*). */
export function lerRedirects(raiz) {
  const f = join(raiz, '_redirects');
  if (!existsSync(f)) return [];
  return readFileSync(f, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => {
    const [origem, destino, codigo = '302'] = l.split(/\s+/);
    return { origem: origem.replace(/\*$/, ''), destino, codigo: Number(codigo), resto: origem.endsWith('*') };
  });
}

/** O servidor (http.Server) de uma _site, sem estar à escuta. */
export function servidor(raiz) {
  const base = resolve(raiz);
  const regras = lerRedirects(base);
  const ficheiro = (rel) => {
    const f = resolve(base, '.' + rel);
    if (f !== base && !f.startsWith(base + sep)) return null;
    return existsSync(f) && statSync(f).isFile() ? f : null;
  };
  return createServer((req, res) => {
    const enviar = (codigo, f, extra = {}) => {
      res.writeHead(codigo, { 'Content-Type': TIPOS[extname(f).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store', ...extra });
      res.end(req.method === 'HEAD' ? undefined : readFileSync(f));
    };
    try {
      const url = new URL(req.url, 'http://x');
      let caminho;
      try { caminho = decodeURIComponent(url.pathname); } catch { caminho = url.pathname; }
      const regra = regras.find((r) => (r.resto ? caminho.startsWith(r.origem) : caminho === r.origem));
      if (regra && regra.codigo >= 300 && regra.codigo < 400) {
        res.writeHead(regra.codigo, { Location: regra.destino, 'Cache-Control': 'no-store' });
        res.end();
        return;
      }
      const f = ficheiro(regra && regra.codigo === 200 ? regra.destino : caminho);
      if (f) { enviar(200, f); return; }
      const p404 = ficheiro('/404.html');
      if (p404) { enviar(404, p404); return; }
      res.writeHead(404, { 'Content-Type': TIPOS['.html'], 'Cache-Control': 'no-store' });
      res.end('<!doctype html><title>404</title><p>Esta página não existe.</p>');
    } catch (e) {
      res.writeHead(500, { 'Content-Type': TIPOS['.txt'] });
      res.end(String(e));
    }
  });
}

/** A primeira porta livre a partir de `desde` (127.0.0.1). */
export async function portaLivre(desde = 8890) {
  for (let p = desde; p < desde + 200; p++) {
    const livre = await new Promise((ok) => {
      const s = net.createServer().once('error', () => ok(false)).once('listening', () => s.close(() => ok(true))).listen(p, '127.0.0.1');
    });
    if (livre) return p;
  }
  throw new Error(`nenhuma porta livre entre ${desde} e ${desde + 199}`);
}

/** Serve a _site em 127.0.0.1:<porta> (sem porta: a primeira livre a partir de 8890). → { porta, base, fechar() } */
export async function servir(raiz, porta) {
  const p = porta || await portaLivre(8890);
  const srv = servidor(raiz);
  await new Promise((ok, erro) => { srv.once('error', erro); srv.listen(p, '127.0.0.1', ok); });
  return { porta: p, base: `http://127.0.0.1:${p}`, fechar: () => new Promise((ok) => { srv.closeAllConnections(); srv.close(ok); }) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [raiz, porta] = process.argv.slice(2);
  if (!raiz || !/^\d+$/.test(porta || '') || !existsSync(join(raiz, 'index.html'))) {
    console.error('Uso: node scripts/servir.mjs <_site> <porta>   (a pasta tem de ter o index.html; ex.: scripts/construir-site.sh /tmp/x/b brevemente)');
    process.exit(2);
  }
  const { base } = await servir(raiz, Number(porta));
  console.log(`${base}/  (${resolve(raiz)}; ${lerRedirects(resolve(raiz)).length} regras do _redirects) — Ctrl+C para parar`);
}
