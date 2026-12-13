import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { linksApi, clientesApi } from '../../services/api';
import { getUser } from '../../auth';
import '../../styles/novo.css';

// Pedidos pelo link: a vendedora cria o link, acompanha, confirma com o valor e marca entregue.
// Quatro passos, um status só: Enviado ao cliente → Recebido → Em produção → Entregue.

const PASSOS = [
  { chave: 'aguardando', titulo: 'Com o cliente',  etapas: ['enviado', 'aberto'] },
  { chave: 'recebido',   titulo: 'Recebidos',      etapas: ['recebido'] },
  { chave: 'producao',   titulo: 'Em produção',    etapas: ['em_producao'] },
  { chave: 'entregue',   titulo: 'Entregues',      etapas: ['entregue'] },
];
const SELO = {
  enviado:     ['mute',  'Enviado, ainda não abriu'],
  aberto:      ['warn',  'Cliente abriu'],
  recebido:    ['brand', 'Recebido'],
  em_producao: ['ok',    'Em produção'],
  entregue:    ['mute',  'Entregue'],
  expirado:    ['mute',  'Venceu'],
  cancelado:   ['mute',  'Cancelado'],
};
const REFEICAO = { ALMOCO: 'almoço', JANTAR: 'jantar' };
const brl  = (v) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v || 0);
const data = (d) => (d ? new Date(d).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '');
const urlDoLink = (token) => `${window.location.origin}/monte/${token}`;

function mensagemWhats(link) {
  const nome = (link.cliente?.nome || '').trim().split(/\s+/)[0];
  return `Oi${nome ? `, ${nome}` : ''}! Aqui está o link para montar o teu cardápio de ${link.totalPratos} pratos: ${urlDoLink(link.token)}`;
}
function hrefWhats(link) {
  const fone = String(link.cliente?.telefone || '').replace(/\D/g, '');
  if (fone.length < 10) return null;
  return `https://wa.me/${fone.startsWith('55') ? fone : `55${fone}`}?text=${encodeURIComponent(mensagemWhats(link))}`;
}

export default function LinksPage() {
  const [links, setLinks]       = useState([]);
  const [regras, setRegras]     = useState({ minPratos: 5, maxPratos: 200, validadeDias: 7 });
  const [clientes, setClientes] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro]         = useState(null);
  const [aviso, setAviso]       = useState(null);
  const [filtro, setFiltro]     = useState(null);
  const [aberto, setAberto]     = useState(null);          // id do link com o detalhe aberto
  const [criando, setCriando]   = useState(false);
  const [form, setForm]         = useState({ clienteId: '', totalPratos: '20', tipoRefeicao: 'ALMOCO', validadeDias: '7' });
  const [valor, setValor]       = useState({});            // id -> texto digitado
  const [ocupado, setOcupado]   = useState(null);
  const chaveTour = `dietas_tour_links_${getUser() || 'anon'}`;
  const [tour, setTour]         = useState(() => { try { return !localStorage.getItem(chaveTour); } catch { return false; } });

  const carregar = () => linksApi.listar().then((res) => { setLinks(res.data.links); setRegras(res.data.regras); });

  useEffect(() => {
    Promise.all([carregar(), clientesApi.listar().then((res) => setClientes(res.data))])
      .catch(() => setErro('Não consegui carregar os links. Atualize a página.'))
      .finally(() => setCarregando(false));
  }, []);

  const avisar = (msg) => { setAviso(msg); setTimeout(() => setAviso(null), 4000); };
  const fecharTour = () => { setTour(false); try { localStorage.setItem(chaveTour, '1'); } catch { /* sem armazenamento, só fecha */ } };

  const conta = useMemo(() => {
    const c = {};
    PASSOS.forEach((p) => { c[p.chave] = links.filter((l) => p.etapas.includes(l.etapa)).length; });
    return c;
  }, [links]);

  const visiveis = useMemo(() => {
    if (!filtro) return links.filter((l) => !['entregue', 'cancelado', 'expirado'].includes(l.etapa));
    const passo = PASSOS.find((p) => p.chave === filtro);
    return links.filter((l) => passo.etapas.includes(l.etapa));
  }, [links, filtro]);

  const total = Number(form.totalPratos);
  const porqueNaoCria = !form.clienteId ? 'Escolha o cliente.'
    : (!Number.isInteger(total) || total < regras.minPratos || total > regras.maxPratos) ? `A quantidade vai de ${regras.minPratos} a ${regras.maxPratos} pratos.`
    : '';

  const criar = async (e) => {
    e.preventDefault();
    if (porqueNaoCria) return;
    setOcupado('criar'); setErro(null);
    try {
      const res = await linksApi.criar({ ...form, totalPratos: total, validadeDias: Number(form.validadeDias) });
      await carregar();
      setCriando(false); setFiltro(null);
      setForm((f) => ({ ...f, clienteId: '' }));
      avisar(`Link criado para ${res.data.cliente?.nome}. Agora é só enviar.`);
    } catch (err) {
      setErro(err.response?.data?.error || 'Não consegui criar o link.');
    } finally { setOcupado(null); }
  };

  const copiar = async (link) => {
    try { await navigator.clipboard.writeText(urlDoLink(link.token)); avisar('Link copiado.'); }
    catch { setErro(`Não consegui copiar. O link é: ${urlDoLink(link.token)}`); }
  };

  const acao = async (id, fn, ok) => {
    setOcupado(id); setErro(null);
    try { await fn(); await carregar(); if (ok) avisar(ok); }
    catch (err) { setErro(err.response?.data?.error || 'Não deu certo. Tente de novo.'); }
    finally { setOcupado(null); }
  };

  const numero = (id) => Number(String(valor[id] ?? '').replace(/\./g, '').replace(',', '.'));

  return (
    <div className="nv">
      <div className="page-content" style={{ display: 'grid', gap: 16 }}>
        <div className="nv-h">
          <div>
            <h1>Pedidos pelo link</h1>
            <p>{conta.recebido > 0
              ? `${conta.recebido} ${conta.recebido === 1 ? 'pedido chegou e espera' : 'pedidos chegaram e esperam'} a tua confirmação.`
              : 'O cliente monta o cardápio no celular e você confirma com o valor.'}</p>
          </div>
          <button className="nv-btn pri" onClick={() => setCriando((v) => !v)}>{criando ? 'Fechar' : 'Novo link'}</button>
        </div>

        {tour && (
          <div className="nv-card" style={{ display: 'grid', gap: 8 }}>
            <span className="nv-cap">Como funciona</span>
            <div><b>1. Novo link.</b> Escolhe o cliente e a quantidade de pratos combinada, e envia o link pelo WhatsApp.</div>
            <div><b>2. Recebidos.</b> Quando o cliente monta e envia, o pedido aparece aqui com o custo pela ficha ao lado.</div>
            <div><b>3. Confirmar.</b> Você digita o valor combinado e o pedido vai para a fábrica, na aba Dietas personalizadas do MealControl.</div>
            <div><b>4. Entregue.</b> Um clique fecha o pedido.</div>
            <div className="nv-acoes" style={{ justifyContent: 'flex-start', marginTop: 4 }}>
              <button className="nv-btn sm pri" onClick={fecharTour}>Entendi</button>
              <button className="nv-btn sm" onClick={fecharTour}>Pular</button>
            </div>
          </div>
        )}

        {erro  && <div className="nv-msg err" style={{ whiteSpace: 'pre-wrap' }}>{erro}</div>}
        {aviso && <div className="nv-msg ok">{aviso}</div>}

        {criando && (
          <form className="nv-card" onSubmit={criar} style={{ display: 'grid', gap: 12 }}>
            <div className="nv-form">
              <div className="nv-field">
                <label htmlFor="lk-cliente">Cliente</label>
                <select id="lk-cliente" value={form.clienteId} onChange={(e) => setForm((f) => ({ ...f, clienteId: e.target.value }))}>
                  <option value="">Escolha</option>
                  {clientes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
                </select>
              </div>
              <div className="nv-field">
                <label htmlFor="lk-pratos">Pratos combinados</label>
                <input id="lk-pratos" inputMode="numeric" value={form.totalPratos} onChange={(e) => setForm((f) => ({ ...f, totalPratos: e.target.value.replace(/\D/g, '') }))} />
              </div>
              <div className="nv-field">
                <label htmlFor="lk-refeicao">Refeição</label>
                <select id="lk-refeicao" value={form.tipoRefeicao} onChange={(e) => setForm((f) => ({ ...f, tipoRefeicao: e.target.value }))}>
                  <option value="ALMOCO">Almoço</option><option value="JANTAR">Jantar</option>
                </select>
              </div>
              <div className="nv-field">
                <label htmlFor="lk-validade">Vale por</label>
                <select id="lk-validade" value={form.validadeDias} onChange={(e) => setForm((f) => ({ ...f, validadeDias: e.target.value }))}>
                  <option value="3">3 dias</option><option value="7">7 dias</option><option value="15">15 dias</option>
                </select>
              </div>
            </div>
            <div className="nv-acoes" style={{ justifyContent: 'space-between' }}>
              <span className="nv-hint">{porqueNaoCria || <>Cliente novo? <Link to="/clientes/novo" style={{ textDecoration: 'underline' }}>Cadastre primeiro</Link>.</>}</span>
              <button className="nv-btn pri" type="submit" disabled={Boolean(porqueNaoCria) || ocupado === 'criar'}>
                {ocupado === 'criar' ? 'Criando…' : 'Criar link'}
              </button>
            </div>
          </form>
        )}

        <div className="nv-funil" role="group" aria-label="Passos do pedido">
          {PASSOS.map((p) => (
            <button key={p.chave} className={p.chave === 'recebido' && conta.recebido > 0 ? 'hot' : ''} aria-pressed={filtro === p.chave} onClick={() => setFiltro(filtro === p.chave ? null : p.chave)}>
              <b>{conta[p.chave]}</b><span>{p.titulo}</span>
            </button>
          ))}
        </div>

        <div className="nv-card">
          {carregando && <div className="nv-hint">Carregando…</div>}
          {!carregando && visiveis.length === 0 && (
            <div className="nv-hint" style={{ padding: '10px 0' }}>
              {filtro ? 'Nenhum pedido neste passo.' : 'Nenhum pedido em andamento. Crie um link para começar.'}
            </div>
          )}
          {visiveis.map((l) => {
            const [cor, rotulo] = SELO[l.etapa] || ['mute', l.etapa];
            const whats = hrefWhats(l);
            const expandido = aberto === l.id || l.etapa === 'recebido';
            const v = numero(l.id);
            const semValor = !(v > 0);
            return (
              <div className="nv-linha" key={l.id}>
                <div>
                  <b>{l.cliente?.nome}</b> <span className={`nv-pill ${cor}`}>{rotulo}</span>
                  <small>
                    {l.totalPratos} pratos, {REFEICAO[l.tipoRefeicao]}. Criado em {data(l.createdAt)}
                    {!l.pedido && `, vale até ${data(l.expiraEm)}`}
                    {l.pedido?.valorTotal ? `. Valor ${brl(l.pedido.valorTotal)}` : ''}
                  </small>
                </div>
                <div className="nv-acoes">
                  {!l.pedido && l.etapa !== 'expirado' && (
                    <>
                      <button className="nv-btn sm" onClick={() => copiar(l)}>Copiar link</button>
                      {whats && <a className="nv-btn sm pri" href={whats} target="_blank" rel="noreferrer">Enviar no WhatsApp</a>}
                    </>
                  )}
                  {!l.pedido && (
                    <button className="nv-btn sm" disabled={ocupado === l.id} onClick={() => acao(l.id, () => linksApi.cancelar(l.id), 'Link cancelado.')}>Cancelar</button>
                  )}
                  {l.pedido && l.etapa !== 'recebido' && (
                    <button className="nv-btn sm" onClick={() => setAberto(aberto === l.id ? null : l.id)}>{aberto === l.id ? 'Recolher' : 'Ver pratos'}</button>
                  )}
                  {l.etapa === 'em_producao' && (
                    <button className="nv-btn sm pri" disabled={ocupado === l.id} onClick={() => acao(l.id, () => linksApi.entregar(l.id), 'Pedido marcado como entregue.')}>Marcar entregue</button>
                  )}
                </div>

                {l.pedido && expandido && (
                  <div className="nv-detalhe">
                    <div>
                      {l.pedido.pratos.map((p, i) => (
                        <div className="nv-prato" key={i}>
                          <b>{p.quantidade}×</b>
                          <div>{p.itens.map((it) => `${it.nome} ${it.gramagem} g`).join(' · ')}</div>
                        </div>
                      ))}
                    </div>
                    {l.pedido.observacoes && <div><span className="nv-cap">Observação do cliente</span><div>{l.pedido.observacoes}</div></div>}
                    {l.etapa === 'recebido' && (
                      <div className="nv-confirma">
                        <div>
                          <span className="nv-cap">Custo pela ficha</span>
                          <div style={{ fontWeight: 800, fontSize: 18 }}>{brl(l.pedido.custoFicha.total)}</div>
                          {l.pedido.custoFicha.itensSemCusto > 0 && <div className="nv-hint">{l.pedido.custoFicha.itensSemCusto} item(ns) sem custo na ficha</div>}
                        </div>
                        <div className="nv-field" style={{ width: 160 }}>
                          <label htmlFor={`valor-${l.id}`}>Valor combinado (R$)</label>
                          <input id={`valor-${l.id}`} inputMode="decimal" placeholder="0,00" value={valor[l.id] ?? ''} onChange={(e) => setValor((x) => ({ ...x, [l.id]: e.target.value }))} />
                        </div>
                        <div>
                          <button className="nv-btn pri" disabled={semValor || ocupado === l.id}
                            onClick={() => acao(l.id, () => linksApi.confirmar(l.id, { valorTotal: v }), 'Confirmado. O pedido está na aba Dietas personalizadas do MealControl.')}>
                            {ocupado === l.id ? 'Confirmando…' : 'Confirmar e enviar à fábrica'}
                          </button>
                          {semValor && <div className="nv-hint" style={{ marginTop: 4 }}>Digite o valor para confirmar.</div>}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
