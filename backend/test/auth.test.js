'use strict';
// Testa a regra de entrada: passe do Dietas, passe do Painel Geral (SSO) e usuário desativado.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const jwt = require('jsonwebtoken');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dietas-auth-'));
process.env.DATA_DIR = dir;
process.env.JWT_SECRET = 'segredo-de-teste';
require('../src/lib/userStore').usarLista([
  { id: 'admin-1', nome: 'Administrador', login: 'mealtime', role: 'admin', ativo: true },
  { id: 'user-2', nome: 'Desligada', login: 'fulana', role: 'operador', ativo: false },
]);

const auth = require('../src/middlewares/auth');
const assinar = (corpo, segredo = 'segredo-de-teste') => jwt.sign(corpo, segredo, { expiresIn: '1h' });

function chamar(token) {
  const req = { headers: token ? { authorization: `Bearer ${token}` } : {} };
  const res = { codigo: null, corpo: null, status(c) { this.codigo = c; return this; }, json(b) { this.corpo = b; return this; } };
  let passou = false;
  auth(req, res, () => { passou = true; });
  return { passou, req, res };
}

test('passe do próprio Dietas entra com o perfil do cadastro', () => {
  const r = chamar(assinar({ userId: 'admin-1', usuario: 'mealtime', role: 'operador' }));
  assert.equal(r.passou, true);
  assert.equal(r.req.user.role, 'admin'); // vale o cadastro, não o que o passe diz
});

test('passe do Painel casa pelo login com o cadastro local', () => {
  const r = chamar(assinar({ id: 'uuid-do-painel', user: 'mealtime', perfil: 'usuario' }));
  assert.equal(r.passou, true);
  assert.equal(r.req.user.userId, 'admin-1');
});

test('passe do Painel sem cadastro local entra como operador, ou admin se o Painel disser', () => {
  const op = chamar(assinar({ id: 'x', user: 'vendedora1', perfil: 'usuario' }));
  assert.equal(op.passou, true);
  assert.equal(op.req.user.role, 'operador');
  assert.equal(op.req.user.sso, true);
  const adm = chamar(assinar({ id: 'y', user: 'talison', perfil: 'admin' }));
  assert.equal(adm.req.user.role, 'admin');
});

test('quem foi desativado aqui não volta pelo Painel', () => {
  const r = chamar(assinar({ id: 'z', user: 'fulana', perfil: 'admin' }));
  assert.equal(r.passou, false);
  assert.equal(r.res.codigo, 401);
});

test('passe do Dietas de usuário que não existe mais não entra', () => {
  const r = chamar(assinar({ userId: 'user-apagado', usuario: 'sumiu', role: 'admin' }));
  assert.equal(r.passou, false);
  assert.equal(r.res.codigo, 401);
});

test('assinatura errada, passe ausente e passe sem login são recusados', () => {
  assert.equal(chamar(assinar({ user: 'talison', perfil: 'admin' }, 'outro-segredo')).res.codigo, 401);
  assert.equal(chamar(null).res.codigo, 401);
  assert.equal(chamar(assinar({ id: 'so-id' })).res.codigo, 401);
});

test('rota de administrador recusa operador', () => {
  const res = { codigo: null, status(c) { this.codigo = c; return this; }, json() { return this; } };
  let passou = false;
  auth.requireAdmin({ user: { role: 'operador' } }, res, () => { passou = true; });
  assert.equal(passou, false);
  assert.equal(res.codigo, 403);
  auth.requireAdmin({ user: { role: 'admin' } }, res, () => { passou = true; });
  assert.equal(passou, true);
});

test('Pedidos pelo link está atrás da trava de administrador', () => {
  process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://x:x@localhost:5432/x';
  const rotas = require('../src/routes/index');
  const camada = rotas.stack.find((c) => c.regexp.test('/links'));
  assert.ok(camada, 'rota /links registrada');
  // a primeira função da pilha de /links tem que ser o requireAdmin
  const res = { codigo: null, status(c) { this.codigo = c; return this; }, json() { return this; } };
  let passou = false;
  camada.handle({ user: { role: 'operador' }, url: '/', method: 'GET' }, res, () => { passou = true; });
  assert.equal(passou, false);
  assert.equal(res.codigo, 403);
});

test('acessos: só o admin padrão e o admin do Painel criam e mudam acessos', () => {
  const { gerenciaAcessos } = require('../src/routes/auth.routes');
  assert.equal(gerenciaAcessos({ userId: 'admin-1', role: 'admin' }), true);
  assert.equal(gerenciaAcessos({ userId: 'sso:talison', role: 'admin' }), true);
  assert.equal(gerenciaAcessos({ userId: 'user-123-abcd', role: 'admin' }), false); // criado pela tela (Thaís)
  assert.equal(gerenciaAcessos({ userId: 'admin-1', role: 'operador' }), false);
});
