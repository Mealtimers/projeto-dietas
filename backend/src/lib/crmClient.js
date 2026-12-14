'use strict';

/**
 * Cliente do CRM Meal Time. Usa a rota interna que o BI já usa
 * (POST /api/internal/localizar-lead, cabeçalho x-internal-token).
 * Os dados da pessoa vão no corpo, nunca na URL.
 */

const CRM_URL = (process.env.CRM_URL || 'https://crm.mealtime.com.br').replace(/\/+$/, '');
const TOKEN   = process.env.INTERNAL_ALERT_TOKEN || '';

function isConfigured() { return Boolean(TOKEN); }

async function localizarLead({ doc = '', fone = '', email = '', nome = '' } = {}) {
  if (!TOKEN) throw Object.assign(new Error('INTERNAL_ALERT_TOKEN não configurado.'), { code: 'CRM_NOT_CONFIGURED' });
  const r = await fetch(`${CRM_URL}/api/internal/localizar-lead`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-internal-token': TOKEN },
    body: JSON.stringify({ doc, fone, whatsapp: fone, email, nome }),
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(`CRM respondeu ${r.status}.`);
  return r.json(); // { ok, achou, id, via, ambiguo, url }
}

/**
 * Registra um passo do pedido personalizado na ficha do cliente no CRM
 * (uma linha curta no histórico). Só com o id da ficha já vinculada.
 */
async function registrarPedidoPersonalizado(dados) {
  if (!TOKEN) throw Object.assign(new Error('INTERNAL_ALERT_TOKEN não configurado.'), { code: 'CRM_NOT_CONFIGURED' });
  const r = await fetch(`${CRM_URL}/api/internal/pedido-personalizado`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-internal-token': TOKEN },
    body: JSON.stringify(dados),
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(`CRM respondeu ${r.status}.`);
  return r.json(); // { ok, registrado, repetido }
}

module.exports = { localizarLead, registrarPedidoPersonalizado, isConfigured };
