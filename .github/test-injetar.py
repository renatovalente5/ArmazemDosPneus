#!/usr/bin/env python3
"""
A BATERIA DO .github/injetar-conteudo.py.

Corre em local (no Mac, com o python do venv: o python3 do sistema é o do Xcode):

    <python> .github/test-injetar.py

O que prova:
  · cada marcador, cada atributo, as metas e o JSON-LD, sobre páginas pequenas;
  · o escape: um «<» do dono nunca vira etiqueta, «</script>» não sai do JSON-LD,
    as aspas não partem um atributo, e o **negrito**/*itálico* só DEPOIS do escape;
  · o horário: dias seguidos juntam-se, dois períodos, dias fechados, minutos;
  · injectar duas vezes dá o mesmo;
  · as falhas: cada uma pára, com a mensagem que diz onde se corrige;
  · O CAMINHO DO CLIENTE (memória testar-o-caminho-do-cliente): sobre as
    páginas VERDADEIRAS do repositório, muda-se cada campo de site.json,
    empresa.json e settings.json, um a um, e confere-se que o valor novo
    aparece onde deve e o antigo desaparece de todas as páginas;
  · os Termos de 1 out 2026: o §6 (a garantia dos seminovos, por acordo) e o
    §9 (sem foro), com os marcadores intactos — e nenhuma página, fonte do
    Worker ou documento com foro ou tribunais.
"""
import copy
import importlib.util
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

sys.dont_write_bytecode = True   # nada de .github/__pycache__ ao importar o injector
RAIZ = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('injetar', RAIZ / '.github' / 'injetar-conteudo.py')
I = importlib.util.module_from_spec(spec)
spec.loader.exec_module(I)

passou = 0
falhou = 0


def certo(c, descricao, extra=''):
    global passou, falhou
    if c:
        passou += 1
        print(f'  ✓ {descricao}')
    else:
        falhou += 1
        print(f'  ✗ {descricao}' + (f'  — {extra}' if extra else ''))


def secao(t):
    print(f'\n— {t}')


def ler(rel):
    return (RAIZ / rel).read_text(encoding='utf-8')


SITE = json.loads(ler('data/site.json'))
EMPRESA = json.loads(ler('data/empresa.json'))
SETTINGS = json.loads(ler('data/settings.json'))
# A LOJA NO SITE (30 nov 2026): o data/settings.json pode estar em «Brevemente»
# (shop.mode). Esta bateria fala da loja aberta, como sempre falou; os dois
# estados — e os dados do repositório tal como estão — provam-se em «a loja no
# site, nas páginas verdadeiras».
SETTINGS_DO_REPOSITORIO = copy.deepcopy(SETTINGS)
SETTINGS['shop'] = {'mode': 'aberta'}
PAGINAS = sorted(p.relative_to(RAIZ).as_posix() for p in RAIZ.rglob('*.html')
                 if not ({'.git', '_site', '_source', 'node_modules', 'worker', '.github'} & set(p.relative_to(RAIZ).parts)))
HTML = {rel: ler(rel) for rel in PAGINAS}


def dados(site=None, empresa=None, settings=None):
    return I.Dados(copy.deepcopy(site or SITE), copy.deepcopy(empresa or EMPRESA), copy.deepcopy(settings or SETTINGS))


def injetar(html, d=None, ficheiro='pagina.html'):
    return I.injetar_html(html, d or dados(), ficheiro)


def falha_de(f):
    """A mensagem da Falha que f() levanta, ou None se não levantar."""
    try:
        f()
    except I.Falha as e:
        return str(e)
    return None


def visivel(html):
    """O HTML sem comentários (os marcadores e as notas para quem mantém o
    site): é o que o browser e o Google lêem."""
    return re.sub(r'<!--.*?-->', '', html, flags=re.S)


def so_o_ramo(html, aberta):
    """A página em bruto só com o ramo da loja que vale (a publicação tira o
    outro; os marcadores ficam)."""
    if aberta:
        return re.sub(r'(<!--ap:loja senao-->).*?(<!--/ap:loja-->)', r'\1\2', html, flags=re.S)
    return re.sub(r'(<!--ap:loja se=aberta-->).*?(<!--ap:loja senao-->)', r'\1\2', html, flags=re.S)


def site_publicado(site=None, empresa=None, settings=None):
    d = dados(site, empresa, settings)
    return {rel: visivel(I.injetar_html(t, d, rel)) for rel, t in HTML.items()}


def em_todas(publicado, texto):
    return sum(t.count(texto) for t in publicado.values())


def jsonld(html):
    m = re.search(r'<script\b[^>]*data-ap-jsonld[^>]*>(.*?)</script>', html, re.S)
    return json.loads(m.group(1)) if m else None


def negocio(html):
    d = jsonld(html)
    return next(n for n in d['@graph'] if str(n.get('@id', '')).endswith('#business'))


# =============================================================================
secao('as páginas do repositório, com os dados do repositório')
d0 = dados()
for rel in PAGINAS:
    depois = I.injetar_html(HTML[rel], d0, rel)
    # Só o JSON-LD (reescrito) e os ramos das variantes que não servem mudam.
    limpo = lambda t: re.sub(r'<script\b[^>]*data-ap-jsonld[^>]*>.*?</script>', '', t, flags=re.S)
    # Os Termos e o checkout têm variantes (portes, devolução): a página em bruto
    # mostra os dois ramos, a publicada só o que vale. A da loja (aberta aqui)
    # tira-se da página em bruto como a publicação a tira.
    igual = visivel(limpo(depois)) == visivel(limpo(so_o_ramo(HTML[rel], True))) or rel in ('legal/termos.html', 'checkout.html')
    certo(igual, f'{rel}: injectar os dados de hoje não muda nada do que se vê (os valores de reserva são os de hoje)')
    certo(I.injetar_html(depois, d0, rel) == depois, f'{rel}: injectar outra vez dá o mesmo')
termos = visivel(I.injetar_html(HTML['legal/termos.html'], d0, 'legal/termos.html'))
certo('não estão incluídos' in termos and 'calculados pelo peso total' not in termos, 'Termos: com os portes a combinar fica só esse ramo')
certo('suportados pela loja' in termos and 'suportados pelo cliente' not in termos, 'Termos: com a devolução vazia, «suportados pela loja»')
certo(visivel(termos).count('<strong>') == visivel(HTML['legal/termos.html']).count('<strong>') - 2, 'Termos: os dois ramos que não servem saíram inteiros (os 2 negritos do ramo da devolução a cargo do cliente)')
jl = jsonld(I.injetar_html(HTML['index.html'], d0, 'index.html'))
n0 = next(n for n in jl['@graph'] if n['@id'].endswith('#business'))
certo(n0['telephone'] == '+351935218857' and n0['vatID'] == 'PT516324950' and n0['address']['postalCode'] == '3885-183', 'JSON-LD: telefone, NIF e código postal escritos a partir dos dados')
certo(n0['openingHoursSpecification'] == [
    {'@type': 'OpeningHoursSpecification', 'dayOfWeek': ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'], 'opens': '09:00', 'closes': '19:00'},
    {'@type': 'OpeningHoursSpecification', 'dayOfWeek': 'Saturday', 'opens': '09:00', 'closes': '13:00'},
    {'@type': 'OpeningHoursSpecification', 'dayOfWeek': 'Sunday', 'opens': '00:00', 'closes': '00:00'}], 'JSON-LD: o horário de hoje sai igual ao que estava escrito à mão')
certo(n0['areaServed'][0]['name'] == 'Ovar' and n0['priceRange'] == '€€' and n0['image'], 'JSON-LD: o que não vem do painel (área servida, preços, imagens) fica como estava')

# =============================================================================
secao('cada marcador de texto, numa página pequena')
d = dados()
casos = {
    'telefone': '935 218 857', 'telefone-2': '932 948 572',
    'email': SITE['contactos']['email'], 'nota-chamada': '(Chamada para a rede móvel nacional)',
    'morada-rua': 'Travessa do Navega, 436 F', 'morada-localidade': 'Arada, Ovar',
    'morada-cp-localidade': '3885-183 Arada, Ovar', 'morada-linha': 'Travessa do Navega, 436 F, 3885-183 Arada, Ovar',
    'nif': '516324950', 'denominacao': 'Motivar &amp; Lucrar, Unipessoal, Lda.', 'nome': 'Armazém dos Pneus', 'registo': '',
    'prazo-entrega': '2 a 5 dias úteis', 'prazo-maximo': '30 dias',
    'ral': '<strong>CNIACC — Centro Nacional de Informação e Arbitragem de Conflitos de Consumo</strong> (<a href="https://www.cniacc.pt" target="_blank" rel="noopener">www.cniacc.pt</a>)',
}
for nome, esperado in casos.items():
    saida = injetar(f'<p><!--ap:{nome}-->RESERVA<!--/ap:{nome}--></p>', d)
    certo(saida == f'<p><!--ap:{nome}-->{esperado}<!--/ap:{nome}--></p>', f'{nome} → {esperado[:60] or "(vazio)"}', saida)
testados = set(casos) | {'servicos-frase', 'sobre-titulo', 'contactos-frase', 'rodape-frase', 'portes', 'devolucao', 'custo-devolucao', 'facebook', 'loja', 'atualizacao',
                         # os da aparência C, na secção «os marcadores da C, numa página pequena»
                         'capa-sobretitulo', 'capa-titulo', 'capa-frase', 'pneus-novos', 'pneus-seminovos', 'marcas-faixa', 'servicos-grelha',
                         'servicos-lista', 'visita-frase', 'visita-factos', 'horario-linhas', 'telefones-linhas', 'orcamento-opcoes'}
certo(testados == set(I.MARCADORES), 'todos os marcadores da lista têm um caso nesta bateria', ', '.join(sorted(set(I.MARCADORES) ^ testados)))

bloco = injetar('<select>\n      <!--ap:orcamento-opcoes--><option>x</option><!--/ap:orcamento-opcoes-->\n    </select>', d)
certo(bloco.startswith('<select>\n      <!--ap:orcamento-opcoes--><option>Pneus</option>\n      <option>Montagem &amp; Equilibragem</option>\n      <option>')
      and bloco.endswith('\n      <option>Outro</option><!--/ap:orcamento-opcoes-->\n    </select>') and bloco.count('\n      <option>') == 10,
      'um bloco de vários itens separa-os com a indentação da linha do marcador', bloco)
# Os textos de antes (o negrito do Sobre, o itálico do rodapé), escritos aqui: os do repositório passaram a ser os da C.
s_antigo = copy.deepcopy(SITE)
s_antigo['textos']['sobre']['paragrafos'] = ['No **Armazém dos Pneus** encontra pneus novos e seminovos.', 'Somos também uma oficina — porque *os nossos clientes são a nossa prioridade!*']
s_antigo['textos']['rodape']['frase'] = 'Venda e montagem de pneus. *Os nossos clientes são a nossa prioridade!*'
d_antigo = dados(site=s_antigo)
sobre = injetar('<!--ap:visita-frase-->x<!--/ap:visita-frase-->', d_antigo)
certo(sobre.startswith('<!--ap:visita-frase--><p class="visita__frase">No <strong>Armazém dos Pneus</strong> encontra') and '<em>os nossos clientes são a nossa prioridade!</em></p>' in sobre, 'Sobre: **negrito** e *itálico* viram <strong> e <em>')
for nome, chave in [('servicos-frase', 'servicos'), ('contactos-frase', 'contactos'), ('sobre-titulo', 'sobre')]:
    val = SITE['textos'][chave]['frase' if chave != 'sobre' else 'titulo']
    certo(injetar(f'<!--ap:{nome}-->x<!--/ap:{nome}-->', d) == f'<!--ap:{nome}-->{val}<!--/ap:{nome}-->', f'{nome}: o texto do painel')
certo('<em>Os nossos clientes são a nossa prioridade!</em>' in injetar('<!--ap:rodape-frase-->x<!--/ap:rodape-frase-->', d_antigo), 'rodapé: o slogan em itálico')

# =============================================================================
secao('os marcadores da C, numa página pequena')
# O contrato das páginas da aparência C (dez 2026): o que cada marcador novo
# escreve, com os dados do repositório e nos limites (FR4 do plano da passagem).
d = dados()


def C(nome, dd=None, antes=''):
    """O conteúdo publicado de um marcador (entre o abrir e o fechar)."""
    saida = injetar(f'{antes}<!--ap:{nome}-->x<!--/ap:{nome}-->', dd or d)
    return saida[len(antes) + len(f'<!--ap:{nome}-->'):-len(f'<!--/ap:{nome}-->')]


def com_site(f):
    s = copy.deepcopy(SITE)
    f(s)
    return dados(site=s)


def horario_de(dias, nota=''):
    """Os dados com este horário: {dia: [(abre, fecha), …]} (os dias que faltam, fechados)."""
    return com_site(lambda s: s.update(horario={'dias': {k: [{'abre': a, 'fecha': f} for a, f in dias.get(k, [])] for k in I.DIAS}, 'nota': nota}))


ICONE_MONTAGEM = I.ICONES['montagem'].replace('<svg viewBox="0 0 24 24">', '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">')
certo(injetar('<p><!--ap:capa-sobretitulo-->x<!--/ap:capa-sobretitulo--></p>', d) == '<p><!--ap:capa-sobretitulo--><span class="sobre__grupo">Novos ·</span> <span class="sobre__grupo">Seminovos ·</span> <span class="sobre__grupo">Preços de revenda</span><!--/ap:capa-sobretitulo--></p>',
      'capa-sobretitulo: um grupo por «·» (a linha só parte entre eles), o ponto no fim de cada um menos o último', injetar('<!--ap:capa-sobretitulo-->x<!--/ap:capa-sobretitulo-->', d))
certo(C('capa-sobretitulo', com_site(lambda s: s['textos']['topo'].update(sobretitulo='**Pneus** · ·  Óleos & "jantes" ·'))) == '<span class="sobre__grupo">Pneus ·</span> <span class="sobre__grupo">Óleos &amp; &quot;jantes&quot;</span>',
      '   sem negrito, sem grupos vazios, e com o & e as aspas escapados')
certo(visivel(injetar('<!--ap:capa-titulo-->x<!--/ap:capa-titulo-->', d)) == '<span class="capa__linha">Pneus e oficina</span> <span class="capa__caixa">a bom preço</span> <span class="capa__linha">em Ovar</span>',
      'capa-titulo: as três linhas, a do meio na caixa', C('capa-titulo'))
certo('<span class="capa__caixa capa__caixa--desce capa__caixa--acento">' in C('capa-titulo', com_site(lambda s: s['textos']['topo'].update(titulo1='Preços de revenda', titulo3='em Águeda'))),
      '   «Preços de revenda» por cima (o Ç desce) e «em Águeda» por baixo (o acento sobe): a caixa ganha as duas classes', C('capa-titulo', com_site(lambda s: s['textos']['topo'].update(titulo1='Preços de revenda', titulo3='em Águeda'))))
for t1, t3, esperado in (('Pneus, jantes', 'em Ovar', 'capa__caixa capa__caixa--desce'), ('Qualidade', 'em França', 'capa__caixa capa__caixa--desce'),
                         ('Pneus', 'em França', 'capa__caixa'), ('Pneus', 'à porta', 'capa__caixa capa__caixa--acento'), ('ç minúsculo', 'ÉVORA', 'capa__caixa capa__caixa--desce capa__caixa--acento')):
    saida = C('capa-titulo', com_site(lambda s: s['textos']['topo'].update(titulo1=t1, titulo3=t3)))
    certo(f'<span class="{esperado}">' in saida, f'   «{t1}» / «{t3}» → {esperado} (a cedilha de baixo não é um acento por cima)', saida)
saida = C('capa-titulo', com_site(lambda s: s['textos']['topo'].update(titulo1='Pneus & **Jantes** "já"', titulo2='Ç <b>', titulo3='*Ovar*')))
certo(saida == '<span class="capa__linha">Pneus &amp; <strong>Jantes</strong> &quot;já&quot;</span> <span class="capa__caixa">Ç &lt;b&gt;</span> <span class="capa__linha"><em>Ovar</em></span>',
      '   o & e as aspas escapados, uma etiqueta não chega a sê-lo, e o **negrito**/*itálico* do painel', saida)
certo(C('capa-frase') == I.com_marcas(SITE['textos']['topo']['frase'], aspas=True)
      and C('capa-frase', com_site(lambda s: s['textos']['topo'].update(frase='A frase da capa.', frase_destaque='O destaque!'))) == 'A frase da capa.',
      'capa-frase: a frase do topo, sem a frase em destaque')
sem_pneus = com_site(lambda s: s['textos'].pop('pneus', None))
certo(C('pneus-novos', sem_pneus) == '' and C('pneus-seminovos', sem_pneus) == '', 'pneus-novos e pneus-seminovos: vazios sem textos.pneus (os dados de antes)')
d_pneus = com_site(lambda s: s['textos'].update(pneus={'novos': 'Das **marcas** que conhece.', 'seminovos': '  '}))
certo(C('pneus-novos', d_pneus) == 'Das <strong>marcas</strong> que conhece.' and C('pneus-seminovos', d_pneus) == '', '   com o texto do painel (e o negrito); uma linha vazia fica vazia', C('pneus-novos', d_pneus))
certo(C('pneus-novos', com_site(lambda s: s['textos'].update(pneus='x'))) == '', '   textos.pneus que não é um objecto (as regras avisam): vazios, e a publicação segue')
certo(falha_de(lambda: C('pneus-novos', com_site(lambda s: s['textos'].update(pneus={'novos': 5})))) is not None, '   uma linha que não é texto pára (as regras param-na antes)')
mf = C('marcas-faixa', antes='      ')
certo(mf.count('<ul class="marcas__lista" role="list"') == 4 and mf.count('aria-hidden="true"') == 3 and mf.count('<li>Lassa</li>') == 4 and mf.startswith('<ul class="marcas__lista" role="list"><li>Michelin</li>')
      and mf.count('\n      <ul ') == 3, 'marcas-faixa: quatro voltas da lista (só a 1.ª para os leitores de ecrã), uma por linha', mf[:200])
certo(C('marcas-faixa', com_site(lambda s: s.update(marcas=[]))) == '', '   sem marcas: nada')
certo(C('marcas-faixa', com_site(lambda s: s.update(marcas=['Pneus & "Cª"']))).count('<li>Pneus &amp; &quot;Cª&quot;</li>') == 4, '   o nome de uma marca escapado')
sg = C('servicos-grelha')
certo(sg.count('<li><a href="servicos.html#servico-') == 9 and ('<a href="servicos.html#servico-montagem">' + ICONE_MONTAGEM + '<span>Montagem &amp; Equilibragem</span></a>') in sg,
      'servicos-grelha: os 9 serviços, cada um com o desenho e o nome, a ligar à âncora dele na página Serviços', sg[:300])
sl = C('servicos-lista')
primeiro = sl.split('\n')[0]
certo(sl.count('<li id="servico-') == 9 and primeiro.startswith('<li id="servico-montagem"><a class="servico" href="https://wa.me/351935218857?text=Ol%C3%A1%21%20Gostaria%20de%20um%20or%C3%A7amento%20para%3A%20Montagem%20%26%20Equilibragem" target="_blank" rel="noopener">' + ICONE_MONTAGEM)
      and '<h2 class="servico__nome">Montagem &amp; Equilibragem</h2><p class="servico__frase">' in primeiro and primeiro.endswith('<span class="servico__wa">' + I.SVG_WHATSAPP + '<span class="so-leitor">Pedir orçamento pelo WhatsApp</span></span></a></li>'),
      'servicos-lista: os 9 serviços, cada um com a âncora, o WhatsApp com o serviço na mensagem (separador novo), o desenho, o nome e o texto', primeiro[:400])
p0, p1 = s_antigo['textos']['sobre']['paragrafos'][:2]
certo(C('visita-frase', dados(site=s_antigo), antes='  ') == f'<p class="visita__frase">{I.com_marcas(p0, aspas=True)}</p>\n  <p class="visita__frase">{I.com_marcas(p1, aspas=True)}</p>'
      and '<p class="visita__frase">No <strong>Armazém dos Pneus</strong> encontra' in C('visita-frase', dados(site=s_antigo)) and '<em>os nossos clientes são a nossa prioridade!</em></p>' in C('visita-frase', dados(site=s_antigo)),
      'visita-frase: um <p class="visita__frase"> por parágrafo, com o negrito e o itálico', C('visita-frase', dados(site=s_antigo))[:200])
certo(C('visita-frase') == '\n'.join(f'<p class="visita__frase">{I.com_marcas(p, aspas=True)}</p>' for p in SITE['textos']['sobre']['paragrafos']),
      '   com os dados do repositório (a frase da C)', C('visita-frase'))
vf = C('visita-factos')
certo(vf.count('<li>' + I.SVG_CERTO + '<span>') == len(SITE['textos']['sobre']['pontos']) and '<span>Orçamentos sem compromisso</span></li>' in vf, 'visita-factos: um facto por ponto, com o visto', vf[:200])
HL = '<dl class="horario__linhas"><div><dt>Segunda a sexta</dt><dd>9:00–19:00</dd></div><div><dt>Sábado</dt><dd>9:00–13:00</dd></div><div><dt>Domingo</dt><dd>Fechado</dd></div></dl>'
certo(C('horario-linhas') == HL, 'horario-linhas (os dados de hoje): os dias seguidos juntos, e o domingo «Fechado»', C('horario-linhas'))
d_h = horario_de({'seg': [('09:00', '19:00')], 'ter': [('09:00', '19:00')], 'qua': [('10:00', '19:00')], 'qui': [('10:00', '19:00')], 'sex': [('10:00', '19:00')],
                  'sab': [('08:30', '12:30'), ('14:00', '18:00')]}, 'Encerrado nos **feriados**')
hl = C('horario-linhas', d_h, antes='    ')
certo(hl == '<dl class="horario__linhas"><div><dt>Segunda e terça</dt><dd>9:00–19:00</dd></div><div><dt>Quarta a sexta</dt><dd>10:00–19:00</dd></div>'
      '<div><dt>Sábado</dt><dd>8:30–12:30 e 14:00–18:00</dd></div><div><dt>Domingo</dt><dd>Fechado</dd></div></dl>\n    <p class="horario__nota">Encerrado nos <strong>feriados</strong></p>',
      '   «Segunda e terça» (dois), «Quarta a sexta» (três), dois períodos «8:30–12:30 e 14:00–18:00», e a nota por baixo', hl)
certo(C('horario-linhas', horario_de({})) == '<dl class="horario__linhas"><div><dt>Segunda a domingo</dt><dd>Fechado</dd></div></dl>', '   tudo fechado: «Segunda a domingo · Fechado»')
tl = C('telefones-linhas', antes='  ')
certo(tl == '<p><a class="contacto__valor" href="tel:+351935218857">935 218 857</a> <small class="nota-chamada">(Chamada para a rede móvel nacional)</small></p>\n  '
      '<p><a class="contacto__valor" href="tel:+351932948572">932 948 572</a> <small class="nota-chamada">(Chamada para a rede móvel nacional)</small></p>',
      'telefones-linhas: os dois telefones, cada um com a nota da chamada', tl)
certo(C('telefones-linhas', com_site(lambda s: s['contactos'].pop('telefone2'))).count('<p>') == 1, '   sem o segundo telefone: um')
oo = C('orcamento-opcoes')
certo(oo.count('<option>') == 11 and oo.startswith('<option>Pneus</option>') and oo.endswith('<option>Outro</option>') and '<option>Montagem &amp; Equilibragem</option>' in oo,
      'orcamento-opcoes: «Pneus», os 9 serviços e «Outro»', oo[:200])
certo(injetar('<a href="x" data-ap-href="como-chegar">') == '<a href="https://maps.app.goo.gl/7zmkjQksjeACTZBy6" data-ap-href="como-chegar">', 'como-chegar: o mapa do painel')
sem_mapa = copy.deepcopy(EMPRESA); sem_mapa.pop('mapa')
certo(injetar('<a href="x" data-ap-href="como-chegar">', dados(empresa=sem_mapa)) == '<a href="https://www.google.com/maps/search/?api=1&amp;query=Travessa%20do%20Navega%20436%20F%2C%203885-183%20Arada%2C%20Ovar" data-ap-href="como-chegar">',
      '   sem mapa (ou mal escrito): a pesquisa pela morada, com o & escapado')
# «Como chegar» dos Contactos (o mapa do OpenStreetMap, 1 dez 2026): o caminho no Google Maps até à loja.
certo(injetar('<a href="x" data-ap-href="direcoes">') == '<a href="https://www.google.com/maps/dir/?api=1&amp;destination=40.8992781,-8.6205027" data-ap-href="direcoes">',
      'direcoes: o caminho no Google Maps até às coordenadas da loja (Contactos e empresa › Mapa)', injetar('<a href="x" data-ap-href="direcoes">'))
for porque, e_mau in (('sem coordenadas', lambda e: e.pop('geo')), ('coordenadas fora do mundo', lambda e: e.update(geo={'lat': 140, 'lng': 1}))):
    e7 = copy.deepcopy(EMPRESA); e_mau(e7)
    certo(injetar('<a href="x" data-ap-href="direcoes">', dados(empresa=e7)) == '<a href="https://www.google.com/maps/dir/?api=1&amp;destination=Travessa%20do%20Navega%20436%20F%2C%203885-183%20Arada%2C%20Ovar" data-ap-href="direcoes">',
          f'   {porque}: o caminho até à morada')
hj = injetar('<div class="horario" data-horario="x" data-ap-attr="data-horario:horario">')
certo('data-horario="{&quot;seg&quot;:[[&quot;09:00&quot;,&quot;19:00&quot;]],' in hj and '&quot;dom&quot;:[]}"' in hj, 'horario (atributo): os períodos de cada dia, em JSON escapado, para o «Aberto agora»', hj)
dois = injetar('<i data-horario="x" data-ap-attr="data-horario:horario">', d_h)
certo(json.loads(I.html.unescape(re.search(r'data-horario="([^"]*)"', dois).group(1))) == {'seg': [['09:00', '19:00']], 'ter': [['09:00', '19:00']], 'qua': [['10:00', '19:00']], 'qui': [['10:00', '19:00']],
      'sex': [['10:00', '19:00']], 'sab': [['08:30', '12:30'], ['14:00', '18:00']], 'dom': []}, '   lido de volta: os sete dias, por ordem, com os dois períodos do sábado')
# FR4: os textos do dono no limite — nada se parte.
fr4 = com_site(lambda s: s['servicos'][0].update(titulo='Pneus & Jantes "já"'))
lista4, grelha4, opcoes4 = C('servicos-lista', fr4), C('servicos-grelha', fr4), C('orcamento-opcoes', fr4)
certo('?text=Ol%C3%A1%21%20Gostaria%20de%20um%20or%C3%A7amento%20para%3A%20Pneus%20%26%20Jantes%20%22j%C3%A1%22"' in lista4
      and '<option>Pneus &amp; Jantes &quot;já&quot;</option>' in opcoes4 and '<span>Pneus &amp; Jantes &quot;já&quot;</span>' in grelha4 and '<h2 class="servico__nome">Pneus &amp; Jantes &quot;já&quot;</h2>' in lista4,
      'FR4: um serviço «Pneus & Jantes "já"»: %26 e %22 na mensagem do WhatsApp, &amp; e &quot; na opção, na grelha e na lista', opcoes4[:200])
for mau in ('Montagem!', 'Montagem', '', 'a' * 41, None, 5):
    msg = falha_de(lambda: com_site(lambda s: s['servicos'][0].update(id=mau)))
    certo(msg is not None and '«Serviços»' in msg, f'FR4: a referência de um serviço «{mau}» pára a publicação, e diz «Serviços»', msg or 'não parou')
msg = falha_de(lambda: com_site(lambda s: s['servicos'][1].update(id=s['servicos'][0]['id'])))
certo(msg is not None and '«Serviços»' in msg and 'montagem' in msg, '   e uma referência repetida também', msg or 'não parou')
certo(falha_de(lambda: com_site(lambda s: s['servicos'][0].update(id='a' * 40))) is None, '   uma com 40 caracteres passa')

# =============================================================================
secao('as variantes')
V = '<!--ap:portes se=a-combinar-->A<!--ap:portes senao-->B<!--/ap:portes-->'
s_cobrados = copy.deepcopy(SETTINGS); s_cobrados['shipping']['quote_later'] = False
certo(injetar(V) == '<!--ap:portes se=a-combinar-->A<!--ap:portes senao--><!--/ap:portes-->', 'portes a combinar: fica o primeiro ramo')
certo(injetar(V, dados(settings=s_cobrados)) == '<!--ap:portes se=a-combinar--><!--ap:portes senao-->B<!--/ap:portes-->', 'portes cobrados: fica o «senão»')
s_sem = copy.deepcopy(SETTINGS); del s_sem['shipping']['quote_later']
certo(injetar(V, dados(settings=s_sem)).endswith('senao-->B<!--/ap:portes-->'), 'portes: sem o interruptor gravado, cobrados (como o checkout e o Worker)')
DV = '<!--ap:devolucao se=loja-paga-->loja<!--ap:devolucao senao-->cliente <!--ap:custo-devolucao-->0<!--/ap:custo-devolucao--><!--/ap:devolucao-->'
s_dev = copy.deepcopy(SETTINGS); s_dev['returns']['return_cost_eur'] = 6.5
certo(visivel(injetar(DV)) == 'loja', 'devolução vazia: a loja paga')
certo(visivel(injetar(DV, dados(settings=s_dev))) == 'cliente 6,50 €', 'devolução de 6,50 €: o cliente paga, com o valor (e o marcador de dentro do ramo trocado)')
s_zero = copy.deepcopy(SETTINGS); s_zero['returns']['return_cost_eur'] = 0
certo(visivel(injetar(DV, dados(settings=s_zero))) == 'loja', 'devolução a zero: a loja paga (o mesmo que o checkout diz)')
s_semr = copy.deepcopy(SETTINGS); del s_semr['returns']
certo(visivel(injetar(DV, dados(settings=s_semr))) == 'loja', 'sem o bloco returns (o Pages CMS apagava as chaves vazias, e os dados antigos ficaram assim): a loja paga')
FB = '<!--ap:facebook se=existe--><a href="x" data-ap-href="facebook">f</a><!--/ap:facebook-->'
certo('href="https://www.facebook.com/armazem.dospeneus/"' in injetar(FB), 'Facebook preenchido: a ligação fica, com o endereço do painel')
sem_fb = copy.deepcopy(SITE); sem_fb['contactos']['facebook'] = ''
certo(visivel(injetar(FB, dados(site=sem_fb))) == '', 'Facebook vazio: a ligação sai')
certo(injetar(V, dados(settings=s_cobrados)) == injetar(injetar(V, dados(settings=s_cobrados)), dados(settings=s_cobrados)), 'variante: injectar duas vezes dá o mesmo')

# A loja no site (30 nov 2026): aberta, ou em «Brevemente». Sem o «shop» (os
# dados de antes) vale aberta, como no Worker dos pagamentos e no JavaScript.
LJ = '<!--ap:loja se=aberta-->ABERTA<!--ap:loja senao-->BREVEMENTE<!--/ap:loja-->'


def com_loja(shop):
    s = copy.deepcopy(SETTINGS)
    if shop is None:
        s.pop('shop', None)
    else:
        s['shop'] = shop
    return dados(settings=s)


def inj(html, d):
    """injetar(), com a Falha como texto (uma página que pára não acaba a bateria)."""
    try:
        return injetar(html, d)
    except I.Falha as e:
        return f'FALHA: {e}'


certo(inj(LJ, com_loja({'mode': 'aberta'})) == '<!--ap:loja se=aberta-->ABERTA<!--ap:loja senao--><!--/ap:loja-->', 'loja aberta: fica o primeiro ramo')
certo(inj(LJ, com_loja({'mode': 'brevemente'})) == '<!--ap:loja se=aberta--><!--ap:loja senao-->BREVEMENTE<!--/ap:loja-->', 'loja em Brevemente: fica o «senão»')
certo(inj(LJ, com_loja(None)) == '<!--ap:loja se=aberta-->ABERTA<!--ap:loja senao--><!--/ap:loja-->', 'sem «shop» (os dados de antes): aberta')
certo(all(visivel(inj(LJ, com_loja(x))) == 'ABERTA' for x in ({}, {'mode': 'fechada'}, {'mode': 'Brevemente'}, 'brevemente', [])),
      'um «shop» estranho (que as regras param antes) não fecha a loja nem pára o injector: aberta')
certo(getattr(com_loja({'mode': 'brevemente'}), 'loja_aberta', None) is False and getattr(com_loja({'mode': 'aberta'}), 'loja_aberta', None) is True and getattr(com_loja(None), 'loja_aberta', None) is True,
      'Dados.loja_aberta: False só com «brevemente»')
LT = ('<!--ap:loja se=aberta--><a href="loja.html">Ver pneus</a><!--ap:loja senao-->'
      '<a href="https://wa.me/351000000000?text=Ol%C3%A1%21%20Queria%20saber%20o%20pre%C3%A7o%20de%20uns%20pneus." data-ap-href="whatsapp">WhatsApp</a>'
      '<a href="tel:+351000000000" data-ap-href="tel">Ligar <!--ap:telefone-->000 000 000<!--/ap:telefone--></a>'
      '<small><!--ap:nota-chamada-->x<!--/ap:nota-chamada--></small><!--/ap:loja-->')
lt = inj(LT, com_loja({'mode': 'brevemente'}))
certo(visivel(lt) == ('<a href="https://wa.me/351935218857?text=Ol%C3%A1%21%20Queria%20saber%20o%20pre%C3%A7o%20de%20uns%20pneus." data-ap-href="whatsapp">WhatsApp</a>'
                      '<a href="tel:+351935218857" data-ap-href="tel">Ligar 935 218 857</a><small>(Chamada para a rede móvel nacional)</small>'),
      'em Brevemente, o telefone, a ligação tel:, o WhatsApp (com a mensagem) e a nota da chamada do «senão» são escritos como os de fora', visivel(lt))
certo(not lt.startswith('FALHA') and inj(lt, com_loja({'mode': 'brevemente'})) == lt and inj(inj(LT, com_loja({'mode': 'aberta'})), com_loja({'mode': 'aberta'})) == inj(LT, com_loja({'mode': 'aberta'})),
      'a loja: injectar duas vezes dá o mesmo, nos dois estados')
certo(visivel(inj(LT, com_loja({'mode': 'aberta'}))) == '<a href="loja.html">Ver pneus</a>', 'aberta: só o ramo da loja, sem nada do «senão»')
for mau, porque in (('<!--ap:loja se=brevemente-->x<!--ap:loja senao-->y<!--/ap:loja-->', 'tem de ser «se=aberta»'),
                    ('<!--ap:loja-->x<!--/ap:loja-->', 'tem de ser «se=aberta»'),
                    ('<!--ap:loja se=aberta-->x', 'abre e não fecha')):
    certo(porque in (falha_de(lambda: injetar(mau, com_loja({'mode': 'brevemente'}))) or ''), f'a loja mal escrita ({mau[:40]}…): a página pára', falha_de(lambda: injetar(mau, com_loja({'mode': 'brevemente'}))))

# =============================================================================
secao('a loja no site, nas páginas verdadeiras (aberta e em «Brevemente»)')
s_breve = copy.deepcopy(SETTINGS); s_breve['shop'] = {'mode': 'brevemente'}
s_sem_loja = copy.deepcopy(SETTINGS); s_sem_loja.pop('shop')
pub_aberta = site_publicado()
pub_breve = site_publicado(settings=s_breve)
sem_jsonld = lambda t: re.sub(r'<script\b[^>]*data-ap-jsonld[^>]*>.*?</script>', '', t, flags=re.S)
main_de = lambda t: (re.search(r'<main\b.*?</main>', t, re.S) or re.search(r'$', t)).group(0)
rodape_de = lambda t: ''.join(re.findall(r'<footer\b.*?</footer>', t, re.S))
com_marcadores = [rel for rel in PAGINAS if '<!--ap:loja se=aberta-->' in HTML[rel]]
certo(set(com_marcadores) == set(PAGINAS), f'os marcadores da loja estão nas {len(com_marcadores)} páginas (início, loja, checkout, obrigado, 404 e as legais)', sorted(set(PAGINAS) - set(com_marcadores)))
certo(site_publicado(settings=s_sem_loja) == pub_aberta, 'sem o «shop» (os dados de antes): as páginas saem iguais às da loja aberta')
certo(not [rel for rel, t in pub_aberta.items() if 'Brevemente' in t], 'aberta: nenhuma página diz «Brevemente»')
LOJA_ABERTA = ('data-cart-open', 'data-cart-count', 'id="cart"', 'id="catalog-grid"', 'id="co-form"', 'id="co-submit"', 'assets/js/catalog.js', 'assets/js/cart.js', 'assets/js/checkout.js', 'id="loja"')
restos = {rel: [x for x in LOJA_ABERTA if x in t] for rel, t in pub_breve.items()}
certo(not any(restos.values()), 'em Brevemente nenhuma página tem o carrinho (botão, contador, gaveta), os produtos, o formulário do checkout, os scripts da loja nem a secção #loja', {k: v for k, v in restos.items() if v})
certo(all(x in ''.join(pub_aberta.values()) for x in LOJA_ABERTA), '   (e a loja aberta tem-nos todos: a prova sabe dizer «está lá»)')
TRES = ('Envios e portes', 'Devoluções e reembolsos', 'Cancelamento')
certo(all(not any(x in rodape_de(t) for x in TRES) for t in pub_breve.values()) and all(all(x in rodape_de(t) for x in TRES) for t in pub_aberta.values()),
      'em Brevemente nenhum rodapé tem as três ligações da loja; com ela aberta, todos as têm')
# Os Termos em todos os rodapés (o de antes diz «Termos &amp; Condições», o da C «Termos»): a ligação à página.
certo(all('termos.html"' in rodape_de(t) for t in pub_breve.values()), '   e os Termos continuam em todos os rodapés')
WA_BREVE = 'href="https://wa.me/351935218857?text=Ol%C3%A1%21%20Queria%20saber%20o%20pre%C3%A7o%20de%20uns%20pneus."'
# A faixa «Brevemente» da C (dez 2026): «Loja online» no sobretítulo, «Brevemente» na caixa do título, a frase, e
# o WhatsApp (com a mensagem de sempre) e «Ligar» com a nota; na loja, por baixo, a fila de fotografias (sem ligações).
for rel in ('loja.html', 'checkout.html'):
    m = main_de(pub_breve[rel])
    certo('<span class="sobre__grupo">Loja online</span>' in m and '<span class="capa__caixa">Brevemente</span></h1>' in m
          and 'Enquanto não abre, peça os seus pneus por telefone ou WhatsApp.' in m
          and WA_BREVE + ' data-ap-href="whatsapp"' in m and '<span>WhatsApp</span></a>' in m
          and 'href="tel:+351935218857" data-ap-href="tel"' in m and '<span>Ligar 935 218 857</span></a>' in m
          and '(Chamada para a rede móvel nacional)' in m and m.count('<a ') == 2,
          f'{rel} em Brevemente: «Loja online», «Brevemente» na caixa, a frase, e os botões WhatsApp e «Ligar» com o telefone e a nota', m[:300])
certo('data-img-lista="loja"' in main_de(pub_breve['loja.html']) and 'data-img-lista' not in main_de(pub_breve['checkout.html']),
      '   a loja leva por baixo a fila de fotografias da Loja; o checkout, a faixa sem a fila')
c_outro = copy.deepcopy(SITE); c_outro['contactos'].update(telefone='912 345 678', whatsapp='351912345678', nota_chamada='(Chamada para a rede fixa nacional)')
pub_outro = site_publicado(site=c_outro, settings=s_breve)
for rel in ('loja.html', 'checkout.html'):
    m = main_de(pub_outro[rel])
    certo('wa.me/351912345678?text=Ol%C3%A1%21%20Queria' in m and 'href="tel:+351912345678"' in m and 'Ligar 912 345 678' in m and '(Chamada para a rede fixa nacional)' in m
          and '935 218 857' not in m and '351935218857' not in m, f'{rel} em Brevemente: o bloco leva o telefone, o WhatsApp e a nota do painel (e nada dos de reserva)')
# As páginas da C (dez 2026): «Loja» com a etiqueta no cabeçalho, no menu do telemóvel e no rodapé; com a loja aberta,
# o carrinho no cabeçalho, a gaveta e o cart.js (só nas páginas da raiz, onde o cart.js carrega).
ETIQUETA_C = re.escape('<span class="etiqueta">Brevemente</span>')
for rel, catalogo in (('index.html', False), ('servicos.html', False), ('contactos.html', False), ('loja.html', True)):
    for onde, re_nav in (('cabeçalho', r'<nav class="topo__nav".*?</nav>'), ('menu do telemóvel', r'<div class="menu" id="menu".*?</nav>'), ('rodapé', r'<nav class="rodape__nav".*?</nav>')):
        nav_b = (re.search(re_nav, pub_breve.get(rel, ''), re.S) or re.search(r'$', '')).group(0)
        nav_a = (re.search(re_nav, pub_aberta.get(rel, ''), re.S) or re.search(r'$', '')).group(0)
        certo(re.search(r'<a href="loja\.html"[^>]*>(?:<span class="rotulo">Loja</span>|Loja)' + ETIQUETA_C + '</a>', nav_b) is not None
              and re.search(r'<a href="loja\.html"[^>]*>(?:<span class="rotulo">Loja</span>|Loja)</a>', nav_a) is not None,
              f'{rel}, {onde}: «Loja» com a etiqueta «Brevemente» (e sem ela com a loja aberta)', nav_b[:200])
    a = pub_aberta.get(rel, '')
    certo(all(x in a for x in ('data-cart-open', 'data-cart-count', 'id="cart"', 'assets/js/cart.js')) and ('assets/js/catalog.js' in a) == catalogo
          and (('id="catalog-grid"' in a and 'id="loja"' in a) == catalogo),
          f'{rel} com a loja aberta: o carrinho no cabeçalho, a gaveta e o cart.js' + (' (e os produtos, com o catálogo)' if catalogo else ' (sem o catálogo)'))
# O início não tem fila de produtos (o Renato, 1 dez: com ela, a página passava dos 3 500 px): com a loja aberta, «Ver a
# loja» na secção Pneus; em «Brevemente», nada.
pneus_de = lambda t: (re.search(r'<section class="seccao pneus".*?</section>', t, re.S) or re.search(r'$', '')).group(0)
certo(re.search(r'<h2 class="seccao__titulo" id="pneus-titulo">Pneus</h2>\s*<a class="ligacao pneus__loja" href="loja\.html">Ver a loja<svg', pneus_de(pub_aberta['index.html'])) is not None
      and 'loja.html' not in pneus_de(pub_breve['index.html']) and not any(x in pub_aberta['index.html'] for x in ('id="catalog-grid"', 'assets/js/catalog.js', 'data-limit')),
      'index.html: sem fila de produtos nem o catálogo; com a loja aberta, «Ver a loja» ao lado do título dos Pneus (em Brevemente, não)', pneus_de(pub_aberta['index.html'])[:400])
certo(main_de(pub_breve['obrigado.html']) == main_de(pub_aberta['obrigado.html']), 'obrigado.html: o conteúdo é o mesmo nos dois estados (serve as encomendas já feitas)')
# O checkout, o obrigado e a 404 não carregam o cart.js: nos dois estados, o cabeçalho da C sem carrinho (e a
# «Loja» no cabeçalho, com a etiqueta em «Brevemente», no lugar do «← Continuar a comprar» de antes).
cab_de = lambda t: (re.search(r'<header class="topo".*?</header>', t, re.S) or re.search(r'$', '')).group(0)
sem_carrinho = {f'{estado} {rel}': [x for x in ('data-cart-open', 'data-cart-count', 'id="cart"', 'assets/js/cart.js') if x in pub[rel]]
                for estado, pub in (('aberta', pub_aberta), ('brevemente', pub_breve)) for rel in ('checkout.html', 'obrigado.html', '404.html')}
certo(not any(sem_carrinho.values()) and all(re.search(r'<a href="/?loja\.html"><span class="rotulo">Loja</span>' + ('' if pub is pub_aberta else ETIQUETA_C) + '</a>', cab_de(pub[rel]))
                                             for pub in (pub_aberta, pub_breve) for rel in ('checkout.html', 'obrigado.html', '404.html')),
      'nem o checkout, nem o obrigado, nem a 404 têm carrinho no cabeçalho (aberta ou em Brevemente); a «Loja» do cabeçalho liga à loja', {k: v for k, v in sem_carrinho.items() if v})
co_a, co_b = pub_aberta['checkout.html'], pub_breve['checkout.html']
certo(all(x in co_a for x in ('id="co-form"', 'id="co-submit"', 'assets/js/checkout.js', 'assets/js/site.js')) and 'assets/js/site.js' in co_b and 'assets/js/checkout.js' not in co_b,
      'checkout.html: com a loja aberta, o formulário e o checkout.js; em Brevemente, só o site.js')
certo(all('assets/js/obrigado.js' in pub['obrigado.html'] and 'assets/js/site.js' in pub['obrigado.html'] for pub in (pub_aberta, pub_breve)),
      'obrigado.html: o obrigado.js e o site.js nos dois estados')
# E os dados do repositório, como estão (hoje, em «Brevemente»).
d_rep = dados(settings=SETTINGS_DO_REPOSITORIO)
aberta_rep = d_rep.loja_aberta
print(f'    (o data/settings.json do repositório: shop.mode = {(SETTINGS_DO_REPOSITORIO.get("shop") or {}).get("mode")!r} → loja {"aberta" if aberta_rep else "em Brevemente"})')
mal = []
for rel in PAGINAS:
    depois = I.injetar_html(HTML[rel], d_rep, rel)
    if I.injetar_html(depois, d_rep, rel) != depois:
        mal.append(f'{rel}: injectar outra vez muda')
    outras_variantes = rel == 'legal/termos.html' or (rel == 'checkout.html' and aberta_rep)
    if not outras_variantes and visivel(sem_jsonld(depois)) != visivel(sem_jsonld(so_o_ramo(HTML[rel], aberta_rep))):
        mal.append(f'{rel}: muda mais do que o ramo da loja')
certo(not mal, 'com os dados do repositório: cada página sai com o ramo da loja que vale e o resto como está escrito, e injectar outra vez dá o mesmo', mal)

# =============================================================================
secao('os atributos e as metas')
A = lambda nome, href='x': injetar(f'<a href="{href}" data-ap-href="{nome}">t</a>')
certo(A('tel') == '<a href="tel:+351935218857" data-ap-href="tel">t</a>', 'tel')
certo(A('tel-2') == '<a href="tel:+351932948572" data-ap-href="tel-2">t</a>', 'tel-2')
certo(A('mailto') == f'<a href="mailto:{SITE["contactos"]["email"]}" data-ap-href="mailto">t</a>', 'mailto')
certo(A('whatsapp-orcamento', 'https://wa.me/1?text=Ol%C3%A1%21') == '<a href="https://wa.me/351935218857?text=Ol%C3%A1%21" data-ap-href="whatsapp-orcamento">t</a>', 'wa.me: muda só o número, a mensagem fica como está escrita')
certo(A('whatsapp', 'https://wa.me/1') == '<a href="https://wa.me/351935218857" data-ap-href="whatsapp">t</a>', 'wa.me sem mensagem')
certo(injetar('<i class="y" data-horario="x" title="z" data-ap-attr="data-horario:horario">').startswith('<i class="y" data-horario="{&quot;seg&quot;:') and injetar('<i class="y" data-horario="x" title="z" data-ap-attr="data-horario:horario">').endswith('" title="z" data-ap-attr="data-horario:horario">'),
      'data-ap-attr: só esse atributo')
certo(A('ral-url') == '<a href="https://www.cniacc.pt" data-ap-href="ral-url">t</a>' and A('livro-reclamacoes') == '<a href="https://www.livroreclamacoes.pt/inicio" data-ap-href="livro-reclamacoes">t</a>', 'ral-url e livro-reclamacoes')
certo(injetar("<a data-ap-href='tel' class=x href='y'>") == "<a data-ap-href='tel' class=x href='tel:+351935218857'>", 'atributo em qualquer ordem e com aspas simples')
certo(injetar('<meta name="ap:whatsapp" content="x" data-ap-meta /><meta name="ap:telefone" content="y" data-ap-meta />') == '<meta name="ap:whatsapp" content="351935218857" data-ap-meta /><meta name="ap:telefone" content="935 218 857" data-ap-meta />', 'as duas metas')
certo(set(I.ATRIBUTOS) == {'tel', 'tel-2', 'whatsapp', 'whatsapp-orcamento', 'mailto', 'facebook', 'ral-url', 'livro-reclamacoes',
                           'como-chegar', 'horario', 'direcoes'}, 'a lista dos atributos é a desta bateria (com os da C: como-chegar, horario e direcoes, na secção «os marcadores da C»)')

# =============================================================================
secao('o escape')
h = copy.deepcopy(SITE)
h['servicos'][0]['titulo'] = 'Pneus <b>"já"</b> </script><!--'
h['servicos'][0]['texto'] = 'Texto & **forte** e *leve*'
h['textos']['topo']['titulo1'] = '<img src=x onerror=alert(1)>'
h['contactos']['facebook'] = 'https://www.facebook.com/a?b=1&c=2'
dh = dados(site=h)
sv = injetar('<!--ap:servicos-lista-->x<!--/ap:servicos-lista-->', dh)
certo('<h2 class="servico__nome">Pneus &lt;b&gt;&quot;já&quot;&lt;/b&gt; &lt;/script&gt;&lt;!--</h2>' in sv, 'um título com etiquetas sai escapado, e «<!--» não abre um comentário')
certo('<p class="servico__frase">Texto &amp; <strong>forte</strong> e <em>leve</em></p>' in sv, 'o & escapa-se e as marcas viram negrito/itálico depois do escape')
certo('&lt;img src=x onerror=alert(1)&gt;' in injetar('<!--ap:capa-titulo-->x<!--/ap:capa-titulo-->', dh), 'uma etiqueta no título do topo não chega a ser etiqueta')
certo('href="https://www.facebook.com/a?b=1&amp;c=2"' in injetar(FB, dh), 'o & de um endereço escapa-se dentro do atributo')
aspas = copy.deepcopy(SITE); aspas['contactos']['facebook'] = 'https://www.facebook.com/a" onclick="x'
certo(falha_de(lambda: dados(site=aspas)) is not None, 'um endereço com aspas não passa (não chega a partir o atributo)')
jh = injetar('<script type="application/ld+json" data-ap-jsonld>{"@graph":[{"@id":"https://x/#business"}]}</script>', dh)
certo('</script><!--' not in jh.split('data-ap-jsonld>')[1].split('</script>')[0] and '\\u003c/script>' in jh, 'JSON-LD: «</script>» num título sai como \\u003c/script> e não fecha o bloco')
certo(jsonld(jh)['@graph'][0]['hasOfferCatalog']['itemListElement'][0]['itemOffered']['name'] == 'Pneus <b>"já"</b> </script><!--', 'e o JSON-LD, lido, diz o título tal e qual')
certo(jsonld(jh)['@graph'][0]['hasOfferCatalog']['itemListElement'][0]['itemOffered']['description'] == 'Texto & forte e leve', 'no JSON-LD as marcas de negrito e itálico saem')

# =============================================================================
secao('o horário')


def horario(dias, nota=''):
    s = copy.deepcopy(SITE)
    s['horario'] = {'dias': {k: dias.get(k, []) for k in I.DIAS}, 'nota': nota}
    return dados(site=s)


def iv(*pares):
    return [{'abre': a, 'fecha': f} for a, f in pares]


# As linhas do horário da C (horario-linhas): dias seguidos juntos, um dia sem horas «Fechado» (e aparece).
H = lambda d: visivel(injetar('<!--ap:horario-linhas-->x<!--/ap:horario-linhas-->', d))
semana = {k: iv(('08:30', '12:30'), ('14:00', '18:00')) for k in ['seg', 'ter', 'qua', 'qui', 'sex']}
dh = horario(semana, 'Fechado nos feriados.')
certo(H(dh) == '<dl class="horario__linhas"><div><dt>Segunda a sexta</dt><dd>8:30–12:30 e 14:00–18:00</dd></div><div><dt>Sábado e domingo</dt><dd>Fechado</dd></div></dl>\n<p class="horario__nota">Fechado nos feriados.</p>',
      'dois períodos, o sábado e o domingo fechados juntos, e a nota por baixo', H(dh))
esp = negocio(injetar('<script type="application/ld+json" data-ap-jsonld>{"@graph":[{"@id":"x#business"}]}</script>', dh))['openingHoursSpecification']
certo(len(esp) == 3 and esp[0]['opens'] == '08:30' and esp[1]['opens'] == '14:00' and esp[2] == {'@type': 'OpeningHoursSpecification', 'dayOfWeek': ['Saturday', 'Sunday'], 'opens': '00:00', 'closes': '00:00'}, 'JSON-LD: um por período, e os dias fechados seguidos juntos com 00:00', json.dumps(esp))
salteado = horario({'seg': iv(('09:00', '19:00')), 'ter': iv(('10:00', '19:00')), 'qua': iv(('09:00', '19:00')), 'sab': iv(('09:00', '13:00'))})
certo(H(salteado) == '<dl class="horario__linhas"><div><dt>Segunda</dt><dd>9:00–19:00</dd></div><div><dt>Terça</dt><dd>10:00–19:00</dd></div><div><dt>Quarta</dt><dd>9:00–19:00</dd></div>'
      '<div><dt>Quinta e sexta</dt><dd>Fechado</dd></div><div><dt>Sábado</dt><dd>9:00–13:00</dd></div><div><dt>Domingo</dt><dd>Fechado</dd></div></dl>',
      'só se juntam dias SEGUIDOS com as mesmas horas; um dia sozinho leva o nome inteiro', H(salteado))
certo(H(horario({'sab': iv(('09:00', '13:00')), 'dom': iv(('09:00', '13:00'))})) == '<dl class="horario__linhas"><div><dt>Segunda a sexta</dt><dd>Fechado</dd></div><div><dt>Sábado e domingo</dt><dd>9:00–13:00</dd></div></dl>',
      'dois dias seguidos: «Sábado e domingo»')
certo(H(horario({'seg': iv(('14:00', '18:00'), ('09:00', '12:00'))})) == '<dl class="horario__linhas"><div><dt>Segunda</dt><dd>9:00–12:00 e 14:00–18:00</dd></div><div><dt>Terça a domingo</dt><dd>Fechado</dd></div></dl>',
      'os períodos saem por ordem, mesmo gravados ao contrário')

# =============================================================================
secao('os prazos e o registo')
P = lambda s: visivel(injetar('<!--ap:prazo-entrega-->x<!--/ap:prazo-entrega-->|<!--ap:prazo-maximo-->x<!--/ap:prazo-maximo-->', dados(settings=s)))
sp = copy.deepcopy(SETTINGS); sp['delivery'].update(estimate_min_days=3, estimate_max_days=7, max_days=20)
certo(P(sp) == '3 a 7 dias úteis|20 dias', 'prazos mudados')
sp['delivery'].update(estimate_min_days=1, estimate_max_days=1, max_days=1)
certo(P(sp) == '1 dia útil|1 dia', 'um dia: no singular')
e2 = copy.deepcopy(EMPRESA); e2.update(capital_social=5000, conservatoria='Conservatória do Registo Comercial de Ovar')
certo(visivel(injetar('NIF 1.<!--ap:registo-->x<!--/ap:registo--> Sede', dados(empresa=e2))) == 'NIF 1. Capital social: 5000,00 €. Matriculada na Conservatória do Registo Comercial de Ovar. Sede', 'registo (CSC art. 171.º): capital social e conservatória, quando preenchidos')
certo(visivel(injetar('NIF 1.<!--ap:registo-->x<!--/ap:registo--> Sede')) == 'NIF 1. Sede', 'registo: vazios, não se escreve nada')

# Achados L6-06/L7-02: o resumo do checkout.html não tinha marcadores — sem o
# settings.json no browser, dizia os valores escritos à mão.
spc = copy.deepcopy(SETTINGS); spc['delivery'].update(estimate_min_days=3, estimate_max_days=7, max_days=20); spc['returns']['return_cost_eur'] = 6.5
co = visivel(I.injetar_html(HTML['checkout.html'], dados(settings=spc), 'checkout.html'))
certo('Entrega em <span id="recap-prazo">3 a 7 dias úteis</span>, nunca mais de <span id="recap-max">20 dias</span>.' in co
      and 'no valor de 6,50 €.</span>' in co and 'suportados pela loja' not in co,
      'checkout.html: o resumo (prazos e devolução) sai escrito pela publicação, como nos Termos')
co0 = visivel(I.injetar_html(HTML['checkout.html'], dados(), 'checkout.html'))
certo('nunca mais de <span id="recap-max">30 dias</span>.' in co0 and '<span id="recap-devolucao">os custos de devolução são suportados pela loja.</span>' in co0,
      '   e com os valores de hoje diz o mesmo de sempre')

# Achado L6-04: a justificação da RAL tinha «sediado em Ovar» escrito à mão, ao
# lado da morada e da entidade que o dono muda sozinho.
emp_feira = copy.deepcopy(EMPRESA)
emp_feira['morada'].update(rua='Rua da Feira, 10', cp='4520-200', localidade='Santa Maria da Feira', concelho='Santa Maria da Feira')
emp_feira['ral'] = {'nome': 'CICAP — Centro de Informação de Consumo e Arbitragem do Porto', 'url': 'https://www.cicap.pt'}
# O texto dos Termos (o <article>): a frase do rodapé é um texto do painel (Contactos e empresa › Rodapé), não da morada.
termos_feira = re.search(r'<article\b.*?</article>', visivel(I.injetar_html(HTML['legal/termos.html'], dados(empresa=emp_feira), 'legal/termos.html')), re.S).group(0)
certo('Ovar' not in termos_feira and 'CICAP' in termos_feira and '4520-200 Santa Maria da Feira' in termos_feira,
      'Termos: a sede muda para Santa Maria da Feira e a RAL para o CICAP — nenhum «Ovar» escrito à mão fica a justificar a entidade',
      [l for l in termos_feira.split('\n') if 'Ovar' in l][:2])

# =============================================================================
secao('«Última atualização» das páginas legais (achado L6-11)')
ATU = '<p>Última atualização: <!--ap:atualizacao-->julho de 2026<!--/ap:atualizacao--></p>'
d_atu = dados(); d_atu.mudancas = {'pagina.html': '2026-10-01'}
certo(visivel(injetar(ATU)) == '<p>Última atualização: julho de 2026</p>', 'sem mudanças nos dados: fica a data escrita')
uma = injetar(ATU, d_atu)
certo(visivel(uma) == '<p>Última atualização: outubro de 2026</p>' and injetar(uma, d_atu) == uma, 'os dados mudaram o que a página diz em outubro: «outubro de 2026» (e injectar outra vez dá o mesmo)')
d_atu.mudancas = {'pagina.html': '2026-05-03'}
certo(visivel(injetar(ATU, d_atu)) == '<p>Última atualização: julho de 2026</p>', 'uma mudança dos dados anterior ao texto escrito não puxa a data para trás')
msg = falha_de(lambda: injetar('<!--ap:atualizacao-->ontem<!--/ap:atualizacao-->'))
certo(msg is not None and 'julho de 2026' in msg, 'uma data que não se percebe pára, e diz o formato', msg or '')

# O histórico do git: um repositório de ensaio com os commits dos dados.
with tempfile.TemporaryDirectory() as tmp:
    rep = Path(tmp)
    ambiente = {'GIT_CONFIG_GLOBAL': '/dev/null', 'GIT_CONFIG_SYSTEM': '/dev/null', 'HOME': tmp, 'PATH': __import__('os').environ['PATH']}
    def git(*a, data=None):
        env = dict(ambiente)
        if data:
            env.update(GIT_AUTHOR_DATE=f'{data}T12:00:00+00:00', GIT_COMMITTER_DATE=f'{data}T12:00:00+00:00')
        return subprocess.run(['git', '-C', tmp, '-c', 'user.name=Ensaio', '-c', 'user.email=ensaio@exemplo.pt', *a], capture_output=True, text=True, env=env, check=True).stdout
    def gravar(data, site=SITE, empresa=EMPRESA, settings=SETTINGS, outro=None):
        (rep / 'data').mkdir(exist_ok=True)
        for nome, v in (('site', site), ('empresa', empresa), ('settings', settings)):
            (rep / 'data' / f'{nome}.json').write_text(json.dumps(v, ensure_ascii=False, indent=2), encoding='utf-8')
        if outro:
            (rep / 'outro.txt').write_text(outro, encoding='utf-8')
        git('add', '-A'); git('commit', '-q', '-m', f'dados {data}', data=data)
    git('init', '-q')
    (rep / 'outro.txt').write_text('antes dos dados', encoding='utf-8'); git('add', '-A'); git('commit', '-q', '-m', 'antes', data='2026-07-01')
    gravar('2026-09-30')                                                                  # o A2: os dados de hoje
    s2 = copy.deepcopy(SITE); s2['servicos'][0]['texto'] = 'Outro texto do serviço.'
    gravar('2026-10-05', site=s2)                                                         # muda um serviço: os Termos não o dizem
    st3 = copy.deepcopy(SETTINGS); st3['returns']['return_cost_eur'] = 6.5
    gravar('2026-11-10', site=s2, settings=st3)                                           # a devolução: os Termos mudam
    gravar('2026-12-01', site=s2, settings=st3, outro='só outro ficheiro')               # não toca nos dados
    st5 = copy.deepcopy(st3); st5['payment']['mode'] = 'reserva'
    gravar('2027-01-15', site=s2, settings=st5)                                           # o interruptor: os Termos não o dizem
    legais = {rel: HTML[rel] for rel in ('legal/termos.html', 'legal/privacidade.html', 'legal/cookies.html')}
    datas = I.datas_das_mudancas(legais, rep)
    certo(datas.get('legal/termos.html') == '2026-11-10', 'Termos: a data é a do commit que mudou o que eles dizem (a devolução), e não a do último commit dos dados', datas)
    certo('legal/privacidade.html' not in datas and 'legal/cookies.html' not in datas, '   a Privacidade e os Cookies não mudaram de conteúdo: fica a data escrita', datas)
    e6 = copy.deepcopy(EMPRESA); e6['denominacao'] = 'Rodas & Filhos, Lda.'
    gravar('2027-02-20', site=s2, empresa=e6, settings=st5)
    datas = I.datas_das_mudancas(legais, rep)
    certo(datas.get('legal/privacidade.html') == '2027-02-20' and datas.get('legal/termos.html') == '2027-02-20', '   a denominação muda: mudam os Termos e a Privacidade', datas)
    termos = visivel(I.injetar_html(HTML['legal/termos.html'], (lambda d: (setattr(d, 'mudancas', datas), d)[1])(dados(empresa=e6)), 'legal/termos.html'))
    certo('Última atualização: fevereiro de 2027' in termos, '   e os Termos publicados dizem «fevereiro de 2027»')
    certo(I.datas_das_mudancas(legais, rep / 'nao-existe') == {}, 'sem repositório (o ensaio do painel, uma cópia): nenhuma data, vale a escrita')
    sub = rep / 'copia'; sub.mkdir()
    certo(I.datas_das_mudancas(legais, sub) == {}, '   e uma cópia DENTRO de outro repositório não lê o histórico do outro')

# =============================================================================
secao('o geo e o mapa inválidos ficam de fora (para a guarda são só aviso)')
JL = '<script type="application/ld+json" data-ap-jsonld>{"@graph":[{"@id":"x#business","geo":{"latitude":1},"hasMap":"y"}]}</script>'
certo('geo' in negocio(injetar(JL)) and negocio(injetar(JL))['hasMap'] == EMPRESA['mapa'], 'válidos: entram')
for desc, mudar in [('coordenadas como texto', lambda e: e.update(geo={'lat': 'norte', 'lng': 1})), ('latitude 200', lambda e: e.update(geo={'lat': 200, 'lng': 1})),
                    ('sem coordenadas', lambda e: e.pop('geo')), ('mapa sem https', lambda e: e.update(mapa='http://maps.app.goo.gl/x')), ('sem mapa', lambda e: e.pop('mapa'))]:
    e3 = copy.deepcopy(EMPRESA); mudar(e3)
    msg = falha_de(lambda: injetar(JL, dados(empresa=e3)))
    n = negocio(injetar(JL, dados(empresa=e3))) if msg is None else {}
    chave = 'geo' if 'coord' in desc or 'latitude' in desc else 'hasMap'
    certo(msg is None and chave not in n, f'{desc}: publica, e «{chave}» sai do JSON-LD', msg or '')

# =============================================================================
secao('o «vazio» e o «espaço» são os do JavaScript (o regras.mjs decide com eles)')
# Achado L3-01: o painel e a guarda (trim() e \s do JavaScript) aceitavam
# valores que aqui (strip() e \s do Python) paravam a publicação inteira.
# O injector tem de ser IGUAL OU MAIS LARGO do que as regras.
def sem_falha(desc, f, extra=lambda r: True):
    try:
        r = f()
    except I.Falha as e:
        certo(False, desc, f'parou: {e}')
        return None
    certo(extra(r), desc, repr(r)[:200])
    return r


s_feff = copy.deepcopy(SITE); s_feff['contactos']['telefone2'] = '\ufeff'
sem_falha('segundo telefone que é só U+FEFF: está vazio (como para o trim() do painel), e não é um telefone mal escrito',
          lambda: dados(site=s_feff), lambda d: d.telefone2 == '')
s_fb = copy.deepcopy(SITE); s_fb['contactos']['facebook'] = '\ufeff'
sem_falha('Facebook que é só U+FEFF: está vazio, e a ligação sai', lambda: visivel(injetar(FB, dados(site=s_fb))), lambda h: 'facebook' not in h.lower())
s_85 = copy.deepcopy(SITE); s_85['servicos'][0]['texto'] = '\u0085'
sem_falha('texto de serviço que é só U+0085: não está vazio para o trim() do painel, e aqui também não (as regras recusam-no antes)',
          lambda: dados(site=s_85))
s_1c = copy.deepcopy(SITE); s_1c['textos']['rodape']['frase'] = '\u001c'
sem_falha('frase que é só U+001C: idem', lambda: injetar('<!--ap:rodape-frase-->x<!--/ap:rodape-frase-->', dados(site=s_1c)))
s_url = copy.deepcopy(SITE); s_url['contactos']['facebook'] = 'https://www.facebook.com/a\u001fb'
sem_falha('Facebook com U+001F lá dentro: o \\s do JavaScript não o apanha, e o daqui também não', lambda: dados(site=s_url), lambda d: d.facebook.endswith('a\u001fb'))
s_tel = copy.deepcopy(SITE); s_tel['contactos']['telefone'] = '\ufeff935 218 857\u3000'
sem_falha('telefone com U+FEFF e U+3000 nas pontas: tirados, como faz o trim()', lambda: dados(site=s_tel), lambda d: d.telefone == '935 218 857')
s_85p = copy.deepcopy(SITE); s_85p['contactos']['telefone'] = '935 218 857\u0085'
certo(falha_de(lambda: dados(site=s_85p)) is not None, 'mas um telefone com U+0085 no fim continua mal escrito (o trim() do painel também não o tira)')
e_dist = copy.deepcopy(EMPRESA); e_dist['morada']['distrito'] = 5
r = sem_falha('distrito que não é texto (para a guarda é só aviso): publica, e sai do JSON-LD',
              lambda: negocio(injetar(JL, dados(empresa=e_dist))), lambda n: 'addressRegion' not in n['address'])
st_f = copy.deepcopy(SETTINGS); st_f['delivery'].update(estimate_min_days=2.0, estimate_max_days=5.0, max_days=30.0)
sem_falha('prazos escritos 2.0, 5.0 e 30.0 (o JSON.parse do JavaScript lê inteiros): publica, e diz «2 a 5 dias úteis»',
          lambda: visivel(injetar('<!--ap:prazo-entrega-->x<!--/ap:prazo-entrega-->|<!--ap:prazo-maximo-->x<!--/ap:prazo-maximo-->', dados(settings=st_f))),
          lambda h: h == '2 a 5 dias úteis|30 dias')
st_q = copy.deepcopy(SETTINGS); st_q['delivery'].update(estimate_min_days=2.5)
certo(falha_de(lambda: dados(settings=st_q)) is not None, 'mas 2.5 continua a não ser um prazo')
e_ral = copy.deepcopy(EMPRESA); e_ral['ral']['url'] = 'https://ex\u2100mple.pt'
msg = falha_de(lambda: injetar('<!--ap:ral-->x<!--/ap:ral-->', dados(empresa=e_ral)))
certo(msg is None or '* sem par' not in msg, 'um endereço que o urlsplit recusa (ValueError) não passa por «um * sem par»', msg or '')

# Achado L8-02: um Facebook sem «facebook.com» em minúsculas ficava duas vezes
# no sameAs à segunda injecção, e a prova de idempotência parava a publicação.
for fbx in ('https://www.Facebook.com/ArmazemDosPneus', 'https://fb.me/armazemdospneus', 'https://www.instagram.com/armazemdospneus'):
    sfb = copy.deepcopy(SITE); sfb['contactos']['facebook'] = fbx
    d_fb = dados(site=sfb)
    uma = I.injetar_html(HTML['index.html'], d_fb, 'index.html')
    duas = I.injetar_html(uma, d_fb, 'index.html')
    same = negocio(uma).get('sameAs') or []
    certo(duas == uma and same.count(fbx) == 1 and not any('facebook.com/armazem.dospeneus' in x for x in same),
          f'Facebook «{fbx}»: injectar duas vezes dá o mesmo, e o sameAs tem-no uma vez (e já não o antigo)', repr(same))

# =============================================================================
secao('as falhas: cada uma pára, e diz onde se corrige')
S = lambda f: (lambda s: (f(s), s)[1])(copy.deepcopy(SITE))
Emp = lambda f: (lambda e: (f(e), e)[1])(copy.deepcopy(EMPRESA))
Set = lambda f: (lambda s: (f(s), s)[1])(copy.deepcopy(SETTINGS))
FALHAS_DADOS = [
    ('sem telefone', dict(site=S(lambda s: s['contactos'].pop('telefone'))), 'Contactos e empresa › Telefones e WhatsApp'),
    ('telefone com letras', dict(site=S(lambda s: s['contactos'].update(telefone='93x 218 857'))), 'Contactos e empresa › Telefones e WhatsApp'),
    ('WhatsApp com +', dict(site=S(lambda s: s['contactos'].update(whatsapp='+351935218857'))), 'Contactos e empresa › Telefones e WhatsApp'),
    ('WhatsApp sem o 351 (o wa.me lia +91, a Índia)', dict(site=S(lambda s: s['contactos'].update(whatsapp='912345678'))), 'Contactos e empresa › Telefones e WhatsApp'),
    ('WhatsApp com 00351', dict(site=S(lambda s: s['contactos'].update(whatsapp='00351912345678'))), 'Contactos e empresa › Telefones e WhatsApp'),
    ('email sem @', dict(site=S(lambda s: s['contactos'].update(email='loja'))), 'Contactos e empresa › Email e redes'),
    ('Facebook sem https', dict(site=S(lambda s: s['contactos'].update(facebook='http://facebook.com/x'))), 'Contactos e empresa › Email e redes'),
    ('sem a nota da chamada', dict(site=S(lambda s: s['contactos'].update(nota_chamada=''))), 'Contactos e empresa › Telefones e WhatsApp'),
    ('hora 9:00', dict(site=S(lambda s: s['horario']['dias'].update(seg=[{'abre': '9:00', 'fecha': '19:00'}]))), 'Contactos e empresa › Horário'),
    ('abre depois de fechar', dict(site=S(lambda s: s['horario']['dias'].update(seg=[{'abre': '19:00', 'fecha': '09:00'}]))), 'Contactos e empresa › Horário'),
    ('períodos sobrepostos', dict(site=S(lambda s: s['horario']['dias'].update(seg=iv(('09:00', '14:00'), ('13:00', '19:00'))))), 'Contactos e empresa › Horário'),
    ('um dia em falta', dict(site=S(lambda s: s['horario']['dias'].pop('qua'))), 'Contactos e empresa › Horário'),
    ('serviço com um desenho que não existe', dict(site=S(lambda s: s['servicos'][0].update(icone='foguete'))), 'Serviços'),
    ('nenhum serviço', dict(site=S(lambda s: s.update(servicos=[]))), 'Serviços'),
    ('sem o título do topo', dict(site=S(lambda s: s['textos']['topo'].pop('titulo2'))), 'Página inicial › Capa'),
    ('marcas com um nome vazio', dict(site=S(lambda s: s['marcas'].append(' '))), 'Página inicial › Marcas'),
    ('sem a frase do rodapé', dict(site=S(lambda s: s['textos']['rodape'].update(frase=''))), 'Contactos e empresa › Rodapé'),
    ('NIF com 8 algarismos', dict(empresa=Emp(lambda e: e.update(nif='51632495'))), 'Contactos e empresa › A empresa'),
    ('código postal sem hífen', dict(empresa=Emp(lambda e: e['morada'].update(cp='3885183'))), 'Contactos e empresa › Morada'),
    ('sem rua', dict(empresa=Emp(lambda e: e['morada'].pop('rua'))), 'Contactos e empresa › Morada'),
    ('RAL sem https', dict(empresa=Emp(lambda e: e['ral'].update(url='www.cniacc.pt'))), 'Contactos e empresa › Reclamações'),
    ('capital social negativo', dict(empresa=Emp(lambda e: e.update(capital_social=-1))), 'Contactos e empresa › A empresa'),
    ('prazo máximo de 31 dias', dict(settings=Set(lambda s: s['delivery'].update(max_days=31))), 'Loja online › Prazos e devoluções'),
    ('estimativa ao contrário', dict(settings=Set(lambda s: s['delivery'].update(estimate_min_days=9))), 'Loja online › Prazos e devoluções'),
    ('custo de devolução como texto', dict(settings=Set(lambda s: s['returns'].update(return_cost_eur='5'))), 'Loja online › Prazos e devoluções'),
]
for desc, kw, ecra in FALHAS_DADOS:
    msg = falha_de(lambda: site_publicado(**kw))   # o caminho inteiro: ler os dados e escrever as páginas
    certo(msg is not None and f'«{ecra}»' in msg, f'{desc} → pára, e diz «{ecra}»', msg or 'não parou')
negrito = copy.deepcopy(SITE); negrito['textos']['sobre']['paragrafos'][0] = 'No **Armazém dos Pneus encontra'
msg = falha_de(lambda: injetar('<!--ap:visita-frase-->x<!--/ap:visita-frase-->', dados(site=negrito)))
certo(msg is not None and '*' in msg and '«Página inicial › Visite-nos»' in msg, 'um ** sem par pára, e diz onde (a gaveta do painel onde se corrige)', msg or 'não parou')
FALHAS_PAGINA = [
    ('marcador desconhecido', '<!--ap:telefonee-->x<!--/ap:telefonee-->', 'não existe'),
    ('aberto sem fecho', '<p><!--ap:telefone-->x</p>', 'abre e não fecha'),
    ('fecho sem abertura', 'x<!--/ap:telefone-->', 'fecha sem ter aberto'),
    ('fecho trocado', '<!--ap:telefone-->x<!--/ap:email-->', 'fecha sem ter aberto'),
    ('«senão» fora de uma variante', '<!--ap:telefone-->x<!--ap:telefone senao-->y<!--/ap:telefone-->', 'fora de sítio'),
    ('dois «senão»', '<!--ap:portes se=a-combinar-->a<!--ap:portes senao-->b<!--ap:portes senao-->c<!--/ap:portes-->', 'fora de sítio'),
    ('condição errada', '<!--ap:portes se=sempre-->a<!--/ap:portes-->', 'tem de ser «se=a-combinar»'),
    ('variante sem condição', '<!--ap:facebook-->a<!--/ap:facebook-->', 'é uma variante'),
    ('condição num texto', '<!--ap:telefone se=existe-->a<!--/ap:telefone-->', 'não é uma variante'),
    ('marcador dentro de um texto', '<!--ap:morada-linha--><!--ap:nif-->1<!--/ap:nif--><!--/ap:morada-linha-->', 'trocado por inteiro'),
    ('atributo desconhecido', '<a href="x" data-ap-href="twitter">', 'não existe'),
    ('atributo sem o href', '<a data-ap-href="tel">', 'não tem o atributo «href»'),
    ('data-ap-attr sem alvo', '<b data-ap-attr="horario">', 'não existe'),
    ('wa.me numa ligação que não é do WhatsApp', '<a href="tel:1" data-ap-href="whatsapp-orcamento">', 'não é do WhatsApp'),
    ('meta desconhecida', '<meta name="ap:fax" content="1" data-ap-meta>', 'não existe'),
    ('JSON-LD ilegível', '<script type="application/ld+json" data-ap-jsonld>{x</script>', 'não se lêem'),
    ('JSON-LD sem o #business', '<script type="application/ld+json" data-ap-jsonld>{"@id":"x"}</script>', '«#business»'),
]
for desc, html, pedaco in FALHAS_PAGINA:
    msg = falha_de(lambda: injetar(html))
    certo(msg is not None and pedaco in msg and 'Só o Renato' in msg and 'linha 1' in msg, f'{desc} → pára, com a linha', msg or 'não parou')
msg = falha_de(lambda: injetar(FB.replace('<!--ap:facebook se=existe-->', '').replace('<!--/ap:facebook-->', ''), dados(site=sem_fb)))
certo(msg is not None and 'Facebook' in msg, 'uma ligação ao Facebook fora da variante, com o Facebook vazio: pára', msg or 'não parou')

# =============================================================================
secao('o caminho do cliente: cada campo mudado, sobre as páginas verdadeiras')
HOJE = site_publicado()


# O mapa dos Contactos é um desenho da rua com os dados do OpenStreetMap (o scripts/mapa.mjs redesenha-o), e não um
# texto do painel: o nome da rua que lá se lê não conta para «o antigo desapareceu».
sem_desenho_do_mapa = lambda t: re.sub(r'<svg class="mapa-c__desenho".*?</svg>', '', t, flags=re.S)


def muda(desc, novo_aparece, antigo_some, site=None, empresa=None, settings=None, minimo=1, excepto=()):
    pub = site_publicado(site, empresa, settings)
    n_novo = em_todas(pub, novo_aparece)
    restos = {rel: sem_desenho_do_mapa(t).count(antigo_some) for rel, t in pub.items() if antigo_some in sem_desenho_do_mapa(t) and rel not in excepto}
    antes = em_todas(HOJE, antigo_some)
    certo(n_novo >= minimo and not restos and antes > 0,
          f'{desc}: «{novo_aparece}» aparece {n_novo}×, e o antigo (estava {antes}×) desapareceu de todas as páginas',
          f'novo {n_novo}×; o antigo ainda em {restos}')
    return pub


c = lambda f: (lambda s: (f(s), s)[1])(copy.deepcopy(SITE))
e_ = lambda f: (lambda e: (f(e), e)[1])(copy.deepcopy(EMPRESA))
pub = muda('telefone', '912 345 678', 'tel:+351935218857', site=c(lambda s: s['contactos'].update(telefone='912 345 678')), minimo=30)
certo(em_todas(pub, 'tel:+351912345678') == em_todas(HOJE, 'tel:+351935218857'), '   e cada ligação tel: passou para o número novo')
certo(all(t.count('935 218 857') == 0 for t in pub.values()), '   e o 935 218 857 não fica em página nenhuma (o WhatsApp não mostra o número)',
      {rel: t.count('935 218 857') for rel, t in pub.items() if '935 218 857' in t})
certo(negocio(pub['index.html'])['telephone'] == '+351912345678', '   e o JSON-LD diz o número novo')
pub = muda('segundo telefone vazio', 'tel:+351935218857', '932 948 572', site=c(lambda s: s['contactos'].pop('telefone2')), minimo=14)
pub = muda('WhatsApp', 'https://wa.me/351912000111', 'wa.me/351935218857', site=c(lambda s: s['contactos'].update(whatsapp='351912000111')), minimo=25)
certo(all('content="351912000111"' in t for t in pub.values()), '   e a meta ap:whatsapp de cada página também (todas: a do Pages CMS, sem metas, saiu)')
pub = muda('email', 'loja@exemplo.pt', SITE['contactos']['email'], site=c(lambda s: s['contactos'].update(email='loja@exemplo.pt')), minimo=14)
certo(em_todas(pub, 'mailto:loja@exemplo.pt') == em_todas(HOJE, 'mailto:' + SITE['contactos']['email']), '   e cada mailto:')
muda('nota da chamada', '(Chamada para a rede fixa nacional)', 'rede móvel', site=c(lambda s: s['contactos'].update(nota_chamada='(Chamada para a rede fixa nacional)')), minimo=19)
pub = muda('Facebook vazio', 'rodape__frase', 'facebook.com/armazem', site=c(lambda s: s['contactos'].update(facebook='')), minimo=11)
certo('sameAs' not in negocio(pub['index.html']), '   e o sameAs sai do JSON-LD')
muda('Facebook mudado', 'https://www.facebook.com/outra.pagina/', 'facebook.com/armazem', site=c(lambda s: s['contactos'].update(facebook='https://www.facebook.com/outra.pagina/')), minimo=12)
pub = muda('rua', 'Rua Nova, 12', 'Travessa do Navega', empresa=e_(lambda e: e['morada'].update(rua='Rua Nova, 12')), minimo=9)
certo(em_todas(pub, 'Navega%20436') == 0 and negocio(pub['index.html'])['address']['streetAddress'] == 'Rua Nova, 12', '   nenhuma ligação procura a rua antiga, e o JSON-LD diz a rua nova')
# Sem o mapa do painel nem as coordenadas, «Como chegar» (o início e os Contactos) vai pela morada: a nova.
pub = site_publicado(empresa=e_(lambda e: (e['morada'].update(rua='Rua Nova, 12'), e.pop('mapa', None), e.pop('geo', None))))
certo('query=Rua%20Nova%2012%2C%203885-183' in pub['index.html'] and 'destination=Rua%20Nova%2012%2C%203885-183' in pub['contactos.html'] and em_todas(pub, 'Navega%20436') == 0,
      '   sem o mapa do painel nem as coordenadas, «Como chegar» procura a rua nova (no início e nos Contactos)')
pub = muda('código postal', '4000-123', '3885-183', empresa=e_(lambda e: e['morada'].update(cp='4000-123')), minimo=8)
pub = muda('localidade e concelho iguais', '4000-123 Porto<', '3885-183', empresa=e_(lambda e: e['morada'].update(cp='4000-123', localidade='Porto', concelho='Porto')), minimo=5)
certo('Porto, Porto' not in ''.join(pub.values()), '   «Porto, Porto» não se repete: o concelho só aparece quando é outro')
certo('Motivar &amp; Lucrar, Unipessoal, Lda. · NIF 516324950 · Travessa do Navega, 436 F, 3885-183 Arada, Ovar' in HOJE.get('contactos.html', ''),
      'Contactos: a identificação da empresa (denominação, NIF e morada), que saiu do rodapé')
pub = muda('NIF', '500000000', '516324950', empresa=e_(lambda e: e.update(nif='500000000')), minimo=5)
certo('NIF 500000000' in pub.get('contactos.html', ''), '   e nos Contactos')
pub = muda('denominação', 'Outra Empresa, Lda.', 'Motivar', empresa=e_(lambda e: e.update(denominacao='Outra Empresa, Lda.')), minimo=6)
certo('<p class="empresa">Outra Empresa, Lda. · NIF' in pub.get('contactos.html', ''), '   e nos Contactos')
pub = muda('nome', 'Pneus do Norte', '«Armazém dos Pneus»', empresa=e_(lambda e: e.update(nome='Pneus do Norte')), minimo=15)
# Grupo 1 da auditoria legal (22 out 2026): os Termos listam os centros RAL de
# todo o país (biblioteca legal-comum, ralHtml de âmbito nacional) e já não só
# o da sede; a entidade do empresa.json deixou de ir para as páginas.
pub = site_publicado(empresa=e_(lambda e: e.update(ral={'nome': 'Centro de Arbitragem X', 'url': 'https://www.x.pt/'})))
certo('Centro de Arbitragem X' not in ''.join(pub.values()) and all(x in pub['legal/termos.html'] for x in ('CNIACC', 'CICAP', 'CACCL', 'CIAB', 'TRIAVE', 'CIMARA')),
      'RAL: os Termos listam os centros de todo o país, e a entidade do empresa.json já não vai para as páginas')
muda('Livro de Reclamações', 'https://www.livroreclamacoes.pt/novo', 'href="https://www.livroreclamacoes.pt/inicio"', empresa=e_(lambda e: e.update(livro_reclamacoes='https://www.livroreclamacoes.pt/novo')), minimo=12)
pub = site_publicado(empresa=e_(lambda e: e.update(capital_social=5000, conservatoria='Conservatória do Registo Comercial de Ovar')))
certo('NIF 516324950. Capital social: 5000,00 €. Matriculada na Conservatória do Registo Comercial de Ovar. Sede:' in pub['legal/termos.html'], 'capital social e conservatória: entram na identificação dos Termos')
pub = muda('horário', '<dd>8:30–12:30 e 14:00–18:00</dd>', '<dd>9:00–19:00</dd>', site=c(lambda s: s['horario']['dias'].update({k: iv(('08:30', '12:30'), ('14:00', '18:00')) for k in ['seg', 'ter', 'qua', 'qui', 'sex']})), minimo=2)
certo(negocio(pub['index.html'])['openingHoursSpecification'][0]['opens'] == '08:30', '   e o JSON-LD diz o horário novo')
certo('&quot;08:30&quot;' in (re.search(r'data-horario="[^"]*"', pub.get('contactos.html', '')) or re.search(r'$', '')).group(0) and '<dd>8:30–12:30 e 14:00–18:00</dd>' in pub.get('contactos.html', ''),
      '   e os Contactos: as linhas («8:30–12:30 e 14:00–18:00») e o data-horario do «Aberto agora»')
novo_servico = {'id': 'diagnostico', 'titulo': 'Diagnóstico', 'texto': 'Diagnóstico **eletrónico** multimarca.', 'icone': 'generico'}
pub = muda('serviços: tirar um e pôr outro', '<h2 class="servico__nome">Diagnóstico</h2><p class="servico__frase">Diagnóstico <strong>eletrónico</strong> multimarca.</p>', 'Embraiagem', site=c(lambda s: s.update(servicos=[x for x in s['servicos'] if x['id'] != 'embraiagem'] + [novo_servico])))
certo(I.icone_c('generico') in pub['index.html'] and I.icone_c('generico') in pub['servicos.html'] and [x['itemOffered']['name'] for x in negocio(pub['index.html'])['hasOfferCatalog']['itemListElement']][-1] == 'Diagnóstico', '   com o desenho genérico, e no JSON-LD')
certo('<option>Diagnóstico</option>' in pub['contactos.html'] and '<a href="servicos.html#servico-diagnostico">' in pub['index.html'] and '<li id="servico-diagnostico">' in pub['servicos.html'],
      '   no «O que precisa?» dos Contactos, e a grelha do início leva à âncora dele na página Serviços')
pub = muda('marcas: mais a Achilles', '<li>Achilles</li>', '<li>Lassa</li></ul>', site=c(lambda s: s['marcas'].append('Achilles')), minimo=4)
certo(pub['index.html'].count('<li>Achilles</li>') == 4, '   e a Achilles entra nas quatro voltas da faixa (no fim de cada uma)')
for desc, caminho in [('topo › sobretítulo', ('topo', 'sobretitulo')), ('topo › 1.ª linha do título', ('topo', 'titulo1')), ('topo › frase', ('topo', 'frase')),
                      ('serviços › frase', ('servicos', 'frase')), ('Sobre › título', ('sobre', 'titulo')),
                      ('contactos › frase', ('contactos', 'frase')), ('rodapé › frase', ('rodape', 'frase'))]:
    antigo = I.com_marcas(SITE['textos'][caminho[0]][caminho[1]])
    if caminho == ('topo', 'sobretitulo'):   # a capa escreve-o aos grupos (um por «·»): o último grupo
        antigo = f'<span class="sobre__grupo">{I.escapar_c(SITE["textos"]["topo"]["sobretitulo"].split("·")[-1].strip())}</span>'
    muda(desc, f'Texto novo de ensaio ({desc})', antigo, site=c(lambda s: s['textos'][caminho[0]].update({caminho[1]: f'Texto novo de ensaio ({desc})'})))
for k in ('novos', 'seminovos'):
    muda(f'pneus › {k}', f'Linha de ensaio dos {k}', I.com_marcas(SITE['textos']['pneus'][k], aspas=True), site=c(lambda s: s['textos']['pneus'].update({k: f'Linha de ensaio dos {k}'})))
muda('Sobre › parágrafos', '<p class="visita__frase">Um parágrafo só.</p>', I.com_marcas(SITE['textos']['sobre']['paragrafos'][0], aspas=True), site=c(lambda s: s['textos']['sobre'].update(paragrafos=['Um parágrafo só.'])))
muda('Sobre › pontos', 'Ponto de ensaio', I.com_marcas(SITE['textos']['sobre']['pontos'][0], aspas=True), site=c(lambda s: s['textos']['sobre'].update(pontos=['Ponto de ensaio'])))
# FR5: um painel antigo ainda aberto grava a frase em destaque e os destaques do topo (que saíram do site): a publicação
# segue, e nenhuma página os mostra (as páginas saem iguais às de hoje).
pub_antigo = site_publicado(site=c(lambda s: s['textos']['topo'].update(frase_destaque='Destaque de um painel antigo', destaques=['Etiqueta de um painel antigo'])))
certo(pub_antigo == site_publicado() and not any(x in t for t in pub_antigo.values() for x in ('Destaque de um painel antigo', 'Etiqueta de um painel antigo')),
      'FR5: a frase em destaque e os destaques de um painel antigo: publica, e nenhuma página os mostra')
st = lambda f: (lambda s: (f(s), s)[1])(copy.deepcopy(SETTINGS))
# O checkout.html fica de fora: lá, estes três textos são escritos pelo
# checkout.js a partir do mesmo settings.json, ao abrir (o formulário está
# escondido sem JavaScript). Conferido no browser.
NO_CHECKOUT = ('checkout.html',)
muda('Termos: portes cobrados', 'segundo a tabela apresentada no checkout', 'não estão incluídos', settings=st(lambda s: s['shipping'].update(quote_later=False)), excepto=NO_CHECKOUT)
muda('Termos: devolução a cargo do cliente', '<strong>suportados pelo cliente</strong>, no valor de <strong>6,50 €</strong>', 'suportados pela loja', settings=st(lambda s: s['returns'].update(return_cost_eur=6.5)), excepto=NO_CHECKOUT)
pub = muda('Termos: prazos', 'a estimativa é de 3 a 7 dias úteis', '2 a 5 dias úteis', settings=st(lambda s: s['delivery'].update(estimate_min_days=3, estimate_max_days=7, max_days=20)), excepto=NO_CHECKOUT)
certo('excede <strong>20 dias</strong>' in pub['legal/termos.html'], '   e o prazo máximo também')

# =============================================================================
secao('a linha de comandos')
with tempfile.TemporaryDirectory() as tmp:
    t = Path(tmp)
    for rel, texto in HTML.items():
        (t / 'site' / rel).parent.mkdir(parents=True, exist_ok=True)
        (t / 'site' / rel).write_text(texto, encoding='utf-8')
    py = sys.executable
    script = str(RAIZ / '.github' / 'injetar-conteudo.py')
    r = subprocess.run([py, script, str(t / 'site'), str(RAIZ / 'data/site.json'), str(RAIZ / 'data/empresa.json'), str(RAIZ / 'data/settings.json')], capture_output=True, text=True)
    certo(r.returncode == 0 and 'verificado ✓' in r.stdout and 'index.html:' in r.stdout, 'sobre uma cópia das páginas: sai com 0 e diz o que trocou em cada página', r.stderr)
    primeira = {rel: (t / 'site' / rel).read_text(encoding='utf-8') for rel in HTML}
    r2 = subprocess.run([py, script, str(t / 'site'), str(RAIZ / 'data/site.json'), str(RAIZ / 'data/empresa.json'), str(RAIZ / 'data/settings.json')], capture_output=True, text=True)
    certo(r2.returncode == 0 and all((t / 'site' / rel).read_text(encoding='utf-8') == primeira[rel] for rel in HTML), 'correr outra vez sobre o resultado não muda nada')
    mau = copy.deepcopy(SITE); del mau['contactos']['email']
    (t / 'mau.json').write_text(json.dumps(mau), encoding='utf-8')
    r3 = subprocess.run([py, script, str(t / 'site'), str(t / 'mau.json'), str(RAIZ / 'data/empresa.json'), str(RAIZ / 'data/settings.json')], capture_output=True, text=True)
    certo(r3.returncode == 1 and 'ERRO' in r3.stderr and '«Contactos e empresa › Email e redes»' in r3.stderr, 'um dado em falta: sai com 1 e diz a gaveta do painel', r3.stderr.strip())
    # Achado L8-03: a mensagem só ficava no registo; o painel lê as anotações.
    anot = [l for l in r3.stdout.split('\n') if l.startswith('::error ')]
    certo(len(anot) == 1 and anot[0].startswith('::error title=Contactos e empresa › Email e redes::') and 'email da loja' in anot[0]
          and '«Contactos e empresa › Email e redes»' in anot[0], '   e escreve-a como anotação ::error, com o ecrã no título (é o que o painel e a issue mostram)', r3.stdout[-300:])
    certo(all((t / 'site' / rel).read_text(encoding='utf-8') == primeira[rel] for rel in HTML), '   e não escreveu nenhuma página')
    (t / 'site' / 'partida.html').write_text('<p><!--ap:telefone-->x</p>', encoding='utf-8')
    r4 = subprocess.run([py, script, str(t / 'site'), str(RAIZ / 'data/site.json'), str(RAIZ / 'data/empresa.json'), str(RAIZ / 'data/settings.json')], capture_output=True, text=True)
    certo(r4.returncode == 1 and 'partida.html, linha 1' in r4.stderr, 'uma página com um marcador partido: sai com 1 e diz a página e a linha', r4.stderr.strip())
    certo('::error title=Publicação::partida.html, linha 1%3A' not in r4.stdout and '::error title=Publicação::partida.html, linha 1: ' in r4.stdout,
          '   e a anotação vai para «Publicação» (os «:» só se escapam no título)', r4.stdout[-300:])
    r5 = subprocess.run([py, script, str(t / 'nada')], capture_output=True, text=True, cwd=str(RAIZ))
    certo(r5.returncode == 1 and 'Não há páginas' in r5.stderr, 'uma pasta sem páginas: sai com 1', r5.stderr.strip())
    r6 = subprocess.run([py, script, '--listas'], capture_output=True, text=True)
    certo(r6.returncode == 0 and json.loads(r6.stdout)['marcadores'] == I.MARCADORES, '--listas diz as listas fechadas, em JSON')

# =============================================================================
secao('--reservas: as páginas em bruto com o que a publicação lá escreveria')
JSONLD_RE = re.compile(r'<script\b[^>]*data-ap-jsonld[^>]*>.*?</script>', re.S)
ATU_RE = re.compile(r'<!--ap:atualizacao-->.*?<!--/ap:atualizacao-->', re.S)
with tempfile.TemporaryDirectory() as tmp:
    t = Path(tmp)
    py = sys.executable
    script = str(RAIZ / '.github' / 'injetar-conteudo.py')
    for rel, texto in HTML.items():
        (t / 'site' / rel).parent.mkdir(parents=True, exist_ok=True)
        (t / 'site' / rel).write_text(texto, encoding='utf-8')
    (t / 'site' / 'worker').mkdir()
    (t / 'site' / 'worker' / 'fora.html').write_text('<p><!--ap:telefone-->x<!--/ap:telefone--></p>', encoding='utf-8')   # o filtro do paginasHtml: não é página
    REPO = [str(RAIZ / 'data' / f) for f in ('site.json', 'empresa.json', 'settings.json')]
    reservas = lambda *dados: subprocess.run([py, script, '--reservas', str(t / 'site'), *dados], capture_output=True, text=True)
    paginas_agora = lambda: {rel: (t / 'site' / rel).read_text(encoding='utf-8') for rel in HTML}
    # 1. Com os dados do repositório, as reservas de hoje já são o que a publicação escreve.
    r0 = reservas(*REPO)
    certo(r0.returncode == 0 and paginas_agora() == HTML and 'nada a mudar' in r0.stdout, 'com os dados do repositório, as páginas de hoje ficam como estão (as reservas já são o que a publicação escreve)', (r0.stdout + r0.stderr)[-600:])
    # 2. Com a frase do rodapé mudada, a reserva nova em todas as páginas que a têm.
    novo = copy.deepcopy(SITE); novo['textos']['rodape']['frase'] = 'Frase nova do rodapé, de **ensaio** & "aspas".'
    (t / 'site.json').write_text(json.dumps(novo, ensure_ascii=False), encoding='utf-8')
    r1 = reservas(str(t / 'site.json'), *REPO[1:])
    depois = paginas_agora()
    com_rodape = [rel for rel in HTML if '<!--ap:rodape-frase-->' in HTML[rel]]
    nova = '<!--ap:rodape-frase-->Frase nova do rodapé, de <strong>ensaio</strong> &amp; "aspas".<!--/ap:rodape-frase-->'
    certo(r1.returncode == 0 and len(com_rodape) >= 2 and all(nova in depois[rel] for rel in com_rodape) and all(f'{rel}: rodape-frase' in r1.stdout for rel in com_rodape),
          f'a frase do rodapé mudada: a reserva nova nas {len(com_rodape)} páginas que a têm, e diz em cada uma o que mudou', (r1.stdout + r1.stderr)[-600:])
    certo(all(depois[rel] == HTML[rel] for rel in HTML if rel not in com_rodape), '   as outras páginas não mudam')
    certo(all(depois[rel].replace(nova, '') == HTML[rel].replace(re.search(r'<!--ap:rodape-frase-->.*?<!--/ap:rodape-frase-->', HTML[rel], re.S).group(0), '') for rel in com_rodape),
          '   e nas que mudam, só isso muda')
    certo(all(depois[rel].count('senao-->') == HTML[rel].count('senao-->') for rel in HTML) and 'Enquanto não abre, peça os seus pneus por telefone ou WhatsApp.' in depois['loja.html']
          and '<!--ap:loja senao-->' in depois['loja.html'], '   o número de «senão» é o mesmo, e o ramo «Brevemente» da loja continua lá (as variantes ficam com os dois ramos)')
    certo(all(JSONLD_RE.findall(depois[rel]) == JSONLD_RE.findall(HTML[rel]) and ATU_RE.findall(depois[rel]) == ATU_RE.findall(HTML[rel]) for rel in HTML),
          '   o JSON-LD e a «Última atualização» ficam byte a byte')
    r2 = reservas(str(t / 'site.json'), *REPO[1:])
    certo(r2.returncode == 0 and paginas_agora() == depois and 'nada a mudar' in r2.stdout, '   correr outra vez não muda nada', r2.stdout[-300:])
    certo((t / 'site' / 'worker' / 'fora.html').read_text(encoding='utf-8') == '<p><!--ap:telefone-->x<!--/ap:telefone--></p>', '   e uma página dentro de worker/ não é tocada (o filtro do paginasHtml)')
    # 3. Num ramo que a publicação tira, um marcador sem dados fica como está; e um dado mau pára sem escrever nada.
    s_dev = copy.deepcopy(SETTINGS_DO_REPOSITORIO); s_dev.setdefault('returns', {})['return_cost_eur'] = None
    (t / 'settings.json').write_text(json.dumps(s_dev, ensure_ascii=False), encoding='utf-8')
    r3 = reservas(str(t / 'site.json'), REPO[1], str(t / 'settings.json'))
    certo(r3.returncode == 0 and paginas_agora() == depois, '   sem o custo de devolução (o ramo dele sai na publicação): passa, e a reserva dele fica', (r3.stdout + r3.stderr)[-300:])
    mau = copy.deepcopy(novo); mau['textos']['rodape']['frase'] = 'Frase *sem par'
    (t / 'mau.json').write_text(json.dumps(mau, ensure_ascii=False), encoding='utf-8')
    r4 = reservas(str(t / 'mau.json'), *REPO[1:])
    certo(r4.returncode == 1 and 'ERRO' in r4.stderr and paginas_agora() == depois, '   um * sem par: sai com 1, e não escreve página nenhuma', r4.stderr[-300:])
    # 4. Uma página nova, com «x» nos marcadores da C: --reservas preenche-a como a publicação.
    nova_pagina = ('<h1><!--ap:capa-titulo-->x<!--/ap:capa-titulo--></h1>\n  <ul><!--ap:servicos-grelha-->x<!--/ap:servicos-grelha--></ul>\n'
                   '<div class="horario" data-horario="x" data-ap-attr="data-horario:horario"><!--ap:horario-linhas-->x<!--/ap:horario-linhas--></div>'
                   '<a href="x" data-ap-href="como-chegar">Como chegar</a><!--ap:loja se=aberta-->A<!--ap:loja senao--><a href="tel:1" data-ap-href="tel"><!--ap:telefone-->x<!--/ap:telefone--></a><!--/ap:loja-->')
    (t / 'site' / 'nova.html').write_text(nova_pagina, encoding='utf-8')
    r5 = reservas(*REPO)
    escrita = (t / 'site' / 'nova.html').read_text(encoding='utf-8')
    d_rep5 = dados(settings=SETTINGS_DO_REPOSITORIO)
    certo(r5.returncode == 0 and 'nova.html: @como-chegar, @horario, @tel, capa-titulo, horario-linhas, servicos-grelha, telefone\n' in r5.stdout
          and 'x<!--/ap:' not in escrita and visivel(so_o_ramo(escrita, d_rep5.loja_aberta)) == visivel(I.injetar_html(nova_pagina, d_rep5, 'nova.html')),
          'uma página nova com «x» nos marcadores: --reservas preenche-os como a publicação, e diz quais', (r5.stdout + r5.stderr)[-400:])
    certo(visivel(so_o_ramo(escrita, False)) == visivel(I.injetar_html(nova_pagina, dados(settings={**SETTINGS, 'shop': {'mode': 'brevemente'}}), 'nova.html'))
          and visivel(so_o_ramo(escrita, True)) == visivel(I.injetar_html(nova_pagina, dados(settings=SETTINGS), 'nova.html')),
          '   e cada ramo da loja, tirado o outro, é o que a publicação escreve nesse estado')

# =============================================================================
secao('A3 — injetar-imagens.py: uma foto do telemóvel «deitada» sai direita')
try:
    from PIL import Image
except ImportError:
    Image = None
certo(Image is not None, f'há Pillow neste python ({sys.executable}) — no Mac, o do venv')
if Image is not None:
    with tempfile.TemporaryDirectory() as tmp:
        t = Path(tmp)
        (t / 'assets' / 'uploads').mkdir(parents=True)
        # 300×200 guardados deitados, com o canto de cima à esquerda vermelho, e
        # Orientation 6 («rodar 90° no sentido do relógio para ver»): de pé, é
        # uma foto 200×300 com o vermelho no canto de cima à DIREITA.
        im = Image.new('RGB', (300, 200), (240, 240, 240))
        im.paste((220, 0, 0), (0, 0, 60, 40))
        exif = Image.Exif(); exif[0x0112] = 6
        im.save(t / 'assets' / 'uploads' / 'rodada.jpg', 'JPEG', quality=95, exif=exif.tobytes())
        Image.new('RGB', (300, 200), (10, 120, 10)).save(t / 'assets' / 'uploads' / 'direita.jpg', 'JPEG', quality=95)
        (t / 'index.html').write_text('<img data-img="sobre" src="assets/uploads/x.jpg"><ul data-img-lista="capa">\n<li><img src="assets/uploads/y.jpg"></li>\n</ul>', encoding='utf-8')
        (t / 'content.json').write_text(json.dumps({'sobre': {'image': '/assets/uploads/rodada.jpg'}, 'capa': {'fotos': [{'image': '/assets/uploads/direita.jpg'}]}}), encoding='utf-8')
        r = subprocess.run([sys.executable, str(RAIZ / '.github' / 'injetar-imagens.py'), str(t), str(t / 'content.json')], capture_output=True, text=True)
        certo(r.returncode == 0 and 'verificado ✓' in r.stdout, 'o injetar-imagens.py corre sobre as duas fotos (a de «Visite-nos» e uma fila da capa)', r.stderr.strip()[-300:])
        html = (t / 'index.html').read_text(encoding='utf-8')
        caminhos = {'sobre': (re.search(r'data-img="sobre" src="([^"]+)"', html) or [None, None])[1], 'capa': (re.search(r'<li><img src="([^"]+)"', html) or [None, None])[1]}
        if all(caminhos.values()):
            with Image.open(t / caminhos['sobre']) as h:
                w, hgt = h.size
                sem_exif = h.getexif().get(0x0112) is None
                canto_dir = h.convert('RGB').getpixel((w - 10, 10))
                canto_esq = h.convert('RGB').getpixel((10, 10))
            certo((w, hgt) == (200, 300), f'a foto deitada sai de pé: {w}×{hgt} (era 300×200 com Orientation 6)')
            certo(canto_dir[0] > 150 and canto_dir[1] < 80 and canto_esq[0] > 200 and canto_esq[1] > 200, 'rodada para o lado certo: o vermelho está no canto de cima à direita', f'direita {canto_dir}, esquerda {canto_esq}')
            certo(sem_exif, 'e o JPEG publicado não leva EXIF (nem a orientação, nem o GPS)')
            with Image.open(t / caminhos['capa']) as so:
                certo(so.size == (300, 200), 'uma foto sem orientação fica como estava')
        else:
            certo(False, 'o index.html ficou com as duas fotos escritas', html)
        # Uma fotografia que existe mas não se abre (a guarda só vê se existe):
        # a publicação pára, e diz porquê ao painel (achado L8-03).
        (t / 'assets' / 'uploads' / 'estragada.jpg').write_bytes(b'isto nao e um jpeg')
        (t / 'content.json').write_text(json.dumps({'sobre': {'image': '/assets/uploads/estragada.jpg'}, 'capa': {'fotos': [{'image': '/assets/uploads/direita.jpg'}]}}), encoding='utf-8')
        r = subprocess.run([sys.executable, str(RAIZ / '.github' / 'injetar-imagens.py'), str(t), str(t / 'content.json')], capture_output=True, text=True)
        certo(r.returncode == 1 and 'Traceback' not in r.stderr and 'ERRO: A fotografia de «Visite-nos»' in r.stderr
              and '::error title=Página inicial › Visite-nos::A fotografia de «Visite-nos» (assets/uploads/estragada.jpg) não se consegue abrir' in r.stdout
              and 'Escolha outra no painel, em «Página inicial › Visite-nos».' in r.stderr,
              'uma fotografia estragada: pára sem rebentar, e diz qual e a gaveta do painel onde se troca, «Página inicial › Visite-nos» (::error)', (r.stdout + r.stderr)[-400:])

# =============================================================================
secao('A3 — as filas e as fotografias soltas da aparência C, em qualquer página')
# O contrato das páginas novas (plano da passagem, Tarefa 4): uma solta
# <img data-img="<chave>" src="<reserva>" …> e uma fila <ul … data-img-lista="<chave>">
# com <li> de reserva. As fotografias são feitas aqui pelo Pillow.
IMAGENS = str(RAIZ / '.github' / 'injetar-imagens.py')
if Image is not None:
    def correr_imagens(raiz, content):
        (raiz / 'content.json').write_text(json.dumps(content), encoding='utf-8')   # \uXXXX: também a metade de um emoji
        return subprocess.run([sys.executable, IMAGENS, str(raiz), str(raiz / 'content.json')], capture_output=True, text=True)

    def tamanho(raiz, src):
        with Image.open(raiz / re.sub(r'^(?:\.\./|/)+', '', src)) as im:
            return im.size

    def imgs(texto):
        """[(src, width, height, alt, loading)] de cada <img> do texto, por ordem."""
        out = []
        for m in re.finditer(r'<img\b[^>]*>', texto):
            a = I.atributos_da_tag(m.group(0))
            out.append((a.get('src'), a.get('width'), a.get('height'), a.get('alt'), a.get('loading')))
        return out

    def fila_de(texto, chave):
        m = re.search(r'<ul\b[^>]*data-img-lista="' + re.escape(chave) + r'"[^>]*>(.*?)</ul>', texto, re.S)
        return m.group(1) if m else None

    RESERVA = '''<!doctype html>
<script type="application/ld+json" data-ap-jsonld>{"@graph":[{"@id":"https://armazemdospneus.pt/#business","image":["https://armazemdospneus.pt/assets/uploads/fotos/fachada.jpg","https://armazemdospneus.pt/assets/uploads/fotos/corredor.jpg"]},{"@id":"https://armazemdospneus.pt/","primaryImageOfPage":"https://armazemdospneus.pt/assets/uploads/fotos/fachada.jpg"}]}</script>
<div class="fila" data-fila>
    <ul class="fila__lista" role="list" tabindex="0" aria-label="Fotografias do Armazém dos Pneus" data-img-lista="capa">
      <li><img src="assets/uploads/fotos/fachada.jpg" width="1050" height="1400" alt="A fachada" decoding="async"></li>
      <li><img src="assets/uploads/fotos/r1.jpg" width="1400" height="1050" alt="R1" decoding="async"></li>
      <li><img src="assets/uploads/fotos/r2.jpg" width="1400" height="1050" alt="R2" decoding="async"></li>
      <li><img src="assets/uploads/fotos/r3.jpg" width="1400" height="1050" alt="R3" loading="lazy" decoding="async"></li>
    </ul>
</div>
<img class="visita__foto" data-img="sobre" src="assets/uploads/fotos/corredor.jpg" width="1050" height="1400" alt="O corredor" loading="lazy" decoding="async">
<img data-img="pneus-novos" src="assets/uploads/fotos/r3.jpg" alt="Pneus novos" loading="lazy">
<ul class="fila__lista" data-img-lista="servicos">
  <li><img src="assets/uploads/fotos/r1.jpg" width="1400" height="1050" alt="S1"></li>
  <li><img src="assets/uploads/fotos/r2.jpg" width="1400" height="1050" alt="S2"></li>
</ul>
'''
    with tempfile.TemporaryDirectory() as tmp:
        t = Path(tmp)
        (t / 'assets' / 'uploads' / 'fotos').mkdir(parents=True)
        (t / 'legal').mkdir()

        def foto(nome, w, h, cor=(200, 30, 30)):
            Image.new('RGB', (w, h), cor).save(t / 'assets' / 'uploads' / nome, 'JPEG', quality=90)
            return '/assets/uploads/' + nome
        for i, nome in enumerate(('fachada', 'corredor', 'r1', 'r2', 'r3')):
            foto(f'fotos/{nome}.jpg', 1400, 1050, (10 * i, 80, 120))
        alta, larga, pequena = foto('alta.jpg', 1500, 2000), foto('larga.jpg', 4000, 1000), foto('pequena.jpg', 400, 300)
        c0, c1, c2 = (foto(f'c{i}.jpg', 1400, 1050, (40 * i, 160, 60)) for i in range(3))
        (t / 'index.html').write_text(RESERVA, encoding='utf-8')
        (t / '404.html').write_text('<img data-img="sobre" src="/assets/uploads/fotos/corredor.jpg" width="1050" height="1400" alt="x">', encoding='utf-8')
        (t / 'legal' / 'termos.html').write_text('<p>Sem fotografias.</p>', encoding='utf-8')
        CONTEUDO = {'hero': {'image': c2}, 'capa': {'fotos': [{'image': c0, 'alt': 'Pneus & "jantes"'}, {'image': alta}, {'image': c1, 'alt': '  '}, {'image': larga}, {'image': pequena, 'alt': 'A pequena'}]},
                    'sobre': {'image': alta}, 'pneus': {'novos': {'image': c1}}}
        r = correr_imagens(t, CONTEUDO)
        pub = (t / 'index.html').read_text(encoding='utf-8')
        certo(r.returncode == 0 and 'verificado ✓' in r.stdout, 'corre sobre uma página com uma fila, duas soltas e uma fila sem chave', (r.stdout + r.stderr)[-500:])
        capa = imgs(fila_de(pub, 'capa') or '')
        certo(len(capa) == 5 and all(re.fullmatch(r'assets/uploads/opt/capa-[0-9a-f]{10}\.jpg', s or '') for s, *_ in capa),
              'uma fila: um <li> por fotografia do content.json (5, onde a reserva tinha 4), reduzidas para assets/uploads/opt/capa-…', capa)
        certo([x[4] for x in capa] == [None, None, None, 'lazy', 'lazy'] and (fila_de(pub, 'capa') or '').count('decoding="async"') == 5,
              '   as 3 primeiras sem loading (estão no primeiro ecrã), as outras com loading="lazy"; todas com decoding="async"')
        certo('\n      <li><img src="assets/uploads/opt/capa-' in pub and pub.count('\n      <li>') == 5 and '</li>\n    </ul>\n</div>' in pub,
              '   com a indentação do 1.º <li> que lá estava, e o resto da página como estava')
        certo(tamanho(t, capa[0][0]) == (1000, 750) and capa[0][1:3] == ('1000', '750'), '   reduzidas a 1000 px no lado maior, e o <img> diz o tamanho verdadeiro')
        certo(capa[1][1:3] == ('750', '1000') and tamanho(t, capa[1][0]) == (750, 1000), 'FR1: uma fotografia 1500×2000 numa fila sai 750×1000 (ao alto, sem esticar)', capa[1])
        certo(capa[3][1:3] == ('250', '1000')[::-1] and tamanho(t, capa[3][0]) == (1000, 250), 'FR1: uma panorâmica 4000×1000 numa fila sai 1000×250', capa[3])
        certo(capa[4][1:3] == ('400', '300') and tamanho(t, capa[4][0]) == (400, 300), 'FR1: uma pequena (400×300) fica como é (nunca se aumenta)', capa[4])
        sobre = [x for x in imgs(pub) if 'opt/sobre-' in (x[0] or '')]
        certo(len(sobre) == 1 and sobre[0][1:3] == ('1050', '1400') and tamanho(t, sobre[0][0]) == (1050, 1400),
              'FR1: a mesma 1500×2000 numa solta sai 1050×1400 (as soltas reduzem a 1400)', sobre)
        certo(capa[0][3] == 'Pneus &amp; &quot;jantes&quot;' and 'alt="Pneus &amp; &quot;jantes&quot;"' in pub, 'o alt «Pneus & "jantes"» sai escapado', capa[0])
        certo(capa[1][3] == capa[2][3] == 'Fotografia do Armazém dos Pneus' and capa[4][3] == 'A pequena' and sobre[0][3] == 'O Armazém dos Pneus, em Arada',
              '   sem alt (ou só espaços), a frase do lugar; com ele, o do dono', [x[3] for x in capa] + [sobre[0][3]])
        novos = re.search(r'<img data-img="pneus-novos"[^>]*>', pub).group(0)
        certo(re.fullmatch(r'<img data-img="pneus-novos" src="assets/uploads/opt/pneus-novos-[0-9a-f]{10}\.jpg" alt="Pneus novos" loading="lazy" width="1400" height="1050">', novos) is not None,
              'uma solta: o src, o width, o height e o alt (acrescentados quando faltam); o resto da etiqueta fica', novos)
        certo('class="visita__foto" data-img="sobre" src="assets/uploads/opt/sobre-' in pub and 'loading="lazy" decoding="async">' in re.search(r'<img class="visita__foto"[^>]*>', pub).group(0),
              '   e a ordem dos atributos e os que o injector não escreve ficam como estavam')
        certo(fila_de(pub, 'servicos') == fila_de(RESERVA, 'servicos'), 'sem a chave no content.json (servicos): a fila fica como estava')
        quatro = (t / '404.html').read_text(encoding='utf-8')
        certo('src="/assets/uploads/opt/sobre-' in quatro and 'src="assets/uploads/opt/sobre-' in pub, 'o caminho fica como o da reserva: relativo no início, com a barra na 404 (que aparece em qualquer morada)', quatro)
        certo((t / 'legal' / 'termos.html').read_text(encoding='utf-8') == '<p>Sem fotografias.</p>', '   e uma página sem fotografias não se toca')
        jl = jsonld(pub)
        n0 = next(n for n in jl['@graph'] if n['@id'].endswith('#business'))
        w0 = next(n for n in jl['@graph'] if n['@id'] == 'https://armazemdospneus.pt/')
        certo(n0['image'] == [f'https://armazemdospneus.pt/{capa[0][0]}', f'https://armazemdospneus.pt/{sobre[0][0]}'] and w0['primaryImageOfPage'] == f'https://armazemdospneus.pt/{capa[0][0]}',
              'o JSON-LD: a 1.ª da capa e a do «sobre» trocadas no image e no primaryImageOfPage', json.dumps(jl)[:300])
        opt = sorted(p.name for p in (t / 'assets' / 'uploads' / 'opt').iterdir())
        certo(len(opt) == 7, f'cada fotografia (a um lado) reduz-se uma vez: {len(opt)} ficheiros (5 da capa, a alta a 1400 no «sobre», e a c1 a 1400 nos pneus novos)', opt)
        certo(sum('hero' in x for x in opt) == 0, '   FR5: o «hero» que um painel antigo grave fica de fora (já não é um lugar): não se reduz')
        antes = {p: p.read_text(encoding='utf-8') for p in (t / 'index.html', t / '404.html')}
        r2 = correr_imagens(t, CONTEUDO)
        certo(r2.returncode == 0 and all(p.read_text(encoding='utf-8') == x for p, x in antes.items()), 'correr outra vez sobre o resultado dá o mesmo', r2.stderr[-300:])
        # A mesma fotografia, ao mesmo lado, em duas filas: um ficheiro só (com o nome do primeiro lugar).
        (t / 'index.html').write_text(RESERVA, encoding='utf-8')
        r3 = correr_imagens(t, {**CONTEUDO, 'servicos': {'fotos': [{'image': c0}, {'image': c1}, {'image': pequena}]}})
        serv = imgs(fila_de((t / 'index.html').read_text(encoding='utf-8'), 'servicos') or '')
        certo(r3.returncode == 0 and [s for s, *_ in serv] == [capa[0][0], capa[2][0], capa[4][0]] and [x[3] for x in serv] == ['Fotografia da oficina do Armazém dos Pneus'] * 3,
              '   a mesma fotografia, ao mesmo lado, em duas filas: o mesmo ficheiro (e a frase de cada lugar)', serv)

        # As paragens: cada uma com o lugar na mensagem, como ::error para o painel, com o título na
        # gaveta do painel onde o lugar se edita (as da página, sem lugar, na «Página inicial»).
        def para(desc, content, pagina=RESERVA, re_msg='', ecra='Página inicial'):
            (t / 'index.html').write_text(pagina, encoding='utf-8')
            r = correr_imagens(t, content)
            ok = r.returncode == 1 and 'Traceback' not in r.stderr and re.search(r'^::error title=' + re.escape(ecra) + r'::.*' + re_msg, r.stdout, re.M) is not None and f'ERRO: ' in r.stderr
            certo(ok, desc, (r.stdout + r.stderr)[-300:])
        para('data-img="nao-existe" → pára', CONTEUDO, RESERVA.replace('data-img="pneus-novos"', 'data-img="nao-existe"'), r'data-img="nao-existe" não é um lugar')
        para('data-img-lista="nao-existe" → pára', CONTEUDO, RESERVA.replace('data-img-lista="servicos"', 'data-img-lista="nao-existe"'), r'data-img-lista="nao-existe" não é uma fila')
        para('uma fila no data-img de uma solta → pára', CONTEUDO, RESERVA.replace('data-img="pneus-novos"', 'data-img="capa"'), r'data-img="capa" não é um lugar')
        para('uma fila sem </ul> → pára', CONTEUDO, RESERVA.replace('</li>\n</ul>', '</li>\n'), r'não fecha com </ul>')
        para('uma fila sem fotografias de reserva → pára', CONTEUDO, RESERVA.replace('\n  <li><img src="assets/uploads/fotos/r1.jpg" width="1400" height="1050" alt="S1"></li>\n  <li><img src="assets/uploads/fotos/r2.jpg" width="1400" height="1050" alt="S2"></li>', ''), r'não tem fotografias de reserva')
        para('fila vazia no content.json → pára', {**CONTEUDO, 'capa': {'fotos': []}}, re_msg=r'As fotografias da capa: a fila está vazia.*«Página inicial › Capa»', ecra='Página inicial › Capa')
        para('uma fila que não é lista → pára', {**CONTEUDO, 'capa': {'fotos': 'x'}}, re_msg=r'não têm a forma certa', ecra='Página inicial › Capa')
        para('uma fotografia da fila que não existe → pára, e diz qual', {**CONTEUDO, 'capa': {'fotos': [{'image': c0}, {'image': '/assets/uploads/nao-existe.jpg'}, {'image': c1}]}},
             re_msg=r'A fotografia n\.º 2 da capa \(assets/uploads/nao-existe\.jpg\) não existe', ecra='Página inicial › Capa')
        para('uma fotografia da fila da página Serviços que não existe → pára, na gaveta dela', {**CONTEUDO, 'servicos': {'fotos': [{'image': c0}, {'image': '/assets/uploads/nao-existe.jpg'}, {'image': c1}]}},
             re_msg=r'«Serviços › Frase e fotografias»', ecra='Serviços › Frase e fotografias')
        (t / 'assets' / 'uploads' / 'estragada.jpg').write_bytes(b'isto nao e um jpeg')
        para('uma fotografia da fila que não se abre → pára, e diz qual', {**CONTEUDO, 'capa': {'fotos': [{'image': c0}, {'image': c1}, {'image': '/assets/uploads/estragada.jpg'}]}},
             re_msg=r'A fotografia n\.º 3 da capa \(assets/uploads/estragada\.jpg\) não se consegue abrir', ecra='Página inicial › Capa')
        para('uma solta que não se abre → pára, e diz qual', {**CONTEUDO, 'sobre': {'image': '/assets/uploads/estragada.jpg'}},
             re_msg=r'A fotografia de «Visite-nos» \(assets/uploads/estragada\.jpg\) não se consegue abrir', ecra='Página inicial › Visite-nos')
        para('um item da fila sem fotografia → pára', {**CONTEUDO, 'capa': {'fotos': [{'image': c0}, {'alt': 'x'}, {'image': c1}]}}, re_msg=r'Falta a fotografia n\.º 2 da capa', ecra='Página inicial › Capa')
        para('sem o «sobre» (obrigatório) → pára', {k: v for k, v in CONTEUDO.items() if k != 'sobre'}, re_msg=r'Falta a fotografia de «Visite-nos»', ecra='Página inicial › Visite-nos')
        para('uma página com data-img="hero" (já não é um lugar) → pára', CONTEUDO, RESERVA + '<img data-img="hero" src="assets/uploads/fotos/r1.jpg">', re_msg=r'data-img="hero" não é um lugar')
        para('uma fotografia fora da _site («..») → pára', {**CONTEUDO, 'pneus': {'novos': {'image': '/assets/uploads/../../../etc/hosts'}}}, re_msg=r'não existe', ecra='Página inicial › Pneus')
        (t / 'index.html').write_text(RESERVA, encoding='utf-8')
        r5 = correr_imagens(t, {**CONTEUDO, 'hero': {'image': '/assets/uploads/nao-existe.png'}})
        certo(r5.returncode == 0 and 'verificado ✓' in r5.stdout, 'FR5: um «hero» de um painel antigo, mesmo a apontar para uma fotografia que não existe, não pára a publicação', (r5.stdout + r5.stderr)[-300:])
        (t / 'index.html').write_text(RESERVA, encoding='utf-8')
        r4 = correr_imagens(t, {**CONTEUDO, 'capa': {'fotos': [{'image': c0, 'alt': 'x\ud83d'}, {'image': c1}, {'image': pequena}]}})
        certo(r4.returncode == 0 and imgs(fila_de((t / 'index.html').read_text(encoding='utf-8'), 'capa'))[0][3] == 'Fotografia do Armazém dos Pneus',
              'uma descrição com metade de um emoji (as regras avisam): publica, com a frase do lugar', (r4.stdout + r4.stderr)[-300:])
        lst = subprocess.run([sys.executable, IMAGENS, '--listas'], capture_output=True, text=True)
        lugares = json.loads(lst.stdout)['lugares'] if lst.returncode == 0 else []
        certo([(l['chave'], l['lado'], bool(l.get('legado'))) for l in lugares] == [('capa', 1000, False), ('pneus-novos', 1400, False), ('pneus-seminovos', 1400, False), ('sobre', 1400, False),
                                                                                  ('servicos', 1000, False), ('loja', 1000, False)],
              '--listas: os seis lugares (filas a 1000 px, soltas a 1400), e mais nenhum (o «hero» de antes saiu)', lst.stdout[:300])

    # O início da C, com o content.json do repositório: as fotografias da fila da capa, dos pneus e de «Visite-nos»
    # reduzidas, com o tamanho verdadeiro e a descrição do painel, e o JSON-LD a apontar para as reduzidas.
    with tempfile.TemporaryDirectory() as tmp:
        t = Path(tmp)
        (t / 'index.html').write_text(HTML['index.html'], encoding='utf-8')
        CONTEUDO_HOJE = json.loads(ler('data/content.json'))

        def fotos_do(o):
            if isinstance(o, dict):
                if isinstance(o.get('image'), str):
                    yield o
                for v in o.values():
                    yield from fotos_do(v)
            elif isinstance(o, list):
                for v in o:
                    yield from fotos_do(v)
        for f in fotos_do(CONTEUDO_HOJE):
            rel_foto = f['image'].lstrip('/')
            (t / rel_foto).parent.mkdir(parents=True, exist_ok=True)
            (t / rel_foto).write_bytes((RAIZ / rel_foto).read_bytes())
        r = correr_imagens(t, CONTEUDO_HOJE)
        pub = (t / 'index.html').read_text(encoding='utf-8')
        capa = imgs(fila_de(pub, 'capa') or '')
        soltas = {k: I.atributos_da_tag(re.search(r'<img\b[^>]*data-img="' + k + r'"[^>]*>', pub).group(0)) for k in ('pneus-novos', 'pneus-seminovos', 'sobre')}
        alts = [I.html.unescape(x[3]) for x in capa]
        certo(r.returncode == 0 and len(capa) == len(CONTEUDO_HOJE['capa']['fotos']) and all(re.fullmatch(r'assets/uploads/opt/capa-[0-9a-f]{10}\.jpg', x[0]) for x in capa)
              and all((int(x[1]), int(x[2])) == tamanho(t, x[0]) and max(int(x[1]), int(x[2])) <= 1000 for x in capa)
              and alts == [f.get('alt') or 'Fotografia do Armazém dos Pneus' for f in CONTEUDO_HOJE['capa']['fotos']] and [x[4] for x in capa[:3]] == [None] * 3,
              'o início, com o content.json do repositório: a fila da capa reduzida (1000 px), com o tamanho verdadeiro e a descrição de cada uma', (r.stdout + r.stderr)[-400:])
        certo(all(re.fullmatch(r'assets/uploads/opt/' + k + r'-[0-9a-f]{10}\.jpg', a['src']) and (int(a['width']), int(a['height'])) == tamanho(t, a['src'])
                  and max(int(a['width']), int(a['height'])) <= 1400 for k, a in soltas.items())
              and I.html.unescape(soltas['sobre']['alt']) == (CONTEUDO_HOJE['sobre'].get('alt') or 'O Armazém dos Pneus, em Arada'),
              '   e os pneus novos, os seminovos e «Visite-nos» (1400 px), com a descrição do painel', json.dumps({k: a.get('src') for k, a in soltas.items()}))
        n_h = negocio(pub)
        pag = next(n for n in jsonld(pub)['@graph'] if n.get('@type') == 'WebPage')
        certo(n_h['image'] == [f'https://armazemdospneus.pt/{capa[0][0]}', f'https://armazemdospneus.pt/{soltas["sobre"]["src"]}'] and pag['primaryImageOfPage'] == n_h['image'][0]
              and 'assets/uploads/fotos/' not in pub, '   e o JSON-LD aponta para a 1.ª da capa e para a de «Visite-nos» reduzidas (nada das de reserva)', json.dumps(n_h.get('image')))

# =============================================================================
secao('os Termos de 1 out 2026: a garantia dos seminovos (§6) e sem foro (§9)')
# Decisões do dono: nos pneus seminovos (bens usados) a garantia é a de cada
# artigo, nunca menos de 18 meses, e a redução é aceite expressamente antes da
# compra (DL 84/2021, art. 12.º); a montagem que a garantia não cobre é a feita
# por terceiros (a da loja é dela, Dir. 2019/771 art. 8.º); e sai o foro da
# comarca de Aveiro (num contrato com um consumidor não vale, e só confundia).
def paragrafo(html, titulo):
    m = re.search(rf'<h2[^>]*>{re.escape(titulo)}</h2>\s*<p>(.*?)</p>', html, re.S)
    return re.sub(r'<[^>]+>', '', m.group(1)) if m else None


for nome, pagina in (('na página em bruto', HTML['legal/termos.html']), ('na página publicada', visivel(I.injetar_html(HTML['legal/termos.html'], d0, 'legal/termos.html')))):
    s6, s9 = paragrafo(pagina, '6. Garantia'), paragrafo(pagina, '9. Lei aplicável')
    certo(s6 == ('Aos bens de consumo aplica-se a garantia legal de conformidade nos termos do DL n.º 84/2021: 3 anos para os bens novos; '
                 'para os pneus seminovos (bens usados), o prazo é o indicado em cada artigo, nunca inferior a 18 meses, e a redução é aceite '
                 'expressamente pelo cliente antes de concluir a compra (art. 12.º do DL n.º 84/2021). A garantia não cobre o desgaste normal, '
                 'danos por má utilização, montagem indevida feita por terceiros ou acidentes.'),
          f'§6 {nome}: 3 anos nos novos; nos seminovos o prazo de cada artigo, nunca menos de 18 meses, aceite antes da compra; montagem por terceiros', s6)
    certo(s9 == 'Aos presentes termos aplica-se a lei portuguesa, sem prejuízo das normas imperativas de proteção do consumidor.',
          f'§9 {nome}: a lei portuguesa, sem foro', s9)
    certo(not re.search(r'comarca|tribunais|segunda mão', pagina, re.I), f'   {nome}: nenhuma «comarca», «tribunais» nem «segunda mão»')
termos_pub = visivel(I.injetar_html(HTML['legal/termos.html'], d0, 'legal/termos.html'))
certo('Última atualização: novembro de 2026' in termos_pub, 'os Termos mudaram de texto em novembro: a data escrita é «novembro de 2026» (no CI sai do histórico)')
# Os marcadores ficaram intactos: os mesmos, pela mesma ordem, da versão de
# antes desta mudança (o pai do commit que escreveu «nunca inferior a 18
# meses»; antes do commit, o HEAD).
def git_texto(*a):
    r = subprocess.run(['git', '-C', str(RAIZ), *a], capture_output=True, text=True, encoding='utf-8')
    return r.stdout if r.returncode == 0 else None


# Só no <article> (o texto dos Termos): o cabeçalho e o rodapé mudaram de roupa com a aparência C (dez 2026).
artigo = lambda t: (re.search(r'<article\b.*?</article>', t or '', re.S) or re.search(r'$', '')).group(0)
marcas = lambda t: re.findall(r'<!--\s*/?ap:[^>]*?-->|data-ap-[a-z-]+="[^"]*"', artigo(t))
mudou = (git_texto('log', '--reverse', '--format=%H', '-S', 'nunca inferior a 18 meses', '--', 'legal/termos.html') or '').split()
antes_t = git_texto('show', f'{mudou[0]}^:legal/termos.html' if mudou else 'HEAD:legal/termos.html')
depois_t = git_texto('show', f'{mudou[0]}:legal/termos.html') if mudou else HTML['legal/termos.html']
# Depois disso, o grupo 1 da auditoria legal (22 out 2026) tirou o ap:ral (os
# Termos listam os centros de todo o país) e acrescentou outros (o Livro, os
# contactos no Cancelamento): os de então continuam todos, pela mesma ordem.
def subsequencia(a, b):
    it = iter(b)
    return all(x in it for x in a)


GRUPO1_TIROU = {'<!--ap:ral-->', '<!--/ap:ral-->'}
certo(antes_t is not None and 'segunda mão' in antes_t and len(marcas(antes_t)) > 30 and marcas(antes_t) == marcas(depois_t)
      and subsequencia([x for x in marcas(depois_t) if x not in GRUPO1_TIROU], marcas(HTML['legal/termos.html'])),
      f'os {len(marcas(depois_t or ""))} marcadores <!--ap:…--> e data-ap-* do texto dos Termos (o <article>) de {mudou[0][:7] if mudou else "HEAD"} são os de antes dessa mudança, e continuam todos (menos o ap:ral do grupo 1), pela mesma ordem')
# A mesma cláusula em mais nenhum sítio: as páginas, os emails do Worker e a documentação.
onde = {rel: HTML[rel] for rel in PAGINAS}
onde.update({p.relative_to(RAIZ).as_posix(): p.read_text(encoding='utf-8') for p in (RAIZ / 'worker' / 'src').glob('*.js')})
onde.update({p.relative_to(RAIZ).as_posix(): p.read_text(encoding='utf-8') for p in [*RAIZ.glob('*.md'), RAIZ / 'worker' / 'README.md']})
com_foro = sorted(rel for rel, t in onde.items() if re.search(r'comarca|tribunais|foro\b', t, re.I))
certo(len(onde) > 15 and not com_foro, f'nenhuma das {len(onde)} páginas, fontes do Worker e documentos fala de foro ou de tribunais', com_foro)

print(f'\n{passou} passaram, {falhou} falharam')
sys.exit(1 if falhou else 0)
