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
const GRAMAGEM_LIVRE = { min: 10, max: 500 };
// Mix de legumes "peso livre" (Thaís e Talison, 17/12/2026): dieta que libera legume à vontade.
// Aparece como "peso livre" nas telas e no mapa de montagem (ItemLote.obs); no custo e no
// somatório da produção conta 150 g. Usa a ficha "Mix variado de vegetais", reservada para isso.
// Só a equipe vê a opção; o link do cliente não mostra.
const MIX_LIVRE = { preparo: 'Mix variado de vegetais', nome: 'Mix de legumes (peso livre)', familia: 'Peso livre', gramagem: 150, obs: 'peso livre' };
const MAX_PRATOS = 200;
const VALIDADE_PADRAO_DIAS = 7;
const CATEGORIAS_BASE = new Set(['proteinas', 'carboidratos', 'legumes', 'molhos']);

const semAcento = (s) => String(s || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
const erro = (status, message) => Object.assign(new Error(message), { status });

// ── Catálogo: só preparo ativo, com ficha em dia no MealControl ──────────────
async function catalogo() {
  const [preparos, mix] = await Promise.all([
    prisma.preparoAlimento.findMany({
      where: { ativo: true, mcFichaOk: true, mealcontrolRecipeId: { not: null }, alimento: { ativo: true } },
      select: { id: true, nome: true, mcCategoria: true, mealcontrolRecipeId: true, alimento: { select: { nome: true, grupo: { select: { nome: true } } } } },
      orderBy: [{ alimento: { nome: 'asc' } }, { nome: 'asc' }],
    }),
    prisma.preparoAlimento.findFirst({ where: { nome: MIX_LIVRE.preparo, mcFichaOk: true, mealcontrolRecipeId: { not: null } }, select: { id: true } }),
  ]);
  return montarCatalogo(preparos, { mixLivreId: mix?.id || null });
}

/** Função pura: tira a opção "peso livre" (o link do cliente não mostra). */
function semPesoLivre(cat) {
  return cat.map((g) => ({ ...g, familias: g.familias.filter((f) => !f.opcoes.some((o) => o.pesoLivre)) }));
}

/** Função pura: agrupa os preparos oferecidos por grupo e por família (alimento). */
function montarCatalogo(preparos, { mixLivreId = null } = {}) {
  // Ficha que já está numa família de verdade não se repete em "Outros" (14/12/2026).
  const fichaComFamilia = new Set(preparos.filter((p) => p.alimento?.nome !== 'Meal Control' && p.mealcontrolRecipeId != null).map((p) => p.mealcontrolRecipeId));
  return GRUPOS.map((g) => {
    const familias = new Map();
    for (const p of preparos) {
      if (p.alimento?.grupo?.nome !== g.grupoDb) continue;
      if (p.id === mixLivreId) continue; // o mix reservado só aparece como "peso livre"
      if (!CATEGORIAS_BASE.has(semAcento(p.mcCategoria))) continue; // prato pronto não entra
      if (p.alimento.nome === 'Meal Control' && p.mealcontrolRecipeId != null && fichaComFamilia.has(p.mealcontrolRecipeId)) continue;
      const fam = p.alimento.nome === 'Meal Control' ? 'Outros' : p.alimento.nome;
      if (!familias.has(fam)) familias.set(fam, []);
      familias.get(fam).push({ id: p.id, nome: p.nome });
    }
    const lista = [...familias.entries()]
      .map(([nome, opcoes]) => ({ nome, opcoes }))
      .sort((a, b) => (a.nome === 'Outros') - (b.nome === 'Outros') || a.nome.localeCompare(b.nome, 'pt-BR'));
    if (g.chave === 'legume' && mixLivreId)
      lista.unshift({ nome: MIX_LIVRE.familia, opcoes: [{ id: mixLivreId, nome: MIX_LIVRE.nome, pesoLivre: true, gramagem: MIX_LIVRE.gramagem }] });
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
    const todas = g.familias.flatMap((f) => f.opcoes.filter((o) => !o.pesoLivre).map((o) => ({ id: o.id, nome: o.nome, familia: f.nome, n: usos.get(o.id) || 0 })));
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
function validarPratos(pratos, cat, totalPratos, { exigirObrigatorio = true, gramagemLivre = false, repetirGrupo = false } = {}) {
  if (!Array.isArray(pratos) || pratos.length === 0) throw erro(400, 'Monte ao menos um prato.');
  if (pratos.length > 60) throw erro(400, 'Combinações demais num pedido só.');

  const porPreparo = new Map(); // preparoId -> definição do grupo (com as gramagens que o catálogo aceita)
  for (const g of cat) {
    const def = { ...GRUPOS.find((x) => x.chave === g.chave), gramagens: g.gramagens };
    for (const f of g.familias) for (const o of f.opcoes) porPreparo.set(o.id, o.pesoLivre ? { ...def, pesoLivre: true } : def);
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
      // Dieta pronta pode ter dois do mesmo grupo (arroz e batata); o mesmo preparo duas vezes, não.
      if (repetirGrupo ? vistos.has(it.preparoId) : vistos.has(def.chave))
        throw erro(400, repetirGrupo ? `Prato ${n}: item repetido.` : `Prato ${n}: escolha só um item de ${def.titulo.toLowerCase()}.`);
      vistos.add(def.chave); vistos.add(it.preparoId);
      if (def.pesoLivre) { saida.push({ preparoId: String(it.preparoId), gramagem: MIX_LIVRE.gramagem, grupoNome: def.item, obs: MIX_LIVRE.obs }); continue; }
      const gramagem = Number(it?.gramagem);
      // Cardápio pronto (dieta do cliente) traz a gramagem da dieta: vale qualquer número inteiro razoável.
      const gramagemOk = gramagemLivre
        ? Number.isInteger(gramagem) && (def.chave === 'molho' ? gramagem >= 0 : gramagem >= GRAMAGEM_LIVRE.min) && gramagem <= GRAMAGEM_LIVRE.max
        : def.gramagens.includes(gramagem);
      if (!gramagemOk) throw erro(400, gramagemLivre
        ? `Prato ${n}: gramagem de ${def.titulo.toLowerCase()} precisa ficar entre ${GRAMAGEM_LIVRE.min} e ${GRAMAGEM_LIVRE.max} g.`
        : `Prato ${n}: gramagem de ${def.titulo.toLowerCase()} fora das opções.`);
      saida.push({ preparoId: String(it.preparoId), gramagem, grupoNome: def.item });
    }
    for (const g of GRUPOS) {
      if (exigirObrigatorio && g.obrigatorio && !vistos.has(g.chave)) throw erro(400, `Prato ${n}: falta escolher a ${g.titulo.toLowerCase()}.`);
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
  // e-mail é opcional; se vier, tem que ser válido
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw erro(400, 'Confira o e-mail digitado ou deixe em branco.');
  return { nome: nome.slice(0, 120), telefone, email: email ? email.slice(0, 160) : null };
}

/** Função pura: mesmo número, com ou sem 55 e com ou sem o 9 da frente (só os 8 últimos dígitos e o DDD). */
function mesmoTelefone(a, b) {
  const n = (x) => String(x || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
  const x = n(a), y = n(b);
  if (x.length < 10 || y.length < 10) return false;
  return x.slice(0, 2) === y.slice(0, 2) && x.slice(-8) === y.slice(-8);
}

/** Evita cliente em dobro: procura pelo e-mail (se houver) e pelo WhatsApp. */
async function clienteComMesmoContato({ email, telefone }) {
  if (email) {
    const c = await prisma.cliente.findUnique({ where: { email }, select: { nome: true } });
    if (c) return { nome: c.nome, via: 'e-mail' };
  }
  const comFone = await prisma.cliente.findMany({ where: { telefone: { not: null } }, select: { nome: true, telefone: true } });
  const c = comFone.find((x) => mesmoTelefone(x.telefone, telefone));
  return c ? { nome: c.nome, via: 'WhatsApp' } : null;
}

/**
 * Função pura: quantos pratos de cada refeição. "Almoço e jantar" (15/12/2026, pedido
 * da Thaís) vira dois pedidos, um de cada, para cada um ter o seu código (TA/TJ) e o
 * seu custo. Cada parte precisa de ao menos 1 prato; o mínimo vale para a soma.
 */
function partesDoPedido({ totalPratos, tipoRefeicao, pratosAlmoco, pratosJantar }) {
  const faixa = (n) => Number.isInteger(n) && n >= MIN_PRATOS && n <= MAX_PRATOS;
  const msgFaixa = `A quantidade de pratos precisa ficar entre ${MIN_PRATOS} e ${MAX_PRATOS}.`;
  if (tipoRefeicao === 'AMBOS') {
    const a = Number(pratosAlmoco), j = Number(pratosJantar);
    if (!Number.isInteger(a) || !Number.isInteger(j) || a < 1 || j < 1)
      throw erro(400, 'Diga quantos pratos são de almoço e quantos de jantar.');
    if (!faixa(a + j)) throw erro(400, `Almoço e jantar somados precisam ficar entre ${MIN_PRATOS} e ${MAX_PRATOS} pratos.`);
    return [{ tipoRefeicao: 'ALMOCO', totalPratos: a }, { tipoRefeicao: 'JANTAR', totalPratos: j }];
  }
  const total = Number(totalPratos);
  if (!faixa(total)) throw erro(400, msgFaixa);
  return [{ tipoRefeicao: tipoRefeicao === 'JANTAR' ? 'JANTAR' : 'ALMOCO', totalPratos: total }];
}

async function criar({ clienteId, novoCliente, totalPratos, tipoRefeicao, pratosAlmoco, pratosJantar, validadeDias, recado, criadoPor }) {
  if (!clienteId && !novoCliente) throw erro(400, 'Escolha o cliente.');
  const partes = partesDoPedido({ totalPratos, tipoRefeicao, pratosAlmoco, pratosJantar });
  if (!clienteId) {
    const dados = validarClienteNovo(novoCliente);
    const jaExiste = await clienteComMesmoContato(dados);
    if (jaExiste) throw erro(409, `Já existe cliente com este ${jaExiste.via}: ${jaExiste.nome}. Escolha na lista.`);
    clienteId = (await prisma.cliente.create({ data: dados, select: { id: true } })).id;
  }
  const cliente = await prisma.cliente.findUnique({ where: { id: clienteId }, select: { id: true } });
  if (!cliente) throw erro(404, 'Cliente não encontrado.');
  const dias = Math.min(Math.max(Number(validadeDias) || VALIDADE_PADRAO_DIAS, 1), 30);
  const expiraEm = new Date(Date.now() + dias * 24 * 60 * 60 * 1000);

  const criados = await prisma.$transaction(partes.map((parte) => prisma.linkPedido.create({
    data: {
      token: crypto.randomBytes(16).toString('hex'),
      clienteId,
      totalPratos: parte.totalPratos,
      tipoRefeicao: parte.tipoRefeicao,
      recado: recado ? String(recado).trim().slice(0, 300) || null : null,
      expiraEm,
      criadoPor: criadoPor || null,
    },
    include: { cliente: { select: { id: true, nome: true, telefone: true } } },
  })));
  // Um pedido: devolve o link, como antes. Almoço e jantar: o primeiro, com os dois em "links".
  return { ...criados[0], links: criados };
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

/**
 * Função pura: custo de UM prato de uma combinação, pela ficha (gramagem × custo/kg).
 * Diz também o que ficou de fora da conta: item sem custo na ficha e molho (sem peso).
 */
function custoDoPrato(itens) {
  let custo = 0;
  const semCusto = [];
  let semPeso = 0;
  for (const item of itens || []) {
    if (!(item.gramagem > 0)) { semPeso++; continue; }
    const kg = item.preparo?.mcCustoKg;
    if (kg == null) { semCusto.push(item.preparo?.nome || 'item'); continue; }
    custo += (item.gramagem / 1000) * kg;
  }
  return { custo: Math.round(custo * 100) / 100, semCusto, semPeso };
}

/** Função pura: passo de um pedido criado pelas telas antigas (sem link). */
function etapaDoPedido(status) {
  if (status === 'CONCLUIDO') return 'entregue';
  if (status === 'EM_PRODUCAO') return 'em_producao';
  if (status === 'CANCELADO') return 'cancelado';
  if (status === 'PENDENTE' || status === 'REPROVADO') return 'montando';
  return 'recebido'; // GERADO, AGUARDANDO_APROVACAO, APROVADO: cardápio pronto, falta confirmar
}

// A ordem das combinações é a da montagem; pedido antigo (sem posição) cai na ordem de quantidade.
const ORDEM_DOS_LOTES = [{ posicao: 'asc' }, { quantidade: 'desc' }, { id: 'asc' }];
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
        orderBy: ORDEM_DOS_LOTES,
        select: {
          quantidade: true,
          itens: { select: { gramagem: true, grupoNome: true, obs: true, preparo: { select: { nome: true, mcCustoKg: true } } } },
        },
      },
    },
  },
};
const CLIENTE_DA_LISTA = { id: true, nome: true, telefone: true, crmLeadUrl: true };

/**
 * Função pura: custo do pedido = ingredientes pela ficha + embalagem padrão por
 * prato (D100 + selo + etiqueta da loja, vinda do MealControl). Sem o número da
 * embalagem, soma só os ingredientes e avisa.
 */
function custoComEmbalagem(lotes, embalagem) {
  const ing = custoPelaFicha(lotes);
  const pratos = (lotes || []).reduce((s, l) => s + l.quantidade, 0);
  const porPrato = embalagem?.total > 0 ? embalagem.total : 0;
  const emb = Math.round(porPrato * pratos * 100) / 100;
  return { ...ing, ingredientes: ing.total, embalagem: emb, embalagemPorPrato: porPrato, total: Math.round((ing.total + emb) * 100) / 100 };
}

function resumoDoPedido(pedido, embalagem = null) {
  if (!pedido) return null;
  const lotes = pedido.versoes?.[0]?.lotes || [];
  const porPrato = embalagem?.total > 0 ? embalagem.total : 0;
  return {
    id: pedido.id, status: pedido.status, valorTotal: pedido.valorTotal, observacoes: pedido.observacoes,
    ordemId: pedido.ordemProducao?.id || null,
    custoFicha: custoComEmbalagem(lotes, embalagem),
    pratos: lotes.map((lote) => {
      const c = custoDoPrato(lote.itens);
      return {
      quantidade: lote.quantidade,
      ...c,
      ingredientes: c.custo,
      custo: c.custo > 0 ? Math.round((c.custo + porPrato) * 100) / 100 : 0,
      itens: [...lote.itens]
        .sort((a, b) => ORDEM_GRUPOS.indexOf(a.grupoNome) - ORDEM_GRUPOS.indexOf(b.grupoNome))
        .map((i) => (ehPesoLivre(i) ? { grupo: i.grupoNome, nome: MIX_LIVRE.nome, gramagem: i.gramagem, pesoLivre: true } : { grupo: i.grupoNome, nome: i.preparo.nome, gramagem: i.gramagem })),
      };
    }),
  };
}

/**
 * Uma lista só, com todos os pedidos: os que nasceram de um link e os criados
 * pelas telas antigas. Cada linha diz em que passo está e o que falta fazer.
 */
async function listar() {
  const [links, avulsos, ajuste] = await Promise.all([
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
    prisma.ajuste.findUnique({ where: { chave: 'embalagem_padrao' } }).catch(() => null),
  ]);
  const embalagem = ajuste?.valor || null;
  const doLink = links.map((l) => ({
    id: l.id, linkId: l.id, origem: 'link', token: l.token,
    totalPratos: l.totalPratos, tipoRefeicao: l.tipoRefeicao, recado: l.recado,
    expiraEm: l.expiraEm, createdAt: l.createdAt, abertoEm: l.abertoEm, enviadoEm: l.enviadoEm, criadoPor: l.criadoPor,
    cliente: l.cliente,
    etapa: etapaDe(l),
    pedido: resumoDoPedido(l.pedido, embalagem),
  }));
  const semLink = avulsos.map((p) => ({
    id: `p:${p.id}`, linkId: null, origem: 'interno', token: null,
    totalPratos: p.totalPratos, tipoRefeicao: p.tipoRefeicao, recado: null,
    expiraEm: null, createdAt: p.createdAt, abertoEm: null, enviadoEm: null, criadoPor: null,
    cliente: p.cliente,
    etapa: etapaDoPedido(p.status),
    pedido: resumoDoPedido(p, embalagem),
  }));
  const linhas = [...doLink, ...semLink].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const codigos = codigosDosPedidos(linhas
    .filter((l) => l.pedido && ['recebido', 'em_producao'].includes(l.etapa))
    .map((l) => ({ pedidoId: l.pedido.id, clienteId: l.cliente.id, nome: l.cliente.nome, tipoRefeicao: l.tipoRefeicao, createdAt: l.createdAt, combinacoes: l.pedido.pratos.length })));
  for (const l of linhas) {
    const cods = l.pedido && codigos.get(l.pedido.id);
    if (cods) l.pedido.pratos.forEach((p, i) => { p.codigo = cods[i]; });
  }
  return Object.assign(linhas, { embalagem });
}

/**
 * Função pura: código de cada combinação (formato de refeição) dos pedidos que
 * estão na mão da equipe, para a etiqueta e o rastreio na montagem.
 *   - inicial do cliente + número em ordem: 10 pratos em 2 sabores = T01 (5x) e T02 (5x);
 *   - cliente com almoço E janta ao mesmo tempo: TA01... e TJ01..., para separar nas etiquetas;
 *   - duas pessoas com a mesma inicial ao mesmo tempo: a segunda usa as iniciais do nome e
 *     do sobrenome (TB), para a auxiliar não confundir a marmita.
 * Entrada: [{ pedidoId, clienteId, nome, tipoRefeicao, createdAt, combinacoes }]
 * Saída: Map(pedidoId -> ['T01', 'T02', ...])
 */
function codigosDosPedidos(pedidos) {
  const letras = (s) => String(s || '').normalize('NFD').replace(/[^A-Za-z\s]/g, '').toUpperCase().trim().split(/\s+/).filter(Boolean);
  const porCliente = new Map();
  for (const p of [...pedidos].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))) {
    if (!porCliente.has(p.clienteId)) porCliente.set(p.clienteId, []);
    porCliente.get(p.clienteId).push(p);
  }
  const usados = new Set();
  const saida = new Map();
  for (const lista of porCliente.values()) {
    const partes = letras(lista[0].nome);
    const nome = partes[0] || 'X';
    const opcoes = [nome[0], partes.length > 1 ? nome[0] + partes[partes.length - 1][0] : null, nome.slice(0, 2)].filter(Boolean);
    let prefixo = opcoes.find((o) => !usados.has(o));
    for (let n = 2; !prefixo; n++) if (!usados.has(nome[0] + n)) prefixo = nome[0] + n;
    usados.add(prefixo);

    const separaRefeicao = new Set(lista.map((p) => p.tipoRefeicao)).size > 1;
    const contador = {};
    for (const p of lista) {
      const letra = separaRefeicao ? (p.tipoRefeicao === 'JANTAR' ? 'J' : 'A') : '';
      const chave = prefixo + letra;
      const cods = [];
      for (let i = 0; i < p.combinacoes; i++) {
        contador[chave] = (contador[chave] || 0) + 1;
        cods.push(chave + String(contador[chave]).padStart(2, '0'));
      }
      saida.set(p.pedidoId, cods);
    }
  }
  return saida;
}

/** Código de cada combinação dos pedidos abertos, por pedido: vai junto na ordem para a fábrica. */
async function codigosPorPedido() {
  return new Map((await listar()).filter((l) => l.pedido).map((l) => [l.pedido.id, l.pedido.pratos.map((p) => p.codigo || null)]));
}

async function cancelar(id) {
  const link = await prisma.linkPedido.findUnique({ where: { id }, select: { pedidoId: true } });
  if (!link) throw erro(404, 'Link não encontrado.');
  if (link.pedidoId) throw erro(400, 'O cliente já enviou o pedido por este link. Cancele o pedido, não o link.');
  await prisma.linkPedido.delete({ where: { id } });
}

/** Link vencido volta a valer por mais 7 dias, com o mesmo endereço que o cliente já tem. */
async function renovar(id) {
  const link = await prisma.linkPedido.findUnique({ where: { id }, select: { pedidoId: true, expiraEm: true } });
  if (!link) throw erro(404, 'Link não encontrado.');
  if (link.pedidoId) throw erro(400, 'O cliente já enviou o pedido por este link.');
  const expiraEm = new Date(Date.now() + VALIDADE_PADRAO_DIAS * 24 * 60 * 60 * 1000);
  await prisma.linkPedido.update({ where: { id }, data: { expiraEm } });
  return { ok: true, expiraEm };
}

/**
 * Cancela o pedido. A aba Dietas personalizadas do MealControl mostra toda ordem com
 * data de envio, sem olhar a situação: por isso o cancelamento também tira essa data,
 * senão a cozinha continua vendo (e pode produzir) um pedido cancelado.
 */
const TIRA_DA_FABRICA = { mealcontrolPlanningAt: null, mealcontrolPlanningId: null };
async function cancelarPedido(pedidoId) {
  const pedido = await prisma.pedidoDieta.findUnique({ where: { id: String(pedidoId || '') }, select: { id: true, status: true } });
  if (!pedido) throw erro(404, 'Pedido não encontrado.');
  if (['CONCLUIDO', 'CANCELADO'].includes(pedido.status)) throw erro(400, 'Este pedido já foi encerrado.');
  await prisma.$transaction([
    prisma.ordemProducao.updateMany({ where: { pedidoId: pedido.id }, data: { status: 'CANCELADA' } }),
    prisma.pedidoDieta.update({ where: { id: pedido.id }, data: { status: 'CANCELADO', ...TIRA_DA_FABRICA } }),
  ]);
  return { ok: true, estavaNaFabrica: pedido.status === 'EM_PRODUCAO' };
}

/** Desfazer do aviso da tela: "cancelado" volta para confirmar, "entregue" volta para produção. */
async function desfazer(pedidoId, de) {
  const pedido = await prisma.pedidoDieta.findUnique({ where: { id: String(pedidoId || '') }, include: { ordemProducao: { select: { id: true } } } });
  if (!pedido) throw erro(404, 'Pedido não encontrado.');
  if (de === 'cancelado' && pedido.status === 'CANCELADO') {
    const temCardapio = await prisma.loteCardapio.count({ where: { versao: { pedidoId: pedido.id, ativo: true } } });
    await prisma.pedidoDieta.update({ where: { id: pedido.id }, data: { status: temCardapio ? 'GERADO' : 'PENDENTE' } });
    return { ok: true };
  }
  if (de === 'entregue' && pedido.status === 'CONCLUIDO') {
    await prisma.$transaction([
      ...(pedido.ordemProducao ? [prisma.ordemProducao.update({ where: { pedidoId: pedido.id }, data: { status: 'EM_ANDAMENTO' } })] : []),
      prisma.pedidoDieta.update({ where: { id: pedido.id }, data: { status: 'EM_PRODUCAO' } }),
    ]);
    return { ok: true };
  }
  throw erro(400, 'O pedido já mudou de passo e não dá mais para desfazer.');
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
  } else if (pedido.status !== 'EM_PRODUCAO') {
    // pedido cancelado e reaberto: a ordem já existia e os sabores podem ter mudado no meio
    await ordemProducaoService.recalcularOrdem(pedido.id);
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

// ── Troca de sabores pela equipe (cliente pediu para trocar depois de enviar) ──
const STATUS_QUE_ACEITAM_TROCA = ['GERADO', 'AGUARDANDO_APROVACAO', 'APROVADO', 'EM_PRODUCAO'];
const ehPesoLivre = (item) => item?.obs === MIX_LIVRE.obs;
const chaveDoItem = (grupoNome) => (GRUPOS.find((g) => g.item === grupoNome || g.grupoDb === grupoNome) || {}).chave;

async function gravarLotes(tx, versaoId, lotes) {
  for (const [i, lote] of lotes.entries()) {
    const criado = await tx.loteCardapio.create({ data: { versaoId, quantidade: lote.quantidade, posicao: i + 1 } });
    await tx.itemLote.createMany({ data: lote.itens.map((it) => ({ loteId: criado.id, ...it })) });
  }
}

/**
 * Função pura: o catálogo da troca é o de sempre mais o que o pedido já tem e
 * saiu do catálogo (preparo sem ficha, gramagem antiga), para a equipe trocar
 * um sabor sem ser obrigada a mexer no resto.
 */
function completarCatalogo(cat, lotes) {
  const grupos = cat.map((g) => ({ ...g, gramagens: [...g.gramagens], familias: g.familias.map((f) => ({ ...f, opcoes: [...f.opcoes] })) }));
  const temNoCatalogo = new Set(grupos.flatMap((g) => g.familias.flatMap((f) => f.opcoes.map((o) => o.id))));
  for (const lote of lotes) {
    for (const it of lote.itens) {
      const chave = chaveDoItem(it.grupoNome);
      if (!chave) continue;
      let g = grupos.find((x) => x.chave === chave);
      if (!g) {
        const def = GRUPOS.find((x) => x.chave === chave);
        g = { chave, titulo: def.titulo, obrigatorio: def.obrigatorio, gramagens: [...def.gramagens], padrao: def.padrao, familias: [] };
        grupos.splice(GRUPOS.findIndex((x) => x.chave === chave), 0, g);
      }
      if (!ehPesoLivre(it) && !g.gramagens.includes(it.gramagem)) g.gramagens = [...g.gramagens, it.gramagem].sort((a, b) => a - b);
      if (temNoCatalogo.has(it.preparoId)) continue;
      let fam = g.familias.find((f) => f.nome === 'Do pedido');
      if (!fam) { fam = { nome: 'Do pedido', opcoes: [] }; g.familias.push(fam); }
      fam.opcoes.push({ id: it.preparoId, nome: it.preparo.nome });
      temNoCatalogo.add(it.preparoId);
    }
  }
  return grupos;
}

async function cardapioDoPedido(pedidoId) {
  const pedido = await prisma.pedidoDieta.findUnique({
    where: { id: String(pedidoId || '') },
    include: {
      cliente: { select: { nome: true } },
      versoes: {
        where: { ativo: true }, orderBy: { numero: 'desc' }, take: 1,
        include: { lotes: { orderBy: ORDEM_DOS_LOTES, include: { itens: { include: { preparo: { select: { nome: true } } } } } } },
      },
    },
  });
  if (!pedido) throw erro(404, 'Pedido não encontrado.');
  if (!STATUS_QUE_ACEITAM_TROCA.includes(pedido.status)) throw erro(400, 'Este pedido já foi encerrado e não aceita troca.');
  const lotes = pedido.versoes[0]?.lotes || [];
  if (!lotes.length) throw erro(400, 'Este pedido ainda não tem cardápio montado.');
  const grupos = completarCatalogo(await catalogo(), lotes);
  const codigos = ((await listar()).find((l) => l.pedido?.id === pedido.id)?.pedido.pratos || []).map((p) => p.codigo || null);
  return {
    pedidoId: pedido.id,
    cliente: pedido.cliente.nome,
    totalPratos: lotes.reduce((s, l) => s + l.quantidade, 0),
    tipoRefeicao: pedido.tipoRefeicao,
    situacao: 'aberto',
    emProducao: pedido.status === 'EM_PRODUCAO',
    observacoes: pedido.observacoes || '',
    grupos,
    sugestao: await sugestao(grupos),
    pratos: lotes.map((l, i) => ({
      quantidade: l.quantidade,
      codigo: codigos[i] || null,
      itens: [...l.itens]
        .sort((a, b) => ORDEM_GRUPOS.indexOf(a.grupoNome) - ORDEM_GRUPOS.indexOf(b.grupoNome))
        .map((it) => (ehPesoLivre(it)
          ? { chave: chaveDoItem(it.grupoNome), preparoId: it.preparoId, nome: MIX_LIVRE.nome, gramagem: it.gramagem, pesoLivre: true }
          : { chave: chaveDoItem(it.grupoNome), preparoId: it.preparoId, nome: it.preparo.nome, gramagem: it.gramagem })),
    })),
  };
}

/**
 * Grava a troca como uma versão nova do cardápio (a anterior fica guardada).
 * Se o pedido já foi confirmado, o somatório da fábrica é refeito na hora: a aba
 * Dietas personalizadas do MealControl lê dele até a produção juntar o pedido.
 */
async function trocarPratos(pedidoId, { pratos, observacoes }) {
  const atual = await cardapioDoPedido(pedidoId);
  const lotes = validarPratos(pratos, atual.grupos, atual.totalPratos, { exigirObrigatorio: false, repetirGrupo: true });
  await prisma.$transaction(async (tx) => {
    const ultima = await tx.cardapioVersao.findFirst({ where: { pedidoId: atual.pedidoId }, orderBy: { numero: 'desc' } });
    await tx.cardapioVersao.updateMany({ where: { pedidoId: atual.pedidoId }, data: { ativo: false } });
    const versao = await tx.cardapioVersao.create({ data: { pedidoId: atual.pedidoId, numero: (ultima?.numero || 0) + 1, ativo: true } });
    await gravarLotes(tx, versao.id, lotes);
    if (observacoes !== undefined)
      await tx.pedidoDieta.update({ where: { id: atual.pedidoId }, data: { observacoes: String(observacoes || '').trim().slice(0, 1000) || null } });
  });
  if (atual.emProducao) await ordemProducaoService.recalcularOrdem(atual.pedidoId);
  return { ok: true, emProducao: atual.emProducao };
}

// ── Lado do cliente (público) ────────────────────────────────────────────────
const primeiroNome = (nome) => String(nome || '').trim().split(/\s+/)[0] || '';

/** Função pura: o cliente revê o que mandou e em que passo está. Sem custo e sem valor. */
function oQueOClienteVe(pedido) {
  const passo = { EM_PRODUCAO: 'em_producao', CONCLUIDO: 'entregue', CANCELADO: 'cancelado' }[pedido?.status] || 'recebido';
  const pratos = (resumoDoPedido(pedido)?.pratos || []).map((p) => ({
    quantidade: p.quantidade,
    itens: p.itens.map((i) => ({ nome: i.nome, gramagem: i.gramagem, ...(i.pesoLivre ? { pesoLivre: true } : {}) })),
  }));
  return { passo, pratos };
}

/** Almoço e jantar nascem juntos: quem mandou um recebe o caminho para montar o outro. */
async function outraRefeicao(link) {
  const irmao = await prisma.linkPedido.findFirst({
    where: {
      clienteId: link.clienteId, id: { not: link.id }, pedidoId: null, tipoRefeicao: { not: link.tipoRefeicao },
      expiraEm: { gt: new Date() },
      createdAt: { gte: new Date(link.createdAt.getTime() - 10000), lte: new Date(link.createdAt.getTime() + 10000) },
    },
    select: { token: true, tipoRefeicao: true, totalPratos: true },
  });
  return irmao || null;
}

async function abrir(token, { equipe = false } = {}) {
  const link = await prisma.linkPedido.findUnique({
    where: { token: String(token || '') },
    include: { cliente: { select: { nome: true } }, pedido: { select: PEDIDO_DA_LISTA } },
  });
  if (!link) throw erro(404, 'Link não encontrado. Peça um novo para quem te atendeu.');
  const base = { cliente: primeiroNome(link.cliente.nome), totalPratos: link.totalPratos, tipoRefeicao: link.tipoRefeicao, recado: link.recado };
  if (link.pedidoId) return { ...base, situacao: 'enviado', ...oQueOClienteVe(link.pedido), proximo: await outraRefeicao(link) };
  if (link.expiraEm < new Date()) return { ...base, situacao: 'expirado' };
  if (!link.abertoEm && !equipe) await prisma.linkPedido.update({ where: { id: link.id }, data: { abertoEm: new Date() } });
  const cheio = await catalogo();
  const grupos = equipe ? cheio : semPesoLivre(cheio);
  return { ...base, situacao: 'aberto', expiraEm: link.expiraEm, grupos, sugestao: await sugestao(grupos) };
}

// opcoes só vem de dentro do sistema: a rota do cliente manda { publico: true } e não aceita peso livre.
async function enviar(token, { pratos, observacoes }, { publico = false, ...opcoes } = {}) {
  const link = await prisma.linkPedido.findUnique({ where: { token: String(token || '') } });
  if (!link) throw erro(404, 'Link não encontrado. Peça um novo para quem te atendeu.');
  if (link.pedidoId) throw erro(409, 'Este pedido já foi enviado.');
  if (link.expiraEm < new Date()) throw erro(410, 'Este link venceu. Peça um novo para quem te atendeu.');

  const cheio = await catalogo();
  const lotes = validarPratos(pratos, publico ? semPesoLivre(cheio) : cheio, link.totalPratos, opcoes);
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
    await gravarLotes(tx, versao.id, lotes);
    await tx.linkPedido.update({ where: { id: link.id }, data: { pedidoId: novo.id } });
    return novo;
  });
  return { ok: true, pedidoId: pedido.id };
}

module.exports = {
  GRUPOS, MIN_PRATOS, MAX_PRATOS, VALIDADE_PADRAO_DIAS, GRAMAGEM_LIVRE, ORDEM_GRUPOS, MIX_LIVRE, semPesoLivre, ehPesoLivre,
  catalogo, montarCatalogo, ordemDaSugestao, validarPratos, partesDoPedido, validarClienteNovo, etapaDe, etapaDoPedido, custoPelaFicha,
  custoDoPrato, custoComEmbalagem, codigosDosPedidos, codigosPorPedido, completarCatalogo, mesmoTelefone,
  confirmarPedido, entregarPedido, cancelarPedido, desfazer, renovar, cardapioDoPedido, trocarPratos, oQueOClienteVe,
  criar, listar, cancelar, confirmar, entregar, abrir, enviar,
};
