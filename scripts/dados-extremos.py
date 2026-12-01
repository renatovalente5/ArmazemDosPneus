#!/usr/bin/env python3
"""OS DADOS NO LIMITE, numa CÓPIA do repositório (a prova final da passagem da C; não se publica:
o .github/preparar-site.sh exclui /scripts).

    "$PY" scripts/dados-extremos.py <cópia-do-repositório>

Escreve na cópia (nunca num repositório com .git: pára) o que o dono pode gravar no painel no
limite das regras, para se ver que a publicação não pára, nada se parte e nada transborda
(o plano, FR1 e FR4):
  · as três filas (capa, Serviços, Loja) com 12 fotografias — as 22 verdadeiras a repetir, mais
    uma panorâmica 4000×1000 e uma pequena 400×300 feitas pelo Pillow; os pneus novos com a
    panorâmica, os seminovos com a pequena e «Visite-nos» com uma ao alto (1500×2000); descrições
    de 160 caracteres com «&» e aspas;
  · as três linhas do título da capa com 80 caracteres, a 1.ª com «Ç» e a 3.ª com «Á»;
  · um serviço com 60 caracteres, «&» e aspas;
  · o email com 60 caracteres; a nota do horário com 200; o sábado com dois períodos;
  · a linha dos pneus seminovos vazia.
Depois: (cd <cópia> && bash .github/preparar-site.sh <_site> && bash .github/preparar-cloudflare.sh <_site>)
e node scripts/medir.mjs <_site>.
"""
import json
import os
import sys

from PIL import Image, ImageDraw


def com_tamanho(palavras, n):
    """Um texto com exatamente n caracteres, feito das palavras dadas (repetidas), sem espaço no fim."""
    t = ''
    i = 0
    while len(t) < n:
        t += ('' if not t else ' ') + palavras[i % len(palavras)]
        i += 1
    t = t[:n]
    while t.endswith(' '):
        t = t[:-1] + '.'
    assert len(t) == n, (t, len(t))
    return t


def fotografia(caminho, largura, altura, cor):
    """Uma fotografia de ensaio: um degradê com riscas, para se ver como a página a corta e encaixa."""
    img = Image.new('RGB', (largura, altura), cor)
    d = ImageDraw.Draw(img)
    for x in range(0, largura, max(1, largura // 20)):
        d.line([(x, 0), (x, altura)], fill=(255, 255, 255), width=max(2, largura // 400))
    d.rectangle([0, 0, largura - 1, altura - 1], outline=(0, 0, 0), width=max(4, largura // 200))
    img.save(caminho, 'JPEG', quality=85)


def main():
    if len(sys.argv) != 2:
        sys.exit('uso: dados-extremos.py <cópia-do-repositório>')
    raiz = os.path.abspath(sys.argv[1])
    if os.path.exists(os.path.join(raiz, '.git')):
        sys.exit(f'{raiz} tem .git: isto só escreve numa CÓPIA do repositório (a de scripts/construir-site.sh ou outra sem .git).')
    fotos = os.path.join(raiz, 'assets', 'uploads', 'fotos')
    reais = sorted(f for f in os.listdir(fotos) if f.endswith('.jpg') and not f.startswith('extremo-'))
    if len(reais) < 22:
        sys.exit(f'esperava as 22 fotografias verdadeiras em {fotos} (há {len(reais)}).')

    # As três feitas aqui: a panorâmica, a pequena e a ao alto.
    fotografia(os.path.join(fotos, 'extremo-panoramica.jpg'), 4000, 1000, (30, 60, 140))
    fotografia(os.path.join(fotos, 'extremo-pequena.jpg'), 400, 300, (160, 40, 40))
    fotografia(os.path.join(fotos, 'extremo-ao-alto.jpg'), 1500, 2000, (40, 120, 60))
    pan, peq, alto = ('/assets/uploads/fotos/extremo-panoramica.jpg', '/assets/uploads/fotos/extremo-pequena.jpg',
                      '/assets/uploads/fotos/extremo-ao-alto.jpg')
    alt = com_tamanho(['Pneus', '&', 'jantes', '"novos"', 'na', 'oficina', 'do', 'Armazém,', 'em', 'Arada'], 160)

    def fila(inicio):
        """12: dez das verdadeiras (a começar em `inicio`, a dar a volta), a panorâmica na 2.ª e a pequena na 7.ª."""
        l = [{'image': f'/assets/uploads/fotos/{reais[(inicio + k) % len(reais)]}'} for k in range(10)]
        l.insert(1, {'image': pan, 'alt': alt})
        l.insert(6, {'image': peq})
        return l

    caminho = os.path.join(raiz, 'data', 'content.json')
    with open(caminho, encoding='utf-8') as f:
        c = json.load(f)
    c['capa'] = {'fotos': fila(0)}
    c['servicos'] = {'fotos': fila(7)}
    c['loja'] = {'fotos': fila(14)}
    c['pneus'] = {'novos': {'image': pan, 'alt': alt}, 'seminovos': {'image': peq}}
    c['sobre'] = {'image': alto, 'alt': alt}
    with open(caminho, 'w', encoding='utf-8') as f:
        json.dump(c, f, ensure_ascii=False, indent=2)

    caminho = os.path.join(raiz, 'data', 'site.json')
    with open(caminho, encoding='utf-8') as f:
        s = json.load(f)
    t = s['textos']
    t['topo']['titulo1'] = com_tamanho(['Ç', 'Peças,', 'pneus', 'e', 'jantes', 'de', 'qualidade', 'garantida'], 80)
    t['topo']['titulo2'] = com_tamanho(['ao', 'melhor', 'preço', 'de', 'revenda', 'na', 'região', 'de', 'Ovar'], 80)
    t['topo']['titulo3'] = com_tamanho(['Á', 'beira', 'da', 'estrada,', 'em', 'Arada,', 'Ovar,', 'Águeda', 'e', 'Feira'], 80)
    t.setdefault('pneus', {})['seminovos'] = ''
    s['servicos'][0]['titulo'] = com_tamanho(['Montagem', '&', 'Equilibragem', '"Premium"', 'de', 'jantes', 'grandes'], 60)
    s['contactos']['email'] = 'orcamentos.e.marcacoes.da.oficina.de.arada@armazem-ovar.pt'
    s['contactos']['email'] = s['contactos']['email'].replace('@', 'x' * (60 - len(s['contactos']['email'])) + '@', 1)
    s['horario']['nota'] = com_tamanho(['Encerrado', 'nos', 'feriados', 'nacionais', 'e', 'municipais;', 'em', 'agosto,',
                                        'fechamos', 'ao', 'sábado', 'à', 'tarde', '(marcações', 'pelo', 'WhatsApp).'], 200)
    s['horario']['dias']['sab'] = [{'abre': '09:00', 'fecha': '13:00'}, {'abre': '14:30', 'fecha': '19:00'}]
    with open(caminho, 'w', encoding='utf-8') as f:
        json.dump(s, f, ensure_ascii=False, indent=2)
        f.write('\n')

    print(f'dados no limite em {raiz}: filas com 12 (panorâmica 4000×1000, pequena 400×300), «Visite-nos» ao alto; '
          f'títulos {[len(t["topo"][k]) for k in ("titulo1", "titulo2", "titulo3")]}, serviço {len(s["servicos"][0]["titulo"])}, '
          f'email {len(s["contactos"]["email"])}, nota do horário {len(s["horario"]["nota"])}, sábado com dois períodos, seminovos vazio.')


if __name__ == '__main__':
    main()
