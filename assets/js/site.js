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

/* ——— assinatura-r-digital 1.5.0: vem de ~/Websites/_ferramentas/assinatura-r-digital; atualiza-se com o instalar.mjs de lá ——— */
/* No iPhone, por trás da barra do Safari vê-se a página até ao fundo do ecrã; por baixo do fim dela, só a cor de fundo da página: a faixa parecia cortada.
   Ao chegar devagar, o fundo da página passa a ser o da faixa, e a cor de sempre fica por cima dele, numa imagem lisa: à vista não muda nada, e por baixo
   da faixa a cor segue. Mas o Safari mostra o fundo em tudo o que ainda não pintou, e mudá-lo obriga-o a pintar tudo: num impulso, o ecrã ficava escuro 0,1 s.
   Por isso, num impulso até ao fim, e com a página parada nele, a cor vem de uma tira fixa de 12 px, que o Safari estica até ao fundo do ecrã.
   Nos outros programas do iPhone, e com ele deitado, em que os lados também mostram o fundo, há só a tira, que entra quando a faixa a tapa. Por baixo da
   faixa vai mais um bocado da mesma cor, que só se vê no ressalto. Num rodapé em cartão não faz nada.
   Em todos os aparelhos, o <html> tem a classe assinatura-rd-rodape enquanto o rodapé está no ecrã, e assinatura-rd-vista enquanto está a faixa: com a
   primeira sai a barra de compra, com a segunda desviam-se os botões. O ponto e vírgula do princípio separa-o do que o site tiver antes. */
;(function () {
  var html = document.documentElement, body = document.body, faixa = document.querySelector('.assinatura-rd'), rodape, safari, tira, cauda, cimo, pagina = '', escrito, fechada = false, posta = false, dentro = false,
    suja = false, olhou = -1e3, prazo = 0, vez, desce = false, calmo = true, pressa = 0, sobe = 0, toques, andou, dedo, passos = [[0, 0]], seguidas = 0, impulso = 0, partida = 0, tocou = 0, entrada = 0, vem, calma,
    capa, menu, corDoMenu, atento, quadro, espera;
  if (!faixa || !window.IntersectionObserver) return;
  rodape = faixa.closest('footer') || faixa;
  function diz(quem, classe) { new IntersectionObserver(function (es) { html.classList.toggle(classe, es[es.length - 1].isIntersecting); }).observe(quem); }
  diz(faixa, 'assinatura-rd-vista');
  if (!window.CSS || !CSS.supports('-webkit-touch-callout', 'none')) return diz(rodape, 'assinatura-rd-rodape'); // no iPhone é o ver() que a põe
  safari = /iPhone.+Version\/(2[6-9]|[3-9]\d)\./.test(navigator.userAgent); // o Safari com a barra por cima da página: desde o iOS 26
  // a cor de um elemento tal como se vê: o véu dele por cima do que tiver atrás
  function cor(e) {
    var soma = [0, 0, 0], falta = 1, c, n, k, i;
    for (; falta > .001; e = e && e.parentElement) {
      c = e === body && pagina || (e ? getComputedStyle(e).backgroundColor : 'rgb(255, 255, 255)');
      n = (c.match(/[\d.]+(?:e-?\d+)?/g) || []).map(Number); k = /^rgb/.test(c) ? 1 : /^color\(srgb /.test(c) ? 255 : 0;
      if (!k || n.length < 3) return '';
      if (n.length < 4) n[3] = 1;
      for (i = 0; i < 3; i++) soma[i] += n[i] * k * n[3] * falta;
      falta *= 1 - n[3];
    }
    return 'rgb(' + soma.map(Math.round).join(', ') + ')';
  }
  // o que está preso a uma altura do ecrã, de lado a lado: é a meio dela que o Safari lê
  function largo(e) { return e.offsetWidth >= innerWidth * .9; }
  function preso(e) { return largo(e) && /fixed|sticky/.test(getComputedStyle(e).position); }
  function presoEm(y) { for (var e = document.elementFromPoint(innerWidth / 2, y); e; e = e.parentElement) if (e !== tira && preso(e)) return e; }
  // A faixa da hora é ele que a pinta, com a cor do que estiver preso no cimo. Mas se essa cor for meio transparente, ou se houver desfoque, entra nela a do
  // fundo da página: enquanto essa for a da faixa, uma peça que não se vê, por cima do cabeçalho, dá-lhe a cor que lá estava. Por baixo de um menu aberto, não.
  // Num cabeçalho sem cor nenhuma ele não a pinta (vê-se a página a passar), e a peça não entra
  function doCimo() {
    var e = document.elementFromPoint(innerWidth / 2, 4), z = 'auto', turva, c, s;
    if (!presoEm(4)) e = [].find.call(document.querySelectorAll('header'), function (h) { var r = h.getBoundingClientRect(); return preso(h) && r.top < 4 && r.bottom > 4; }); // não se deixa tocar
    for (;; e = e.parentElement) {
      if (!e || e === body) return;
      s = getComputedStyle(e);
      if ((s.backdropFilter || s.webkitBackdropFilter || 'none') !== 'none') turva = true;
      else if (!c && largo(e) && !/, 0\)$/.test(s.backgroundColor)) c = e;
      if ((turva || c) && preso(e)) break;
    }
    if (!turva && /^rgb\(/.test(getComputedStyle(c).backgroundColor)) return;
    cimo.style.backgroundColor = cor(turva ? body : c);
    for (; e; e = e.parentElement) if ((s = getComputedStyle(e).zIndex) !== 'auto') z = s;
    cimo.style.zIndex = z; cimo.style.display = 'block';
  }
  // Por baixo do fim da página o Safari mostra a cor do <body> por cima da do <html>, e às imagens não liga: por isso a cor de sempre passa a imagem, no
  // <html>, que fica atrás de tudo
  function fundo(c) {
    var i = getComputedStyle(html).backgroundImage, d = c && cor(body), h = html.style, b = body.style;
    if (!c === !pagina || c && !d) return;
    cimo.style.display = 'none';
    if (c) { doCimo(); escrito = [h.backgroundColor, h.backgroundImage, b.backgroundColor]; }
    pagina = d;
    h.backgroundColor = c || escrito[0]; b.backgroundColor = c ? 'transparent' : escrito[2];
    h.backgroundImage = c ? (i === 'none' ? '' : i + ', ') + 'linear-gradient(' + d + ', ' + d + ')' : escrito[1];
  }
  // A tira entra na página e sai dela (display), e não só da vista: o Safari só torna a ler o que está fixo na borda de baixo quando uma peça fixa entra ou sai
  function por(c) {
    tira.style.display = 'none';
    if (!c) return;
    tira.getBoundingClientRect(); tira.style.backgroundColor = c; tira.style.display = 'block';
  }
  function presa() { return !!presoEm(innerHeight - 4); }
  // Uma barra de compra ou um aviso que saem a deslizar continuam a existir, e o Safari guardava a cor deles por trás da barra dele. Com o sítio livre, e fora
  // do ressalto (onde não lê), a tira entra um instante com a cor do que lá está a passar e sai: ele larga a cor, e torna a ver-se a página. Se ela for a
  // caminho do fim num impulso, espera: a tira vai entrar para ficar, e faz o mesmo
  function larga() {
    cancelAnimationFrame(vez); if (!posta) por(''); prazo = performance.now() + 2000;
    vez = requestAnimationFrame(function tenta() {
      if (!dentro || posta) return;
      if (presa() || pressa > 4 && entrada < 1 / 0 || scrollY > html.scrollHeight - innerHeight + .5) { if (performance.now() < prazo) vez = requestAnimationFrame(tenta); return; }
      por(cor([faixa, rodape].filter(function (e) { return e.getBoundingClientRect().top < innerHeight + 30; })[0] || body));
      vez = requestAnimationFrame(function () { if (posta) return; por(''); suja = presa(); if (suja) vez = requestAnimationFrame(tenta); });
    });
  }
  // De pé, no Safari, de onde vem a cor: 1 do fundo da página, 2 da tira, 0 de lado nenhum. Até 4 px por ms é o fundo, que só muda com o rodapé a entrar (ou
  // um pouco antes, se ele for baixo): o que aparece por pintar enquanto o Safari pinta tudo outra vez já é o rodapé, e não a página clara
  function sitio(falta, vista, ressalta) {
    var ja = posta ? 2 : pagina ? 1 : 0, livre = scrollY > 0 || !scrollY && (calmo || desce); // em cima, ao puxar a página para baixo, também se vê o fundo
    if (ressalta) return ja || 1; // aqui o Safari não lê a tira: não se troca nada
    if (calmo) return falta > 160 ? 0 : falta > 1 && livre ? 1 : 2;
    if (desce) return ja || (pressa > 4 ? performance.now() > entrada ? 2 : 0 : vista || falta < pressa * 150 + 130 ? 1 : 0);
    // a subir devagar, já é o fundo; num impulso, é a tira até o fim da página sair de trás da barra
    return !ja || falta > 160 ? 0 : livre && sobe < (posta ? .5 : 2) ? 1 : falta < 120 ? 2 : 0;
  }
  function ver() {
    var f = faixa.getBoundingClientRect(), topo = rodape.getBoundingClientRect().top, alto = html.scrollHeight, dePe = safari && innerHeight > innerWidth, t = performance.now(), tapada = f.top <= innerHeight - 11.5, c,
      fecha = f.bottom + scrollY >= alto - 1 && f.width >= html.clientWidth - 1, // a faixa tem de fechar a página, de lado a lado
      lugar = !fecha ? 0 : dePe ? sitio(f.bottom - innerHeight, topo - pressa * 40 < innerHeight, scrollY > alto - innerHeight + .5) : tapada ? 2 : 0, quer = lugar > 1,
      entra = dePe && quer || topo - pressa * 120 < innerHeight && (dentro || !dePe || pressa <= 4 || entrada === 1 / 0); // com a tira a caminho, é quando ela entrar
    if (safari && !suja && (entra !== dentro || t - olhou > 250)) { olhou = t; suja = presa(); }
    if (entra !== dentro) { // já, e não quando o observador avisar: a barra de compra tem de largar o sítio antes de o Safari ler
      html.classList.toggle('assinatura-rd-rodape', dentro = entra);
      if (suja && entra) larga();
    }
    c = fecha ? cor(faixa) : '';
    fundo(lugar === 1 ? c : '');
    if (fecha !== fechada || quer !== posta) { cauda.style.color = c; cauda.style.display = c ? 'block' : 'none'; } // a cauda está sempre posta: a meio de um impulso, o Safari já não a mostrava a tempo
    fechada = fecha;
    if (quer === posta) return;
    posta = quer; por(quer ? c : '');
    if (safari && !quer) { suja = presa(); if (suja && dentro) larga(); }
  }
  function peca(nome, onde) { var e = document.createElement('i'); e.className = 'assinatura-rd__' + nome; e.setAttribute('aria-hidden', 'true'); e.style.display = 'none'; return onde.appendChild(e); }
  tira = peca('tira', faixa); cauda = peca('cauda', faixa); cimo = peca('cimo', body);
  new IntersectionObserver(ver, { threshold: [0, .1, .2, .3, .4, .5, .6, .7, .8, .9, 1] }).observe(rodape);
  addEventListener('resize', ver);
  // Num impulso forte, o Safari só diz por onde vai a página de 100 em 100 ms, ou menos vezes ainda: a primeira notícia já vinha do fim. Por isso conta-se com a
  // pressa e faz-se a conta às horas: um impulso a tantos px por ms ainda anda 499 vezes isso, sempre a abrandar. A tira entra com o rodapé, mas nunca mais de
  // 0,2 s nem menos de 0,11 s antes de a página chegar ao fim. Se afinal ela parar antes, volta tudo atrás; acabado de largar o dedo espera-se mais, que com o
  // telemóvel ocupado ela pode demorar a mexer-se
  function corre(v, largou) {
    var t = performance.now(), x, fim;
    function hora(d) { return d <= 0 ? t : d < x ? t + Math.log(x / (x - d)) * 499 : 1 / 0; } // a que horas já terá andado d px
    calmo = false; pressa = Math.max(0, Math.min(v, 12)); sobe = Math.max(0, -v); x = pressa * 499; fim = hora(faixa.getBoundingClientRect().bottom - innerHeight);
    entrada = Math.max(fim - 200, Math.min(fim - 110, hora(rodape.getBoundingClientRect().top - innerHeight)));
    ver(); clearTimeout(vem); clearTimeout(calma);
    if (entrada > t && entrada < t + 300) vem = setTimeout(ver, entrada - t + 5); // mais do que isto sem notícias é a página que ainda não arrancou
    calma = setTimeout(function () { clearTimeout(vem); calmo = true; pressa = sobe = 0; ver(); }, Math.abs(v) > 1 ? largou ? 1000 : 400 : 200);
  }
  // Sem dedo há pouco tempo, é a própria página que anda: ao deslizar, com um link do menu, avisa a cada desenho; um salto de uma vez só não tem pressa.
  // A pressa mede-se em 60 ms, ou na última notícia se vier de mais longe: entre duas seguidas, um atraso do telemóvel fazia-a parecer metade, ou o dobro.
  // Depois de um impulso do dedo há uma conta mais segura, que não depende das horas: por cada 499 px andados perdeu 1 px por ms. Vale a maior das duas
  addEventListener('scroll', function () {
    var t = performance.now(), u = passos[passos.length - 1], d = scrollY - u[1], w = impulso - (scrollY - partida) / 499, a, v;
    passos = passos.filter(function (x) { return x === u || t - x[0] < 60 && (u[1] - x[1]) * d > 0; }).concat([[t, scrollY]]);
    a = passos[0]; v = (scrollY - a[1]) / Math.max(16, Math.min(t - a[0], calmo ? 100 : 400)); // parada, não se sabe quando arrancou
    if (d && !toques && u[1] >= 0 && u[1] <= html.scrollHeight - innerHeight) desce = d > 0; // o regresso de um ressalto não conta
    if (!toques && t - Math.max(u[0], tocou) > 1500) dedo = false;
    seguidas = t - u[0] < 40 ? seguidas + 1 : 0;
    if (d && (dedo || seguidas > 1)) corre(w * impulso > 0 && w / v > 1 ? w : v); else ver();
  }, { passive: true });
  if (safari) ['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(function (nome, i) {
    addEventListener(nome, function (e) {
      var y = i < 2 ? e.touches[0].clientY : 0, d, a; // o clientY, que é a posição do dedo no ecrã: o pageY e o screenY andam com a página
      if (i < 1) { toques = []; andou = false; dedo = true; impulso = 0; }
      if (i < 2) {
        toques = (toques || []).concat([[e.timeStamp, y]]).slice(-6); d = toques[0][1] - y;
        if (Math.abs(d) <= 10) return; // um dedo a tremer
        andou = true; desce = d > 0;
      }
      a = (toques || []).filter(function (x) { return e.timeStamp - x[0] < 100; }); if (i > 1) toques = null; tocou = performance.now(); partida = scrollY;
      dedo = i < 2 || i < 3 && andou; // um toque num link não é impulso: o salto que se segue é da própria página
      impulso = dedo && a[1] ? (a[0][1] - a[a.length - 1][1]) / Math.max(16, e.timeStamp - a[0][0]) : 0;
      if (andou) corre(impulso, i > 1);
    }, { passive: true });
  });
  // Um menu que vai de cima a baixo do ecrã fica com a cor que o Safari já tiver para a borda de baixo, em vez de lhe dar a dele: aberto no fim da página, ficava
  // por baixo dele uma barra da cor da faixa. E se só mudar de sítio ou de opacidade, sem entrar na página nem sair dela, o Safari nem torna a ler. Por isso,
  // depois de cada toque olha-se para a borda e, no desenho em que o menu lá chega, entra por cima dele uma peça da cor dele, que não se vê nem se deixa tocar:
  // a essa o Safari lê-a sempre. Quando o menu já não se vê, a peça sai, e ele torna a ler o que lá estava.
  // O visto() diz se um menu chega à borda, a meio dela, e se tem mais do que tanto de opacidade. O elementFromPoint não chega para isso: num <dialog>, também dá
  // com o véu que ele põe à volta, e não dá com um menu que, ao fechar, já não se deixa tocar
  function visto(e, tanto) {
    var r = e.getBoundingClientRect(), s = getComputedStyle(e), x = innerWidth / 2, y = innerHeight - 4;
    if (r.left > x || r.right < x || r.top > y || r.bottom < y || s.visibility !== 'visible') return;
    if (s.clipPath !== 'none' && s.pointerEvents !== 'none' && !e.contains(document.elementFromPoint(x, y))) return; // um que se feche em círculo larga a borda antes de sair
    for (y = 1; e; e = e.parentElement) y *= getComputedStyle(e).opacity;
    return y > tanto;
  }
  function alto(e) { return e.offsetHeight > innerHeight * .8; }
  function tapa() {
    for (var e = document.elementFromPoint(innerWidth / 2, innerHeight - 4), c, s; e; e = e.parentElement) {
      s = getComputedStyle(e);
      if (!c && e.offsetWidth > innerWidth / 2 && /^rgb\(|^color\([^/]+$|[,/] 0?\.9\d*\)$/.test(s.backgroundColor)) c = e; // um véu, que deixa ver a página, não conta
      // preso ao ecrã, ou pendurado de um cabeçalho que o está; uma secção que pare a meio da página (sticky, da altura do ecrã) não é um menu
      if (c && (s.position === 'fixed' || s.position === 'sticky' && !alto(e) && alto(c))) return (alto(e) || alto(c)) && visto(c, .5) && { menu: c, cor: cor(c) };
    }
  }
  // Por cima de um <dialog> só fica o que está dentro dele (um popover também ficaria, mas o Safari não o lê). O estilo vai aqui, para o do menu não lhe chegar
  function cobre(c) {
    corDoMenu = c;
    if (capa) capa.remove();
    if (!c) return;
    capa = peca('capa', menu.closest('dialog') || body);
    capa.style.cssText = ['all:initial', 'position:fixed', 'inset:auto 0 0', 'z-index:2147483647', 'height:12px', 'pointer-events:none', '-webkit-background-clip:text', 'background-clip:text', 'background-color:' + c, ''].join('!important;');
  }
  function olha() {
    var t = tapa();
    if (t && t.cor) { if (t.menu !== menu || t.cor !== corDoMenu) { menu = t.menu; cobre(t.cor); } } else if (menu && !visto(menu, .05)) { menu = null; cobre(''); }
    clearTimeout(espera); cancelAnimationFrame(quadro);
    if (performance.now() < atento) quadro = requestAnimationFrame(olha); else if (menu) espera = setTimeout(olha, 150); // com ele aberto, para o caso de se fechar sem um toque
  }
  if (safari) addEventListener('click', function () { atento = performance.now() + 1500; cancelAnimationFrame(quadro); quadro = requestAnimationFrame(olha); }, true);
  // acabou de sair o que estava fixo por cima: o Safari tem de tornar a ler
  addEventListener('transitionend', function (e) {
    var q = e.target;
    if (q.nodeType !== 1 || getComputedStyle(q).position !== 'fixed') return;
    if (posta) por(cor(faixa));
    else if (safari && q.offsetWidth >= innerWidth * .9 && q.getBoundingClientRect().top > innerHeight / 2) { suja = true; larga(); }
  });
})();
/* ——— fim da assinatura-r-digital ——— */
