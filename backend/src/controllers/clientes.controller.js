const prisma = require('../lib/prisma');
const crmVinculo = require('../services/crmVinculo.service');

const listar = async (req, res, next) => {
  try {
    const clientes = await prisma.cliente.findMany({
      orderBy: { nome: 'asc' },
      include: {
        _count: { select: { pedidos: true } },
      },
    });
    res.json(clientes);
  } catch (err) {
    next(err);
  }
};

const buscarPorId = async (req, res, next) => {
  try {
    const { id } = req.params;
    const cliente = await prisma.cliente.findUnique({
      where: { id },
      include: {
        pedidos: {
          orderBy: { createdAt: 'desc' },
          include: {
            aprovacao: { select: { status: true } },
            ordemProducao: { select: { id: true, status: true } },
          },
        },
      },
    });
    if (!cliente) {
      return res.status(404).json({ error: 'Cliente não encontrado.' });
    }
    res.json(cliente);
  } catch (err) {
    next(err);
  }
};

const criar = async (req, res, next) => {
  try {
    const { nome, telefone, observacoes } = req.body;
    const email = String(req.body.email || '').trim().toLowerCase() || null; // opcional
    if (!nome || !telefone) {
      return res.status(400).json({ error: 'Nome completo e telefone são obrigatórios.' });
    }
    const cliente = await prisma.cliente.create({
      data: { nome, email, telefone, observacoes },
    });
    crmVinculo.vincularEmSegundoPlano(cliente.id);
    res.status(201).json(cliente);
  } catch (err) {
    next(err);
  }
};

const atualizar = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { nome, telefone, observacoes } = req.body;
    // vazio apaga o e-mail; ausente deixa como está
    const email = req.body.email === undefined ? undefined : (String(req.body.email || '').trim().toLowerCase() || null);
    if (!nome || !telefone) {
      return res.status(400).json({ error: 'Nome completo e telefone são obrigatórios.' });
    }
    const cliente = await prisma.cliente.update({
      where: { id },
      data: { nome, email, telefone, observacoes },
    });
    crmVinculo.vincularEmSegundoPlano(cliente.id);
    res.json(cliente);
  } catch (err) {
    next(err);
  }
};

const deletar = async (req, res, next) => {
  try {
    const { id } = req.params;
    const pedidos = await prisma.pedidoDieta.count({ where: { clienteId: id } });
    if (pedidos > 0) return res.status(409).json({ error: `Este cliente tem ${pedidos} ${pedidos === 1 ? 'pedido' : 'pedidos'} no histórico e não pode ser excluído.` });
    await prisma.cliente.delete({ where: { id } });
    res.status(204).send();
  } catch (err) {
    next(err);
  }
};

const deletarVarios = async (req, res, next) => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0)
      return res.status(400).json({ error: 'Informe ao menos um ID.' });

    await prisma.cliente.deleteMany({ where: { id: { in: ids } } });
    res.json({ deletados: ids.length, mensagem: `${ids.length} cliente(s) excluído(s) com sucesso.` });
  } catch (err) {
    next(err);
  }
};

// POST /api/clientes/:id/crm — procura (de novo) a ficha desta pessoa no CRM
const vincularCrm = async (req, res, next) => {
  try {
    const r = await crmVinculo.vincularCliente(req.params.id);
    if (r.motivo === 'nao_configurado') return res.status(503).json({ error: 'Ligação com o CRM não configurada.' });
    if (r.motivo === 'cliente_nao_encontrado') return res.status(404).json({ error: 'Cliente não encontrado.' });
    res.json(r);
  } catch (err) {
    console.error('[crm-vinculo]', err.message);
    res.status(502).json({ error: `Não consegui falar com o CRM: ${err.message}` });
  }
};

// POST /api/clientes/crm/vincular-todos — passa por toda a carteira (só admin)
const vincularCrmTodos = async (req, res, next) => {
  try { res.json(await crmVinculo.vincularTodos()); }
  catch (err) { next(err); }
};

module.exports = { listar, buscarPorId, criar, atualizar, deletar, deletarVarios, vincularCrm, vincularCrmTodos };
