/* =============================================================
   ARMAZÉM DOS PNEUS — site.js (a aparência C «Revenda», dez 2026)
   O comportamento das páginas: o do laboratório (assets/c/c.js e
   assets/comum/orcamento.js do retrato aprovado), com o horário e o número do
   WhatsApp lidos da página, que a publicação escreve a partir do painel
   (.github/injetar-conteudo.py). Não pede nada a outros sites.

   1. As duas funções puras, antes de qualquer acesso ao DOM (a bateria
      .github/test-guardas.mjs corre-as num vm, sem document):
        window.APHorario.estado(periodos, agora) → { aberto, texto }
          periodos: { seg: [['09:00', '19:00']], …, dom: [] } (o data-horario
          de cada .horario); agora: um Date. A hora é a de Lisboa, venha o
          relógio de onde vier: «Aberto agora · fecha às 19:00», «Fechado · abre
          hoje às 9:00», «Fechado · abre segunda às 9:00» ou «Fechado».
        window.APOrcamento.mensagem({ nome, servico, medida, mensagem }) → o
          texto do WhatsApp do pedido de orçamento.
   2. O menu do telemóvel (ecrã inteiro, por baixo do cabeçalho): abre e fecha
      no botão, fecha com o Esc, numa ligação ou ao passar para o computador; o
      resto da página fica inerte enquanto está aberto.
   3. As filas de fotografias que deslizam ([data-fila]): as setas (só com
      rato), apagadas nas pontas.
   4. O cabeçalho ganha a classe topo--rolado quando a página desce.
   5. «Aberto agora»: em cada .horario[data-horario], o [data-aberto] de dentro
      diz o estado, e data-aberto="sim|nao" (para o CSS); a cada minuto.
   6. O pedido de orçamento (#quote-form): escreve a mensagem e abre o WhatsApp
      com ela, para o cliente a enviar; sem nome, o campo fica marcado
      (aria-invalid) e com o foco, e nada se abre.
   7. O ano do rodapé ([data-year]).
   ============================================================= */
/* As visitas do site: a página e de onde se veio, sem cookies nem nada guardado no browser. Recarregar ou voltar atrás não é outra visita. */
try { if (!navigator.webdriver) navigator.sendBeacon('/visita', JSON.stringify({ c: location.pathname, o: /^(reload|back_forward)$/.test((performance.getEntriesByType('navigation')[0] || {}).type) ? location.hostname : document.referrer ? new URL(document.referrer).hostname : '' })); } catch (e) { /* contar nunca estraga a página */ }

(function () {
  'use strict';

  /* ---------- 1. As funções puras ---------- */
  var DIAS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'];
  var NOME = { seg: 'segunda', ter: 'terça', qua: 'quarta', qui: 'quinta', sex: 'sexta', sab: 'sábado', dom: 'domingo' };
  var DO_INGLES = { Mon: 'seg', Tue: 'ter', Wed: 'qua', Thu: 'qui', Fri: 'sex', Sat: 'sab', Sun: 'dom' };
  var HORA = /^([01]?[0-9]|2[0-3]):[0-5][0-9]$/;

  function minutos(hhmm) { var p = hhmm.split(':'); return Number(p[0]) * 60 + Number(p[1]); }
  /* «09:00» → «9:00» (como o horário da página as escreve) */
  function hora(hhmm) { var p = hhmm.split(':'); return Number(p[0]) + ':' + p[1]; }

  /* O dia da semana e os minutos desde a meia-noite, em Lisboa */
  function emLisboa(agora) {
    var o = {};
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Lisbon', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(agora).forEach(function (p) { o[p.type] = p.value; });
    return { dia: DO_INGLES[o.weekday], minutos: (Number(o.hour) % 24) * 60 + Number(o.minute) };
  }

  /* Os períodos de um dia, bem escritos e pela ordem em que abrem */
  function periodosDe(periodos, dia) {
    var lista = periodos && Array.isArray(periodos[dia]) ? periodos[dia] : [];
    return lista.filter(function (p) {
      return Array.isArray(p) && HORA.test(String(p[0])) && HORA.test(String(p[1])) && minutos(p[0]) < minutos(p[1]);
    }).sort(function (a, b) { return minutos(a[0]) - minutos(b[0]); });
  }

  function estado(periodos, agora) {
    var n = emLisboa(agora || new Date());
    var hoje = periodosDe(periodos, n.dia);
    var i;
    for (i = 0; i < hoje.length; i++) {
      if (n.minutos >= minutos(hoje[i][0]) && n.minutos < minutos(hoje[i][1])) return { aberto: true, texto: 'Aberto agora · fecha às ' + hora(hoje[i][1]) };
    }
    for (i = 0; i < hoje.length; i++) {
      if (n.minutos < minutos(hoje[i][0])) return { aberto: false, texto: 'Fechado · abre hoje às ' + hora(hoje[i][0]) };
    }
    var d = DIAS.indexOf(n.dia);
    for (i = 1; i <= 7; i++) {
      var dia = DIAS[(d + i) % 7];
      var iv = periodosDe(periodos, dia);
      if (iv.length) return { aberto: false, texto: 'Fechado · abre ' + NOME[dia] + ' às ' + hora(iv[0][0]) };
    }
    return { aberto: false, texto: 'Fechado' };
  }

  function mensagem(campos) {
    var c = campos || {};
    var t = function (v) { return String(v == null ? '' : v).trim(); };
    var nome = t(c.nome), servico = t(c.servico), medida = t(c.medida), msg = t(c.mensagem);
    return 'Olá! Sou ' + nome + '.' + (servico ? ' Preciso de: ' + servico + '.' : '') +
      (medida ? ' Medida do pneu: ' + medida + '.' : '') + (msg ? ' ' + msg : '') + ' Podem dar-me um orçamento?';
  }

  window.APHorario = { estado: estado };
  window.APOrcamento = { mensagem: mensagem };

  if (typeof document === 'undefined') return;
  var doc = document;
  var topo = doc.querySelector('.topo');
  var computador = window.matchMedia('(min-width: 1024px)');
  var reduzido = window.matchMedia('(prefers-reduced-motion: reduce)');
  var mudar = function (mq, f) { if (mq.addEventListener) mq.addEventListener('change', f); else if (mq.addListener) mq.addListener(f); };

  /* ---------- 2. O menu do telemóvel ---------- */
  var botao = doc.querySelector('[data-menu]');
  var menu = doc.getElementById('menu');
  function inertes(sim) {
    var fora = doc.querySelectorAll('body > main, body > footer, body > .saltar');
    for (var i = 0; i < fora.length; i++) {
      if (sim) fora[i].setAttribute('inert', ''); else fora[i].removeAttribute('inert');
    }
  }
  function abrir() {
    menu.hidden = false;
    if (topo) topo.classList.add('topo--menu');
    doc.body.classList.add('menu-aberto');
    botao.setAttribute('aria-expanded', 'true');
    botao.setAttribute('aria-label', 'Fechar o menu');
    inertes(true);
    var dentro = menu.querySelector('.menu__dentro');
    if (dentro) dentro.focus({ preventScroll: true });
  }
  function fechar(devolverFoco) {
    if (menu.hidden) return;
    menu.hidden = true;
    if (topo) topo.classList.remove('topo--menu');
    doc.body.classList.remove('menu-aberto');
    botao.setAttribute('aria-expanded', 'false');
    botao.setAttribute('aria-label', 'Abrir o menu');
    inertes(false);
    if (devolverFoco) botao.focus({ preventScroll: true });
  }
  if (botao && menu) {
    botao.addEventListener('click', function () { if (menu.hidden) abrir(); else fechar(true); });
    menu.addEventListener('click', function (e) { if (e.target.closest('a')) fechar(false); });
    doc.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !menu.hidden) fechar(true); });
    mudar(computador, function () { if (computador.matches) fechar(false); });
  }

  /* ---------- 3. As filas que deslizam ----------
     Marcação: <div data-fila> com a lista que rola (.fila__lista) e, logo a
     seguir ao pai da fila (ou à própria fila), <div data-fila-setas hidden>
     com [data-fila-ant] e [data-fila-seg]. */
  var comRato = window.matchMedia('(hover: hover) and (pointer: fine)');
  var filas = doc.querySelectorAll('[data-fila]');
  for (var f = 0; f < filas.length; f++) (function (fila) {
    var lista = fila.querySelector('.fila__lista');
    var setas = [fila.nextElementSibling, fila.parentElement && fila.parentElement.nextElementSibling].filter(function (s) {
      return s && s.hasAttribute('data-fila-setas');
    })[0];
    if (!lista || !setas) return;
    var ant = setas.querySelector('[data-fila-ant]');
    var seg = setas.querySelector('[data-fila-seg]');
    if (!ant || !seg) return;
    function passo() { return Math.max(240, Math.round(lista.clientWidth * 0.75)); }
    function atualizar() {
      var max = lista.scrollWidth - lista.clientWidth;
      setas.hidden = !comRato.matches || max < 8;
      ant.disabled = lista.scrollLeft <= 4;
      seg.disabled = lista.scrollLeft >= max - 4;
    }
    function ir(sentido) { lista.scrollBy({ left: sentido * passo(), behavior: reduzido.matches ? 'auto' : 'smooth' }); }
    ant.addEventListener('click', function () { ir(-1); });
    seg.addEventListener('click', function () { ir(1); });
    var pedido = false;
    lista.addEventListener('scroll', function () {
      if (pedido) return;
      pedido = true;
      requestAnimationFrame(function () { pedido = false; atualizar(); });
    }, { passive: true });
    window.addEventListener('resize', atualizar);
    if ('ResizeObserver' in window) new ResizeObserver(atualizar).observe(lista);
    window.addEventListener('load', atualizar);
    mudar(comRato, atualizar);
    atualizar();
  })(filas[f]);

  /* ---------- 4. O cabeçalho quando a página desce ---------- */
  if (topo) {
    var rolado = function () { topo.classList.toggle('topo--rolado', window.scrollY > 4); };
    window.addEventListener('scroll', rolado, { passive: true });
    rolado();
  }

  /* ---------- 5. «Aberto agora» ---------- */
  var horarios = [];
  var blocos = doc.querySelectorAll('.horario[data-horario]');
  for (var h = 0; h < blocos.length; h++) {
    var alvo = blocos[h].querySelector('[data-aberto]');
    var periodos = null;
    try { periodos = JSON.parse(blocos[h].getAttribute('data-horario')); } catch (e) { periodos = null; }
    if (alvo && periodos && typeof periodos === 'object') horarios.push({ alvo: alvo, periodos: periodos });
  }
  function pintar() {
    var agora = new Date();
    horarios.forEach(function (x) {
      var e = estado(x.periodos, agora);
      x.alvo.textContent = e.texto;
      x.alvo.setAttribute('data-aberto', e.aberto ? 'sim' : 'nao');
    });
  }
  if (horarios.length) { pintar(); setInterval(pintar, 60000); }

  /* ---------- 6. O pedido de orçamento → WhatsApp ---------- */
  var form = doc.getElementById('quote-form');
  if (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var valor = function (n) { var c = form.elements[n]; return c ? String(c.value || '').trim() : ''; };
      var campoNome = form.elements.nome;
      if (!valor('nome')) {
        if (campoNome) { campoNome.setAttribute('aria-invalid', 'true'); campoNome.focus(); }
        return;
      }
      if (campoNome) campoNome.removeAttribute('aria-invalid');
      var texto = mensagem({ nome: valor('nome'), servico: valor('servico'), medida: valor('medida'), mensagem: valor('mensagem') });
      // O número vem da meta ap:whatsapp (a publicação escreve-a a partir do painel); o de hoje fica como recurso.
      var m = doc.querySelector('meta[name="ap:whatsapp"]');
      var wa = m && /^[0-9]{9,15}$/.test(m.content) ? m.content : '351935218857';
      window.open('https://wa.me/' + wa + '?text=' + encodeURIComponent(texto), '_blank', 'noopener');
    });
    // O nome escrito: a marca de erro sai logo.
    if (form.elements.nome) form.elements.nome.addEventListener('input', function () {
      if (this.value.trim()) this.removeAttribute('aria-invalid');
    });
  }

  /* ---------- 7. O ano do rodapé ---------- */
  var anos = doc.querySelectorAll('[data-year]');
  for (var a = 0; a < anos.length; a++) anos[a].textContent = String(new Date().getFullYear());
})();

/* ——— assinatura-r-digital 1.3.1: vem de ~/Websites/_ferramentas/assinatura-r-digital; atualiza-se com o instalar.mjs de lá ——— */
/* No iPhone, por trás da barra do Safari via-se a cor da página, e a faixa parecia cortada. O Safari pinta essa zona com a cor do que estiver fixo no
   fundo do ecrã, mas não a lê enquanto a página ressalta no fim: por isso a cor entra mal o rodapé lá chega, numa tira de 12 px, e já está certa quando
   a faixa aparece. Por baixo da faixa vai mais um bocado da mesma cor, que só se vê no ressalto. Noutros programas do iPhone, sem essa zona, a tira só
   entra quando a faixa a tapa. O fundo da página não se muda, porque o Safari usa-o também na faixa da hora. Num rodapé em cartão não faz nada.
   Em todos os aparelhos, o <html> tem a classe assinatura-rd-rodape enquanto o rodapé está no ecrã, e assinatura-rd-vista enquanto está a faixa: com a
   primeira sai a barra de compra, com a segunda desviam-se os botões. O ponto e vírgula do princípio separa-o do que o site tiver antes. */
;(function () {
  var html = document.documentElement, faixa = document.querySelector('.assinatura-rd'), rodape, cedo, tira, cauda, fechada = false, posta = false, pressa = 0, toques, dedo, onde = 0, quando = 0, impulso = 0, largou = 0, calma;
  if (!faixa || !window.IntersectionObserver) return;
  rodape = faixa.closest('footer') || faixa;
  function diz(quem, classe) { new IntersectionObserver(function (es) { html.classList.toggle(classe, es[es.length - 1].isIntersecting); }).observe(quem); }
  diz(rodape, 'assinatura-rd-rodape'); diz(faixa, 'assinatura-rd-vista');
  if (!window.CSS || !CSS.supports('-webkit-touch-callout', 'none')) return;
  cedo = /iPhone.+Version\/(2[6-9]|[3-9]\d)\./.test(navigator.userAgent); // o Safari com a barra por cima da página: desde o iOS 26
  // a cor da faixa tal como se vê: o véu dela por cima do que tiver atrás
  function cor() {
    var soma = [0, 0, 0], falta = 1, e, c, n, k, i;
    for (e = faixa; falta > .001; e = e && e.parentElement) {
      c = e ? getComputedStyle(e).backgroundColor : 'rgb(255, 255, 255)';
      n = (c.match(/[\d.]+(?:e-?\d+)?/g) || []).map(Number); k = /^rgb/.test(c) ? 1 : /^color\(srgb /.test(c) ? 255 : 0;
      if (!k || n.length < 3) return '';
      if (n.length < 4) n[3] = 1;
      for (i = 0; i < 3; i++) soma[i] += n[i] * k * n[3] * falta;
      falta *= 1 - n[3];
    }
    return 'rgb(' + soma.map(Math.round).join(', ') + ')';
  }
  // entra na página e sai dela (display), e não só da vista: o Safari só torna a ler quando uma peça fixa entra ou sai
  function por(c) { tira.style.backgroundColor = c; tira.style.display = c ? 'block' : 'none'; }
  function ver() {
    // a faixa tem de fechar a página, de lado a lado. No Safari a tira entra já com 48 px de rodapé: com menos, via-se por baixo dos cantos redondos
    var f = faixa.getBoundingClientRect(), chao = rodape.getBoundingClientRect().top, c,
      fecha = f.bottom + scrollY >= html.scrollHeight - 1 && f.width >= html.clientWidth - 1,
      quer = fecha && (posta && pressa > 0 || (cedo ? chao - pressa * 120 : f.top) <= innerHeight - (cedo ? 48 : 12) + .5); // depois de entrar, fica enquanto a página descer: há notícias mal medidas, e a cor piscava
    if (fecha === fechada && quer === posta) return;
    c = fecha ? cor() : '';
    cauda.style.color = c; cauda.style.display = c ? 'block' : 'none'; // a cauda está sempre posta: a meio de um impulso, o Safari já não a mostrava a tempo
    if (quer !== posta) {
      html.classList.toggle('assinatura-rd-rodape', quer || chao < innerHeight); // já, e não quando o observador avisar: a barra de compra tem de largar o sítio antes de o Safari ler
      por(quer ? c : '');
    }
    fechada = fecha; posta = quer;
  }
  function peca(nome) { var e = document.createElement('i'); e.className = 'assinatura-rd__' + nome; e.setAttribute('aria-hidden', 'true'); return faixa.appendChild(e); }
  tira = peca('tira'); cauda = peca('cauda'); por(''); cauda.style.display = 'none';
  new IntersectionObserver(ver, { threshold: [0, .1, .2, .3, .4, .5, .6, .7, .8, .9, 1] }).observe(rodape);
  addEventListener('resize', ver);
  // Enquanto encolhe a barra dele, o Safari só diz por onde vai a página de 100 em 100 ms. Num rodapé curto, com um impulso forte, a primeira notícia já
  // vinha do ressalto, tarde demais para ele ler. Por isso conta-se com a pressa do dedo, em px por ms: se o rodapé lá chega antes da notícia seguinte,
  // a cor entra já. Se afinal a página parar antes, sai. Logo depois de levantar o dedo vale a pressa dele: as primeiras notícias ainda vêm atrasadas
  function corre(v) { pressa = Math.max(0, Math.min(v, 12)); ver(); clearTimeout(calma); calma = setTimeout(function () { pressa = 0; if (!toques) dedo = false; ver(); }, 200); }
  addEventListener('scroll', function () {
    var t = performance.now(), v = (scrollY - onde) / Math.max(16, Math.min(t - quando, 100));
    onde = scrollY; quando = t;
    if (dedo && v) corre(t - largou < 200 ? Math.max(v, impulso) : v); else ver();
  }, { passive: true });
  if (cedo) ['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(function (nome, i) {
    addEventListener(nome, function (e) {
      var a;
      if (i < 1) { toques = []; dedo = true; impulso = 0; }
      if (i < 2) { toques = (toques || []).concat([[e.timeStamp, e.touches[0].screenY]]).slice(-4); return; }
      a = toques; toques = null; largou = performance.now();
      if (i < 3 && a && a[1]) impulso = (a[0][1] - a[a.length - 1][1]) / Math.max(16, e.timeStamp - a[0][0]);
      dedo = impulso > .3; // um toque num link não é impulso: o salto que se segue é da própria página
      if (dedo) corre(impulso);
    }, { passive: true });
  });
  // acabou de sair o que estava fixo por cima (a barra de compra, o aviso dos cookies): a tira torna a entrar, para o Safari a ler
  addEventListener('transitionend', function (e) {
    if (posta && e.target.nodeType === 1 && getComputedStyle(e.target).position === 'fixed') { por(''); tira.getBoundingClientRect(); por(cor()); }
  });
})();
/* ——— fim da assinatura-r-digital ——— */
