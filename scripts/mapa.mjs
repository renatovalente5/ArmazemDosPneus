#!/usr/bin/env node
// O MAPA DA LOJA na página Contactos (contactos.html), desenhado aqui com os dados abertos do OpenStreetMap
// (a técnica do site da LF Mobile, 8 nov 2026, que o Renato aprovou; ~/Websites/lfmobile/scripts/mapa.mjs). É o
// scripts/mapa.mjs da proposta C aprovada (o retrato congelado), passado para o site: o desenho é o mesmo, byte a byte.
// Não se publica (o .github/preparar-site.sh exclui /scripts); o que se publica é a página, com o mapa lá dentro.
//
//   node scripts/mapa.mjs            usa a resposta guardada em scripts/osm-armazem.json (ao lado deste ficheiro, no
//                                    repositório: o mapa redesenha-se sem rede); sem ela, faz UMA consulta ao Overpass
//                                    (tenta de novo se o servidor estiver cheio) e guarda-a
//   node scripts/mapa.mjs --novo     volta a perguntar ao Overpass (só quando a loja mudar de sítio)
//
// Lê o data/empresa.json (as coordenadas, a rua e o nome da loja) e escreve o desenho em scripts/mapa.svg e DENTRO da
// contactos.html, entre <!-- mapa: … --> e <!-- /mapa --> (nada a carregar à parte). Correr outra vez com os mesmos
// dados não muda nada. Se o dono mudar no painel as coordenadas, o nome ou a rua da loja, o mapa fica com os de antes
// até se correr isto outra vez (e --novo, se a loja mudou de sítio) e se publicar a página.
//
// PORQUÊ: o mapa do Google só pode aparecer depois de um clique de consentimento (põe cookies e manda o IP de quem
// vê à Google). Este é um SVG feito a partir dos dados do OpenStreetMap (licença ODbL: o crédito «© OpenStreetMap»
// fica junto do mapa): aparece no instante em que a página abre, não contacta ninguém e não pede consentimento.
// Tocar nele abre a loja no Google Maps.
//
// O desenho: a terra quase branca, as matas e os campos num verde muito apagado, a zona industrial num cinzento
// leve, a Linha do Norte a tracejado, as ruas brancas com o contorno cinzento (a EN 109 e as outras principais mais
// fortes), os nomes de algumas ruas ao longo delas (a da loja sempre), e o pino preto com a marca amarela e a
// etiqueta da loja (preta, com as letras amarelas, como a faixa do logótipo). Sem edifícios.
// O viewBox é 800 × 500 (16:10); no telemóvel a página recorta-o ao centro em 1:1 (preserveAspectRatio slice), por
// isso as letras são grandes no viewBox para se lerem também lá. A vista vai 100 m para nascente da loja, para caber
// no computador a EN 109 (~500 m a nascente) além da Linha do Norte (~150 m a poente); no recorte do telemóvel fica a
// loja quase ao centro, com a linha do comboio. A etiqueta da loja vai por cima do pino (à direita dele passa a
// Travessa do Navega, que tem de se ler).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const empresa = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data', 'empresa.json'), 'utf8'));
const LAT = Number(empresa.geo?.lat), LON = Number(empresa.geo?.lng);
if (!Number.isFinite(LAT) || !Number.isFinite(LON)) { console.error('empresa.json › geo não tem lat e lng'); process.exit(1); }
const RUA_DA_LOJA = String(empresa.morada?.rua || '').split(',')[0].trim();   // «Travessa do Navega»
const MARCA = String(empresa.nome || 'Armazém dos Pneus');
const CACHE = path.join(RAIZ, 'scripts', 'osm-armazem.json');
const DESTINO = path.join(RAIZ, 'scripts', 'mapa.svg');
const PAGINA = path.join(RAIZ, 'contactos.html');
// Onde o desenho entra na página: entre estes dois comentários (a página guarda-o; este script reescreve-o).
const MAPA_ABRE = /<!-- mapa: [^>]*-->/;
const MAPA_FECHA = '<!-- /mapa -->';

// ---------------------------------------------------------------- a área
const L = 800, A = 500;              // o viewBox
const METROS_POR_UNIDADE = 1.4;      // 1120 m × 700 m (o recorte do telemóvel: 700 m × 700 m)
const CENTRO_M = { x: 100, y: 0 };   // o centro da vista, em metros a nascente (x) e a sul (y) da loja
const MLAT = 110574, MLON = 111320 * Math.cos((LAT * Math.PI) / 180);
// A consulta pede uma área maior do que a que se vê (até 1,6 m por unidade, mais uma margem), para se poder
// mudar a escala sem voltar a perguntar ao servidor, e para as ruas atravessarem a borda.
const PEDIR_M = { x: (L / 2) * 1.6 + 150, y: (A / 2) * 1.6 + 150 };
const caixa = [LAT - PEDIR_M.y / MLAT, LON - PEDIR_M.x / MLON, LAT + PEDIR_M.y / MLAT, LON + PEDIR_M.x / MLON].map((v) => v.toFixed(6)).join(',');

async function dados() {
  if (!process.argv.includes('--novo') && fs.existsSync(CACHE)) return JSON.parse(fs.readFileSync(CACHE, 'utf8'));
  const q = `[out:json][timeout:60];(way["highway"](${caixa});way["landuse"](${caixa});way["leisure"](${caixa});way["natural"~"^(water|wood|scrub)$"](${caixa});way["waterway"](${caixa});way["railway"="rail"](${caixa}););out geom;`;
  const servidores = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
  for (const url of servidores) {
    for (let tentativa = 1; tentativa <= 3; tentativa++) {
      try {
        const r = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: q }), headers: { 'user-agent': 'site-mapa/1.0' }, signal: AbortSignal.timeout(90000) });
        if (r.ok) {
          const j = await r.json();
          fs.mkdirSync(path.dirname(CACHE), { recursive: true });
          fs.writeFileSync(CACHE, JSON.stringify(j));
          return j;
        }
        console.error(`${url}: ${r.status}`);
        if (r.status !== 504 && r.status !== 429) break;          // só se insiste quando o servidor está cheio
      } catch (e) { console.error(`${url}: ${e.message}`); break; }
      await esperar(20000 * tentativa);
    }
  }
  throw new Error('o Overpass não respondeu');
}

// ---------------------------------------------------------------- a projecção e a geometria
const xy = (p) => [L / 2 + ((p.lon - LON) * MLON - CENTRO_M.x) / METROS_POR_UNIDADE, A / 2 - ((p.lat - LAT) * MLAT + CENTRO_M.y) / METROS_POR_UNIDADE];
const r1 = (v) => Math.round(v * 10) / 10;
/* Tira os pontos a menos de 1,2 unidades do anterior (a 1,25 m não se vê a diferença). */
function simplificar(pts) {
  const out = [];
  for (const p of pts) { const u = out[out.length - 1]; if (!u || Math.hypot(p[0] - u[0], p[1] - u[1]) >= 1.2) out.push(p); }
  return out;
}
const d = (pts, fechar = false) => `M${pts.map((p) => `${r1(p[0])} ${r1(p[1])}`).join('L')}${fechar ? 'Z' : ''}`;
const dentro = (p, m = 0) => p[0] >= -m && p[0] <= L + m && p[1] >= -m && p[1] <= A + m;
const longe = (pts, m) => pts.every((p) => p[0] < -m) || pts.every((p) => p[0] > L + m) || pts.every((p) => p[1] < -m) || pts.every((p) => p[1] > A + m);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// As larguras das letras (em em), tiradas dos ficheiros das letras com o fontTools: a Anybody a 620 na largura
// normal (os nomes das ruas) e a Oswald 600 (a etiqueta da loja, em maiúsculas).
const ANYBODY = {" ":0.255,"'":0.162,",":0.285,"-":0.446,".":0.223,"0":0.575,"1":0.54,"2":0.586,"3":0.594,"4":0.585,"5":0.58,"6":0.586,"7":0.53,"8":0.579,"9":0.583,"A":0.708,"B":0.661,"C":0.661,"D":0.65,"E":0.566,"F":0.527,"G":0.68,"H":0.664,"I":0.294,"J":0.643,"K":0.611,"L":0.509,"M":0.873,"N":0.753,"O":0.689,"P":0.622,"Q":0.692,"R":0.639,"S":0.655,"T":0.624,"U":0.684,"V":0.668,"W":0.983,"X":0.668,"Y":0.681,"Z":0.578,"a":0.641,"b":0.644,"c":0.613,"d":0.642,"e":0.644,"f":0.489,"g":0.648,"h":0.632,"i":0.276,"j":0.287,"k":0.61,"l":0.269,"m":0.937,"n":0.629,"o":0.646,"p":0.644,"q":0.643,"r":0.619,"s":0.631,"t":0.516,"u":0.63,"v":0.613,"w":0.901,"x":0.626,"y":0.598,"z":0.529,"À":0.708,"Á":0.708,"Â":0.708,"Ã":0.708,"Ç":0.661,"É":0.566,"Ê":0.566,"Í":0.294,"Ó":0.689,"Ô":0.689,"Õ":0.689,"Ú":0.684,"à":0.641,"á":0.641,"â":0.641,"ã":0.641,"ç":0.613,"é":0.644,"ê":0.644,"í":0.262,"ó":0.646,"ô":0.646,"õ":0.646,"ú":0.63,"ü":0.63};
const OSWALD = {" ":0.25,"&":0.578,"'":0.161,",":0.227,"-":0.32,".":0.232,"A":0.538,"B":0.574,"C":0.553,"D":0.573,"E":0.438,"F":0.425,"G":0.572,"H":0.6,"I":0.29,"J":0.339,"K":0.552,"L":0.433,"M":0.695,"N":0.554,"O":0.576,"P":0.552,"Q":0.576,"R":0.583,"S":0.505,"T":0.438,"U":0.578,"V":0.522,"W":0.704,"X":0.508,"Y":0.49,"Z":0.43,"À":0.538,"Á":0.538,"Â":0.538,"Ã":0.538,"Ç":0.553,"É":0.438,"Ê":0.438,"Í":0.29,"Ó":0.576,"Ô":0.576,"Õ":0.576,"Ú":0.578,"Ü":0.578};
const largura = (texto, tabela, tam, espaco = 0) => [...texto].reduce((s, c) => s + (tabela[c] ?? 0.6) + espaco, 0) * tam;

// ---------------------------------------------------------------- o desenho
// Larguras do contorno e do miolo de cada tipo de estrada, em unidades (1,25 m). As principais um pouco mais fortes.
const ESTILO_RUA = {
  motorway: [16, 12], trunk: [16, 12], primary: [15, 11], secondary: [14, 10.5], tertiary: [12.5, 9.5],
  motorway_link: [10, 7], trunk_link: [10, 7], primary_link: [10, 7], secondary_link: [9, 6.5], tertiary_link: [9, 6.5],
  unclassified: [10, 7.5], residential: [10, 7.5], living_street: [9, 6.5], pedestrian: [8, 5.5], road: [9, 6.5],
  service: [6.5, 4.5],
};
const PRINCIPAIS = new Set(['motorway', 'trunk', 'primary', 'secondary', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link']);
const ZONAS = { forest: 'mata', wood: 'mata', scrub: 'mata', farmland: 'campo', meadow: 'campo', grass: 'campo', orchard: 'campo', vineyard: 'campo', cemetery: 'cemiterio', park: 'parque', recreation_ground: 'parque', pitch: 'parque', water: 'agua', reservoir: 'agua', basin: 'agua', industrial: 'industria', commercial: 'industria', retail: 'industria' };

const osm = await dados();
const ruas = [], caminhos = [], zonas = [], rios = [], comboio = [];
for (const e of osm.elements || []) {
  if (e.type !== 'way' || !Array.isArray(e.geometry)) continue;
  const t = e.tags || {};
  const pts = simplificar(e.geometry.map(xy));
  if (pts.length < 2 || longe(pts, 40)) continue;
  if (t.highway && ESTILO_RUA[t.highway]) ruas.push({ pts, tipo: t.highway, nome: t.name || '' });
  else if (t.highway && /^(track|footway|path|cycleway|bridleway)$/.test(t.highway)) caminhos.push({ pts });
  else if (t.railway === 'rail') comboio.push({ pts, nome: String(t.name || '').replace(/\s*-\s*Via .*$/, '') });
  else if (t.waterway && /^(river|stream|canal|ditch|drain)$/.test(t.waterway)) rios.push({ pts, largo: t.waterway === 'river' || t.waterway === 'canal' });
  else {
    const z = ZONAS[t.landuse] || ZONAS[t.leisure] || ZONAS[t.natural];
    if (z && pts.length > 3) zonas.push({ pts, classe: z });
  }
}
// as ruas mais importantes por cima das outras
zonas.sort((a, b) => (b.classe === 'industria') - (a.classe === 'industria'));
const ORDEM = ['service', 'pedestrian', 'living_street', 'road', 'residential', 'unclassified', 'tertiary_link', 'tertiary', 'secondary_link', 'secondary', 'primary_link', 'primary', 'trunk_link', 'trunk', 'motorway_link', 'motorway'];
ruas.sort((a, b) => ORDEM.indexOf(a.tipo) - ORDEM.indexOf(b.tipo));

/* Os nomes: a rua da loja sempre, a EN 109 e a Linha do Norte (as referências), e mais uma ou duas ruas com nome, cada
   nome uma vez, no troço mais comprido e mais direito à vista. O texto lê-se da esquerda para a direita (nas ruas ao
   alto, de baixo para cima) e não pode cair em cima do pino, da etiqueta da loja nem de outro nome: experimentam-se
   várias posições ao longo do troço e fica a primeira livre. As posições têm de caber também no recorte do telemóvel
   (o quadrado do meio) quando é a rua da loja. */
const TAM_LETRA = 19;
const P = [r1(L / 2 - CENTRO_M.x / METROS_POR_UNIDADE), r1(A / 2 - CENTRO_M.y / METROS_POR_UNIDADE)];   // o pino
const ETIQ_TAM = 19, ETIQ_ESPACO = 0.06;
const etiqTexto = MARCA.toLocaleUpperCase('pt-PT');
const etiqLarg = Math.round(largura(etiqTexto, OSWALD, ETIQ_TAM, ETIQ_ESPACO) - ETIQ_ESPACO * ETIQ_TAM + 32);
const ETIQ = { x: r1(P[0] - etiqLarg / 2), y: P[1] - 99, w: etiqLarg, h: 38 };                        // a etiqueta, por cima do pino
const OBSTACULOS = [{ x: P[0] - 22, y: P[1] - 56, w: 44, h: 60 }, ETIQ];                               // o pino e a etiqueta
const RECORTE_TEL = { x: (L - A) / 2, y: 0, w: A, h: A };

const comprimento = (pts) => { let s = 0; for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return s; };
/* O ponto à distância s ao longo do caminho. */
function noCaminho(pts, s) {
  for (let i = 1; i < pts.length; i++) {
    const seg = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (s <= seg) { const t = seg ? s / seg : 0; return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]; }
    s -= seg;
  }
  return pts[pts.length - 1];
}
const pertoDe = (q, r, m) => q[0] > r.x - m && q[0] < r.x + r.w + m && q[1] > r.y - m && q[1] < r.y + r.h + m;
/* Pontos a cada 8 unidades: a linha do comboio tem um vértice a cada 400 m, e sem isto nenhum caía dentro da vista. */
function adensar(pts) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 8);
    for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
}
/* O troço mais comprido e mais direito que se vê (a «rectidão» é a corda sobre o comprimento). */
function melhorTroco(pts) {
  const vis = []; let atual = [];
  for (const p of adensar(pts)) { if (dentro(p, -14)) atual.push(p); else { if (atual.length > 1) vis.push(atual); atual = []; } }
  if (atual.length > 1) vis.push(atual);
  return vis.map((t) => ({ t, c: comprimento(t), recto: Math.hypot(t.at(-1)[0] - t[0][0], t.at(-1)[1] - t[0][1]) / (comprimento(t) || 1) }))
    .sort((a, b) => b.c * b.recto - a.c * a.recto)[0];
}

const PESO = { motorway: 4, trunk: 4, primary: 3, secondary: 2, tertiary: 1 };
const porNome = new Map();
for (const r of ruas) {
  if (!r.nome) continue;
  const m = melhorTroco(r.pts);
  if (!m) continue;
  const atual = porNome.get(r.nome);
  if (!atual || atual.c * atual.recto < m.c * m.recto) porNome.set(r.nome, { ...m, tipo: r.tipo });
}
for (const c of comboio) {
  if (!c.nome) continue;
  const m = melhorTroco(c.pts);
  if (m && !porNome.has(c.nome)) porNome.set(c.nome, { ...m, tipo: 'comboio' });
}
const curto = (n) => n.replace(/^Rua /, 'R. ').replace(/^Avenida /, 'Av. ').replace(/^Travessa /, 'Tv. ').replace(/^Estrada Nacional /, 'EN ');
const ordem = (k) => (k.nome === RUA_DA_LOJA ? 100 : 0) + (k.tipo === 'comboio' ? 8 : 0) + (PESO[k.tipo] || 0) * 3;
const candidatos = [...porNome.entries()].map(([nome, v]) => ({ nome, ...v })).sort((a, b) => ordem(b) - ordem(a) || b.c - a.c);
const nomes = [], ocupados = [];
for (const k of candidatos) {
  if (nomes.length >= 5) break;
  const daLoja = k.nome === RUA_DA_LOJA;
  if (!daLoja && k.recto < 0.85) continue;                       // nada de nomes a dobrar esquinas
  // a rua da loja leva o nome inteiro; se não couber, a letra um pouco mais pequena, e só depois a abreviatura
  const opcoes = daLoja ? [[k.nome, TAM_LETRA], [k.nome, TAM_LETRA - 2], [curto(k.nome), TAM_LETRA - 2]]
    : [[k.tipo === 'comboio' ? k.nome : curto(k.nome), k.tipo === 'comboio' ? TAM_LETRA - 2 : TAM_LETRA]];
  const cabe = opcoes.find(([t, z]) => k.c >= largura(t, ANYBODY, z) + 24);
  if (!cabe) continue;
  const [texto, tam] = cabe;
  const comp = largura(texto, ANYBODY, tam);
  // o sentido de leitura: da esquerda para a direita; nas ruas mais ao alto do que ao comprido, de baixo para cima
  let pts = k.t;
  const dx = pts.at(-1)[0] - pts[0][0], dy = pts.at(-1)[1] - pts[0][1];
  if (Math.abs(dy) > Math.abs(dx) * 1.2 ? dy > 0 : dx < 0) pts = pts.slice().reverse();
  const total = comprimento(pts);
  // experimentar posições ao longo do troço: sem dobras debaixo do texto, sem choques; fica a mais folgada
  const folga = (q, o) => Math.max(o.x - q[0], q[0] - o.x - o.w, o.y - q[1], q[1] - o.y - o.h);
  let escolhido = null;
  for (let f = 0.15; f <= 0.851; f += 0.025) {
    const meio = f * total, ini = meio - comp / 2, fim = meio + comp / 2;
    if (ini < 6 || fim > total - 6) continue;
    const amostras = [];
    for (let s = ini; s <= fim; s += 8) amostras.push(noCaminho(pts, s));
    amostras.push(noCaminho(pts, fim));
    const rumo = (i) => Math.atan2(amostras[i + 1][1] - amostras[i][1], amostras[i + 1][0] - amostras[i][0]);
    const r0 = rumo(0);
    if (amostras.slice(0, -1).some((_, i) => Math.abs(Math.atan2(Math.sin(rumo(i) - r0), Math.cos(rumo(i) - r0))) > 0.45)) continue;
    if (amostras.some((q) => OBSTACULOS.some((o) => pertoDe(q, o, 14)))) continue;
    if (amostras.some((q) => ocupados.some((o) => Math.hypot(q[0] - o[0], q[1] - o[1]) < 26))) continue;
    if (daLoja && amostras.some((q) => !pertoDe(q, RECORTE_TEL, -10))) continue;   // a rua da loja vê-se também no telemóvel
    // nenhum nome fica a meio da borda do recorte do telemóvel (lá apareceria cortado): ou todo dentro, ou todo fora
    const noRecorte = amostras.map((q) => pertoDe(q, RECORTE_TEL, -14));
    const foraDoRecorte = amostras.map((q) => !pertoDe(q, RECORTE_TEL, 14));
    if (!noRecorte.every(Boolean) && !foraDoRecorte.every(Boolean)) continue;
    const nota = Math.min(60, ...amostras.map((q) => Math.min(...OBSTACULOS.map((o) => folga(q, o))))) - Math.abs(f - 0.5) * 20;
    if (!escolhido || nota > escolhido.nota) escolhido = { f, amostras, nota };
  }
  if (!escolhido) continue;
  ocupados.push(...escolhido.amostras);
  nomes.push({ id: `mapa-rua-${nomes.length}`, pts, texto, tam, offset: `${(escolhido.f * 100).toFixed(1)}%`, daLoja, comboio: k.tipo === 'comboio' });
}

// ---------------------------------------------------------------- o SVG
const svg = `<svg class="mapa-c__desenho" viewBox="0 0 ${L} ${A}" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Mapa: o ${esc(MARCA)} na ${esc(RUA_DA_LOJA)}, em ${esc(empresa.morada?.localidade || '')}" xmlns="http://www.w3.org/2000/svg">
<!-- Desenhado por scripts/mapa.mjs com dados do OpenStreetMap (© OpenStreetMap contributors, ODbL). -->
<defs><clipPath id="mapa-c-recorte"><rect width="${L}" height="${A}"/></clipPath>${nomes.map((n) => `<path id="${n.id}" d="${d(n.pts)}"/>`).join('')}</defs>
<rect class="mapa-c__fundo" width="${L}" height="${A}"/>
<g clip-path="url(#mapa-c-recorte)">
<g class="mapa-c__zonas">${zonas.map((z) => `<path class="mapa-c__zona--${z.classe}" d="${d(z.pts, true)}"/>`).join('')}</g>
<g class="mapa-c__rios">${rios.map((r) => `<path${r.largo ? ' stroke-width="8"' : ''} d="${d(r.pts)}"/>`).join('')}</g>
<g class="mapa-c__caminhos">${caminhos.map((c) => `<path d="${d(c.pts)}"/>`).join('')}</g>
<g class="mapa-c__comboio">${comboio.map((c) => `<path d="${d(c.pts)}"/>`).join('')}</g>
<g class="mapa-c__comboio-tracos">${comboio.map((c) => `<path d="${d(c.pts)}"/>`).join('')}</g>
<g class="mapa-c__contornos">${ruas.map((r) => `<path${PRINCIPAIS.has(r.tipo) ? ' class="mapa-c__principal"' : ''} stroke-width="${ESTILO_RUA[r.tipo][0]}" d="${d(r.pts)}"/>`).join('')}</g>
<g class="mapa-c__ruas">${ruas.map((r) => `<path stroke-width="${ESTILO_RUA[r.tipo][1]}" d="${d(r.pts)}"/>`).join('')}</g>
<g class="mapa-c__nomes" font-size="${TAM_LETRA}">${nomes.map((n) => `<text${n.daLoja ? ' class="mapa-c__nome--loja"' : n.comboio ? ' class="mapa-c__nome--comboio"' : ''}${n.tam !== TAM_LETRA ? ` font-size="${n.tam}"` : ''}><textPath href="#${n.id}" startOffset="${n.offset}" text-anchor="middle" dominant-baseline="central">${esc(n.texto)}</textPath></text>`).join('')}</g>
</g>
<g class="mapa-c__pino" transform="translate(${r1(P[0])} ${r1(P[1])})">
<ellipse class="mapa-c__sombra" cx="0" cy="1" rx="10" ry="3.8"/>
<path class="mapa-c__gota" d="M0 0C-6-9-18-20-18-33A18 18 0 1 1 18-33C18-20 6-9 0 0Z"/>
<circle class="mapa-c__marca" cx="0" cy="-33" r="7"/>
<g class="mapa-c__etiqueta" transform="translate(${r1(ETIQ.x - P[0])} ${r1(ETIQ.y - P[1])})"><path d="M${r1(etiqLarg / 2 - 7)} ${ETIQ.h - 1}L${r1(etiqLarg / 2)} ${ETIQ.h + 7}L${r1(etiqLarg / 2 + 7)} ${ETIQ.h - 1}Z"/><rect width="${etiqLarg}" height="${ETIQ.h}" rx="8"/><text x="16" y="26.5" font-size="${ETIQ_TAM}" letter-spacing="${(ETIQ_ESPACO * ETIQ_TAM).toFixed(2)}">${esc(etiqTexto)}</text></g>
</g>
</svg>
`;
fs.mkdirSync(path.dirname(DESTINO), { recursive: true });
fs.writeFileSync(DESTINO, svg);
console.log(`mapa: ${ruas.length} ruas, ${caminhos.length} caminhos, ${zonas.length} zonas, ${rios.length} rios, ${comboio.length} linhas de comboio; nomes: ${nomes.map((n) => n.texto).join(', ') || '(nenhum)'}; ${(Buffer.byteLength(svg) / 1024).toFixed(1)} KB em ${path.relative(RAIZ, DESTINO)}`);

// ---------------------------------------------------------------- dentro da página
// O desenho sem o comentário de dentro (como o retrato o escrevia na página), entre os dois comentários da página.
const dentroDaPagina = (desenho) => desenho.replace(/<!--[\s\S]*?-->\n?/g, '').trim();
if (fs.existsSync(PAGINA)) {
  const pagina = fs.readFileSync(PAGINA, 'utf8');
  const abre = pagina.match(MAPA_ABRE);
  const fecha = abre ? pagina.indexOf(MAPA_FECHA, abre.index) : -1;
  if (!abre || fecha < 0) {
    console.error(`${path.relative(RAIZ, PAGINA)}: não encontrei o sítio do mapa (${MAPA_ABRE.source} … ${MAPA_FECHA}).`);
    process.exit(1);
  }
  const linha = pagina.lastIndexOf('\n', fecha - 1) + 1;
  const recuo = /^[ \t]*$/.test(pagina.slice(linha, fecha)) ? pagina.slice(linha, fecha) : '';
  const nova = pagina.slice(0, abre.index + abre[0].length) + '\n' + dentroDaPagina(svg) + '\n' + recuo + pagina.slice(fecha);
  if (nova !== pagina) fs.writeFileSync(PAGINA, nova);
  console.log(`${path.relative(RAIZ, PAGINA)}: ${nova !== pagina ? 'o mapa novo está na página' : 'a página já tinha este mapa'}`);
}
