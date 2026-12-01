/* UM PDF DE TEXTO, SEM DEPENDÊNCIAS (copiado do ithos-cathelier-api, src/pdf.js,
 * a 1 dez 2026; o mesmo código nos dois).
 *
 * Para o anexo da confirmação (mail.js, confirmacaoCliente): as condições da
 * compra, a garantia, o vendedor, os centros de arbitragem, os Termos e o
 * formulário de livre resolução, que a lei manda dar em suporte duradouro
 * (DL 24/2014, art. 6.º; DL 7/2004, art. 31.º) e que antes enchiam o corpo do
 * email (o Renato, 1 dez 2026: «os emails estão gigantes e com uma data de
 * informação desnecessária»). Um PDF anexado é um ficheiro que o cliente
 * guarda tal como o recebeu.
 *
 * Só o que é preciso: páginas A4, Helvetica e Helvetica-Bold (as fontes de
 * base de qualquer leitor de PDF, sem nada embutido), texto em WinAnsi -- que
 * tem os acentos do português, o «€», as aspas e os travessões --, quebra de
 * linha pela largura real das letras, e páginas novas quando o texto acaba.
 * Síncrono, para a confirmação continuar a ser uma função simples.
 *
 *   const pdf = novoPdf({ titulo });
 *   pdf.titulo('…'); pdf.texto('…', { tamanho, negrito, cor }); pdf.espaco(8);
 *   const bytes = pdf.fim();   // Uint8Array
 */

/* As larguras da Helvetica (AFM da Adobe, em milésimos do corpo), pelo código
   WinAnsi. As que faltam valem 556, que é a largura da maior parte das letras. */
const LARGURAS = (() => {
  const w = new Array(256).fill(556);
  const por = (cars, v) => { for (const c of cars) w[c.charCodeAt(0)] = v; };
  por(' !,./:;[\\]', 278); por('"', 355); por("'", 191); por('()-`', 333); por('*', 389);
  por('+<=>~', 584); por('%', 889); por('&', 667); por('@', 1015); por('^', 469);
  por('{}', 334); por('|', 260);
  por('ABEKPSVXY', 667); por('CDHNRUw', 722); por('FTZ', 611); por('GOQ', 778);
  por('I', 278); por('J', 500); por('L', 556); por('M', 833); por('W', 944);
  por('cksvxyz', 500); por('fit', 278); por('ijl', 222); por('m', 833); por('r', 333);
  /* WinAnsi acima de 127 (os que o português usa). */
  const ac = (codigo, v) => { w[codigo] = v; };
  ac(0x80, 556); ac(0x85, 1000); ac(0x91, 222); ac(0x92, 222); ac(0x93, 333); ac(0x94, 333);
  ac(0x96, 556); ac(0x97, 1000); ac(0xAA, 370); ac(0xAB, 556); ac(0xB0, 400); ac(0xB7, 278);
  ac(0xBA, 365); ac(0xBB, 556); ac(0xD7, 584);
  for (let c = 0xC0; c <= 0xC5; c++) ac(c, 667);           // À-Å
  ac(0xC7, 722); for (let c = 0xC8; c <= 0xCB; c++) ac(c, 667);
  for (let c = 0xCC; c <= 0xCF; c++) ac(c, 278);
  ac(0xD1, 722); for (let c = 0xD2; c <= 0xD6; c++) ac(c, 778);
  for (let c = 0xD9; c <= 0xDC; c++) ac(c, 722);
  ac(0xE7, 500); for (let c = 0xEC; c <= 0xEF; c++) ac(c, 278);
  return w;
})();

/* Unicode -> WinAnsi. O que não existe em WinAnsi vira um equivalente, ou «?». */
const FORA_DO_LATIN1 = { '€': 0x80, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97 };
const SUBSTITUTOS = { '→': '->', ' ': ' ', ' ': ' ', ' ': ' ' };
function winAnsi(texto) {
  const out = [];
  for (const ch of String(texto ?? '')) {
    const s = SUBSTITUTOS[ch];
    if (s) { for (const c of s) out.push(c.charCodeAt(0)); continue; }
    const cp = ch.codePointAt(0);
    if (FORA_DO_LATIN1[ch]) out.push(FORA_DO_LATIN1[ch]);
    else if (cp >= 32 && cp <= 126) out.push(cp);
    else if (cp >= 0xA0 && cp <= 0xFF) out.push(cp);
    else out.push(0x3F);
  }
  return out;
}

const largura = (codigos, tamanho, negrito) => codigos.reduce((t, c) => t + LARGURAS[c], 0) * tamanho / 1000 * (negrito ? 1.07 : 1);

/* Uma cadeia de PDF em ASCII: os parênteses e a barra escapados, o resto
   acima de 127 em octal -- assim o ficheiro nunca depende da codificação do
   sítio onde é guardado. */
const cadeia = (codigos) => `(${codigos.map((c) => (c === 0x28 || c === 0x29 || c === 0x5C ? `\\${String.fromCharCode(c)}`
  : c < 32 || c > 126 ? `\\${c.toString(8).padStart(3, '0')}` : String.fromCharCode(c))).join('')})`;

const A4 = { w: 595.28, h: 841.89 };

export function novoPdf({ titulo = '', margem = 56 } = {}) {
  const paginas = [];
  let ops = null;
  let y = 0;
  const util = A4.w - 2 * margem;
  const pagina = () => { ops = []; paginas.push(ops); y = A4.h - margem; };
  pagina();

  /* Uma linha de texto, já partida, na posição atual. */
  const escrever = (codigos, { tamanho, negrito, cor }) => {
    const [r, g, b] = cor;
    ops.push(`BT /${negrito ? 'F2' : 'F1'} ${tamanho} Tf ${r} ${g} ${b} rg ${margem} ${y.toFixed(2)} Td ${cadeia(codigos)} Tj ET`);
  };

  /* Partir um parágrafo pela largura útil, palavra a palavra (uma palavra
     maior do que a linha -- um endereço -- parte-se onde couber). */
  const partir = (texto, tamanho, negrito) => {
    const linhas = [];
    const cabe = (s) => largura(winAnsi(s), tamanho, negrito) <= util;
    for (const bloco of String(texto ?? '').split('\n')) {
      let atual = '';
      for (const p of bloco.split(/ +/)) {
        const tenta = atual ? `${atual} ${p}` : p;
        if (cabe(tenta)) { atual = tenta; continue; }
        if (atual) linhas.push(atual);
        let resto = p;
        while (!cabe(resto) && [...resto].length > 1) {
          const letras = [...resto];
          let n = letras.length - 1;
          while (n > 1 && !cabe(letras.slice(0, n).join(''))) n--;
          linhas.push(letras.slice(0, n).join(''));
          resto = letras.slice(n).join('');
        }
        atual = resto;
      }
      linhas.push(atual);
    }
    return linhas.map(winAnsi);
  };

  const api = {
    /** Um parágrafo. */
    texto(texto, { tamanho = 10, negrito = false, cor = [0.16, 0.14, 0.13], entrelinha = 1.45, depois = 6 } = {}) {
      const alto = tamanho * entrelinha;
      for (const linha of partir(texto, tamanho, negrito)) {
        if (y - alto < margem) pagina();
        y -= alto;
        if (linha.length) escrever(linha, { tamanho, negrito, cor });
      }
      y -= depois;
      return api;
    },
    /** O título de uma secção, em maiúsculas pequenas e cinzento. */
    seccao(texto) {
      if (y - 40 < margem) pagina();
      y -= 10;
      return api.texto(String(texto).toUpperCase(), { tamanho: 8.5, negrito: true, cor: [0.43, 0.39, 0.36], depois: 4 });
    },
    /** O título do documento. */
    titulo(texto) { return api.texto(texto, { tamanho: 16, negrito: true, depois: 2 }); },
    /** Espaço vertical. */
    espaco(pontos = 8) { y -= pontos; return api; },
    /** Um filete a toda a largura. */
    filete() {
      if (y - 12 < margem) pagina();
      y -= 6;
      ops.push(`0.85 0.82 0.78 RG 0.6 w ${margem} ${y.toFixed(2)} m ${(A4.w - margem).toFixed(2)} ${y.toFixed(2)} l S`);
      y -= 6;
      return api;
    },
    /** Os bytes do ficheiro. */
    fim() {
      const objs = [];
      const novo = (corpo) => { objs.push(corpo); return objs.length; };
      const catalogo = novo('');
      const raiz = novo('');
      const f1 = novo('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
      const f2 = novo('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
      const filhos = paginas.map((p, i) => {
        const rodape = `BT /F1 7.5 Tf 0.55 0.5 0.47 rg ${margem} 30 Td ${cadeia(winAnsi(`${titulo}${titulo ? ' · ' : ''}${i + 1}/${paginas.length}`))} Tj ET`;
        const fluxo = [...p, rodape].join('\n');
        const conteudo = novo(`<< /Length ${fluxo.length} >>\nstream\n${fluxo}\nendstream`);
        return novo(`<< /Type /Page /Parent ${raiz} 0 R /MediaBox [0 0 ${A4.w} ${A4.h}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${conteudo} 0 R >>`);
      });
      objs[catalogo - 1] = `<< /Type /Catalog /Pages ${raiz} 0 R >>`;
      objs[raiz - 1] = `<< /Type /Pages /Kids [${filhos.map((n) => `${n} 0 R`).join(' ')}] /Count ${filhos.length} >>`;
      const info = novo(`<< /Title ${cadeia(winAnsi(titulo))} /Producer (armazem-dos-pneus) >>`);
      let out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
      const offsets = [];
      objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
      const xref = out.length;
      out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
      out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalogo} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
      /* Tudo é ASCII menos os quatro bytes do comentário binário: um a um. */
      return Uint8Array.from(out, (c) => c.charCodeAt(0) & 0xFF);
    },
  };
  return api;
}

/** O texto que um PDF destes mostra, de volta (para os testes lerem o anexo). */
export function textoDoPdf(bytes) {
  /* Aos bocados: um PDF com os Termos inteiros passa as dezenas de milhar de
     bytes, e espalhá-los num só fromCharCode rebenta a pilha. */
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  const ESPECIAIS = Object.fromEntries(Object.entries(FORA_DO_LATIN1).map(([k, v]) => [v, k]));
  const linhas = [];
  for (const m of s.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)) {
    linhas.push(m[1].replace(/\\([0-7]{3}|.)/g, (_, e) => {
      if (e.length === 3) { const c = parseInt(e, 8); return ESPECIAIS[c] ?? String.fromCharCode(c); }
      return e;
    }));
  }
  return linhas.join('\n');
}
