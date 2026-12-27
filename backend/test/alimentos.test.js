'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarAlimento, atualizarAlimento } = require('../src/schemas/alimentos.schema');

test('desativar manda só ativo e não mexe em mais nada', () => {
  assert.deepEqual(atualizarAlimento.parse({ body: { ativo: false } }).body, { ativo: false });
});
test('editar o nome não reativa um alimento desativado', () => {
  assert.deepEqual(atualizarAlimento.parse({ body: { nome: ' Arroz ', carboidratosPor100g: null } }).body, { nome: 'Arroz', carboidratosPor100g: null });
});
test('criar continua exigindo nome e grupo', () => {
  assert.throws(() => criarAlimento.parse({ body: { nome: 'Arroz' } }));
  assert.throws(() => atualizarAlimento.parse({ body: { nome: '  ' } }));
});
