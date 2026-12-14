'use strict';

/**
 * Link em que o cliente monta o próprio cardápio.
 *
 * Fluxo de quatro passos:
 *   1. a vendedora cria o link para um cliente (quantidade de pratos combinada)
 *   2. o cliente monta prato a prato e envia  → pedido RECEBIDO (status GERADO)
 *   3. a vendedora confirma e põe o valor     → vai para a fábrica (EM_PRODUCAO)
 *   4. entregue                               → CONCLUIDO
 *
 * O link não mostra preço: o valor é combinado caso a caso e entra na confirmação.
 */

const crypto = require('crypto');
const prisma = require('../lib/prisma');
const ordemProducaoService = require('./ordemProducao.service');

// ── Regras do link (padrão no código; ajuste técnico não vira controle na tela de trabalho) ──
// `item` é o nome que o resto do sistema usa em ItemLote.grupoNome.
const GRUPOS = [
  { chave: 'proteina',   grupoDb: 'Proteína',    item: 'Proteína',    titulo: 'Proteína',    obrigatorio: true,  gramagens: [100, 120, 150],     padrao: 120 },
  { chave: 'carboidrato', grupoDb: 'Carboidrato', item: 'Carboidrato', titulo: 'Carboidrato', obrigatorio: false, gramagens: [80, 100, 120, 150], padrao: 100 },
  { chave: 'leguminosa', grupoDb: 'Leguminosa',  item: 'Leguminosa',  titulo: 'Feijão e grãos', obrigatorio: false, gramagens: [60, 80, 100],    padrao: 80 },
  { chave: 'legume',     grupoDb: 'Legume',      item: 'Legumes',     titulo: 'Legume',      obrigatorio: false, gramagens: [60, 80, 100],       padrao: 80 },
  // Molho não tem gramagem escolhida pelo cliente: entra com 0, como já acontece nos pedidos internos.
  { chave: 'molho',      grupoDb: 'Molho',       item: 'Molho',       titulo: 'Molho',       obrigatorio: false, gramagens: [0],                 padrao: 0 },
];
// Grupos que entram na sugestão automática (o prato típico da casa: proteína, carboidrato, feijão e legume).
const GRUPOS_DA_SUGESTAO = ['proteina', 'carboidrato', 'leguminosa', 'legume'];
const MAX_SUGESTAO_POR_GRUPO = 8;
const MIN_PRATOS = 5;
const MAX_PRATOS = 200;
const VALIDADE_PADRAO_DIAS = 7;
const CATEGORIAS_BASE = new Set(['proteinas', 'carboidratos', 'legumes', 'molhos']);

const semAcento = (s) => String(s || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
const erro = (status, message) => Object.assign(new Error(message), { status });

// ── Catálogo: só preparo ativo, com ficha em dia no MealControl ──────────────
async function catalogo() {
  const preparos = await prisma.preparoAlimento.findMany({
    where: { ativo: true, mcFichaOk: true, mealcontrolRecipeId: { not: null }, alimento: { ativo: true } },
    select: { id: true, nome: true, mcCategoria: true, alimento: { select: { nome: true, grupo: { select: { nome: true } } } } },
    orderBy: [{ alimento: { nome: 'asc' } }, { nome: 'asc' }],
  });
  return montarCatalogo(preparos);
}

/** Função pura: agrupa os preparos oferecidos por grupo e por família (alimento). */
function montarCatalogo(preparos) {
  return GRUPOS.map((g) => {
    const familias = new Map();
    for (const p of preparos) {
      if (p.alimento?.grupo?.nome !== g.grupoDb) continue;
      if (!CATEGORIAS_BASE.has(semAcento(p.mcCategoria))) continue; // prato pronto não entra
      const fam = p.alimento.nome === 'Meal Control' ? 'Outros' : p.alimento.nome;
      if (!familias.has(fam)) familias.set(fam, []);
      familias.get(fam).push({ id: p.id, nome: p.nome });
    }
    const lista = [...familias.entries()]
      .map(([nome, opcoes]) => ({ nome, opcoes }))
      .sort((a, b) => (a.nome === 'Outros') - (b.nome === 'Outros') || a.nome.localeCompare(b.nome, 'pt-BR'));
    return { chave: g.chave, titulo: g.titulo, obrigatorio: g.obrigatorio, gramagens: g.gramagens, padrao: g.padrao, familias: lista };
  }).filter((g) => g.familias.length > 0);
}

/**
 * Função pura: ordem em que cada grupo é sugerido, a partir do que mais saiu nos
 * pedidos anteriores. Só entra quem tem ao menos 10% das saídas do campeão do
 * grupo (item raro não vira sugestão) e as famílias se alternam, para não vir
 * frango quatro vezes seguidas. Sem histórico, sugere as primeiras opções.
 *   usos: Map(preparoId -> quantas vezes já entrou num lote)
 */
function ordemDaSugestao(cat, usos) {
  const saida = {};
  for (const g of cat) {
    if (!GRUPOS_DA_SUGESTAO.includes(g.chave)) continue;
    const todas = g.familias.flatMap((f) => f.opcoes.map((o) => ({ id: o.id, nome: o.nome, familia: f.nome, n: usos.get(o.id) || 0 })));
    const topo = Math.max(0, ...todas.map((o) => o.n));
    let cand = topo > 0 ? todas.filter((o) => o.n >= topo * 0.1) : todas.slice(0, 3);
    cand.sort((a, b) => b.n - a.n || a.nome.localeCompare(b.nome, 'pt-BR'));
    // alterna as famílias mantendo a ordem de saída dentro de cada uma
    const filas = new Map();
    for (const o of cand) { if (!filas.has(o.familia)) filas.set(o.familia, []); filas.get(o.familia).push(o); }
    const ordem = [];
    while (ordem.length < cand.length) for (const fila of filas.values()) { const o = fila.shift(); if (o) ordem.push(o); }
    saida[g.chave] = ordem.slice(0, MAX_SUGESTAO_POR_GRUPO).map((o) => o.id);
  }
  return saida;
}

async function sugestao(cat) {
  const linhas = await prisma.itemLote.groupBy({ by: ['preparoId'], _count: { preparoId: true } });
  return ordemDaSugestao(cat, new Map(linhas.map((l) => [l.preparoId, l._count.preparoId])));
}

/**
 * Função pura: confere o que o cliente enviou contra o catálogo e a quantidade
 * combinada. Devolve os lotes prontos para gravar ou lança erro 400 com a frase
 * que o cliente lê.
 */
function validarPratos(pratos, cat, totalPratos) {
  if (!Array.isArray(pratos) || pratos.length === 0) throw erro(400, 'Monte ao menos um prato.');
  if (pratos.length > 60) throw erro(400, 'Combinações demais num pedido só.');

  const porPreparo = new Map(); // preparoId -> definição do grupo
  for (const g of cat) {
    const def = GRUPOS.find((x) => x.chave === g.chave);
    for (const f of g.familias) for (const o of f.opcoes) porPreparo.set(o.id, def);
  }

  const lotes = [];
  let soma = 0;
  pratos.forEach((prato, i) => {
    const n = i + 1;
    const quantidade = Number(prato?.quantidade);
    if (!Number.isInteger(quantidade) || quantidade < 1) throw erro(400, `Prato ${n}: quantidade inválida.`);
    const itens = Array.isArray(prato?.itens) ? prato.itens : [];
    const vistos = new Set();
    const saida = [];
    for (const it of itens) {
      const def = porPreparo.get(String(it?.preparoId || ''));
      if (!def) throw erro(400, `Prato ${n}: um dos itens não está mais disponível. Atualize a página.`);
      if (vistos.has(def.chave)) throw erro(400, `Prato ${n}: escolha só um item de ${def.titulo.toLowerCase()}.`);
      vistos.add(def.chave);
      const gramagem = Number(it?.gramagem);
      if (!def.gramagens.includes(gramagem)) throw erro(400, `Prato ${n}: gramagem de ${def.titulo.toLowerCase()} fora das opções.`);
      saida.push({ preparoId: String(it.preparoId), gramagem, grupoNome: def.item });
    }
    for (const g of GRUPOS) {
      if (g.obrigatorio && !vistos.has(g.chave)) throw erro(400, `Prato ${n}: falta escolher a ${g.titulo.toLowerCase()}.`);
    }
    soma += quantidade;
    lotes.push({ quantidade, itens: saida });
  });

  if (soma !== totalPratos)
    throw erro(400, `O pedido combinado é de ${totalPratos} pratos e foram montados ${soma}.`);
  return lotes;
}

// ── Lado da vendedora ────────────────────────────────────────────────────────
/** Função pura: confere os dados do cliente novo digitado na tela de pedidos. */
function validarClienteNovo(c) {
  const nome = String(c?.nome || '').trim().replace(/\s+/g, ' ');
  const telefone = String(c?.telefone || '').replace(/\D/g, '');
  const email = String(c?.email || '').trim().toLowerCase();
  if (nome.length < 3) throw erro(400, 'Digite o nome do cliente.');
  if (telefone.length < 10 || telefone.length > 13) throw erro(400, 'Digite o WhatsApp com DDD.');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw erro(400, 'Digite um e-mail válido.');
  return { nome: nome.slice(0, 120), telefone, email: email.slice(0, 160) };
}

async function criar({ clienteId, novoCliente, totalPratos, tipoRefeicao, validadeDias, recado, criadoPor }) {
  const total = Number(totalPratos);
  if (!clienteId && !novoCliente) throw erro(400, 'Escolha o cliente.');
  if (!Number.isInteger(total) || total < MIN_PRATOS || total > MAX_PRATOS)
    throw erro(400, `A quantidade de pratos precisa ficar entre ${MIN_PRATOS} e ${MAX_PRATOS}.`);
  if (!clienteId) {
    const dados = validarClienteNovo(novoCliente);
    const jaExiste = await prisma.cliente.findUnique({ where: { email: dados.email }, select: { id: true, nome: true } });
    if (jaExiste) throw erro(409, `Já existe cliente com este e-mail: ${jaExiste.nome}. Escolha na lista.`);
    clienteId = (await prisma.cliente.create({ data: dados, select: { id: true } })).id;
  }
  const cliente = await prisma.cliente.findUnique({ where: { id: clienteId }, select: { id: true } });
  if (!cliente) throw erro(404, 'Cliente não encontrado.');
  const dias = Math.min(Math.max(Number(validadeDias) || VALIDADE_PADRAO_DIAS, 1), 30);

  return prisma.linkPedido.create({
    data: {
      token: crypto.randomBytes(16).toString('hex'),
      clienteId,
      totalPratos: total,
      tipoRefeicao: tipoRefeicao === 'JANTAR' ? 'JANTAR' : 'ALMOCO',
      recado: recado ? String(recado).trim().slice(0, 300) || null : null,
      expiraEm: new Date(Date.now() + dias * 24 * 60 * 60 * 1000),
      criadoPor: criadoPor || null,
    },
    include: { cliente: { select: { id: true, nome: true, telefone: true } } },
  });
}

/** Função pura: em que passo o link está. */
function etapaDe(link, agora = new Date()) {
  const st = link.pedido?.status;
  if (st === 'CONCLUIDO') return 'entregue';
  if (st === 'EM_PRODUCAO') return 'em_producao';
  if (st === 'CANCELADO' || st === 'REPROVADO') return 'cancelado';
  if (link.pedido) return 'recebido';
  if (new Date(link.expiraEm) < agora) return 'expirado';
  return link.abertoEm ? 'aberto' : 'enviado';
}

/** Função pura: custo pela ficha do que o cliente montou (null se faltar custo de algum item). */
function custoPelaFicha(lotes) {
  let total = 0, faltando = 0, semPeso = 0;
  for (const lote of lotes || []) {
    for (const item of lote.itens || []) {
      // item sem gramagem (molho) não tem como entrar na conta: fica avisado na tela
      if (!(item.gramagem > 0)) { semPeso++; continue; }
      const kg = item.preparo?.mcCustoKg;
      if (kg == null) { faltando++; continue; }
      total += lote.quantidade * (item.gramagem / 1000) * kg;
    }
  }
  return { total: Math.round(total * 100) / 100, itensSemCusto: faltando, itensSemPeso: semPeso };
}

/** Função pura: passo de um pedido criado pelas telas antigas (sem link). */
function etapaDoPedido(status) {
  if (status === 'CONCLUIDO') return 'entregue';
  if (status === 'EM_PRODUCAO') return 'em_producao';
  if (status === 'CANCELADO') return 'cancelado';
  if (status === 'PENDENTE' || status === 'REPROVADO') return 'montando';
  return 'recebido'; // GERADO, AGUARDANDO_APROVACAO, APROVADO: cardápio pronto, falta confirmar
}

const ORDEM_GRUPOS = ['Proteína', 'Carboidrato', 'Leguminosa', 'Legumes', 'Legume', 'Molho'];
const PEDIDO_DA_LISTA = {
  id: true, status: true, valorTotal: true, observacoes: true, totalPratos: true, tipoRefeicao: true, createdAt: true, updatedAt: true,
  ordemProducao: { select: { id: true } },
  versoes: {
    where: { ativo: true },
    orderBy: { numero: 'desc' },
    take: 1,
    select: {
      lotes: {
        orderBy: { quantidade: 'desc' },
        select: {
          quantidade: true,
          itens: { select: { gramagem: true, grupoNome: true, preparo: { select: { nome: true, mcCustoKg: true } } } },
        },
      },
    },
  },
};
const CLIENTE_DA_LISTA = { id: true, nome: true, telefone: true, crmLeadUrl: true };

function resumoDoPedido(pedido) {
  if (!pedido) return null;
  const lotes = pedido.versoes?.[0]?.lotes || [];
  return {
    id: pedido.id, status: pedido.status, valorTotal: pedido.valorTotal, observacoes: pedido.observacoes,
    ordemId: pedido.ordemProducao?.id || null,
    custoFicha: custoPelaFicha(lotes),
    pratos: lotes.map((lote) => ({
      quantidade: lote.quantidade,
      itens: [...lote.itens]
        .sort((a, b) => ORDEM_GRUPOS.indexOf(a.grupoNome) - ORDEM_GRUPOS.indexOf(b.grupoNome))
        .map((i) => ({ grupo: i.grupoNome, nome: i.preparo.nome, gramagem: i.gramagem })),
    })),
  };
}

/**
 * Uma lista só, com todos os pedidos: os que nasceram de um link e os criados
 * pelas telas antigas. Cada linha diz em que passo está e o que falta fazer.
 */
async function listar() {
  const [links, avulsos] = await Promise.all([
    prisma.linkPedido.findMany({
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { cliente: { select: CLIENTE_DA_LISTA }, pedido: { select: PEDIDO_DA_LISTA } },
    }),
    prisma.pedidoDieta.findMany({
      where: { link: null, status: { not: 'CANCELADO' } },
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: { ...PEDIDO_DA_LISTA, cliente: { select: CLIENTE_DA_LISTA } },
    }),
  ]);
  const doLink = links.map((l) => ({
    id: l.id, linkId: l.id, origem: 'link', token: l.token,
    totalPratos: l.totalPratos, tipoRefeicao: l.tipoRefeicao, recado: l.recado,
    expiraEm: l.expiraEm, createdAt: l.createdAt, abertoEm: l.abertoEm, enviadoEm: l.enviadoEm, criadoPor: l.criadoPor,
    cliente: l.cliente,
    etapa: etapaDe(l),
    pedido: resumoDoPedido(l.pedido),
  }));
  const semLink = avulsos.map((p) => ({
    id: `p:${p.id}`, linkId: null, origem: 'interno', token: null,
    totalPratos: p.totalPratos, tipoRefeicao: p.tipoRefeicao, recado: null,
    expiraEm: null, createdAt: p.createdAt, abertoEm: null, enviadoEm: null, criadoPor: null,
    cliente: p.cliente,
    etapa: etapaDoPedido(p.status),
    pedido: resumoDoPedido(p),
  }));
  return [...doLink, ...semLink].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

async function cancelar(id) {
  const link = await prisma.linkPedido.findUnique({ where: { id }, select: { pedidoId: true } });
  if (!link) throw erro(404, 'Link não encontrado.');
  if (link.pedidoId) throw erro(400, 'O cliente já enviou o pedido por este link. Cancele o pedido, não o link.');
  await prisma.linkPedido.delete({ where: { id } });
}

/**
 * Passo 3: a vendedora confirma e põe o valor. Aprova, monta o somatório da
 * produção e deixa a ordem disponível na aba Dietas personalizadas do MealControl.
 * Vale para pedido que veio de link e para pedido das telas antigas.
 * Pode ser repetido sem duplicar nada.
 */
async function confirmarPedido(pedidoId, { valorTotal }) {
  const valor = Number(String(valorTotal ?? '').replace(',', '.'));
  if (!Number.isFinite(valor) || valor <= 0) throw erro(400, 'Informe o valor combinado com o cliente.');
  if (valor > 100000) throw erro(400, 'Valor fora do esperado. Confira o número digitado.');

  const pedido = await prisma.pedidoDieta.findUnique({ where: { id: String(pedidoId || '') }, include: { ordemProducao: true, link: { select: { id: true } } } });
  if (!pedido) throw erro(404, 'Pedido não encontrado.');
  if (['CANCELADO', 'REPROVADO', 'CONCLUIDO'].includes(pedido.status)) throw erro(400, 'Este pedido já foi encerrado.');
  const temCardapio = await prisma.loteCardapio.count({ where: { versao: { pedidoId: pedido.id, ativo: true } } });
  if (!temCardapio) throw erro(400, 'Este pedido ainda não tem cardápio montado.');

  if (['GERADO', 'AGUARDANDO_APROVACAO', 'PENDENTE'].includes(pedido.status)) {
    const origem = pedido.link ? 'Cardápio montado pelo cliente no link.' : 'Confirmado pela equipe na tela de pedidos.';
    await prisma.$transaction([
      prisma.aprovacaoCliente.upsert({
        where: { pedidoId: pedido.id },
        create: { pedidoId: pedido.id, status: 'APROVADO', dataAprovacao: new Date(), observacoes: origem },
        update: { status: 'APROVADO', dataAprovacao: new Date() },
      }),
      prisma.pedidoDieta.update({ where: { id: pedido.id }, data: { status: 'APROVADO', valorTotal: valor } }),
    ]);
  } else {
    await prisma.pedidoDieta.update({ where: { id: pedido.id }, data: { valorTotal: valor } });
  }

  if (!pedido.ordemProducao) {
    try { await ordemProducaoService.gerarOrdem(pedido.id); }
    catch (e) { if (e.code !== 'ORDEM_DUPLICADA') throw e; }
  }
  const agora = new Date();
  await prisma.$transaction([
    prisma.ordemProducao.update({ where: { pedidoId: pedido.id }, data: { status: 'EM_ANDAMENTO' } }),
    prisma.pedidoDieta.update({
      where: { id: pedido.id },
      data: { status: 'EM_PRODUCAO', mealcontrolPlanningAt: pedido.mealcontrolPlanningAt || agora },
    }),
  ]);
  return { ok: true, pedidoId: pedido.id, valorTotal: valor };
}

/** Passo 4: entregue. Fecha a ordem e o pedido. */
async function entregarPedido(pedidoId) {
  const pedido = await prisma.pedidoDieta.findUnique({ where: { id: String(pedidoId || '') }, include: { ordemProducao: true } });
  if (!pedido) throw erro(404, 'Pedido não encontrado.');
  if (pedido.status !== 'EM_PRODUCAO') throw erro(400, 'Só dá para marcar como entregue um pedido que está em produção.');
  await prisma.$transaction([
    ...(pedido.ordemProducao ? [prisma.ordemProducao.update({ where: { pedidoId: pedido.id }, data: { status: 'CONCLUIDA' } })] : []),
    prisma.pedidoDieta.update({ where: { id: pedido.id }, data: { status: 'CONCLUIDO' } }),
  ]);
  return { ok: true };
}

// Os mesmos dois passos, chamados pelo código do link (mantidos para a tela que já está no ar).
async function pedidoDoLink(id) {
  const link = await prisma.linkPedido.findUnique({ where: { id }, select: { pedidoId: true } });
  if (!link) throw erro(404, 'Link não encontrado.');
  if (!link.pedidoId) throw erro(400, 'O cliente ainda não enviou o pedido.');
  return link.pedidoId;
}
const confirmar = async (id, dados) => confirmarPedido(await pedidoDoLink(id), dados);
const entregar  = async (id) => entregarPedido(await pedidoDoLink(id));

// ── Lado do cliente (público) ────────────────────────────────────────────────
const primeiroNome = (nome) => String(nome || '').trim().split(/\s+/)[0] || '';

async function abrir(token, { equipe = false } = {}) {
  const link = await prisma.linkPedido.findUnique({
    where: { token: String(token || '') },
    include: { cliente: { select: { nome: true } }, pedido: { select: { status: true } } },
  });
  if (!link) throw erro(404, 'Link não encontrado. Peça um novo para quem te atendeu.');
  const base = { cliente: primeiroNome(link.cliente.nome), totalPratos: link.totalPratos, tipoRefeicao: link.tipoRefeicao, recado: link.recado };
  if (link.pedidoId) return { ...base, situacao: 'enviado' };
  if (link.expiraEm < new Date()) return { ...base, situacao: 'expirado' };
  if (!link.abertoEm && !equipe) await prisma.linkPedido.update({ where: { id: link.id }, data: { abertoEm: new Date() } });
  const grupos = await catalogo();
  return { ...base, situacao: 'aberto', expiraEm: link.expiraEm, grupos, sugestao: await sugestao(grupos) };
}

async function enviar(token, { pratos, observacoes }) {
  const link = await prisma.linkPedido.findUnique({ where: { token: String(token || '') } });
  if (!link) throw erro(404, 'Link não encontrado. Peça um novo para quem te atendeu.');
  if (link.pedidoId) throw erro(409, 'Este pedido já foi enviado.');
  if (link.expiraEm < new Date()) throw erro(410, 'Este link venceu. Peça um novo para quem te atendeu.');

  const lotes = validarPratos(pratos, await catalogo(), link.totalPratos);
  const obs = String(observacoes || '').trim().slice(0, 1000);

  const pedido = await prisma.$transaction(async (tx) => {
    // trava contra envio duplo: só segue se o link ainda estiver sem pedido
    const livre = await tx.linkPedido.updateMany({ where: { id: link.id, pedidoId: null }, data: { enviadoEm: new Date() } });
    if (livre.count !== 1) throw erro(409, 'Este pedido já foi enviado.');

    const novo = await tx.pedidoDieta.create({
      data: {
        clienteId: link.clienteId,
        tipoRefeicao: link.tipoRefeicao,
        totalPratos: link.totalPratos,
        maxRepeticoes: Math.max(...lotes.map((l) => l.quantidade)),
        minRepeticoesLote: 1,
        observacoes: obs || null,
        status: 'GERADO',
      },
    });
    const versao = await tx.cardapioVersao.create({ data: { pedidoId: novo.id, numero: 1, ativo: true } });
    for (const lote of lotes) {
      const criado = await tx.loteCardapio.create({ data: { versaoId: versao.id, quantidade: lote.quantidade } });
      await tx.itemLote.createMany({ data: lote.itens.map((i) => ({ loteId: criado.id, ...i })) });
    }
    await tx.linkPedido.update({ where: { id: link.id }, data: { pedidoId: novo.id } });
    return novo;
  });
  return { ok: true, pedidoId: pedido.id };
}

module.exports = {
  GRUPOS, MIN_PRATOS, MAX_PRATOS, VALIDADE_PADRAO_DIAS,
  catalogo, montarCatalogo, ordemDaSugestao, validarPratos, validarClienteNovo, etapaDe, etapaDoPedido, custoPelaFicha,
  confirmarPedido, entregarPedido,
  criar, listar, cancelar, confirmar, entregar, abrir, enviar,
};
