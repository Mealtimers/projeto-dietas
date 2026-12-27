'use strict';
// Regras do link em que o cliente monta o cardápio (sem rede e sem banco).
const test = require('node:test');
const assert = require('node:assert/strict');
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://x:x@localhost:5432/x';
const { montarCatalogo, ordemDaSugestao, validarPratos, validarClienteNovo, etapaDe, etapaDoPedido, custoPelaFicha, custoDoPrato, codigosDosPedidos, completarCatalogo, mesmoTelefone } = require('../src/services/linkPedido.service');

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

// ── Códigos, custo por prato e troca (14/12/2026) ──────────────────────────
const ped = (pedidoId, clienteId, nome, tipoRefeicao, combinacoes, dia) =>
  ({ pedidoId, clienteId, nome, tipoRefeicao, combinacoes, createdAt: `2026-12-${dia}T10:00:00Z` });

test('código: inicial do cliente e número em ordem, um por combinação', () => {
  const c = codigosDosPedidos([ped('x', 'c1', 'Talison Braga', 'ALMOCO', 2, 10)]);
  assert.deepEqual(c.get('x'), ['T01', 'T02']);
});

test('código: almoço e janta do mesmo cliente ganham A e J', () => {
  const c = codigosDosPedidos([ped('a', 'c1', 'Talison', 'ALMOCO', 2, 10), ped('j', 'c1', 'Talison', 'JANTAR', 3, 11)]);
  assert.deepEqual(c.get('a'), ['TA01', 'TA02']);
  assert.deepEqual(c.get('j'), ['TJ01', 'TJ02', 'TJ03']);
});

test('código: mesma inicial ao mesmo tempo usa nome e sobrenome; acento não atrapalha', () => {
  const c = codigosDosPedidos([ped('a', 'c1', 'Talison Braga', 'ALMOCO', 1, 10), ped('b', 'c2', 'Thaís Ávila', 'ALMOCO', 1, 11)]);
  assert.deepEqual(c.get('a'), ['T01']);
  assert.deepEqual(c.get('b'), ['TA01']);
});

test('código: dois pedidos de almoço do mesmo cliente continuam a numeração', () => {
  const c = codigosDosPedidos([ped('1', 'c1', 'Djessica', 'ALMOCO', 2, 10), ped('2', 'c1', 'Djessica', 'ALMOCO', 1, 12)]);
  assert.deepEqual(c.get('1'), ['D01', 'D02']);
  assert.deepEqual(c.get('2'), ['D03']);
});

test('custo de um prato: soma a ficha e diz o que ficou de fora', () => {
  const r = custoDoPrato([
    { gramagem: 120, preparo: { nome: 'Frango', mcCustoKg: 25 } },
    { gramagem: 100, preparo: { nome: 'Arroz', mcCustoKg: 5 } },
    { gramagem: 80, preparo: { nome: 'Abobrinha', mcCustoKg: null } },
    { gramagem: 0, preparo: { nome: 'Molho', mcCustoKg: 12 } },
  ]);
  assert.equal(r.custo, 3.5);
  assert.deepEqual(r.semCusto, ['Abobrinha']);
  assert.equal(r.semPeso, 1);
});

test('troca: o que o pedido já tem e saiu do catálogo continua escolhível, com a gramagem antiga', () => {
  const lotes = [{ quantidade: 5, itens: [
    { grupoNome: 'Proteína', preparoId: 'velho', gramagem: 110, preparo: { nome: 'Picadinho' } },
    { grupoNome: 'Carboidrato', preparoId: 'c1', gramagem: 100, preparo: { nome: 'Arroz integral' } },
  ] }];
  const g = completarCatalogo(cat, lotes);
  const prot = g.find((x) => x.chave === 'proteina');
  assert.ok(prot.familias.find((f) => f.nome === 'Do pedido').opcoes.some((o) => o.id === 'velho'));
  assert.ok(prot.gramagens.includes(110));
  assert.equal(cat[0].familias.some((f) => f.nome === 'Do pedido'), false); // o catálogo original não muda
  // e a troca valida contra esse catálogo, sem exigir proteína em combinação antiga
  const ok = validarPratos([{ quantidade: 5, itens: [{ preparoId: 'velho', gramagem: 110 }] }], g, 5, { exigirObrigatorio: false });
  assert.equal(ok[0].itens[0].grupoNome, 'Proteína');
});

test('cliente novo: e-mail opcional, mas se vier tem que ser válido', () => {
  assert.equal(validarClienteNovo({ nome: 'Tiago Roteiro', telefone: '53 99999-0001' }).email, null);
  assert.throws(() => validarClienteNovo({ nome: 'Tiago Roteiro', telefone: '53 99999-0001', email: 'tiago@' }), /e-mail/);
});

test('mesmo WhatsApp com ou sem 55 e com ou sem o 9 da frente; DDD diferente não é o mesmo', () => {
  assert.equal(mesmoTelefone('(53) 99999-0001', '5553999990001'), true);
  assert.equal(mesmoTelefone('53 9999-0001', '53 99999-0001'), true);
  assert.equal(mesmoTelefone('55 99999-0001', '53 99999-0001'), false);
  assert.equal(mesmoTelefone('', '53 99999-0001'), false);
});

test('CRM: o que vai para a ficha em cada passo (valor só na confirmação)', () => {
  const { dadosDoPasso } = require('../src/services/crmPedido.service');
  const pedido = { id: 'P1', totalPratos: 10, tipoRefeicao: 'JANTAR', valorTotal: 320, cliente: { crmLeadId: 'L1' } };
  assert.deepEqual(dadosDoPasso(pedido, 'confirmado'), { leadId: 'L1', evento: 'confirmado', pedidoId: 'P1', pratos: 10, refeicao: 'jantar', valor: 320 });
  assert.equal(dadosDoPasso(pedido, 'entregue').valor, null);
});

test('custo do pedido soma a embalagem padrão por prato; sem ela, só ingredientes', () => {
  const { custoComEmbalagem } = require('../src/services/linkPedido.service');
  const lotes = [{ quantidade: 5, itens: [{ gramagem: 100, preparo: { mcCustoKg: 20 } }] }, { quantidade: 5, itens: [{ gramagem: 100, preparo: { mcCustoKg: 10 } }] }];
  const c = custoComEmbalagem(lotes, { total: 0.97 });
  assert.equal(c.ingredientes, 15);
  assert.equal(c.embalagem, 9.7);
  assert.equal(c.total, 24.7);
  assert.equal(custoComEmbalagem(lotes, null).total, 15);
});

test('catálogo: ficha que já tem família não se repete em Outros', () => {
  const { montarCatalogo } = require('../src/services/linkPedido.service');
  const prep = (id, nome, alimento, ficha) => ({ id, nome, mcCategoria: 'CARBOIDRATOS', mealcontrolRecipeId: ficha, alimento: { nome: alimento, grupo: { nome: 'Leguminosa' } } });
  const cat = montarCatalogo([prep('a', 'Lentilha Refogada', 'Lentilha', 309340), prep('b', 'Lentilha', 'Meal Control', 309340), prep('c', 'Ervilha seca', 'Meal Control', 1)]);
  const fams = cat.flatMap((g) => g.familias.map((f) => `${f.nome}: ${f.opcoes.map((o) => o.nome).join(',')}`));
  assert.ok(fams.includes('Lentilha: Lentilha Refogada'));
  assert.ok(fams.includes('Outros: Ervilha seca'));
});

test('almoço e jantar: viram dois pedidos, cada parte com ao menos 1 e a soma na faixa', () => {
  const { partesDoPedido } = require('../src/services/linkPedido.service');
  assert.deepEqual(partesDoPedido({ tipoRefeicao: 'AMBOS', pratosAlmoco: 10, pratosJantar: 4 }),
    [{ tipoRefeicao: 'ALMOCO', totalPratos: 10 }, { tipoRefeicao: 'JANTAR', totalPratos: 4 }]);
  assert.deepEqual(partesDoPedido({ tipoRefeicao: 'JANTAR', totalPratos: 20 }), [{ tipoRefeicao: 'JANTAR', totalPratos: 20 }]);
  assert.throws(() => partesDoPedido({ tipoRefeicao: 'AMBOS', pratosAlmoco: 10, pratosJantar: 0 }), /almoço e quantos de jantar/);
  assert.throws(() => partesDoPedido({ tipoRefeicao: 'AMBOS', pratosAlmoco: 2, pratosJantar: 2 }), /somados/);
  assert.throws(() => partesDoPedido({ tipoRefeicao: 'ALMOCO', totalPratos: 3 }), /entre/);
});

// ── Upgrade geral (27/12/2026) ──
test('o cliente revê o que mandou sem custo nem valor', () => {
  const { oQueOClienteVe } = require('../src/services/linkPedido.service');
  const r = oQueOClienteVe({
    id: 'x', status: 'EM_PRODUCAO', valorTotal: 400,
    versoes: [{ lotes: [{ quantidade: 5, itens: [{ gramagem: 120, grupoNome: 'Proteína', obs: null, preparo: { nome: 'Frango desfiado', mcCustoKg: 30 } }] }] }],
  });
  assert.equal(r.passo, 'em_producao');
  assert.deepEqual(r.pratos, [{ quantidade: 5, itens: [{ nome: 'Frango desfiado', gramagem: 120 }] }]);
  assert.ok(!/custo|valor/i.test(JSON.stringify(r)));
});

test('o catálogo do cliente não tem peso livre, então o envio público recusa', () => {
  const { validarPratos, semPesoLivre } = require('../src/services/linkPedido.service');
  const cat = [
    { chave: 'proteina', gramagens: [120], familias: [{ nome: 'Frango', opcoes: [{ id: 'f', nome: 'Frango' }] }] },
    { chave: 'legume', gramagens: [80], familias: [{ nome: 'Peso livre', opcoes: [{ id: 'm', nome: 'Mix', pesoLivre: true, gramagem: 150 }] }] },
  ];
  const pratos = [{ quantidade: 5, itens: [{ preparoId: 'f', gramagem: 120 }, { preparoId: 'm', gramagem: 150 }] }];
  assert.equal(validarPratos(pratos, cat, 5)[0].itens[1].obs, 'peso livre');
  assert.throws(() => validarPratos(pratos, semPesoLivre(cat), 5), /não está mais disponível/);
});
