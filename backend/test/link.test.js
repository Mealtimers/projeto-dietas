'use strict';
// Regras do link em que o cliente monta o cardápio (sem rede e sem banco).
const test = require('node:test');
const assert = require('node:assert/strict');
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://x:x@localhost:5432/x';
const { montarCatalogo, ordemDaSugestao, validarPratos, validarClienteNovo, etapaDe, etapaDoPedido, custoPelaFicha } = require('../src/services/linkPedido.service');

const prep = (id, nome, alimento, grupo, cat) => ({ id, nome, mcCategoria: cat, alimento: { nome: alimento, grupo: { nome: grupo } } });
const preparos = [
  prep('p1', 'Frango desfiado', 'Frango', 'Proteína', 'PROTEÍNAS'),
  prep('p2', 'Carne de panela', 'Carne Bovina', 'Proteína', 'PROTEÍNAS'),
  prep('p3', 'Lasanha de frango', 'Meal Control', 'Proteína', '[PRATOS] PREMIUM'),
  prep('c1', 'Arroz integral', 'Arroz', 'Carboidrato', 'CARBOIDRATOS'),
  prep('c2', 'Purê de aipim', 'Meal Control', 'Carboidrato', 'CARBOIDRATOS'),
  prep('l1', 'Brócolis no vapor', 'Brócolis', 'Legume', 'LEGUMES'),
  prep('f1', 'Feijão preto', 'Feijão Preto', 'Leguminosa', 'CARBOIDRATOS'),
  prep('m1', 'Molho sugo', 'Molho sugo', 'Molho', 'Molhos'),
  prep('p4', 'Frango acebolado', 'Frango', 'Proteína', 'PROTEÍNAS'),
  prep('p5', 'Salmão grelhado', 'Salmão', 'Proteína', 'PROTEÍNAS'),
];
const cat = montarCatalogo(preparos);

test('catálogo: agrupa por grupo e família, tira prato pronto e põe "Outros" por último', () => {
  assert.deepEqual(cat.map((g) => g.chave), ['proteina', 'carboidrato', 'leguminosa', 'legume', 'molho']);
  const prot = cat[0];
  assert.deepEqual(prot.familias.map((f) => f.nome), ['Carne Bovina', 'Frango', 'Salmão']); // lasanha ficou de fora
  assert.deepEqual(cat[1].familias.map((f) => f.nome), ['Arroz', 'Outros']);
  assert.equal(prot.obrigatorio, true);
});

const prato = (quantidade, ...itens) => ({ quantidade, itens: itens.map(([preparoId, gramagem]) => ({ preparoId, gramagem })) });

test('pedido válido vira lotes com o nome de grupo que a produção usa', () => {
  const lotes = validarPratos([prato(3, ['p1', 120], ['c1', 100], ['l1', 80]), prato(2, ['p2', 100])], cat, 5);
  assert.equal(lotes.length, 2);
  assert.deepEqual(lotes[0].itens.map((i) => i.grupoNome), ['Proteína', 'Carboidrato', 'Legumes']);
  assert.equal(lotes[1].itens.length, 1);
});

test('recusa: soma diferente do combinado, sem proteína, gramagem solta, dois do mesmo grupo, item fora do catálogo', () => {
  const erro = (pratos, total, trecho) => assert.throws(() => validarPratos(pratos, cat, total), (e) => e.status === 400 && e.message.includes(trecho));
  erro([prato(3, ['p1', 120])], 5, 'foram montados 3');
  erro([prato(5, ['c1', 100])], 5, 'falta escolher a proteína');
  erro([prato(5, ['p1', 137])], 5, 'gramagem');
  erro([prato(5, ['p1', 120], ['p2', 120])], 5, 'só um item');
  erro([prato(5, ['p3', 120])], 5, 'não está mais disponível');   // prato pronto não é oferecido
  erro([prato(0, ['p1', 120])], 5, 'quantidade inválida');
  erro([], 5, 'ao menos um prato');
});

test('etapa do link segue o pedido', () => {
  const futuro = new Date(Date.now() + 86400000), passado = new Date(Date.now() - 86400000);
  assert.equal(etapaDe({ expiraEm: futuro }), 'enviado');
  assert.equal(etapaDe({ expiraEm: futuro, abertoEm: new Date() }), 'aberto');
  assert.equal(etapaDe({ expiraEm: passado }), 'expirado');
  assert.equal(etapaDe({ expiraEm: passado, pedido: { status: 'GERADO' } }), 'recebido');   // enviado antes de vencer continua valendo
  assert.equal(etapaDe({ expiraEm: futuro, pedido: { status: 'EM_PRODUCAO' } }), 'em_producao');
  assert.equal(etapaDe({ expiraEm: futuro, pedido: { status: 'CONCLUIDO' } }), 'entregue');
  assert.equal(etapaDe({ expiraEm: futuro, pedido: { status: 'CANCELADO' } }), 'cancelado');
});

test('custo pela ficha: quantidade x gramas x custo do kg, e avisa quando falta custo', () => {
  const lotes = [
    { quantidade: 5, itens: [{ gramagem: 120, preparo: { mcCustoKg: 20 } }, { gramagem: 100, preparo: { mcCustoKg: 4 } }] },
    { quantidade: 2, itens: [{ gramagem: 100, preparo: { mcCustoKg: null } }, { gramagem: 0, preparo: { mcCustoKg: 30 } }] },
  ];
  // 5*0,12*20 + 5*0,1*4; o molho (sem gramagem) fica fora da conta e é avisado
  assert.deepEqual(custoPelaFicha(lotes), { total: 14, itensSemCusto: 1, itensSemPeso: 1 });
});

test('molho entra sem gramagem e não aceita gramagem inventada', () => {
  const lotes = validarPratos([prato(5, ['p1', 120], ['m1', 0])], cat, 5);
  assert.deepEqual(lotes[0].itens[1], { preparoId: 'm1', gramagem: 0, grupoNome: 'Molho' });
  assert.throws(() => validarPratos([prato(5, ['p1', 120], ['m1', 50])], cat, 5), (e) => e.status === 400);
});

test('sugestão: segue o que mais saiu, corta item raro, alterna as famílias e deixa o molho de fora', () => {
  const usos = new Map([['p1', 30], ['p4', 23], ['p2', 44], ['p5', 1], ['c1', 10], ['f1', 129], ['m1', 12]]);
  const s = ordemDaSugestao(cat, usos);
  assert.deepEqual(s.proteina, ['p2', 'p1', 'p4']);   // carne (44), frango (30), frango (23); salmão com 1 saída fica fora
  assert.deepEqual(s.carboidrato, ['c1']);            // purê de aipim nunca saiu
  assert.deepEqual(s.leguminosa, ['f1']);
  assert.equal(s.molho, undefined);
  // sem histórico nenhum, sugere as primeiras opções de cada grupo em vez de ficar vazio
  assert.ok(ordemDaSugestao(cat, new Map()).proteina.length > 0);
});

test('pedido das telas antigas cai num dos quatro passos', () => {
  assert.equal(etapaDoPedido('PENDENTE'), 'montando');
  assert.equal(etapaDoPedido('REPROVADO'), 'montando');
  for (const st of ['GERADO', 'AGUARDANDO_APROVACAO', 'APROVADO']) assert.equal(etapaDoPedido(st), 'recebido');
  assert.equal(etapaDoPedido('EM_PRODUCAO'), 'em_producao');
  assert.equal(etapaDoPedido('CONCLUIDO'), 'entregue');
  assert.equal(etapaDoPedido('CANCELADO'), 'cancelado');
});

test('cliente novo pela tela de pedidos: limpa os dados e recusa o que falta', () => {
  assert.deepEqual(validarClienteNovo({ nome: '  Ana   Souza ', telefone: '(53) 99999-0000', email: ' Ana@Exemplo.com ' }),
    { nome: 'Ana Souza', telefone: '53999990000', email: 'ana@exemplo.com' });
  assert.throws(() => validarClienteNovo({ nome: 'A', telefone: '53999990000', email: 'a@b.com' }), (e) => e.status === 400);
  assert.throws(() => validarClienteNovo({ nome: 'Ana Souza', telefone: '9999', email: 'a@b.com' }), (e) => e.status === 400);
  assert.throws(() => validarClienteNovo({ nome: 'Ana Souza', telefone: '53999990000', email: 'sem-arroba' }), (e) => e.status === 400);
});
