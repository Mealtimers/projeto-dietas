'use strict';

/**
 * Sincronização do catálogo com o MealControl.
 *
 * O MealControl é o dono da ficha técnica. O Dietas só espelha, em cada preparo
 * já vinculado, o que a ficha diz: nome atual, categoria, custo do kg pronto e
 * se a ficha ainda existe e tem itens. Nada aqui cria, apaga ou revincula
 * preparo: o relatório diz o que precisa de gente.
 */

const prisma = require('../lib/prisma');
const mc     = require('../lib/mealcontrolClient');

// Categorias do MealControl que são preparo-base (o resto é prato pronto).
const CATEGORIAS_BASE = ['PROTEÍNAS', 'CARBOIDRATOS', 'LEGUMES', 'Molhos'];

const semAcento = (s) => String(s || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
const BASE_NORM = new Set(CATEGORIAS_BASE.map(semAcento));

/**
 * Custo do kg pronto a partir da linha de /api/cost/recipes.
 * unit_cost vem na unidade de rendimento da receita: por g ou por Kg.
 * Receita que rende em unidade não tem custo por kg.
 */
function custoPorKg(linha) {
  if (!linha || !linha.em_massa) return null;
  const unit = Number(linha.unit_cost);
  if (!Number.isFinite(unit) || unit <= 0) return null;
  const un = semAcento(linha.yield_unit);
  if (un === 'g')  return Math.round(unit * 1000 * 100) / 100;
  if (un === 'kg') return Math.round(unit * 100) / 100;
  return null;
}

/**
 * Função pura: recebe os dados do MealControl e os preparos do Dietas e devolve
 * o que atualizar e o relatório. Fica separada para poder ser testada sem rede.
 */
function montarPlano({ receitas, categorias, itensFicha, custos, preparos }) {
  const catNome   = new Map((categorias || []).map((c) => [Number(c.id), c.name]));
  const comItens  = new Set((itensFicha || []).map((i) => Number(i.recipe_id)));
  const custoById = new Map((custos || []).map((c) => [Number(c.id), c]));
  const recById   = new Map((receitas || []).map((r) => [Number(r.id), r]));

  const atualizacoes = [];
  const fichaSumiu   = [];
  const fichaVazia   = [];
  const semVinculo   = [];
  const usadas       = new Set();

  for (const p of preparos) {
    if (!p.mealcontrolRecipeId) {
      if (p.ativo) semVinculo.push({ id: p.id, nome: p.nome, alimento: p.alimento?.nome || null });
      continue;
    }
    const rid = Number(p.mealcontrolRecipeId);
    const rec = recById.get(rid);
    if (!rec) {
      if (p.ativo) fichaSumiu.push({ id: p.id, nome: p.nome, recipeId: rid, recipeName: p.mealcontrolRecipeName });
      atualizacoes.push({ id: p.id, data: { mcFichaOk: false, mcCustoKg: null } });
      continue;
    }
    usadas.add(rid);
    const temItens = comItens.has(rid);
    if (!temItens && p.ativo) fichaVazia.push({ id: p.id, nome: p.nome, recipeId: rid, recipeName: rec.name });
    atualizacoes.push({
      id: p.id,
      data: {
        mealcontrolRecipeName: rec.name,
        mcCategoria: catNome.get(Number(rec.category_id)) || null,
        mcCustoKg:   temItens ? custoPorKg(custoById.get(rid)) : null,
        mcFichaOk:   temItens,
      },
    });
  }

  // Preparo-base que existe na fábrica e ainda não é oferecido no Dietas
  const novasNoMealControl = (receitas || [])
    .filter((r) => BASE_NORM.has(semAcento(catNome.get(Number(r.category_id)))) && !usadas.has(Number(r.id)))
    .map((r) => ({ recipeId: Number(r.id), nome: r.name, categoria: catNome.get(Number(r.category_id)) }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

  return { atualizacoes, relatorio: { fichaSumiu, fichaVazia, semVinculo, novasNoMealControl } };
}

let ultimo = null;      // último relatório (memória; o que importa está gravado nos preparos)
let rodando = null;

async function sincronizar() {
  if (rodando) return rodando;
  rodando = (async () => {
    const inicio = Date.now();
    const [receitas, categorias, itensFicha, custos] = await Promise.all([
      mc.get('/api/recipes'),
      mc.get('/api/recipe_categories'),
      mc.get('/api/recipe_items'),
      mc.get('/api/cost/recipes'),
    ]);
    if (!Array.isArray(receitas) || receitas.length === 0)
      throw new Error('MealControl devolveu a lista de receitas vazia; nada foi alterado.');

    const preparos = await prisma.preparoAlimento.findMany({
      select: {
        id: true, nome: true, ativo: true,
        mealcontrolRecipeId: true, mealcontrolRecipeName: true,
        alimento: { select: { nome: true } },
      },
    });

    const { atualizacoes, relatorio } = montarPlano({ receitas, categorias, itensFicha, custos, preparos });
    const agora = new Date();
    await prisma.$transaction(
      atualizacoes.map((a) => prisma.preparoAlimento.update({ where: { id: a.id }, data: { ...a.data, mcSyncAt: agora } })),
    );

    ultimo = {
      ok: true,
      em: agora.toISOString(),
      duracaoMs: Date.now() - inicio,
      receitasNoMealControl: receitas.length,
      preparosAtualizados: atualizacoes.length,
      ...relatorio,
    };
    return ultimo;
  })().catch((err) => {
    ultimo = { ok: false, em: new Date().toISOString(), erro: err.message };
    throw err;
  }).finally(() => { rodando = null; });
  return rodando;
}

function ultimoRelatorio() { return ultimo; }

/** Liga a sincronização periódica (na subida e a cada 6 h). Erro só vai para o log. */
function agendar() {
  if (!mc.isConfigured()) {
    console.log('[mealcontrol-sync] não configurado (MEALCONTROL_LOGIN/PASSWORD); sincronização desligada.');
    return;
  }
  const rodar = () => sincronizar()
    .then((r) => console.log(`[mealcontrol-sync] ok: ${r.preparosAtualizados} preparos, ${r.semVinculo.length} sem vínculo, ${r.fichaSumiu.length} com ficha removida, ${r.novasNoMealControl.length} novas no MealControl`))
    .catch((e) => console.error('[mealcontrol-sync] falhou:', e.message));
  setTimeout(rodar, 20 * 1000).unref();
  setInterval(rodar, 6 * 60 * 60 * 1000).unref();
}

module.exports = { sincronizar, ultimoRelatorio, agendar, montarPlano, custoPorKg, CATEGORIAS_BASE };
