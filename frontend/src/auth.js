const TOKEN_KEY = 'mt_token';
const USER_KEY  = 'mt_user';

// ── SSO: aceitar token do Painel Geral ──
(function checkSSO() {
  const params = new URLSearchParams(window.location.search);
  const ssoToken = params.get('sso_token');
  if (ssoToken) {
    localStorage.setItem(TOKEN_KEY, ssoToken);
    localStorage.removeItem('dietas_perfil'); // outro passe, outro perfil: o menu pergunta de novo ao servidor
    // Nome de quem entrou pelo Painel (o passe traz o login em `user`)
    try {
      const corpo = JSON.parse(atob(ssoToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      const nome = corpo.usuario || corpo.user;
      if (nome) localStorage.setItem(USER_KEY, nome);
    } catch { /* passe ilegível: o servidor recusa na primeira chamada */ }
    window.history.replaceState({}, '', window.location.pathname);
  }
})();

export function getToken()      { return localStorage.getItem(TOKEN_KEY); }
export function getUser()       { return localStorage.getItem(USER_KEY); }
export function isAuthenticated() { return Boolean(getToken()); }

export function saveSession(token, usuario) {
  localStorage.removeItem('dietas_perfil');
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, usuario);
}

export function clearSession() {
  localStorage.removeItem('dietas_perfil');
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}
