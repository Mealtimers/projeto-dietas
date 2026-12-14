'use strict';
// Embalagem padrão do pedido personalizado: D100 + o que a loja usa junto (selo, etiqueta).
const test = require('node:test');
const assert = require('node:assert/strict');
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://x:x@localhost:5432/x';
const { embalagemPadrao } = require('../src/services/mealcontrolSync.service');

const inputs = [
  { id: 1, name: 'Embalagem D100 c/ tampa', purchase_cost: 90, pack_qty: 100 },
  { id: 2, name: 'Selo lacre', purchase_cost: 20, pack_qty: 1000 },
  { id: 3, name: 'Etiqueta BOPP 100x40', purchase_cost: 50, pack_qty: 1000 },
  { id: 4, name: 'Embalagem D1000', purchase_cost: 300, pack_qty: 100 },
  { id: 5, name: 'Sacola', purchase_cost: 10, pack_qty: 100 },
];
const channels = [{ id: 10, name: 'LOJAS' }, { id: 11, name: 'REVENDA' }];
const pricings = [
  { id: 100, channel_id: 10 }, { id: 101, channel_id: 10 }, { id: 102, channel_id: 10 }, { id: 103, channel_id: 11 }, { id: 104, channel_id: 10 },
];
const pricingPackagings = [
  // dois pratos da loja com D100 + selo + etiqueta (o conjunto mais comum)
  { pricing_id: 100, input_id: 1, qty: 1 }, { pricing_id: 100, input_id: 2, qty: 1 }, { pricing_id: 100, input_id: 3, qty: 1 },
  { pricing_id: 101, input_id: 3, qty: 1 }, { pricing_id: 101, input_id: 1, qty: 1 }, { pricing_id: 101, input_id: 2, qty: 1 },
  // um prato com D100 e sacola (menos comum)
  { pricing_id: 102, input_id: 1, qty: 1 }, { pricing_id: 102, input_id: 5, qty: 1 },
  // revenda e D1000 não contam
  { pricing_id: 103, input_id: 1, qty: 2 },
  { pricing_id: 104, input_id: 4, qty: 1 }, { pricing_id: 104, input_id: 2, qty: 1 },
];

test('embalagem: conjunto mais comum da loja com D100, sem confundir com D1000', () => {
  const e = embalagemPadrao({ inputs, pricings, pricingPackagings, channels });
  assert.deepEqual(e.itens.map((i) => i.nome).sort(), ['Embalagem D100 c/ tampa', 'Etiqueta BOPP 100x40', 'Selo lacre']);
  assert.equal(e.total, 0.97); // 0,90 + 0,02 + 0,05
  assert.equal(e.pratosDaLoja, 2);
});

test('embalagem: sem preço visível ou sem D100 não inventa número', () => {
  const semPreco = inputs.map((i) => ({ ...i, purchase_cost: null }));
  assert.equal(embalagemPadrao({ inputs: semPreco, pricings, pricingPackagings, channels }), null);
  assert.equal(embalagemPadrao({ inputs: inputs.filter((i) => i.id !== 1), pricings, pricingPackagings, channels }), null);
});
