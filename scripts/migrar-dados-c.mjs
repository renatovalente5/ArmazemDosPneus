#!/usr/bin/env node
/* OS DADOS DA APARÊNCIA C (dez 2026): os textos curtos e as fotografias verdadeiras da proposta C aprovada, escritos
 * em data/site.json e data/content.json — os ficheiros que o dono muda no painel. Não se publica (o
 * .github/preparar-site.sh exclui /scripts).
 *
 *     node scripts/migrar-dados-c.mjs
 *
 * Os valores estão escritos aqui (são os do retrato congelado, armazem-dos-pneus-propostas/_c-aprovada:
 * content/textos.json e FOTOS de src/comum.mjs), para não dependerem do laboratório, que pode desaparecer.
 *
 * O que muda:
 *   · data/site.json › textos: a frase da capa, a frase da oficina, Visite-nos (título, a frase e os três factos), a
 *     frase dos Contactos e a do rodapé; as linhas novas dos pneus (textos.pneus.novos e .seminovos); e o texto dos
 *     9 serviços da C, pelo id (um serviço que o dono juntou fica com o texto dele).
 *   · data/content.json: as fotografias de cada lugar (FOTOS_DO_SITE do .github/regras.mjs) — a fila da capa, os
 *     pneus novos e seminovos, Visite-nos (o «sobre», que deixa a image-1.jpg feita com IA), a fila da página
 *     Serviços e a da Loja em «Brevemente» —, as 22 verdadeiras de assets/uploads/fotos/, cada uma com a descrição.
 *   · e saem as chaves do que o site deixou de mostrar: content.json › hero (a fotografia do topo de antes, a «fachada
 *     nova» feita com IA) e site.json › textos.topo.frase_destaque e .destaques. As regras já não as conferem: um
 *     painel antigo ainda aberto pode voltar a gravá-las, e nenhuma página as mostra.
 * O que não muda: as linhas do título e o sobretítulo da capa, os contactos, o horário, as marcas, os títulos, a ordem
 * e os desenhos dos serviços.
 *
 * Idempotente: diz cada valor que muda («antigo» → «novo»), ou «nada a mudar». Antes de gravar, as regras
 * (.github/regras.mjs) conferem os dois ficheiros novos: se alguma parar a publicação, não grava nada. Grava como o
 * painel (2 espaços, a mesma mudança de linha no fim).
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as R from '../.github/regras.mjs';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// ---------------------------------------------------------------- os textos da C (content/textos.json do retrato)
const TEXTOS = {
  'topo.frase': 'Montagem no mesmo dia. Os nossos clientes são a nossa prioridade!',
  'servicos.frase': 'Uma oficina completa para o seu carro, com serviço rápido e preço justo.',
  'sobre.titulo': 'Visite-nos em Arada',
  'sobre.paragrafos': ['Os pneus e a oficina debaixo do mesmo teto.'],
  'sobre.pontos': ['Pneus de todas as medidas', 'Oficina multimarca', 'Orçamentos sem compromisso'],
  'contactos.frase': 'Respondemos normalmente no próprio dia.',
  'rodape.frase': 'Pneus novos, seminovos e oficina em Arada, Ovar.',
  'pneus.novos': 'Das marcas que conhece.',
  'pneus.seminovos': 'Verificados um a um, com bom piso.',
};
const SERVICOS = {
  montagem: 'Com equipamento que protege a jante e o pneu.',
  alinhamento: 'Mais estabilidade e menos desgaste dos pneus.',
  furos: 'Reparação segura, para voltar depressa à estrada.',
  travoes: 'Discos e calços, para travar em segurança.',
  amortecedores: 'Verificação e troca, para mais conforto e controlo.',
  oleo: 'Mudança de óleo e revisões, com a garantia em dia.',
  embraiagem: 'Diagnóstico e substituição com peças de confiança.',
  distribuicao: 'Substituição a tempo, antes de uma avaria cara.',
  ac: 'Carga e manutenção do ar condicionado.',
};

// ---------------------------------------------------------------- as fotografias (FOTOS do retrato)
const DESCRICAO = {
  'fachada': 'A fachada do Armazém dos Pneus, em Arada, com a placa amarela e o portão aberto',
  'armazem-por-dentro': 'O armazém por dentro: pilhas de pneus novos à frente e um carro no elevador, ao fundo',
  'corredor-de-pneus': 'Um corredor de pneus novos empilhados ao longo da parede, com jantes expostas por cima',
  'pilhas-de-pneus-novos': 'Pilhas de pneus novos, com as etiquetas, e jantes expostas na parede',
  'pneus-novos-empilhados': 'Pneus novos empilhados no armazém, com as etiquetas à vista',
  'pilhas-de-seminovos': 'Pilhas altas de pneus seminovos no armazém',
  'pneus-com-etiqueta': 'Dois pneus novos de perto, com a etiqueta europeia',
  'pneu-com-etiqueta': 'Um pneu novo de perto, com a etiqueta europeia',
  'jantes-com-pneus-novos': 'Quatro jantes de liga leve com pneus novos, no chão da oficina',
  'jante-nova-na-caixa': 'Uma jante nova de liga leve, ainda na caixa',
  'carro-branco-no-elevador': 'Um carro branco no elevador do alinhamento, com pilhas de pneus atrás',
  'carro-azul-no-elevador': 'Um carro azul no elevador do alinhamento, dentro do armazém',
  'disco-de-travao': 'Um carro no elevador, sem a roda de trás, com o disco do travão à vista',
  'porsche-na-oficina': 'Um mecânico ajoelhado junto a um Porsche cinzento, com jantes na parede e pneus empilhados atrás',
  'equilibrar-roda': 'Um mecânico a equilibrar uma roda na máquina',
  'maquina-de-montar': 'A máquina de montar pneus, com uma pilha de pneus novos ao lado',
  'mecanico-no-motor': 'Um mecânico a trabalhar no motor de um carro, de capô aberto',
  'pecas-de-revisao': 'Um kit de distribuição, filtros e óleo, prontos para uma revisão',
  'prateleiras-dos-oleos': 'Prateleiras com garrafões de óleo de motor',
  'oleos-e-liquidos': 'Uma prateleira de óleos de motor e líquidos de refrigeração',
  'roda-de-camiao': 'Um mecânico a apertar a roda de um camião, no exterior',
  'pneus-de-camiao': 'Pneus de camião novos, encostados à parede do armazém',
};
const foto = (id) => ({ image: `/assets/uploads/fotos/${id}.jpg`, alt: DESCRICAO[id] });
// Pela ordem do retrato (e dos lugares, FOTOS_DO_SITE).
const FOTOS = {
  'capa.fotos': ['fachada', 'carro-branco-no-elevador', 'jantes-com-pneus-novos', 'equilibrar-roda', 'pneus-novos-empilhados',
    'porsche-na-oficina', 'maquina-de-montar', 'pilhas-de-pneus-novos'].map(foto),
  'pneus.novos': foto('pneus-com-etiqueta'),
  'pneus.seminovos': foto('pilhas-de-seminovos'),
  'sobre': foto('corredor-de-pneus'),
  'servicos.fotos': ['carro-azul-no-elevador', 'mecanico-no-motor', 'disco-de-travao', 'pecas-de-revisao', 'equilibrar-roda',
    'roda-de-camiao', 'armazem-por-dentro'].map(foto),
  'loja.fotos': ['pneu-com-etiqueta', 'jante-nova-na-caixa', 'prateleiras-dos-oleos', 'pneus-novos-empilhados', 'oleos-e-liquidos',
    'pneus-de-camiao'].map(foto),
};

// ---------------------------------------------------------------- pôr no sítio, e dizer o que mudou
const mudancas = [];
const mostrar = (v) => (v === undefined ? '(nada)' : typeof v === 'string' ? `«${v}»` : JSON.stringify(v));
/* Põe o valor no caminho (a.b.c), criando os objectos que faltam; diz a mudança se a houver. */
function por(obj, caminho, valor, ficheiro) {
  const partes = caminho.split('.');
  let o = obj;
  for (const p of partes.slice(0, -1)) {
    if (o[p] === null || typeof o[p] !== 'object' || Array.isArray(o[p])) o[p] = {};
    o = o[p];
  }
  const k = partes.at(-1);
  if (JSON.stringify(o[k]) !== JSON.stringify(valor)) {
    mudancas.push(`${ficheiro} › ${caminho}: ${mostrar(o[k])} → ${mostrar(valor)}`);
    o[k] = valor;
  }
}

const ler = (rel) => readFileSync(join(RAIZ, rel), 'utf8');
const textoSite = ler(R.FICHEIROS.site);
const textoConteudo = ler(R.FICHEIROS.content);
const site = JSON.parse(textoSite);
const content = JSON.parse(textoConteudo);

site.textos = site.textos && typeof site.textos === 'object' ? site.textos : {};
for (const [caminho, valor] of Object.entries(TEXTOS)) por(site.textos, caminho, valor, 'site.json › textos');
// As linhas dos pneus logo a seguir à capa (é a ordem da página), se ainda não estiverem lá.
if (Object.keys(site.textos).indexOf('pneus') !== 1 && 'topo' in site.textos) {
  const { topo, pneus, ...resto } = site.textos;
  site.textos = { topo, pneus, ...resto };
}
for (const s of Array.isArray(site.servicos) ? site.servicos : []) {
  if (s && Object.hasOwn(SERVICOS, s.id) && s.texto !== SERVICOS[s.id]) {
    mudancas.push(`site.json › servicos › ${s.id} › texto: ${mostrar(s.texto)} → ${mostrar(SERVICOS[s.id])}`);
    s.texto = SERVICOS[s.id];
  }
}
for (const [caminho, valor] of Object.entries(FOTOS)) por(content, caminho, valor, 'content.json');

// O que o site deixou de mostrar (aparência C): sai.
function tirar(obj, caminho, ficheiro) {
  const partes = caminho.split('.');
  let o = obj;
  for (const p of partes.slice(0, -1)) {
    if (o === null || typeof o !== 'object' || Array.isArray(o)) return;
    o = o[p];
  }
  const k = partes.at(-1);
  if (o !== null && typeof o === 'object' && !Array.isArray(o) && Object.hasOwn(o, k)) {
    mudancas.push(`${ficheiro} › ${caminho}: ${mostrar(o[k])} → (sai)`);
    delete o[k];
  }
}
tirar(content, 'hero', 'content.json');
tirar(site, 'textos.topo.frase_destaque', 'site.json');
tirar(site, 'textos.topo.destaques', 'site.json');

const novoSite = R.serializar(site, R.terminacaoDe(textoSite));
const novoConteudo = R.serializar(content, R.terminacaoDe(textoConteudo));

// As fotografias têm de existir no repositório, e as regras não podem parar a publicação com os dados novos.
const faltam = Object.values(FOTOS).flat().filter((f) => !existsSync(join(RAIZ, f.image.replace(/^\/+/, ''))));
const dados = Object.fromEntries(Object.entries(R.FICHEIROS).map(([qual, rel]) => [qual, existsSync(join(RAIZ, rel)) ? ler(rel) : undefined]));
const param = R.problemas({ ...dados, site: novoSite, content: novoConteudo }, { imagemExiste: (p) => existsSync(join(RAIZ, String(p).replace(/^\/+/, ''))) })
  .filter((p) => p.classe === 'bloqueia' && /^(site|content):/.test(p.chave));
if (faltam.length || param.length) {
  for (const f of faltam) console.error(`falta a fotografia ${f.image}`);
  for (const p of param) console.error(`as regras param: ${p.chave} — ${p.mensagem}`);
  console.error('Não gravei nada.');
  process.exit(1);
}

if (!mudancas.length) {
  console.log('nada a mudar');
} else {
  for (const m of mudancas) console.log(m);
  if (novoSite !== textoSite) writeFileSync(join(RAIZ, R.FICHEIROS.site), novoSite);
  if (novoConteudo !== textoConteudo) writeFileSync(join(RAIZ, R.FICHEIROS.content), novoConteudo);
  console.log(`${mudancas.length} valor(es) mudado(s): ${[novoSite !== textoSite && R.FICHEIROS.site, novoConteudo !== textoConteudo && R.FICHEIROS.content].filter(Boolean).join(' e ')}`);
}
