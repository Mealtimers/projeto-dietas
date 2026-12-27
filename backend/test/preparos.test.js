'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const prisma = require('../src/lib/prisma');
const { listar } = require('../src/controllers/preparos.controller');

async function filtroUsado(query) {
  let where;
  const original = prisma.preparoAlimento;
  Object.defineProperty(prisma, 'preparoAlimento', { configurable: true, value: { findMany: async (a) => { where = a.where; return []; } } });
  try { await listar({ query }, { json() {} }, (e) => { throw e; }); }
  finally { Object.defineProperty(prisma, 'preparoAlimento', { configurable: true, value: original }); }
  return where;
}

test('o MealControl recebe também o preparo desativado (peso livre entra na produção)', async () => {
  assert.deepEqual(await filtroUsado({}), {});
});
test('com ativos=1 vem só o catálogo em uso', async () => {
  assert.deepEqual(await filtroUsado({ ativos: '1' }), { ativo: true });
});
