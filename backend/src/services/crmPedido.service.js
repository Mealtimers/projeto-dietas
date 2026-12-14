'use strict';

/**
 * Pedido personalizado na ficha do cliente no CRM (14/12/2026).
 *
 * Cada passo que importa para o relacionamento vira UMA linha curta no histórico
 * da ficha (regra "ficha do lead é prontuário enxuto"): confirmado (pratos,
 * refeição e valor) e entregue. A data é a do próprio registro.
 * Só registra em ficha vinculada por identificador forte (documento, telefone ou
 * e-mail); sem vínculo, tenta vincular antes e, se não achar, não registra.
 * O CRM ignora o mesmo passo do mesmo pedido mandado duas vezes.
 */

const prisma = require('../lib/prisma');
const crm = require('../lib/crmClient');
const crmVinculo = require('./crmVinculo.service');

const REFEICAO = { ALMOCO: 'almoço', JANTAR: 'jantar' };

/** Função pura: o que vai para o CRM em cada passo. */
function dadosDoPasso(pedido, evento) {
  return {
    leadId: pedido.cliente.crmLeadId,
    evento,
    pedidoId: pedido.id,
    pratos: pedido.totalPratos,
    refeicao: REFEICAO[pedido.tipoRefeicao] || 'refeição',
    valor: evento === 'confirmado' ? (pedido.valorTotal ?? null) : null,
  };
}

async function registrar(pedidoId, evento) {
  if (!crm.isConfigured()) return { ok: false, motivo: 'nao_configurado' };
  let pedido = await prisma.pedidoDieta.findUnique({ where: { id: pedidoId }, include: { cliente: true } });
  if (!pedido) return { ok: false, motivo: 'pedido_nao_encontrado' };
  if (!pedido.cliente.crmLeadId) {
    await crmVinculo.vincularCliente(pedido.clienteId);
    pedido = await prisma.pedidoDieta.findUnique({ where: { id: pedidoId }, include: { cliente: true } });
    if (!pedido.cliente.crmLeadId) return { ok: false, motivo: 'sem_ficha_no_crm' };
  }
  const r = await crm.registrarPedidoPersonalizado(dadosDoPasso(pedido, evento));
  return { ok: true, ...r };
}

/** Não segura a tela: erro só vai para o log. */
function registrarEmSegundoPlano(pedidoId, evento) {
  if (!crm.isConfigured()) return;
  registrar(pedidoId, evento)
    .then((r) => { if (!r.ok) console.log('[crm-pedido]', pedidoId, evento, r.motivo); })
    .catch((e) => console.error('[crm-pedido]', pedidoId, evento, e.message));
}

module.exports = { registrar, registrarEmSegundoPlano, dadosDoPasso };
