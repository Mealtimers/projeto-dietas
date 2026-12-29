'use strict';

const jwt = require('jsonwebtoken');
const { findById, getUsers } = require('../lib/userStore');

/**
 * Aceita dois tipos de passe, ambos assinados com o JWT_SECRET compartilhado:
 *  - o do próprio Dietas: { userId, usuario, nome, role }
 *  - o do Painel Geral (SSO): { id, user, perfil }
 *
 * O id de um app nunca existe no outro, então a pessoa é casada pelo LOGIN.
 * Quem chega pelo Painel e não tem cadastro local entra mesmo assim, com o
 * perfil que o passe traz (admin só se o Painel disser admin).
 */
module.exports = function authMiddleware(req, res, next) {
  const header = req.headers['authorization'];
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Não autorizado. Faça login para continuar.' });
  }
  const token = header.slice(7);

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET || 'dev-secret');
  } catch {
    return res.status(401).json({ error: 'Sessão expirada. Faça login novamente.' });
  }

  const login = decoded.usuario || decoded.user || null;
  // Procura também entre os desativados: quem foi desligado aqui não volta pelo Painel.
  const local = (decoded.userId && findById(decoded.userId))
    || (login && getUsers().find((u) => u.login === login))
    || null;

  if (local) {
    if (local.ativo === false)
      return res.status(401).json({ error: 'Usuário desativado. Fale com o administrador.' });
    req.user = { userId: local.id, usuario: local.login, nome: local.nome, role: local.role, painel: !decoded.userId };
    return next();
  }

  // Passe emitido por este app para um usuário que não existe mais: não entra.
  if (decoded.userId || !login) {
    return res.status(401).json({ error: 'Usuário desativado ou não encontrado. Faça login novamente.' });
  }

  // Passe do Painel Geral sem cadastro local.
  const admin = decoded.perfil === 'admin' || decoded.role === 'admin';
  req.user = { userId: `sso:${login}`, usuario: login, nome: decoded.nome || login, role: admin ? 'admin' : 'operador', sso: true, painel: true };
  next();
};

/** Só administrador. Usar depois do authMiddleware. */
module.exports.requireAdmin = function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Só o administrador pode fazer isso.' });
  next();
};
