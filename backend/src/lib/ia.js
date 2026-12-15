'use strict';

/**
 * Chamada à IA (Claude) que devolve JSON. Mesmo jeito do Estoque Fábrica
 * (sacService.chamarClaude): tenta o modelo principal e, se o id não existir,
 * o de reserva. Sem ANTHROPIC_API_KEY no ambiente, devolve null.
 */
const MODELOS = [process.env.IA_MODELO || 'claude-sonnet-5-5', 'claude-sonnet-5'];
const recusados = new Set();

/** Função pura: tira o JSON do texto da resposta (aceita texto em volta e quebra de linha dentro de string). */
function lerJson(bruto) {
  const m = String(bruto || '').match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch { /* tenta consertar */ }
  let dentro = false, esc = false, out = '';
  for (const ch of m[0]) {
    if (dentro && !esc && (ch === '\n' || ch === '\r' || ch === '\t')) { out += ch === '\n' ? '\\n' : ch === '\t' ? '\\t' : ''; continue; }
    if (ch === '"' && !esc) dentro = !dentro;
    esc = ch === '\\' && !esc;
    out += ch;
  }
  try { return JSON.parse(out); } catch { return null; }
}

const disponivel = () => Boolean(process.env.ANTHROPIC_API_KEY);

async function chamarJson({ system, conteudo, maxTokens = 8000 }) {
  const chave = process.env.ANTHROPIC_API_KEY;
  if (!chave) return null;
  for (const model of MODELOS.filter((m) => !recusados.has(m))) {
    const body = {
      model, max_tokens: maxTokens,
      system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: conteudo }],
      output_config: { effort: 'medium' },
    };
    let r;
    try {
      r = await fetch(`${process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com'}/v1/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': chave, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(90000),
      });
    } catch (e) {
      console.error('[ia] sem resposta:', e?.message);
      return null;
    }
    if (!r.ok) {
      const txt = await r.text().catch(() => '');
      if (r.status === 404 && /model|not_found/i.test(txt)) { recusados.add(model); continue; }
      console.error(`[ia] ${r.status}: ${txt.slice(0, 200)}`);
      return null;
    }
    const d = await r.json().catch(() => null);
    if (d?.stop_reason === 'refusal') return null;
    const bruto = (Array.isArray(d?.content) ? d.content : []).filter((c) => c?.type === 'text').map((c) => c.text || '').join('');
    const json = lerJson(bruto);
    if (!json) console.error(`[ia] resposta sem JSON (stop=${d?.stop_reason}): ${bruto.slice(0, 160)}`);
    return json;
  }
  return null;
}

module.exports = { chamarJson, lerJson, disponivel };
