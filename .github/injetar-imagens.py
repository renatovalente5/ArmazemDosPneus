#!/usr/bin/env python3
"""
Escreve no HTML publicado as fotografias que o dono escolheu no painel, já
reduzidas.

O PROBLEMA QUE ISTO RESOLVE
---------------------------
1. O index.html trazia o caminho da foto escrito à mão e o JavaScript de então
   (main.js) trocava-o depois de a página estar pintada. Pior: a <img> do topo tinha
   fetchpriority="high", portanto o browser era explicitamente mandado carregar
   a foto ANTIGA primeiro. Via-se a antiga e mudava logo para a nova, e as duas
   eram descarregadas (medido: 289 KB + 309 KB).

2. As referências absolutas nos dados estruturados (JSON-LD) nunca eram
   tocadas por ele — eram três, image[0], image[1] e primaryImageOfPage —
   e ficavam a anunciar ao Google uma foto que já não é a da página.

3. O cliente carrega o que vem do telemóvel. A foto que pôs no topo era um PNG
   de 2,4 MB, contra os 289 KB da anterior. Como o HTML passa a apontar-lhe
   directamente e com prioridade alta, sem reduzir trocava-se um piscar de
   olhos por uma página muito mais lenta. E uma foto do telemóvel pode vir
   «deitada», com a orientação só no EXIF: aplica-se antes de reduzir.

O original fica intacto no repositório; o que vai para o site é um JPEG
redimensionado. O nome leva um resumo do conteúdo — sem isso, um nome fixo
ficava em cache no browser e o cliente mudava a foto sem ninguém ver a nova, ou
seja o problema original de volta pela porta do lado.

OS LUGARES (a aparência C, dez 2026)
-----------------------------------
As fotografias do site estão no data/content.json, cada uma num lugar
(LUGARES: a lista FOTOS_DO_SITE do .github/regras.mjs, mais o lado a que se
reduz e a frase que serve de descrição quando o dono não a escreve). Cada
fotografia é {"image": "/assets/uploads/…", "alt": "…"} (o alt é opcional).
  · fila (capa, servicos, loja: listas de 3 a 12, reduzidas a 1000 px):
        <ul class="fila__lista" … data-img-lista="capa"> <li>…</li> … </ul>
    os <li> todos são reescritos, um por fotografia e pela ordem do
    content.json — <li><img src width height alt [loading="lazy"]
    decoding="async"></li>, as 3 primeiras sem «lazy» (estão no primeiro
    ecrã) —, com a indentação do 1.º <li> que lá estava;
  · solta (pneus-novos, pneus-seminovos, sobre: reduzidas a 1400 px):
        <img data-img="sobre" src="…" …>
    reescrevem-se o src, o width, o height e o alt (o resto da etiqueta fica).
Em QUALQUER página da _site. O width e o height são os da fotografia reduzida
(uma ao alto numa fila fica ao alto: nada se estica). O caminho fica como o da
reserva (relativo, ou com «/» à frente na 404). As moradas absolutas no JSON-LD
da reserva de uma solta e da 1.ª de cada fila trocam-se pelas novas. Um lugar
que não está no content.json deixa o HTML como está (as fotografias de reserva,
em assets/uploads/fotos/); obrigatório é o «sobre». O «hero» (a fotografia do
topo de antes da aparência C) já não é um lugar: um painel antigo que o grave não
muda nada.

Falha em vez de publicar quando algo não bate certo: um HTML a apontar para uma
foto que não existe é pior do que uma publicação falhada. Pára (::error, com o
lugar na mensagem) num data-img ou data-img-lista que não é um lugar, numa fila
sem </ul> ou sem fotografias, e numa fotografia que falta ou não se abre.

Uso: injetar-imagens.py [raiz_do_site] [content.json]
     injetar-imagens.py --listas     (os lugares, em JSON: a bateria compara-os com as regras)
"""
import hashlib
import html as htmlmod
import io
import json
import re
import sys
from pathlib import Path

from PIL import Image, ImageOps

SITE = 'https://armazemdospneus.pt'
QUALIDADE = 82
PASTA_OPT = 'assets/uploads/opt'
# O ecrã do painel de uma paragem sem lugar (a forma do content.json).
E_FOTOS = 'Página inicial'

# Os lugares das fotografias: os de FOTOS_DO_SITE (.github/regras.mjs), pela
# mesma ordem e com o mesmo nome e a mesma gaveta do painel onde se editam
# (`ecra`) — o .github/test-guardas.mjs compara-os pelo --listas —, mais o lado
# a que cada uma se reduz (as filas mostram-nas mais pequenas) e a frase da
# descrição quando o dono não a escreve.
LUGARES = [
    {'chave': 'capa', 'caminho': ['capa', 'fotos'], 'lista': True, 'lado': 1000, 'nome': 'as fotografias da capa',
     'ecra': 'Página inicial › Capa', 'frase': 'Fotografia do Armazém dos Pneus'},
    {'chave': 'pneus-novos', 'caminho': ['pneus', 'novos'], 'lista': False, 'lado': 1400, 'nome': 'a fotografia dos pneus novos',
     'ecra': 'Página inicial › Pneus', 'frase': 'Pneus novos'},
    {'chave': 'pneus-seminovos', 'caminho': ['pneus', 'seminovos'], 'lista': False, 'lado': 1400, 'nome': 'a fotografia dos pneus seminovos',
     'ecra': 'Página inicial › Pneus', 'frase': 'Pneus seminovos'},
    {'chave': 'sobre', 'caminho': ['sobre'], 'lista': False, 'lado': 1400, 'nome': 'a fotografia de «Visite-nos»', 'obrigatoria': True,
     'ecra': 'Página inicial › Visite-nos', 'frase': 'O Armazém dos Pneus, em Arada'},
    {'chave': 'servicos', 'caminho': ['servicos', 'fotos'], 'lista': True, 'lado': 1000, 'nome': 'as fotografias da página Serviços',
     'ecra': 'Serviços › Frase e fotografias', 'frase': 'Fotografia da oficina do Armazém dos Pneus'},
    {'chave': 'loja', 'caminho': ['loja', 'fotos'], 'lista': True, 'lado': 1000, 'nome': 'as fotografias da Loja em «Brevemente»',
     'ecra': 'Loja online › Brevemente', 'frase': 'Fotografia de artigos à venda no Armazém dos Pneus'},
]
POR_CHAVE = {l['chave']: l for l in LUGARES}

RE_IMG = re.compile(r'<img\b[^>]*\bdata-img\s*=\s*"([^"]*)"[^>]*>')
RE_FILA = re.compile(r'<ul\b[^>]*\bdata-img-lista\s*=\s*"([^"]*)"[^>]*>')


class Parar(Exception):
    def __init__(self, mensagem, ecra=E_FOTOS):
        super().__init__(mensagem)
        self.ecra = ecra


def parar(mensagem, ecra=E_FOTOS):
    raise Parar(mensagem, ecra)


def anotacao(mensagem, ecra):
    """A linha ::error do GitHub (escapada como no guardas.mjs): é o que o
    painel e a issue «Publicação parada» mostram (achado L8-03)."""
    def esc(t):
        return str(t).replace('%', '%25').replace('\r', '%0D').replace('\n', '%0A')
    titulo = esc(ecra).replace(':', '%3A').replace(',', '%2C')
    return f'::error title={titulo}::{esc(mensagem)}'


def relativo(p):
    """A normalização do catalog.js e do cart.js: o painel grava com barra à
    frente (/assets/uploads/…, como o Pages CMS gravava) e o HTML usa caminhos
    relativos."""
    return re.sub(r'^/+', '', (p or '').strip())


def prefixo(src):
    """O que está antes de «assets/» no caminho da reserva: '' (relativo), '/'
    (a 404, que aparece em qualquer morada) ou '../' (uma página numa pasta)."""
    return re.match(r'/|(?:\.\./)*', src).group(0)


def maiuscula(t):
    return t[:1].upper() + t[1:]


def uma_fotografia(lugar, n=None):
    """«a fotografia n.º 3 da capa» (numa fila) ou o nome do lugar (numa solta)."""
    if lugar['lista']:
        return f'a fotografia n.º {n} ' + re.sub(r'^as fotografias ', '', lugar['nome'])
    return lugar['nome']


def no_lugar(conteudo, caminho):
    """(estado, valor): 'ausente' (falta, ou é null, ele ou um dos de cima),
    'mau' (um dos de cima não é um objecto) ou 'presente'."""
    v = conteudo
    for k in caminho:
        if v is None:
            return 'ausente', None
        if not isinstance(v, dict):
            return 'mau', None
        v = v.get(k)
    return ('ausente', None) if v is None else ('presente', v)


def otimizar(origem, raiz, nome_ficheiro, lado, rotulo):
    """Cria o JPEG reduzido dentro de raiz: (caminho relativo, largura, altura)."""
    with Image.open(origem) as im:
        antes = im.size
        # A orientação do telemóvel: uma foto tirada ao alto guarda os pixels
        # deitados e uma etiqueta EXIF (Orientation) a dizer como a rodar. O
        # JPEG que sai daqui não leva o EXIF, portanto a rotação tem de ser
        # aplicada aos pixels — sem isto, uma foto posta à mão com Orientation
        # ≠ 1 saía deitada no site. Um EXIF estragado não pára a publicação:
        # fica a foto como está, e avisa-se.
        try:
            im = ImageOps.exif_transpose(im)
        except Exception as e:  # noqa: BLE001 — qualquer EXIF ilegível
            print(f'    AVISO: {rotulo}: não consegui ler a orientação da foto ({e}); fica como está')
        im = im.convert('RGB')  # descarta alfa: um JPEG não o tem
        if max(im.size) > lado:
            im.thumbnail((lado, lado), Image.LANCZOS)
        depois = im.size
        buf = io.BytesIO()
        im.save(buf, 'JPEG', quality=QUALIDADE, optimize=True, progressive=True)

    dados = buf.getvalue()
    rel = f'{PASTA_OPT}/{nome_ficheiro}-{hashlib.sha256(dados).hexdigest()[:10]}.jpg'
    destino = raiz / rel
    destino.parent.mkdir(parents=True, exist_ok=True)
    destino.write_bytes(dados)

    kb_a, kb_d = origem.stat().st_size / 1024, len(dados) / 1024
    print(f'    {rotulo}: {antes[0]}x{antes[1]} {kb_a:,.0f} KB -> '
          f'{depois[0]}x{depois[1]} {kb_d:,.0f} KB (-{100 - kb_d / kb_a * 100:.0f}%)')
    return rel, depois[0], depois[1]


class Fotografias:
    """As fotografias de cada lugar, lidas do content.json e reduzidas uma vez
    por corrida (a mesma fotografia, ao mesmo lado, em dois lugares: um só
    ficheiro, com o nome do primeiro lugar)."""

    def __init__(self, raiz, conteudo):
        self.raiz = raiz.resolve()
        self.conteudo = conteudo
        self.feitas = {}      # (ficheiro de origem, lado) -> (rel, w, h)
        self.lugares = {}     # chave -> None (ausente) | [ {rel, w, h, alt} ]

    def de(self, chave):
        if chave not in self.lugares:
            self.lugares[chave] = self._ler(POR_CHAVE[chave])
        return self.lugares[chave]

    def _ler(self, lugar):
        estado, valor = no_lugar(self.conteudo, lugar['caminho'])
        Nome = maiuscula(lugar['nome'])
        cam = '.'.join(lugar['caminho'])
        if estado == 'ausente':
            if lugar.get('obrigatoria'):
                parar(f'Falta {lugar["nome"]} (content.json, {cam}). Corrige-se no painel, em «{lugar["ecra"]}».', lugar['ecra'])
            return None
        if lugar['lista']:
            if estado == 'mau' or not isinstance(valor, list):
                parar(f'{Nome} não têm a forma certa (content.json, {cam}: não são uma lista). Só o Renato as pode corrigir.', lugar['ecra'])
            if not valor:
                parar(f'{Nome}: a fila está vazia (content.json, {cam}). Junte pelo menos 3 no painel, em «{lugar["ecra"]}».', lugar['ecra'])
            itens = [(x, uma_fotografia(lugar, i + 1)) for i, x in enumerate(valor)]
        else:
            itens = [(None if estado == 'mau' else valor, lugar['nome'])]
        return [self._uma(lugar, x, nome) for x, nome in itens]

    def _uma(self, lugar, x, nome):
        Nome = maiuscula(nome)
        img = x.get('image') if isinstance(x, dict) else None
        origem_rel = relativo(img) if isinstance(img, str) else ''
        if not origem_rel:
            parar(f'Falta {nome} (content.json). Corrige-se no painel, em «{lugar["ecra"]}».', lugar['ecra'])
        origem = (self.raiz / origem_rel).resolve()
        if not str(origem).startswith(str(self.raiz) + '/') or not origem.is_file():
            parar(f'{Nome} ({origem_rel}) não existe. Corrige-se no painel, em «{lugar["ecra"]}».', lugar['ecra'])
        chave_feita = (str(origem), lugar['lado'])
        if chave_feita not in self.feitas:
            try:
                self.feitas[chave_feita] = otimizar(origem, self.raiz, lugar['chave'], lugar['lado'], f'{lugar["chave"]}: {origem_rel}')
            except (OSError, ValueError, Image.DecompressionBombError) as e:
                parar(f'{Nome} ({origem_rel}) não se consegue abrir ({type(e).__name__}). Escolha outra no painel, em «{lugar["ecra"]}».', lugar['ecra'])
        rel, w, h = self.feitas[chave_feita]
        alt = x.get('alt') if isinstance(x, dict) else None
        alt = alt.strip() if isinstance(alt, str) else ''
        try:
            alt.encode('utf-8')
        except UnicodeEncodeError:   # metade de um emoji (as regras avisam): fica a frase do lugar
            print(f'    AVISO: a descrição de {nome} tem um carácter partido; fica «{lugar["frase"]}»')
            alt = ''
        return {'rel': rel, 'w': w, 'h': h, 'alt': alt or lugar['frase']}


def atributo(tag, nome, valor):
    """A etiqueta com o atributo trocado (ou acrescentado antes do fim)."""
    m = re.search(r'(?<![-\w:.])' + re.escape(nome) + r'\s*=\s*(?:"[^"]*"|\'[^\']*\'|[^\s"\'>]+)', tag)
    novo = f'{nome}="{valor}"'
    if m:
        return tag[:m.start()] + novo + tag[m.end():]
    fim = re.search(r'\s*/?>$', tag)
    return tag[:fim.start()] + ' ' + novo + tag[fim.start():]


def src_de(tag):
    m = re.search(r'(?<![-\w:.])src\s*=\s*"([^"]*)"', tag)
    return m.group(1) if m else None


def trocar_no_jsonld(texto, antigo, novo):
    """As moradas absolutas (JSON-LD) de uma fotografia: a antiga pela nova."""
    if antigo == novo:
        return texto, 0
    padrao = re.compile(re.escape(f'{SITE}/{antigo}') + r'(?=")')
    return padrao.subn(f'{SITE}/{novo}', texto)


def injetar_pagina(texto, rel, fotos):
    """A página com as fotografias dos lugares que estão no content.json, e o
    que se trocou ([(lugar, o quê)]) e o que se tem de ver no fim."""
    trocas, esperado = [], []

    def solta(m):
        tag, chave = m.group(0), m.group(1)
        f = fotos.de(chave)
        if f is None:
            return tag
        src = src_de(tag)
        if src is None:
            parar(f'{rel}: a <img data-img="{chave}"> não tem src. Só o Renato o pode corrigir.')
        novo = prefixo(src) + f[0]['rel']
        for nome, valor in (('src', novo), ('width', str(f[0]['w'])), ('height', str(f[0]['h'])), ('alt', htmlmod.escape(f[0]['alt'], quote=True))):
            tag = atributo(tag, nome, valor)
        trocas.append((chave, relativo(src), f[0]['rel']))
        esperado.append((chave, [novo]))
        return tag

    # As soltas.
    for m in RE_IMG.finditer(texto):
        if m.group(1) not in POR_CHAVE or POR_CHAVE[m.group(1)]['lista']:
            parar(f'{rel}: data-img="{m.group(1)}" não é um lugar das fotografias soltas ({", ".join(l["chave"] for l in LUGARES if not l["lista"])}). Só o Renato o pode corrigir.')
    texto = RE_IMG.sub(solta, texto)

    # As filas.
    partes, pos = [], 0
    for m in RE_FILA.finditer(texto):
        chave = m.group(1)
        if chave not in POR_CHAVE or not POR_CHAVE[chave]['lista']:
            parar(f'{rel}: data-img-lista="{chave}" não é uma fila das fotografias ({", ".join(l["chave"] for l in LUGARES if l["lista"])}). Só o Renato o pode corrigir.')
        fim = texto.find('</ul>', m.end())
        if fim < 0:
            parar(f'{rel}: a fila d{POR_CHAVE[chave]["nome"]} (data-img-lista="{chave}") não fecha com </ul>. Só o Renato o pode corrigir.')
        dentro = texto[m.end():fim]
        i0, i1 = dentro.find('<li'), dentro.rfind('</li>')
        primeira = re.search(r'<img\b[^>]*>', dentro)
        if i0 < 0 or i1 < 0 or not primeira or src_de(primeira.group(0)) is None:
            parar(f'{rel}: a fila d{POR_CHAVE[chave]["nome"]} (data-img-lista="{chave}") não tem fotografias de reserva (<li><img src…></li>). Só o Renato o pode corrigir.')
        f = fotos.de(chave)
        if f is None:
            continue   # a chave não está no content.json: a fila fica como estava
        src0 = src_de(primeira.group(0))
        inicio_linha = texto.rfind('\n', 0, m.end() + i0) + 1
        indent = re.match(r'[ \t]*', texto[inicio_linha:m.end() + i0]).group(0)
        pre = prefixo(src0)
        itens = []
        for i, x in enumerate(f):
            lazy = ' loading="lazy"' if i >= 3 else ''
            itens.append(f'<li><img src="{pre}{x["rel"]}" width="{x["w"]}" height="{x["h"]}" alt="{htmlmod.escape(x["alt"], quote=True)}"{lazy} decoding="async"></li>')
        partes.append(texto[pos:m.end() + i0])
        partes.append(('\n' + indent).join(itens))
        pos = m.end() + i1 + len('</li>')
        trocas.append((chave, relativo(src0), f[0]['rel']))
        esperado.append((chave, [pre + x['rel'] for x in f]))
    partes.append(texto[pos:])
    texto = ''.join(partes)

    # O JSON-LD: a reserva de cada solta e a 1.ª de cada fila.
    n_abs = 0
    for _chave, antigo, novo in trocas:
        texto, n = trocar_no_jsonld(texto, antigo, novo)
        n_abs += n
    return texto, trocas, esperado, n_abs


def conferir(texto, rel, esperado, trocas, raiz):
    """A confirmação: o que ficou escrito é o que devia, e os ficheiros existem."""
    for chave, srcs in esperado:
        if POR_CHAVE[chave]['lista']:
            achados = []
            for m in RE_FILA.finditer(texto):
                if m.group(1) == chave:
                    fim = texto.find('</ul>', m.end())
                    achados.append([src_de(x.group(0)) for x in re.finditer(r'<img\b[^>]*>', texto[m.end():fim])])
            if not achados or any(a != srcs for a in achados):
                parar(f'{rel}: na verificação, a fila «{chave}» ficou {achados}, esperado {srcs}. Só o Renato o pode corrigir.', 'Publicação')
        else:
            achados = [src_de(m.group(0)) for m in RE_IMG.finditer(texto) if m.group(1) == chave]
            if not achados or any(a != srcs[0] for a in achados):
                parar(f'{rel}: na verificação, «{chave}» ficou {achados}, esperado {srcs[0]}. Só o Renato o pode corrigir.', 'Publicação')
        for s in srcs:
            if not (raiz / relativo(re.sub(r'^(\.\./)+', '', s))).is_file():
                parar(f'{rel}: na verificação, {s} não existe em {raiz}/. Só o Renato o pode corrigir.', 'Publicação')
    for _chave, antigo, novo in trocas:
        if antigo != novo and re.search(re.escape(f'{SITE}/{antigo}') + r'(?=")', texto):
            parar(f'{rel}: na verificação, ainda há referências a {SITE}/{antigo}. Só o Renato o pode corrigir.', 'Publicação')


def main(args):
    if args[:1] == ['--listas']:
        print(json.dumps({'lugares': [{'chave': l['chave'], 'caminho': l['caminho'], 'lista': l['lista'], 'lado': l['lado'], 'nome': l['nome'], 'ecra': l['ecra']}
                                      for l in LUGARES]}, ensure_ascii=False))
        return 0
    raiz = Path(args[0] if args else '_site')
    dados = Path(args[1] if len(args) > 1 else 'data/content.json')
    try:
        try:
            conteudo = json.loads(dados.read_text(encoding='utf-8'))
        except (OSError, ValueError) as e:
            parar(f'O ficheiro {dados} não se consegue ler ({type(e).__name__}). Só o Renato o pode corrigir.')
        if not isinstance(conteudo, dict):
            parar(f'O ficheiro {dados} não tem a forma certa. Só o Renato o pode corrigir.')
        paginas = sorted(p for p in raiz.rglob('*.html') if p.is_file())
        if not paginas:
            parar(f'Não há páginas em {raiz}/. Só o Renato o pode corrigir.', 'Publicação')
        fotos = Fotografias(raiz, conteudo)
        for l in LUGARES:   # os obrigatórios, mesmo que nenhuma página os mostre
            if l.get('obrigatoria'):
                fotos.de(l['chave'])
        escritas = []
        for p in paginas:
            rel = p.relative_to(raiz).as_posix()
            antes = p.read_text(encoding='utf-8')
            if 'data-img' not in antes:
                continue
            n_marcas = len(re.findall(r'\bdata-img(?:-lista)?\s*=', antes))
            if n_marcas != len(RE_IMG.findall(antes)) + len(RE_FILA.findall(antes)):
                parar(f'{rel}: há um data-img fora de uma <img> (ou um data-img-lista fora de uma <ul>). Só o Renato o pode corrigir.')
            depois, trocas, esperado, n_abs = injetar_pagina(antes, rel, fotos)
            if depois != antes:
                p.write_text(depois, encoding='utf-8')
            for chave, antigo, novo in trocas:
                print(f'    {rel} · {chave}: {antigo} -> {novo}')
            if n_abs:
                print(f'    {rel}: +{n_abs} no JSON-LD')
            escritas.append((p, rel, esperado, trocas))
        # --- confirmação: o que ficou escrito é o que devia ---
        for p, rel, esperado, trocas in escritas:
            conferir(p.read_text(encoding='utf-8'), rel, esperado, trocas, raiz)
        print(f'    fotografias reduzidas: {len(fotos.feitas)}; páginas com fotografias: {len(escritas)}; verificado ✓')
    except Parar as e:
        print(anotacao(e, e.ecra), flush=True)
        print(f'ERRO: {e}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
