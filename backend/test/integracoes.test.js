'use strict';
// Testes das regras puras das integrações (sem rede e sem banco).
// Rodar: npm test
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://x:x@localhost:5432/x';
const { montarPlano, custoPorKg } = require('../src/services/mealcontrolSync.service');
const { decidir } = require('../src/services/crmVinculo.service');

test('custo por kg: rendimento em g multiplica por mil, em Kg mantém, em unidade não tem', () => {
  assert.equal(custoPorKg({ em_massa: true, unit_cost: 0.02267, yield_unit: 'g' }), 22.67);
  assert.equal(custoPorKg({ em_massa: true, unit_cost: 2.22133, yield_unit: 'Kg' }), 2.22);
  assert.equal(custoPorKg({ em_massa: false, unit_cost: 5, yield_unit: 'Un' }), null);
  assert.equal(custoPorKg({ em_massa: true, unit_cost: 0, yield_unit: 'Kg' }), null);
  assert.equal(custoPorKg(null), null);
});

const base = {
  categorias: [{ id: 1, name: 'PROTEÍNAS' }, { id: 2, name: '[PRATOS] PREMIUM' }, { id: 3, name: 'Molhos' }],
  receitas: [
    { id: 10, name: 'Frango desfiado', category_id: 1 },
    { id: 11, name: 'Carne de panela', category_id: 1 },
    { id: 12, name: 'Prato pronto X', category_id: 2 },
    { id: 13, name: 'Molho sem ficha', category_id: 3 },
  ],
  itensFicha: [{ recipe_id: 10 }, { recipe_id: 11 }, { recipe_id: 12 }],
  custos: [{ id: 10, em_massa: true, unit_cost: 0.02, yield_unit: 'g' }, { id: 13, em_massa: true, unit_cost: 9, yield_unit: 'Kg' }],
};

test('sincronização: atualiza nome, categoria e custo do preparo vinculado', () => {
  const { atualizacoes, relatorio } = montarPlano({ ...base, preparos: [
    { id: 'a', nome: 'Frango Desfiado', ativo: true, mealcontrolRecipeId: 10, mealcontrolRecipeName: 'antigo' },
  ] });
  assert.deepEqual(atualizacoes, [{ id: 'a', data: { mealcontrolRecipeName: 'Frango desfiado', mcCategoria: 'PROTEÍNAS', mcCustoKg: 20, mcFichaOk: true } }]);
  assert.equal(relatorio.fichaSumiu.length, 0);
});

test('sincronização: ficha removida no MealControl é relatada e não desfaz o vínculo', () => {
  const { atualizacoes, relatorio } = montarPlano({ ...base, preparos: [
    { id: 'b', nome: 'Sumiu', ativo: true, mealcontrolRecipeId: 999, mealcontrolRecipeName: 'Receita antiga' },
  ] });
  assert.equal(relatorio.fichaSumiu.length, 1);
  assert.deepEqual(atualizacoes, [{ id: 'b', data: { mcFichaOk: false, mcCustoKg: null } }]);
});

test('sincronização: receita sem itens fica sem custo e entra em fichaVazia', () => {
  const { atualizacoes, relatorio } = montarPlano({ ...base, preparos: [
    { id: 'c', nome: 'Molho', ativo: true, mealcontrolRecipeId: 13 },
  ] });
  assert.equal(atualizacoes[0].data.mcFichaOk, false);
  assert.equal(atualizacoes[0].data.mcCustoKg, null);
  assert.equal(relatorio.fichaVazia.length, 1);
});

test('sincronização: lista só preparo-base ainda não oferecido; prato pronto fica de fora', () => {
  const { relatorio } = montarPlano({ ...base, preparos: [
    { id: 'a', nome: 'Frango', ativo: true, mealcontrolRecipeId: 10 },
    { id: 'd', nome: 'Sem ficha', ativo: true, mealcontrolRecipeId: null, alimento: { nome: 'Chuchu' } },
    { id: 'e', nome: 'Inativo sem ficha', ativo: false, mealcontrolRecipeId: null },
  ] });
  assert.deepEqual(relatorio.novasNoMealControl.map((r) => r.recipeId), [11, 13]);
  assert.deepEqual(relatorio.semVinculo, [{ id: 'd', nome: 'Sem ficha', alimento: 'Chuchu' }]);
});

test('CRM: só vincula por documento, telefone ou e-mail, e nunca quando há mais de um candidato', () => {
  assert.equal(decidir({ achou: true, id: 5, via: 'telefone', ambiguo: false, url: 'u' }).vincular, true);
  assert.equal(decidir({ achou: true, id: 5, via: 'email', ambiguo: false }).vincular, true);
  assert.deepEqual(decidir({ achou: true, id: 5, via: 'nome', ambiguo: false }), { vincular: false, motivo: 'so_pelo_nome' });
  assert.deepEqual(decidir({ achou: true, id: 5, via: 'telefone', ambiguo: true }), { vincular: false, motivo: 'ambiguo' });
  assert.deepEqual(decidir({ achou: false, ambiguo: true }), { vincular: false, motivo: 'ambiguo' });
  assert.deepEqual(decidir({ achou: false }), { vincular: false, motivo: 'nao_encontrado' });
  assert.deepEqual(decidir(null), { vincular: false, motivo: 'nao_encontrado' });
});
