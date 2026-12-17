import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { linksApi, clientesApi } from '../../services/api';
import { getUser } from '../../auth';
import '../../styles/novo.css';

// Pedidos: uma tela só, quatro passos.
//   1. Para montar    o pedido foi criado; o cliente monta pelo link ou a equipe monta na hora
//   2. Para confirmar o cardápio chegou; falta o valor combinado
//   3. Em produção    confirmado, disponível para a fábrica no MealControl
//   4. Entregue
// Substitui as abas Pedidos, Aprovações, Produção e Solicitações. Pedido criado nas telas antigas aparece aqui também.

const PASSOS = [
  { chave: 'montar',    titulo: 'Para montar',    etapas: ['enviado', 'aberto', 'montando'] },
  { chave: 'confirmar', titulo: 'Para confirmar', etapas: ['recebido'] },
  { chave: 'producao',  titulo: 'Em produção',    etapas: ['em_producao'] },
  { chave: 'entregue',  titulo: 'Entregues',      etapas: ['entregue'] },
];
const SELO = {
  enviado:     ['mute',  'Aguardando o cliente'],
  aberto:      ['warn',  'Cliente abriu o link'],
  montando:    ['mute',  'Sem cardápio'],
  recebido:    ['brand', 'Para confirmar'],
  em_producao: ['ok',    'Em produção'],
  entregue:    ['mute',  'Entregue'],
  expirado:    ['mute',  'Link venceu'],
  cancelado:   ['mute',  'Cancelado'],
};
// O que pede ação aparece primeiro.
const PESO = { recebido: 0, aberto: 1, enviado: 1, montando: 1, em_producao: 2, entregue: 3, expirado: 4, cancelado: 4 };
const POR_VEZ = 8;
const REFEICAO = { ALMOCO: 'almoço', JANTAR: 'jantar' };
const brl  = (v) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v || 0);
const data = (d) => (d ? new Date(d).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '');
const urlDoLink = (token) => `${window.location.origin}/monte/${token}`;
const FORM_VAZIO = { clienteId: '', novo: false, nome: '', telefone: '', email: '', totalPratos: '20', tipoRefeicao: 'ALMOCO', pratosAlmoco: '10', pratosJantar: '10' };

// Almoço e jantar nascem juntos como dois pedidos: o par é o outro link do mesmo
// cliente, da outra refeição, criado no mesmo instante e ainda esperando o cardápio.
function parDoLink(l, linhas) {
  if (!l.token) return null;
  return linhas.find((o) => o.id !== l.id && o.token && o.cliente?.id === l.cliente?.id
    && o.tipoRefeicao !== l.tipoRefeicao && ['enviado', 'aberto'].includes(o.etapa)
    && Math.abs(new Date(o.createdAt) - new Date(l.createdAt)) < 10000) || null;
}
function mensagemWhats(l, linhas = []) {
  const nome = (l.cliente?.nome || '').trim().split(/\s+/)[0];
  const par = parDoLink(l, linhas);
  if (par) {
    const [a, j] = l.tipoRefeicao === 'JANTAR' ? [par, l] : [l, par];
    return `Oi${nome ? `, ${nome}` : ''}! Aqui estão os links para montar o teu cardápio.\nAlmoço, ${a.totalPratos} pratos: ${urlDoLink(a.token)}\nJantar, ${j.totalPratos} pratos: ${urlDoLink(j.token)}`;
  }
  return `Oi${nome ? `, ${nome}` : ''}! Aqui está o link para montar o teu cardápio de ${l.totalPratos} pratos: ${urlDoLink(l.token)}`;
}
function hrefWhats(l, linhas) {
  const fone = String(l.cliente?.telefone || '').replace(/\D/g, '');
  if (fone.length < 10) return null;
  return `https://wa.me/${fone.startsWith('55') ? fone : `55${fone}`}?text=${encodeURIComponent(mensagemWhats(l, linhas))}`;
}

export default function LinksPage() {
  const [linhas, setLinhas]     = useState([]);
  const [regras, setRegras]     = useState({ minPratos: 5, maxPratos: 200, validadeDias: 7 });
  const [clientes, setClientes] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro]         = useState(null);
  const [aviso, setAviso]       = useState(null);
  const [filtro, setFiltro]     = useState(null);
  const [mostrar, setMostrar]   = useState(POR_VEZ);
  const [aberto, setAberto]     = useState(null);          // id da linha com o detalhe aberto
  const [criando, setCriando]   = useState(false);
  const [form, setForm]         = useState(FORM_VAZIO);
  const [valor, setValor]       = useState({});            // id -> texto digitado
  const [ocupado, setOcupado]   = useState(null);
  const chaveTour = `dietas_tour_pedidos_v2_${getUser() || 'anon'}`;
  const [tour, setTour]         = useState(() => { try { return !localStorage.getItem(chaveTour); } catch { return false; } });

  const carregar = () => linksApi.listar().then((res) => { setLinhas(res.data.links); setRegras(res.data.regras); });
  const carregarClientes = () => clientesApi.listar().then((res) => setClientes(res.data));

  useEffect(() => {
    Promise.all([carregar(), carregarClientes()])
      .catch(() => setErro('Não consegui carregar os pedidos. Atualize a página.'))
      .finally(() => setCarregando(false));
  }, []);

  // Quando a equipe monta o pedido em outra aba e volta, a lista se atualiza sozinha.
  useEffect(() => {
    const aoVoltar = () => { if (document.visibilityState === 'visible') carregar().catch(() => {}); };
    document.addEventListener('visibilitychange', aoVoltar);
    return () => document.removeEventListener('visibilitychange', aoVoltar);
  }, []);

  const avisar = (msg) => { setAviso(msg); setTimeout(() => setAviso(null), 4000); };
  const fecharTour = () => { setTour(false); try { localStorage.setItem(chaveTour, '1'); } catch { /* sem armazenamento, só fecha */ } };
  const set = (campo) => (e) => setForm((f) => ({ ...f, [campo]: e.target.value }));

  const conta = useMemo(() => {
    const c = {};
    PASSOS.forEach((p) => { c[p.chave] = linhas.filter((l) => p.etapas.includes(l.etapa)).length; });
    return c;
  }, [linhas]);

  const filtradas = useMemo(() => {
    const passo = PASSOS.find((p) => p.chave === filtro);
    const base = passo
      ? linhas.filter((l) => passo.etapas.includes(l.etapa))
      : linhas.filter((l) => !['entregue', 'cancelado', 'expirado'].includes(l.etapa));
    return [...base].sort((a, b) => PESO[a.etapa] - PESO[b.etapa] || new Date(b.createdAt) - new Date(a.createdAt));
  }, [linhas, filtro]);
  const visiveis = filtradas.slice(0, mostrar);
  // Só o primeiro pedido a confirmar já vem aberto; os outros abrem com um clique.
  const primeiroAConfirmar = filtradas.find((l) => l.etapa === 'recebido')?.id;

  const ambos = form.tipoRefeicao === 'AMBOS';
  const total = ambos ? Number(form.pratosAlmoco) + Number(form.pratosJantar) : Number(form.totalPratos);
  const porqueNaoCria =
    (!form.novo && !form.clienteId) ? 'Escolha o cliente.'
    : (form.novo && form.nome.trim().length < 3) ? 'Digite o nome do cliente.'
    : (form.novo && form.telefone.replace(/\D/g, '').length < 10) ? 'Digite o WhatsApp com DDD.'
    : (form.novo && form.email.trim() && !/^\S+@\S+\.\S+$/.test(form.email.trim())) ? 'Confira o e-mail ou deixe em branco.'
    : (ambos && (!(Number(form.pratosAlmoco) >= 1) || !(Number(form.pratosJantar) >= 1))) ? 'Diga quantos pratos são de almoço e quantos de jantar.'
    : (!Number.isInteger(total) || total < regras.minPratos || total > regras.maxPratos) ? `A quantidade vai de ${regras.minPratos} a ${regras.maxPratos} pratos${ambos ? ', somando almoço e jantar' : ''}.`
    : '';

  const criar = async (e) => {
    e.preventDefault();
    if (porqueNaoCria) return;
    setOcupado('criar'); setErro(null);
    try {
      const corpo = ambos
        ? { tipoRefeicao: 'AMBOS', pratosAlmoco: Number(form.pratosAlmoco), pratosJantar: Number(form.pratosJantar) }
        : { totalPratos: total, tipoRefeicao: form.tipoRefeicao };
      if (form.novo) corpo.novoCliente = { nome: form.nome, telefone: form.telefone, email: form.email };
      else corpo.clienteId = form.clienteId;
      const res = await linksApi.criar(corpo);
      await Promise.all([carregar(), form.novo ? carregarClientes() : null]);
      setCriando(false); setFiltro(null); setMostrar(POR_VEZ);
      setForm(FORM_VAZIO);
      avisar(ambos
        ? `Pedidos de ${res.data.cliente?.nome} criados: ${form.pratosAlmoco} de almoço e ${form.pratosJantar} de jantar. Envie os links ou monte agora.`
        : `Pedido de ${res.data.cliente?.nome} criado. Envie o link ou monte agora.`);
    } catch (err) {
      setErro(err.response?.data?.error || 'Não consegui criar o pedido.');
    } finally { setOcupado(null); }
  };

  const copiar = async (l) => {
    try { await navigator.clipboard.writeText(urlDoLink(l.token)); avisar('Link copiado.'); }
    catch { setErro(`Não consegui copiar. O link é: ${urlDoLink(l.token)}`); }
  };

  const acao = async (id, fn, ok) => {
    setOcupado(id); setErro(null);
    try { await fn(); await carregar(); setAberto(null); if (ok) avisar(ok); }
    catch (err) { setErro(err.response?.data?.error || 'Não deu certo. Tente de novo.'); }
    finally { setOcupado(null); }
  };

  const numero = (id) => Number(String(valor[id] ?? '').replace(/\./g, '').replace(',', '.'));
  const escolherPasso = (chave) => { setFiltro(filtro === chave ? null : chave); setMostrar(POR_VEZ); };

  const resumo = conta.confirmar > 0
    ? `${conta.confirmar} ${conta.confirmar === 1 ? 'pedido espera' : 'pedidos esperam'} a tua confirmação.`
    : conta.montar > 0
      ? `${conta.montar} ${conta.montar === 1 ? 'pedido espera' : 'pedidos esperam'} o cardápio.`
      : 'Nada pendente agora.';

  return (
    <div className="nv">
      <div className="page-content" style={{ display: 'grid', gap: 16 }}>
        <div className="nv-h">
          <div>
            <h1>Pedidos</h1>
            <p>{resumo}</p>
          </div>
          <button className="nv-btn pri" onClick={() => setCriando((v) => !v)}>{criando ? 'Fechar' : 'Novo pedido'}</button>
        </div>

        {tour && (
          <div className="nv-card" style={{ display: 'grid', gap: 8 }}>
            <span className="nv-cap">Tudo numa tela só, em quatro passos</span>
            <div><b>1. Novo pedido.</b> Cliente e quantidade de pratos. Depois você envia o link para ele montar ou monta na hora.</div>
            <div><b>2. Para confirmar.</b> O cardápio chega com o código de cada combinação (T01, T02), que vai na etiqueta, e o custo por prato pela ficha.</div>
            <div><b>3. Confirmar.</b> Você digita o valor combinado e o pedido vai para a fábrica, na aba Dietas personalizadas do MealControl.</div>
            <div><b>4. Entregue.</b> Um clique fecha o pedido.</div>
            <div><b>Cliente pediu troca?</b> Abra o pedido e toque em Trocar sabores. Vale até a produção juntar o pedido no planejamento: o custo e o somatório da fábrica se refazem sozinhos.</div>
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
              {!form.novo ? (
                <div className="nv-field">
                  <label htmlFor="pd-cliente">Cliente</label>
                  <select id="pd-cliente" value={form.clienteId} onChange={set('clienteId')}>
                    <option value="">Escolha</option>
                    {clientes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
                  </select>
                </div>
              ) : (
                <>
                  <div className="nv-field">
                    <label htmlFor="pd-nome">Nome do cliente</label>
                    <input id="pd-nome" value={form.nome} onChange={set('nome')} autoFocus />
                  </div>
                  <div className="nv-field">
                    <label htmlFor="pd-fone">WhatsApp com DDD</label>
                    <input id="pd-fone" inputMode="tel" value={form.telefone} onChange={set('telefone')} placeholder="53 99999-0000" />
                  </div>
                  <div className="nv-field">
                    <label htmlFor="pd-email">E-mail <span className="nv-hint">opcional</span></label>
                    <input id="pd-email" inputMode="email" value={form.email} onChange={set('email')} />
                  </div>
                </>
              )}
              <div className="nv-field">
                <label htmlFor="pd-refeicao">Refeição</label>
                <select id="pd-refeicao" value={form.tipoRefeicao} onChange={set('tipoRefeicao')}>
                  <option value="ALMOCO">Almoço</option><option value="JANTAR">Jantar</option><option value="AMBOS">Almoço e jantar</option>
                </select>
              </div>
              {ambos ? (
                <>
                  <div className="nv-field">
                    <label htmlFor="pd-almoco">Pratos de almoço</label>
                    <input id="pd-almoco" inputMode="numeric" value={form.pratosAlmoco} onChange={(e) => setForm((f) => ({ ...f, pratosAlmoco: e.target.value.replace(/\D/g, '') }))} />
                  </div>
                  <div className="nv-field">
                    <label htmlFor="pd-jantar">Pratos de jantar</label>
                    <input id="pd-jantar" inputMode="numeric" value={form.pratosJantar} onChange={(e) => setForm((f) => ({ ...f, pratosJantar: e.target.value.replace(/\D/g, '') }))} />
                  </div>
                </>
              ) : (
                <div className="nv-field">
                  <label htmlFor="pd-pratos">Pratos combinados</label>
                  <input id="pd-pratos" inputMode="numeric" value={form.totalPratos} onChange={(e) => setForm((f) => ({ ...f, totalPratos: e.target.value.replace(/\D/g, '') }))} />
                </div>
              )}
            </div>
            <div className="nv-acoes" style={{ justifyContent: 'space-between' }}>
              <span className="nv-hint">
                {porqueNaoCria ? `${porqueNaoCria} ` : ''}
                <button type="button" className="nv-link" onClick={() => setForm((f) => ({ ...f, novo: !f.novo, clienteId: '' }))}>
                  {form.novo ? 'Escolher cliente já cadastrado' : 'Cliente novo'}
                </button>
              </span>
              <button className="nv-btn pri" type="submit" disabled={Boolean(porqueNaoCria) || ocupado === 'criar'}>
                {ocupado === 'criar' ? 'Criando…' : 'Criar pedido'}
              </button>
            </div>
          </form>
        )}

        <div className="nv-funil" role="group" aria-label="Passos do pedido">
          {PASSOS.map((p) => (
            <button key={p.chave} className={p.chave === 'confirmar' && conta.confirmar > 0 ? 'hot' : ''} aria-pressed={filtro === p.chave} onClick={() => escolherPasso(p.chave)}>
              <b>{conta[p.chave]}</b><span>{p.titulo}</span>
            </button>
          ))}
        </div>

        <div className="nv-card">
          {carregando && <div className="nv-hint">Carregando…</div>}
          {!carregando && filtradas.length === 0 && (
            <div className="nv-hint" style={{ padding: '10px 0' }}>
              {filtro ? 'Nenhum pedido neste passo.' : 'Nenhum pedido em andamento. Crie um pedido para começar.'}
            </div>
          )}
          {visiveis.map((l) => {
            const [cor, rotulo] = SELO[l.etapa] || ['mute', l.etapa];
            const whats = l.token ? hrefWhats(l, linhas) : null;
            const linkVivo = l.token && !l.pedido && l.etapa !== 'expirado';
            const expandido = aberto === l.id || (aberto === null && l.id === primeiroAConfirmar);
            const v = numero(l.id);
            const semValor = !(v > 0);
            return (
              <div className="nv-linha" key={l.id}>
                <div>
                  <b>{l.cliente?.nome}</b> <span className={`nv-pill ${cor}`}>{rotulo}</span>
                  <small>
                    {l.totalPratos} pratos, {REFEICAO[l.tipoRefeicao] || 'almoço'}. Criado em {data(l.createdAt)}
                    {linkVivo && `, link vale até ${data(l.expiraEm)}`}
                    {l.pedido?.valorTotal ? `. Valor ${brl(l.pedido.valorTotal)}` : ''}
                  </small>
                </div>
                <div className="nv-acoes">
                  {linkVivo && (
                    <>
                      <a className="nv-btn sm" href={`/monte/${l.token}?equipe=1`} target="_blank" rel="noreferrer">Montar agora</a>
                      {whats
                        ? <a className="nv-btn sm pri" href={whats} target="_blank" rel="noreferrer">Enviar link no WhatsApp</a>
                        : <button className="nv-btn sm pri" onClick={() => copiar(l)}>Copiar link</button>}
                      <button className="nv-btn sm" onClick={() => setAberto(aberto === l.id ? null : l.id)}>{aberto === l.id ? 'Menos' : 'Mais'}</button>
                    </>
                  )}
                  {l.etapa === 'expirado' && !l.pedido && (
                    <button className="nv-btn sm" disabled={ocupado === l.id} onClick={() => acao(l.id, () => linksApi.cancelar(l.linkId), 'Pedido retirado.')}>Retirar</button>
                  )}
                  {l.etapa === 'montando' && l.pedido && (
                    <Link className="nv-btn sm" to={`/pedidos/${l.pedido.id}`}>Abrir pedido</Link>
                  )}
                  {l.etapa === 'recebido' && !expandido && (
                    <button className="nv-btn sm pri" onClick={() => setAberto(l.id)}>Conferir e confirmar</button>
                  )}
                  {l.pedido && ['em_producao', 'entregue'].includes(l.etapa) && (
                    <button className="nv-btn sm" onClick={() => setAberto(aberto === l.id ? null : l.id)}>{aberto === l.id ? 'Recolher' : 'Ver pratos'}</button>
                  )}
                  {l.etapa === 'em_producao' && (
                    <button className="nv-btn sm pri" disabled={ocupado === l.id} onClick={() => acao(l.id, () => linksApi.entregarPedido(l.pedido.id), 'Pedido marcado como entregue.')}>Marcar entregue</button>
                  )}
                </div>

                {linkVivo && aberto === l.id && (
                  <div className="nv-detalhe">
                    <div className="nv-acoes" style={{ justifyContent: 'flex-start' }}>
                      {whats && <button className="nv-btn sm" onClick={() => copiar(l)}>Copiar link</button>}
                      <button className="nv-btn sm" disabled={ocupado === l.id} onClick={() => acao(l.id, () => linksApi.cancelar(l.linkId), 'Pedido cancelado.')}>Cancelar pedido</button>
                    </div>
                    {!whats && <div className="nv-hint">Cliente sem WhatsApp no cadastro: copie o link e envie por onde preferir.</div>}
                  </div>
                )}

                {l.pedido && l.etapa !== 'montando' && expandido && (
                  <div className="nv-detalhe">
                    <div>
                      {l.pedido.pratos.length === 0 && <div className="nv-hint">Este pedido não tem cardápio montado.</div>}
                      {l.pedido.pratos.map((p, i) => (
                        <div className="nv-prato" key={i}>
                          <b>{p.quantidade}×</b>
                          <div>
                            {p.codigo && <span className="nv-cod">{p.codigo}</span>}
                            {p.itens.map((it) => (it.pesoLivre || !(it.gramagem > 0) ? it.nome : `${it.nome} ${it.gramagem} g`)).join(' · ')}
                            {p.semCusto?.length > 0 && <div className="nv-hint">Sem custo na ficha: {p.semCusto.join(', ')}</div>}
                          </div>
                          <span className="nv-custo">{p.custo > 0 ? `${brl(p.custo)} /prato` : ''}</span>
                        </div>
                      ))}
                    </div>
                    {l.pedido.observacoes && <div><span className="nv-cap">Observação</span><div>{l.pedido.observacoes}</div></div>}
                    {l.etapa === 'recebido' && (
                      <div className="nv-confirma">
                        <div>
                          <span className="nv-cap">Custo do pedido</span>
                          <div style={{ fontWeight: 800, fontSize: 18 }}>{l.pedido.custoFicha.ingredientes > 0 ? brl(l.pedido.custoFicha.total) : 'Sem custo'}</div>
                          {l.pedido.custoFicha.ingredientes > 0 && <div className="nv-hint">{brl(l.pedido.custoFicha.total / l.totalPratos)} por refeição, em média</div>}
                          {l.pedido.custoFicha.ingredientes > 0 && (
                            <div className="nv-hint">
                              {l.pedido.custoFicha.embalagem > 0
                                ? `Ingredientes ${brl(l.pedido.custoFicha.ingredientes)} + embalagem ${brl(l.pedido.custoFicha.embalagem)} (D100, selo e etiqueta, ${brl(l.pedido.custoFicha.embalagemPorPrato)} por prato)`
                                : 'Só ingredientes: o custo da embalagem ainda não veio do MealControl'}
                            </div>
                          )}
                          {(l.pedido.custoFicha.itensSemCusto > 0 || l.pedido.custoFicha.itensSemPeso > 0) && (
                            <div className="nv-hint">
                              {[l.pedido.custoFicha.itensSemCusto > 0 && 'falta custo de item sem ficha', l.pedido.custoFicha.itensSemPeso > 0 && 'molho fora da conta'].filter(Boolean).join(' · ')}
                            </div>
                          )}
                        </div>
                        <div className="nv-field" style={{ width: 160 }}>
                          <label htmlFor={`valor-${l.id}`}>Valor combinado (R$)</label>
                          <input id={`valor-${l.id}`} inputMode="decimal" placeholder="0,00" value={valor[l.id] ?? ''} onChange={(e) => setValor((x) => ({ ...x, [l.id]: e.target.value }))} />
                          {!semValor && <div className="nv-hint">{brl(v / l.totalPratos)} por refeição</div>}
                        </div>
                        <div>
                          <button className="nv-btn pri" disabled={semValor || ocupado === l.id}
                            onClick={() => acao(l.id, () => linksApi.confirmarPedido(l.pedido.id, { valorTotal: v }), 'Confirmado. O pedido está na aba Dietas personalizadas do MealControl.')}>
                            {ocupado === l.id ? 'Confirmando…' : 'Confirmar e enviar à fábrica'}
                          </button>
                          {semValor && <div className="nv-hint" style={{ marginTop: 4 }}>Digite o valor para confirmar.</div>}
                        </div>
                      </div>
                    )}
                    <div className="nv-hint">
                      {['recebido', 'em_producao'].includes(l.etapa) && (
                        <a className="nv-link" href={`/trocar/${l.pedido.id}`} target="_blank" rel="noreferrer">Trocar sabores</a>
                      )}
                      {['recebido', 'em_producao'].includes(l.etapa) && l.pedido.ordemId && ' · '}
                      {l.pedido.ordemId && <Link className="nv-link" to={`/producao/${l.pedido.ordemId}`}>Somatório da fábrica</Link>}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {filtradas.length > visiveis.length && (
            <div style={{ paddingTop: 12 }}>
              <button className="nv-btn sm" onClick={() => setMostrar((n) => n + 20)}>Ver mais {Math.min(20, filtradas.length - visiveis.length)} de {filtradas.length - visiveis.length}</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
