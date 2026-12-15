'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://x:x@localhost:5432/x';
const { gramagemDoCarboidrato } = require('../src/services/cardapio.service');

test('carboidrato: equivalência TACO arredondada de 5 em 5 g', () => {
  assert.equal(gramagemDoCarboidrato(200, 28.1), 200); // arroz branco
  assert.equal(gramagemDoCarboidrato(200, 23.8), 235); // 236,1 g
  assert.equal(gramagemDoCarboidrato(200, 14.9), 375); // 377,2 g
  assert.equal(gramagemDoCarboidrato(200, 18.4), 305); // 305,4 g
  assert.equal(gramagemDoCarboidrato(200, 30.1), 185); // 186,7 g
  assert.equal(gramagemDoCarboidrato(150, null), 150); // sem TACO, vale a referência
  assert.equal(gramagemDoCarboidrato(152, null), 150);
});
