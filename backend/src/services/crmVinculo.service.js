'use strict';

/**
 * Liga o cliente do Dietas à ficha dele no CRM.
 *
 * Regra (lição do CRM): só vale casamento por identificador forte. Achado só
 * pelo nome, ou com mais de um candidato, NÃO vincula; fica como "conferir".
 */

const prisma = require('../lib/prisma');
const crm    = require('../lib/crmClient');

const VIAS_FORTES = new Set(['documento', 'telefone', 'email']);

/** Função pura: decide o que gravar a partir da resposta do CRM. */
function decidir(resposta) {
  if (!resposta || !resposta.achou || !resposta.id) return { vincular: false, motivo: resposta?.ambiguo ? 'ambiguo' : 'nao_encontrado' };
  if (resposta.ambiguo) return { vincular: false, motivo: 'ambiguo' };
  if (!VIAS_FORTES.has(resposta.via)) return { vincular: false, motivo: 'so_pelo_nome' };
  return { vincular: true, dados: { crmLeadId: String(resposta.id), crmLeadUrl: resposta.url || null, crmVia: resposta.via } };
}

async function vincularCliente(clienteId) {
  if (!crm.isConfigured()) return { ok: false, motivo: 'nao_configurado' };
  const c = await prisma.cliente.findUnique({ where: { id: clienteId } });
  if (!c) return { ok: false, motivo: 'cliente_nao_encontrado' };

  const resposta = await crm.localizarLead({ fone: c.telefone || '', email: c.email || '', nome: c.nome || '' });
  const d = decidir(resposta);
  await prisma.cliente.update({
    where: { id: clienteId },
    data: d.vincular ? { ...d.dados, crmCheckedAt: new Date() } : { crmCheckedAt: new Date() },
  });
  return d.vincular ? { ok: true, vinculado: true, ...d.dados } : { ok: true, vinculado: false, motivo: d.motivo };
}

/** Dispara sem segurar a resposta da tela; erro só vai para o log. */
function vincularEmSegundoPlano(clienteId) {
  if (!crm.isConfigured()) return;
  vincularCliente(clienteId).catch((e) => console.error('[crm-vinculo]', clienteId, e.message));
}

async function vincularTodos() {
  const clientes = await prisma.cliente.findMany({ select: { id: true } });
  const resumo = { total: clientes.length, vinculados: 0, naoEncontrados: 0, ambiguos: 0, soPeloNome: 0, erros: 0 };
  for (const c of clientes) {
    try {
      const r = await vincularCliente(c.id);
      if (r.vinculado) resumo.vinculados++;
      else if (r.motivo === 'ambiguo') resumo.ambiguos++;
      else if (r.motivo === 'so_pelo_nome') resumo.soPeloNome++;
      else resumo.naoEncontrados++;
    } catch { resumo.erros++; }
  }
  return resumo;
}

module.exports = { vincularCliente, vincularEmSegundoPlano, vincularTodos, decidir };
