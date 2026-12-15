'use strict';
// Cardápio pronto: leitura da IA conferida contra o catálogo e montagem do pedido (sem rede e sem banco).
const test = require('node:test');
const assert = require('node:assert/strict');
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://x:x@localhost:5432/x';
const { montarCatalogo, validarPratos } = require('../src/services/linkPedido.service');
const { normalizarLeitura, separarPorRefeicao, pratosDosLotes, catalogoParaIa } = require('../src/services/cardapioPronto.service');
const { lerJson } = require('../src/lib/ia');

const prep = (id, nome, alimento, grupo, cat) => ({ id, nome, mcCategoria: cat, alimento: { nome: alimento, grupo: { nome: grupo } } });
const cat = montarCatalogo([
  prep('p1', 'Frango desfiado', 'Frango', 'Proteína', 'PROTEÍNAS'),
  prep('p2', 'Carne de panela', 'Carne Bovina', 'Proteína', 'PROTEÍNAS'),
  prep('c1', 'Arroz integral', 'Arroz', 'Carboidrato', 'CARBOIDRATOS'),
  prep('l1', 'Brócolis no vapor', 'Brócolis', 'Legume', 'LEGUMES'),
  prep('f1', 'Feijão preto', 'Feijão Preto', 'Leguminosa', 'CARBOIDRATOS'),
]);

test('leitura: id do catálogo vale, id inventado vira item a escolher, grupo sai do catálogo', () => {
  const r = normalizarLeitura({
    pratos: [
      { quantidade: 5, refeicao: 'Almoço', itens: [
        { grupo: 'carboidrato', preparoId: 'p1', lido: '150g frango', gramagem: 150 }, // grupo errado da IA: fica proteína
        { grupo: 'carboidrato', preparoId: 'zz', lido: '100g batata doce', gramagem: 100 },
        { grupo: 'proteina', preparoId: 'p2', lido: 'carne', gramagem: 120 }, // segunda proteína: sai
      ] },
      { quantidade: '3', refeicao: 'janta', itens: [{ grupo: 'leguminosa', preparoId: 'f1', lido: 'feijão', gramagem: null }] },
      { quantidade: 2, itens: [] }, // sem itens: some
    ],
    avisos: ['letra duvidosa no prato 2'],
  }, cat);
  assert.equal(r.pratos.length, 2);
  assert.deepEqual(r.pratos[0], { quantidade: 5, refeicao: 'ALMOCO', itens: [
    { chave: 'proteina', preparoId: 'p1', lido: '150g frango', gramagem: 150 },
    { chave: 'carboidrato', preparoId: null, lido: '100g batata doce', gramagem: 100 },
  ] });
  assert.equal(r.pratos[1].refeicao, 'JANTAR');
  assert.equal(r.pratos[1].quantidade, 3);
  assert.equal(r.pratos[1].itens[0].gramagem, null);
  assert.ok(r.avisos.some((a) => /dois itens de proteina/.test(a)));
  assert.ok(r.avisos.includes('letra duvidosa no prato 2'));
});

test('leitura: sem refeição escrita usa a padrão', () => {
  const r = normalizarLeitura({ pratos: [{ quantidade: 1, itens: [{ preparoId: 'p1', gramagem: 100 }] }] }, cat, { refeicaoPadrao: 'JANTAR' });
  assert.equal(r.pratos[0].refeicao, 'JANTAR');
});

test('separar: almoço e jantar viram duas listas; item sem preparo ou sem gramagem barra', () => {
  const s = separarPorRefeicao([
    { quantidade: 4, refeicao: 'ALMOCO', itens: [{ chave: 'proteina', preparoId: 'p1', gramagem: 130, lido: 'x' }] },
    { quantidade: 2, refeicao: 'JANTAR', itens: [{ chave: 'proteina', preparoId: 'p2', gramagem: 110 }] },
    { quantidade: 1, refeicao: 'ALMOCO', itens: [{ chave: 'leguminosa', preparoId: 'f1', gramagem: 90 }] },
  ]);
  assert.equal(s.pratosAlmoco, 5);
  assert.equal(s.pratosJantar, 2);
  assert.deepEqual(s.almoco[0], { quantidade: 4, itens: [{ preparoId: 'p1', gramagem: 130 }] });
  assert.throws(() => separarPorRefeicao([{ quantidade: 1, itens: [{ preparoId: null, lido: 'batata doce', gramagem: 100 }] }]), /no lugar de "batata doce"/);
  assert.throws(() => separarPorRefeicao([{ quantidade: 1, itens: [{ preparoId: 'p1', lido: 'frango', gramagem: null }] }]), /falta a gramagem de "frango"/);
  assert.throws(() => separarPorRefeicao([]), /Não há pratos/);
});

test('gramagem livre: aceita a gramagem da dieta e prato sem proteína; fora da faixa barra', () => {
  const opc = { exigirObrigatorio: false, gramagemLivre: true };
  const lotes = validarPratos([{ quantidade: 5, itens: [{ preparoId: 'p1', gramagem: 135 }, { preparoId: 'c1', gramagem: 70 }] }, { quantidade: 2, itens: [{ preparoId: 'f1', gramagem: 100 }] }], cat, 7, opc);
  assert.equal(lotes[0].itens[0].gramagem, 135);
  assert.throws(() => validarPratos([{ quantidade: 5, itens: [{ preparoId: 'p1', gramagem: 900 }] }], cat, 5, opc), /entre 10 e 500 g/);
  // o link do cliente continua só com as gramagens da lista
  assert.throws(() => validarPratos([{ quantidade: 5, itens: [{ preparoId: 'p1', gramagem: 135 }] }], cat, 5), /fora das opções/);
});

test('repetir: lotes antigos voltam para conferir e item que saiu do catálogo fica a escolher', () => {
  const pratos = pratosDosLotes([
    { quantidade: 5, itens: [
      { grupoNome: 'Carboidrato', preparoId: 'c1', gramagem: 100, preparo: { nome: 'Arroz integral' } },
      { grupoNome: 'Proteína', preparoId: 'velho', gramagem: 120, preparo: { nome: 'Peixe empanado' } },
    ] },
  ], 'JANTAR', cat);
  assert.deepEqual(pratos, [{ quantidade: 5, refeicao: 'JANTAR', itens: [
    { chave: 'proteina', preparoId: null, lido: 'Peixe empanado', gramagem: 120 },
    { chave: 'carboidrato', preparoId: 'c1', lido: 'Arroz integral', gramagem: 100 },
  ] }]);
});

test('catálogo para a IA e JSON da resposta', () => {
  const txt = catalogoParaIa(cat);
  assert.match(txt, /## proteina\n.*p2 \| Carne Bovina - Carne de panela/s);
  assert.deepEqual(lerJson('aqui está:\n{"pratos":[],"avisos":["a"]}\nfim'), { pratos: [], avisos: ['a'] });
  assert.equal(lerJson('sem json'), null);
});
