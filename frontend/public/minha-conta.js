/* Minha conta, a MESMA em todos os sistemas da Meal Time (modelo: Painel Geral, dez/2026).
   Arquivo idêntico em cada app: mudou aqui, copie para os outros. Não depende do estilo da tela (shadow DOM).

   MinhaConta.abrir({ sistema, tema, pedir, sair, equipe, mudou, rotaSenha })
     pedir(url, metodo, corpo)  devolve o JSON da resposta (com ok, ou error/message)
     equipe                     função que abre a tela de usuários do app (só para quem pode)
     mudou(resposta)            depois de trocar senha ou dados (guardar passe novo, nome)
   GET /api/conta: { ok, nome, usuario, email, acesso, loja, painel, senha, editar, senhaMin, maiuscula, avisoSenha }
     painel: entrou pelo Painel (senha e foto ficam lá)   senha: pode trocar a senha aqui   editar: muda nome e e-mail aqui */
(function () {
  'use strict';
  var PAINEL = 'https://painel.mealtime.com.br/#conta', VISTO = 'visto_minha-conta-2026-12', atual = null;
  var D = {
    pessoa: '<circle cx="12" cy="8" r="4"/><path d="M4 20c1-4 4-6 8-6s7 2 8 6"/>', escudo: '<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/><path d="M9 12l2 2 4-4"/>',
    gente: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 19c.8-3.4 3.3-5 6.5-5s5.7 1.6 6.5 5M16 5a3.3 3.3 0 010 6.4M18 14.5c1.9.7 3 2.2 3.5 4.5"/>',
    chave: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>', carta: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M4 7l8 6 8-6"/>',
    cracha: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M9 5V3h6v2"/><circle cx="12" cy="11" r="2"/><path d="M8.5 17c.6-1.7 1.9-2.5 3.5-2.5s2.9.8 3.5 2.5"/>', loja: '<path d="M4 10v10h16V10M3 10l2-6h14l2 6zM10 20v-5h4v5"/>',
    olho: '<path d="M2.5 12S6 6 12 6s9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.8"/>', sair: '<path d="M9 21H5V3h4M16 17l5-5-5-5M21 12H9"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>'
  };
  function ico(n) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + D[n] + '</svg>'; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function iniciais(n) { var p = String(n || '').trim().split(/\s+/); return ((p[0] || '').charAt(0) + (p.length > 1 ? p[p.length - 1].charAt(0) : (p[0] || '').charAt(1))).toUpperCase(); }

  var CSS = ':host{all:initial;--fundo:#0f1013;--menu:#141519;--carta:#1a1b20;--carta2:#23242a;--linha:rgba(255,255,255,.09);--borda:rgba(255,255,255,.16);--txt:#f4f3f1;--txt2:#b3b2b8;--txt3:#8f8e96;--clara:#ff7a7f;--erro:#ff7a7f;--verde:#46bd72;--ambar:#e9a63f;--trilho:rgba(255,255,255,.12);color-scheme:dark}' +
    ':host([data-tema=claro]){--fundo:#fff;--menu:#f6f6f4;--carta:#fff;--carta2:#eeeeeb;--linha:#e4e4e0;--borda:#cfcfca;--txt:#1b1b1a;--txt2:#5c5c57;--txt3:#75756f;--clara:#bc2026;--erro:#b3261e;--verde:#1f7a4d;--ambar:#b06f00;--trilho:#e0e0dc;color-scheme:light}' +
    '*{box-sizing:border-box}[hidden]{display:none!important}svg{width:18px;height:18px;flex:none;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}' +
    '.veu{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(6,6,8,.62);font:500 15px/1.45 Inter,system-ui,-apple-system,sans-serif;color:var(--txt);-webkit-font-smoothing:antialiased}' +
    '.jan{position:relative;display:grid;grid-template-columns:228px minmax(0,1fr);width:100%;max-width:760px;min-height:min(440px,82vh);max-height:86vh;border:1px solid var(--linha);border-radius:18px;background:var(--carta);box-shadow:0 24px 70px rgba(0,0,0,.45);overflow:hidden;outline:0}' +
    '.lado{display:flex;flex-direction:column;gap:18px;min-width:0;padding:24px 12px 12px;background:var(--menu);border-right:1px solid var(--linha)}' +
    '.eu{display:flex;flex-direction:column;align-items:center;text-align:center;padding:0 8px;overflow-wrap:anywhere}.eu b{margin-top:10px;font-size:16px;font-weight:700}.eu small{font-size:13px;color:var(--txt2)}' +
    '.foto{width:68px;height:68px;display:grid;place-items:center;border-radius:50%;background:#bc2026;color:#fff;font-size:22px;font-weight:700}' +
    '.fim{margin-top:auto}.fim button{display:flex;align-items:center;gap:10px;width:100%;min-height:40px;padding:0 12px;border:0;border-radius:10px;background:none;color:var(--txt2);font-family:inherit;font-weight:600;font-size:14px;line-height:1.2;text-align:left;cursor:pointer}.fim button:hover{background:var(--carta2);color:var(--txt)}' +
    '.meio{position:relative;display:flex;flex-direction:column;min-width:0;min-height:0}header{display:flex;align-items:center;justify-content:space-between;padding:16px 14px 6px 26px}h2{margin:0;font-size:20px;font-weight:700;letter-spacing:-.01em}' +
    '.x{width:44px;height:44px;display:grid;place-items:center;border:0;border-radius:10px;background:none;color:var(--txt2);cursor:pointer}.x:hover{background:var(--carta2);color:var(--txt)}' +
    '.rola{flex:1;min-height:0;overflow-y:auto;padding:4px 26px 26px;scrollbar-width:thin}h3{margin:18px 0 8px;font-size:14px;font-weight:600;color:var(--txt2)}h3:first-child{margin-top:6px}' +
    '.grupo{border:1px solid var(--linha);border-radius:14px;overflow:hidden}.linha+.linha{border-top:1px solid var(--linha)}.linha.on{background:color-mix(in srgb,var(--txt) 3%,transparent)}' +
    '.topo{display:flex;align-items:center;gap:12px;min-height:64px;padding:10px 14px}.topo>div{flex:1;min-width:0}.topo b{display:block;font-weight:600;overflow-wrap:anywhere}.topo small{display:block;font-size:13px;color:var(--txt2);overflow-wrap:anywhere}' +
    '.ic{width:36px;height:36px;flex:none;display:grid;place-items:center;border-radius:10px;background:var(--carta2);color:var(--txt2)}.dentro{padding:4px 14px 14px 62px}' +
    '.bt,.forte,.leve{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 16px;flex:none;border:1px solid var(--borda);border-radius:10px;background:none;color:var(--txt);font-family:inherit;font-weight:600;font-size:14px;line-height:1.2;text-decoration:none;cursor:pointer}.bt:hover,.leve:hover{background:var(--carta2)}.forte{border-color:#bc2026;background:#bc2026;color:#fff}.forte:hover{background:#a51b21}.leve{border-color:transparent;color:var(--txt2)}button:disabled{opacity:.55;cursor:default}' +
    '.campo{display:block;margin-bottom:14px}.campo>span:first-child{display:block;margin-bottom:5px;font-size:13px;font-weight:600;color:var(--txt2)}.caixa{position:relative;display:block}' +
    'input{display:block;width:100%;height:44px;padding:0 12px;border:1px solid var(--borda);border-radius:10px;background:var(--fundo);color:var(--txt);font-family:inherit;font-weight:500;font-size:16px;line-height:1.2}.caixa:has(.olho) input{padding-right:46px}' +
    '.olho{position:absolute;right:2px;top:2px;width:40px;height:40px;display:grid;place-items:center;border:0;background:none;color:var(--txt3);cursor:pointer}.olho[aria-pressed=true]{color:var(--txt)}' +
    'input:focus{outline:2px solid var(--clara);outline-offset:-1px;border-color:transparent}:focus-visible{outline:2px solid var(--clara);outline-offset:2px}.jan:focus-visible{outline:0}' +
    '.pe{display:flex;flex-wrap:wrap;gap:6px}.nota{margin:0 0 14px;font-size:14px;color:var(--txt2)}.rodape{margin:14px 0 0;font-size:13px;color:var(--txt2)}.erro{margin:0 0 12px;font-size:14px;font-weight:600;color:var(--erro)}' +
    '.forca{display:flex;align-items:center;gap:5px;height:18px;margin:-4px 0 10px;font-size:13px;color:var(--txt2)}.forca i{width:44px;height:4px;border-radius:4px;background:var(--trilho)}.forca span{margin-left:6px}.forca[data-n="1"] i:first-child{background:var(--erro)}.forca[data-n="2"] i:nth-child(-n+2){background:var(--ambar)}.forca[data-n="3"] i{background:var(--verde)}' +
    '.dito{position:absolute;left:50%;bottom:16px;max-width:calc(100% - 32px);padding:9px 16px;border-radius:30px;background:var(--txt);color:var(--carta);font-size:14px;font-weight:600;opacity:0;transform:translate(-50%,8px);transition:opacity .2s,transform .2s;pointer-events:none}.dito.on{opacity:1;transform:translate(-50%,0)}' +
    '.novo{margin:6px 0 16px;padding:14px 16px 8px;border:1px solid var(--borda);border-radius:14px;background:var(--carta2)}.novo b{display:block;font-weight:700}.novo p{margin:2px 0 6px;font-size:14px;color:var(--txt2)}.novo .pe{margin-left:-16px}' +
    '.vazio{height:64px;margin-bottom:10px;border-radius:14px;background:var(--carta2)}' +
    '@media(max-width:700px){.veu{align-items:flex-end;padding:0}.jan{display:flex;flex-direction:column;max-width:none;min-height:0;max-height:calc(100vh - 12px);max-height:calc(100dvh - max(12px,env(safe-area-inset-top,0px)));border-width:1px 0 0;border-radius:20px 20px 0 0;padding-bottom:env(safe-area-inset-bottom,0px)}' +
    '.lado{order:1;padding:16px 60px 14px 16px;border:0;border-bottom:1px solid var(--linha)}.eu{display:grid;grid-template-columns:auto minmax(0,1fr);gap:0 12px;text-align:left;justify-items:start;padding:0}.foto{grid-row:span 2;width:46px;height:46px;font-size:16px}.eu b{margin:0;align-self:end}.eu small{align-self:start}' +
    '.meio{order:2;flex:1;position:static}header{position:absolute;right:8px;top:14px;padding:0}h2{display:none}.rola{padding:14px 16px 20px}.lado .fim{display:none}.fim.cel{margin:18px -4px 0;padding-top:8px;border-top:1px solid var(--linha)}.fim.cel button{min-height:46px}}' +
    '@media(min-width:701px){.fim.cel{display:none}}@media(max-width:560px){.dentro{padding-left:14px}}@media(prefers-reduced-motion:reduce){*{transition:none!important}}';

  function abrir(C) {
    if (atual) return;
    var U = null, falhou = false, aberto = null, antes = document.activeElement, rolagem = document.documentElement.style.overflow, tDito;
    var casa = document.createElement('div'); casa.id = 'minhaConta'; casa.dataset.tema = C.tema === 'claro' ? 'claro' : 'escuro';
    var r = casa.attachShadow({ mode: 'open' });
    var saidas = function () { return (C.equipe ? '<button type="button" data-equipe>' + ico('gente') + 'Equipe</button>' : '') + '<button type="button" data-sair>' + ico('sair') + 'Sair ' + esc(C.sistema) + '</button>'; };
    r.innerHTML = '<style>' + CSS + '</style><div class="veu"><div class="jan" role="dialog" aria-modal="true" aria-label="Minha conta" tabindex="-1"><aside class="lado"><div class="eu"></div><div class="fim">' + saidas() + '</div></aside>' +
      '<section class="meio"><header><h2>Minha conta</h2><button type="button" class="x" data-fechar aria-label="Fechar">' + ico('x') + '</button></header><div class="rola"></div><div class="dito" role="status"></div></section></div></div>';
    var $ = function (s) { return r.querySelector(s); }, rola = $('.rola');
    function fechar() { if (!atual) return; atual = null; document.removeEventListener('keydown', tecla, true); document.documentElement.style.overflow = rolagem; casa.remove(); if (antes && antes.focus) antes.focus(); }
    // Atalho de teclado da tela de baixo não dispara enquanto a pessoa digita aqui.
    function tecla(e) {
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); if (aberto) { aberto = null; pintar(); $('.jan').focus(); } else fechar(); return; }
      if (e.key === 'Tab') {
        var f = [].filter.call(r.querySelectorAll('button,input,a[href]'), function (x) { return !x.disabled && x.offsetParent; }), i = f.indexOf(r.activeElement);
        if (f.length && (i < 0 || (e.shiftKey && i === 0) || (!e.shiftKey && i === f.length - 1))) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : i < 0 || i === f.length - 1 ? 0 : i].focus(); }
      }
    }
    ['keydown', 'keyup', 'keypress'].forEach(function (t) { casa.addEventListener(t, function (e) { e.stopPropagation(); }); });
    function dito(t) { var d = $('.dito'); d.textContent = t; d.classList.add('on'); clearTimeout(tDito); tDito = setTimeout(function () { d.classList.remove('on'); }, 3500); }
    function campo(rot, nome, tipo, extra, valor) { return '<label class="campo"><span>' + rot + '</span><span class="caixa"><input name="' + nome + '" type="' + tipo + '" value="' + esc(valor || '') + '" required ' + (extra || '') + '>' + (tipo === 'password' ? '<button type="button" class="olho" data-ver aria-label="Mostrar a senha" aria-pressed="false">' + ico('olho') + '</button>' : '') + '</span></label>'; }
    function pe(t) { return '<p class="erro" role="alert" hidden></p><div class="pe"><button class="forte">' + t + '</button><button type="button" class="leve" data-abre="">Cancelar</button></div>'; }
    function linha(id, icone, tit, sub, botao, corpo) {
      var on = !!corpo && aberto === id;
      return '<div class="linha' + (on ? ' on' : '') + '"><div class="topo"><span class="ic">' + ico(icone) + '</span><div><b>' + tit + '</b><small>' + sub + '</small></div>' + (corpo && !on ? '<button type="button" class="bt" data-abre="' + id + '" aria-label="' + botao + ': ' + sub + '">' + botao + '</button>' : !corpo && botao || '') + '</div>' + (on ? '<div class="dentro">' + corpo() + '</div>' : '') + '</div>';
    }
    function minimo() { return U.senhaMin || 8; }
    function forca(s) { var t = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter(function (x) { return x.test(s); }).length; return !s ? 0 : s.length < minimo() || /^(.)\1+$/.test(s) || (U.maiuscula && !/[A-Z]/.test(s)) ? 1 : s.length >= 14 || (s.length >= 10 && t >= 3) ? 3 : 2; }
    function visto(grava) { try { if (grava) localStorage.setItem(VISTO, '1'); return localStorage.getItem(VISTO); } catch (e) { return '1'; } }

    function pintar(foco) {
      if (!U) { $('.eu').innerHTML = ''; rola.innerHTML = falhou ? '<p class="nota">Não consegui carregar a sua conta.</p><button type="button" class="bt" data-denovo>Tentar de novo</button>' : '<div class="vazio"></div><div class="vazio"></div>'; return; }
      var nome = U.nome || U.usuario, senha = 'required autocomplete="current-password"';
      $('.eu').innerHTML = '<span class="foto">' + esc(iniciais(nome)) + '</span><b>' + esc(nome) + '</b><small>' + esc(U.acesso || '') + '</small>';
      rola.innerHTML = (U.senha && !visto() ? '<div class="novo"><b>Sua conta ficou completa</b><p>Aqui você confere seus dados e troca a própria senha, sem depender de ninguém.</p><div class="pe"><button type="button" class="leve" data-pular>Pular</button><button type="button" class="leve" data-pular="senha">Trocar a senha</button></div></div>' : '') +
        (U.editar || U.usuario || U.email || U.loja ? '<h3>Seus dados</h3><div class="grupo">' : '<div>') +
        (U.editar ? linha('nome', 'pessoa', esc(nome), 'Nome', 'Trocar', function () { return '<form data-form="nome">' + campo('Nome', 'nome', 'text', 'maxlength="80" autocomplete="name"', nome) + pe('Salvar') + '</form>'; }) : '') +
        (U.usuario && U.usuario !== U.email ? linha('', 'cracha', esc(U.usuario), 'Usuário para entrar') : '') +
        (U.email || U.editar ? linha('email', 'carta', esc(U.email || 'Sem e-mail'), U.usuario && U.usuario !== U.email ? 'E-mail' : 'E-mail para entrar', U.editar && 'Trocar', U.editar && function () { return '<form data-form="email">' + campo('Novo e-mail', 'email', 'email', 'autocomplete="email"') + campo('Sua senha', 'senhaAtual', 'password', senha) + pe('Trocar e-mail') + '</form>'; }) : '') +
        (U.loja ? linha('', 'loja', esc(U.loja), 'Loja') : '') + '</div>' +
        '<h3>Segurança</h3><div class="grupo">' +
        (U.painel ? linha('', 'escudo', 'Senha, foto e celular', 'Ficam na sua conta do Painel, que vale para todos os sistemas', '<a class="bt" href="' + PAINEL + '" target="_blank" rel="noopener">Abrir</a>')
          : U.senha ? linha('senha', 'chave', 'Senha', 'Use uma que você não usa em outro lugar', 'Trocar', function () {
            return '<form data-form="senha"><input type="text" name="usuario" autocomplete="username" value="' + esc(U.usuario || U.email) + '" hidden>' + campo('Senha atual', 'senhaAtual', 'password', senha) + campo('Nova senha', 'novaSenha', 'password', 'minlength="' + minimo() + '" autocomplete="new-password" data-nova') +
              '<div class="forca" data-forca><i></i><i></i><i></i><span></span></div><p class="nota">Pelo menos ' + minimo() + ' caracteres' + (U.maiuscula ? ', com uma letra maiúscula' : '') + '. Uma frase curta é forte e fácil de lembrar.</p>' + pe('Trocar senha') + '</form>';
          }) : linha('', 'chave', 'Senha', esc(U.avisoSenha || 'Quem troca é o administrador'))) + '</div>' +
        (U.painel ? '<p class="rodape">Você entrou pelo Painel Geral.</p>' : U.editar || /^Admin/.test(U.acesso) ? '' : '<p class="rodape">Nome e acesso, quem muda é o administrador.</p>') + '<div class="fim cel">' + saidas() + '</div>';
      if (foco) { var i = rola.querySelector('.dentro input:not([hidden])'); if (i) { i.focus(); i.closest('.linha').scrollIntoView({ block: 'nearest' }); } }
    }
    function pedir(url, metodo, corpo) { return Promise.resolve().then(function () { return C.pedir(url, metodo, corpo); }).then(function (x) { return x || {}; }, function (e) { return { error: (e && e.dito) || 'Sem conexão. Tente de novo.' }; }); }
    function carregar() { falhou = false; pintar(); pedir('/api/conta', 'GET').then(function (d) { if (d.ok) U = d; else falhou = true; if (!aberto) pintar(); }); }

    r.addEventListener('click', function (e) {
      var a = function (s) { return e.target.closest(s); }, x; $('.dito').classList.remove('on');
      if (a('[data-fechar]') || e.target === $('.veu')) fechar();
      else if (a('[data-sair]')) { fechar(); C.sair(); }
      else if (a('[data-equipe]')) { fechar(); C.equipe(); }
      else if (a('[data-denovo]')) carregar();
      else if (x = a('[data-pular]')) { visto(true); aberto = x.dataset.pular || null; pintar(true); }
      else if (x = a('[data-abre]')) { aberto = x.dataset.abre || null; pintar(true); }
      else if (x = a('[data-ver]')) { var i = x.previousElementSibling, ver = i.type === 'password'; i.type = ver ? 'text' : 'password'; x.setAttribute('aria-pressed', ver); x.setAttribute('aria-label', ver ? 'Esconder a senha' : 'Mostrar a senha'); i.focus(); }
    });
    r.addEventListener('input', function (e) { if (e.target.matches('[data-nova]')) { var n = forca(e.target.value), f = $('[data-forca]'); f.dataset.n = n; f.lastChild.textContent = ['', 'Fraca', 'Boa', 'Forte'][n]; } });
    r.addEventListener('submit', function (e) {
      e.preventDefault(); var f = e.target, tipo = f.dataset.form, bt = f.querySelector('.forte'), er = f.querySelector('.erro'), d = {};
      if (bt.disabled) return; bt.disabled = true; er.hidden = true;
      new FormData(f).forEach(function (v, k) { if (k !== 'usuario') d[k] = /senha/i.test(k) ? v : String(v).trim(); });
      (tipo === 'senha' ? pedir(C.rotaSenha || '/api/auth/change-password', 'POST', d) : pedir('/api/conta', 'PUT', d)).then(function (x) {
        bt.disabled = false;
        if (!x.ok) { er.textContent = x.error || x.message || 'Não deu certo. Tente de novo.'; er.hidden = false; er.scrollIntoView({ block: 'nearest' }); return; }
        if (C.mudou) C.mudou(x);
        if (tipo === 'senha') visto(true); else { U.nome = x.nome || U.nome; U.email = x.email || U.email; }
        aberto = null; pintar(); $('.jan').focus(); dito({ senha: 'Senha trocada.', email: 'E-mail trocado.', nome: 'Nome salvo.' }[tipo]);
      });
    });
    atual = { fechar: fechar }; document.addEventListener('keydown', tecla, true); document.body.appendChild(casa); document.documentElement.style.overflow = 'hidden'; $('.jan').focus(); carregar();
  }
  window.MinhaConta = { abrir: abrir, fechar: function () { if (atual) atual.fechar(); } };
})();
