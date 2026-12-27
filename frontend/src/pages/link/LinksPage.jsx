import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { linksApi, clientesApi } from '../../services/api';
import { Aviso, Busca, Confirmar, EscolherCliente, Esqueleto, Intro, REFEICAO, brl, dataCurta, linkWhats, porqueCliente, semAcento, useIntro } from '../../components/ui';
import '../../styles/novo.css';

// Pedidos: uma tela só, em quatro passos (13/12/2026). Reorganizada por passo em 27/12/2026.
const PASSOS = [
  { chave: 'confirmar', titulo: 'Para confirmar', etapas: ['recebido'] },
  { chave: 'montar',    titulo: 'Para montar',    etapas: ['montando', 'aberto', 'enviado', 'expirado'] },
  { chave: 'producao',  titulo: 'Em produção',    etapas: ['em_producao'] },
  { chave: 'entregue',  titulo: 'Entregues',      etapas: ['entregue'] },
];
const NA_FILA = [PASSOS[1], PASSOS[0], PASSOS[2], PASSOS[3]];        // ordem do caminho, nos números do topo
// Só o que o título do grupo não diz.
const SITUACAO = { aberto: ['ok', 'Cliente abriu o link'], expirado: ['warn', 'Link venceu'], cancelado: ['mute', 'Cancelado'] };
const POR_VEZ = 5;
const FORM_VAZIO = { cliente: { clienteId: '', novo: false, nome: '', telefone: '', email: '' }, totalPratos: '20', tipoRefeicao: 'ALMOCO', pratosAlmoco: '10', pratosJantar: '10' };
const INTRO = [
  ['Novo pedido', 'Cliente e quantidade de pratos. Envie o link para ele montar ou monte você.'],
  ['Para confirmar', 'O cardápio chega com o código de cada prato (T01, T02) e o custo. Digite o valor e envie à fábrica.'],
  ['Em produção', 'O pedido aparece no MealControl, na aba Dietas personalizadas. Ainda dá para trocar sabores.'],
  ['Entregue', 'Um toque fecha o pedido. Se errou, toque em Desfazer.'],
];
const urlDoLink = (token) => `${window.location.origin}/monte/${token}`;
const soDigitos = (v) => v.replace(/\D/g, '').slice(0, 3);
const primeiroNome = (l) => (l.cliente?.nome || '').trim().split(/\s+/)[0];
const descreve = (i) => (i.pesoLivre || !(i.gramagem > 0) ? i.nome : `${i.nome} ${i.gramagem} g`);

// Almoço e jantar nascem juntos como dois pedidos: o par é o outro link do mesmo
// cliente, da outra refeição, criado no mesmo instante e ainda esperando o cardápio.
function parDoLink(l, linhas) {
  if (!l.token) return null;
  return linhas.find((o) => o.id !== l.id && o.token && o.cliente?.id === l.cliente?.id
    && o.tipoRefeicao !== l.tipoRefeicao && ['enviado', 'aberto'].includes(o.etapa)
    && Math.abs(new Date(o.createdAt) - new Date(l.createdAt)) < 10000) || null;
}
function mensagemDoLink(l, linhas) {
  const oi = `Oi${primeiroNome(l) ? `, ${primeiroNome(l)}` : ''}!`;
  const par = parDoLink(l, linhas);
  if (par) {
    const [a, j] = l.tipoRefeicao === 'JANTAR' ? [par, l] : [l, par];
    return `${oi} Aqui estão os links para montar o teu cardápio.\nAlmoço, ${a.totalPratos} pratos: ${urlDoLink(a.token)}\nJantar, ${j.totalPratos} pratos: ${urlDoLink(j.token)}`;
  }
  return `${oi} Aqui está o link para montar o teu cardápio de ${l.totalPratos} pratos: ${urlDoLink(l.token)}`;
}
function mensagemDoValor(l, valor) {
  const pratos = l.pedido.pratos.map((p) => `${p.quantidade}x ${p.itens.map(descreve).join(', ')}`).join('\n');
  return `Oi${primeiroNome(l) ? `, ${primeiroNome(l)}` : ''}! Teu cardápio de ${REFEICAO[l.tipoRefeicao]}, ${l.totalPratos} pratos:\n${pratos}\n\nValor: ${brl(valor)}. Posso confirmar?`;
}

function Pratos({ pedido }) {
  if (!pedido.pratos.length) return <div className="nv-hint">Este pedido não tem cardápio montado.</div>;
  return (
    <div>
      {pedido.pratos.map((p, i) => (
        <div className="nv-prato" key={i}>
          <b>{p.quantidade}×</b>
          <div>
            {p.codigo && <span className="nv-cod">{p.codigo}</span>}{p.itens.map(descreve).join(' · ')}
            {p.semCusto?.length > 0 && <div className="nv-hint">Sem custo na ficha: {p.semCusto.join(', ')}</div>}
          </div>
          <span className="nv-custo">{p.custo > 0 ? `custo ${brl(p.custo)}` : ''}</span>
        </div>
      ))}
    </div>
  );
}

function Custo({ pedido, total }) {
  const c = pedido.custoFicha;
  if (!(c.ingredientes > 0)) return <div><span className="nv-cap">Custo</span><strong>Sem custo</strong></div>;
  const fora = [c.itensSemCusto > 0 && 'item sem custo na ficha', c.itensSemPeso > 0 && 'molho'].filter(Boolean);
  return (
    <div>
      <span className="nv-cap">Custo do pedido</span>
      <strong>{brl(c.total)}</strong>
      <details className="nv-hint"><summary style={{ cursor: 'pointer' }}>{brl(c.total / total)} por prato</summary>
        {c.embalagem > 0 ? `Ingredientes ${brl(c.ingredientes)} e embalagem ${brl(c.embalagem)}.` : 'Só ingredientes: a embalagem ainda não veio do MealControl.'}
      </details>
      {fora.length > 0 && <div className="nv-hint">Fora da conta: {fora.join(' e ')}</div>}
    </div>
  );
}

export default function LinksPage() {
  const [params, setParams] = useSearchParams();
  const [linhas, setLinhas] = useState([]);
  const [regras, setRegras] = useState({ minPratos: 5, maxPratos: 200, validadeDias: 7 });
  const [clientes, setClientes] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [filtro, setFiltro] = useState(null);
  const [busca, setBusca] = useState('');
  const [mostrar, setMostrar] = useState({});
  const [aberto, setAberto] = useState(null);
  const [criando, setCriando] = useState(false);
  const [form, setForm] = useState(FORM_VAZIO);
  const [valor, setValor] = useState({});
  const [ocupado, setOcupado] = useState(null);
  const [pergunta, setPergunta] = useState(null);
  const [recentes, setRecentes] = useState([]);
  const topo = useRef(null);
  const intro = useIntro('pedidos');

  const carregar = () => linksApi.listar().then((res) => { setLinhas(res.data.links); setRegras(res.data.regras); });
  const carregarClientes = () => clientesApi.listar().then((res) => setClientes(res.data));

  useEffect(() => {
    Promise.all([carregar(), carregarClientes()])
      .then(() => {
        const id = params.get('novo');                       // veio da ficha do cliente
        if (id) { setForm((f) => ({ ...f, cliente: { ...f.cliente, clienteId: id } })); setCriando(true); setParams({}, { replace: true }); }
      })
      .catch(() => setErro('Não consegui carregar os pedidos. Atualize a página.'))
      .finally(() => setCarregando(false));
  }, []);

  // A lista se atualiza ao voltar para a aba e a cada minuto (o cliente pode ter enviado o cardápio).
  useEffect(() => {
    const atualizar = () => { if (document.visibilityState === 'visible') carregar().catch(() => {}); };
    document.addEventListener('visibilitychange', atualizar);
    const t = setInterval(atualizar, 60000);
    return () => { document.removeEventListener('visibilitychange', atualizar); clearInterval(t); };
  }, []);

  const conta = useMemo(() => Object.fromEntries(PASSOS.map((p) => [p.chave, linhas.filter((l) => p.etapas.includes(l.etapa)).length])), [linhas]);
  const grupos = useMemo(() => {
    const q = semAcento(busca).trim(), num = busca.replace(/\D/g, '');
    const bate = (l) => !q || semAcento(l.cliente?.nome).includes(q)
      || (num.length >= 4 && String(l.cliente?.telefone || '').replace(/\D/g, '').includes(num))
      || l.pedido?.pratos.some((p) => semAcento(p.codigo) === q);
    // procurando, vale tudo, inclusive entregue e cancelado; sem busca, só o que está andando
    const passos = q ? [...PASSOS, { chave: 'cancelado', titulo: 'Cancelados', etapas: ['cancelado'] }]
      : filtro ? PASSOS.filter((p) => p.chave === filtro) : PASSOS.filter((p) => p.chave !== 'entregue');
    const novos = (l) => (recentes.includes(l.id) ? 0 : 1);
    return passos.map((p) => ({ ...p, linhas: linhas.filter((l) => p.etapas.includes(l.etapa) && bate(l)).sort((a, b) => novos(a) - novos(b) || new Date(b.createdAt) - new Date(a.createdAt)) })).filter((g) => g.linhas.length);
  }, [linhas, filtro, busca, recentes]);
  const primeiroAConfirmar = grupos.find((g) => g.chave === 'confirmar')?.linhas[0]?.id;

  const ambos = form.tipoRefeicao === 'AMBOS';
  const total = ambos ? Number(form.pratosAlmoco) + Number(form.pratosJantar) : Number(form.totalPratos);
  const porqueNaoCria = porqueCliente(form.cliente)
    || (ambos && (!(Number(form.pratosAlmoco) >= 1) || !(Number(form.pratosJantar) >= 1)) ? 'Diga quantos pratos são de almoço e quantos de jantar.' : '')
    || (total < regras.minPratos || total > regras.maxPratos ? `De ${regras.minPratos} a ${regras.maxPratos} pratos${ambos ? ', somando os dois' : ''}.` : '');

  const criar = async (e) => {
    e.preventDefault();
    if (porqueNaoCria) return;
    setOcupado('criar'); setErro(null);
    try {
      const corpo = ambos
        ? { tipoRefeicao: 'AMBOS', pratosAlmoco: Number(form.pratosAlmoco), pratosJantar: Number(form.pratosJantar) }
        : { totalPratos: total, tipoRefeicao: form.tipoRefeicao };
      const { clienteId, novo, ...dados } = form.cliente;
      if (novo) corpo.novoCliente = dados; else corpo.clienteId = clienteId;
      const res = await linksApi.criar(corpo);
      await Promise.all([carregar(), novo ? carregarClientes() : null]);
      setCriando(false); setFiltro('montar'); setBusca(''); setForm(FORM_VAZIO);
      setRecentes((res.data.links || [res.data]).map((l) => l.id));
      setAviso({ texto: 'Pedido criado. Envie o link ou monte agora.' });
    } catch (err) { setErro(err.response?.data?.error || 'Não consegui criar o pedido.'); }
    finally { setOcupado(null); }
  };

  const copiar = async (texto, ok) => {
    try { await navigator.clipboard.writeText(texto); setAviso({ texto: ok }); }
    catch { setErro(`Não consegui copiar. Copie daqui: ${texto}`); }
  };
  const acao = async (id, fn, texto, desfazer) => {
    setOcupado(id); setErro(null);
    try {
      await fn(); await carregar(); setAberto(null);
      setAviso({ texto, desfazer: desfazer && (() => acao(id, desfazer, 'Desfeito.')) });
    } catch (err) { setErro(err.response?.data?.error || 'Não deu certo. Tente de novo.'); topo.current?.scrollIntoView({ behavior: 'smooth' }); }
    finally { setOcupado(null); }
  };
  // pedido reaberto volta com o valor que já tinha
  const valorDe = (l) => valor[l.id] ?? (l.pedido?.valorTotal ? String(l.pedido.valorTotal.toFixed(2)).replace('.', ',') : '');
  const numero = (l) => Number(valorDe(l).replace(/\./g, '').replace(',', '.'));

  const cancelarPedido = (l) => setPergunta({
    titulo: `Cancelar o pedido de ${l.cliente?.nome}?`,
    texto: l.etapa === 'em_producao' ? 'Ele sai da lista da fábrica no MealControl. Se a cozinha já juntou este pedido na produção do dia, avise.' : `São ${l.totalPratos} pratos de ${REFEICAO[l.tipoRefeicao]}.`,
    botao: 'Cancelar pedido', perigo: true,
    aoConfirmar: () => acao(l.id, () => linksApi.cancelarPedido(l.pedido.id), 'Pedido cancelado.', () => linksApi.desfazer(l.pedido.id, 'cancelado')),
  });
  const tirarLink = (l) => setPergunta({
    titulo: `Tirar o pedido de ${l.cliente?.nome}?`, texto: 'O link deixa de funcionar. O cadastro do cliente continua.', botao: 'Tirar pedido', perigo: true,
    aoConfirmar: () => acao(l.id, () => linksApi.cancelar(l.linkId), 'Pedido retirado.'),
  });

  const linha = (l, grupo) => {
    const linkVivo = l.token && !l.pedido && l.etapa !== 'expirado';
    const whats = linkVivo ? linkWhats(l.cliente?.telefone, mensagemDoLink(l, linhas)) : null;
    const expandido = aberto === l.id || (aberto === null && l.id === primeiroAConfirmar && !recentes.length);
    const alternar = () => setAberto(expandido ? '' : l.id);
    const v = numero(l), semValor = !(v > 0);
    const [cor, situacao] = SITUACAO[l.etapa] || [];
    const custo = l.pedido?.custoFicha?.total || 0;
    const parado = ['recebido'].includes(l.etapa) ? Math.floor((Date.now() - new Date(l.enviadoEm || l.createdAt)) / 864e5) : 0;
    return (
      <div className={`nv-linha${recentes.includes(l.id) ? ' novo' : ''}`} key={l.id}>
        <div>
          <b>{l.cliente?.nome}</b> {situacao && <span className={`nv-pill ${cor}`}>{situacao}</span>}
          <small>
            {l.totalPratos} pratos, {REFEICAO[l.tipoRefeicao] || 'almoço'}
            {l.pedido?.valorTotal && grupo !== 'confirmar' ? `, ${brl(l.pedido.valorTotal)}` : ''}
            {parado >= 2 ? `, esperando há ${parado} dias` : linkVivo ? `, link vale até ${dataCurta(l.expiraEm)}` : `, de ${dataCurta(l.createdAt)}`}
          </small>
        </div>
        <div className="nv-acoes">
          {linkVivo && <>
            {whats
              ? <a className="nv-btn sm pri" href={whats} target="_blank" rel="noreferrer">Enviar link no WhatsApp</a>
              : <button className="nv-btn sm pri" onClick={() => copiar(urlDoLink(l.token), 'Link copiado.')}>Copiar link</button>}
            <a className="nv-btn sm" href={`/monte/${l.token}?equipe=1`} target="_blank" rel="noreferrer">Montar agora</a>
            <button className="nv-btn sm" aria-expanded={expandido} onClick={alternar}>{expandido ? 'Menos' : 'Mais'}</button>
          </>}
          {l.etapa === 'expirado' && !l.pedido && <>
            <button className="nv-btn sm pri" disabled={ocupado === l.id} onClick={() => acao(l.id, () => linksApi.renovar(l.linkId), `Link de ${primeiroNome(l)} vale por mais ${regras.validadeDias} dias. É o mesmo endereço.`)}>Renovar link</button>
            <button className="nv-btn sm" onClick={() => tirarLink(l)}>Tirar</button>
          </>}
          {l.etapa === 'montando' && l.pedido && <Link className="nv-btn sm" to={`/pedidos/${l.pedido.id}`}>Abrir pedido</Link>}
          {l.etapa === 'recebido' && <button className={`nv-btn sm ${expandido ? '' : 'pri'}`} aria-expanded={expandido} onClick={alternar}>{expandido ? 'Fechar' : 'Conferir e confirmar'}</button>}
          {l.etapa === 'em_producao' && <button className="nv-btn sm pri" disabled={ocupado === l.id} onClick={() => acao(l.id, () => linksApi.entregarPedido(l.pedido.id), `Pedido de ${primeiroNome(l)} entregue.`, () => linksApi.desfazer(l.pedido.id, 'entregue'))}>Marcar entregue</button>}
          {l.pedido && ['em_producao', 'entregue', 'cancelado'].includes(l.etapa) && <button className="nv-btn sm" aria-expanded={expandido} onClick={alternar}>{expandido ? 'Fechar' : 'Ver pratos'}</button>}
        </div>

        {linkVivo && expandido && (
          <div className="nv-detalhe">
            <div className="nv-acoes" style={{ justifyContent: 'flex-start' }}>
              {whats && <button className="nv-btn sm" onClick={() => copiar(urlDoLink(l.token), 'Link copiado.')}>Copiar link</button>}
              <Link className="nv-btn sm" to={`/cardapio-pronto?pedido=${l.token}`}>Colar a dieta</Link>
              <button className="nv-btn sm perigo" onClick={() => tirarLink(l)}>Tirar pedido</button>
            </div>
          </div>
        )}

        {l.pedido && l.etapa !== 'montando' && expandido && (
          <div className="nv-detalhe">
            <Pratos pedido={l.pedido} />
            {l.pedido.observacoes && <div><span className="nv-cap">Observação</span><div>{l.pedido.observacoes}</div></div>}
            {l.etapa === 'recebido' && (
              <form className="pd-valor" onSubmit={(e) => { e.preventDefault(); if (!semValor) acao(l.id, () => linksApi.confirmarPedido(l.pedido.id, { valorTotal: v }), 'Confirmado. O pedido já está na lista da fábrica.'); }}>
                <Custo pedido={l.pedido} total={l.totalPratos} />
                <div className="nv-field">
                  <label htmlFor={`valor-${l.id}`}>Valor combinado (R$)</label>
                  <input id={`valor-${l.id}`} inputMode="decimal" placeholder="0,00" value={valorDe(l)} onChange={(e) => setValor((x) => ({ ...x, [l.id]: e.target.value }))} />
                  {!semValor && <div className="nv-hint" style={v < custo ? { color: 'var(--crit)', fontWeight: 700 } : undefined}>{v < custo ? `Abaixo do custo em ${brl(custo - v)}` : `${brl(v / l.totalPratos)} por prato`}</div>}
                </div>
                <div className="nv-acoes">
                  {!semValor && linkWhats(l.cliente?.telefone) && <a className="nv-btn" href={linkWhats(l.cliente.telefone, mensagemDoValor(l, v))} target="_blank" rel="noreferrer">Mandar valor no WhatsApp</a>}
                  <button className="nv-btn pri" disabled={semValor || ocupado === l.id}>{ocupado === l.id ? 'Enviando…' : semValor ? 'Digite o valor' : 'Confirmar e enviar à fábrica'}</button>
                </div>
              </form>
            )}
            <div className="pd-mais">
              {['recebido', 'em_producao'].includes(l.etapa) && <a className="nv-link" href={`/trocar/${l.pedido.id}`} target="_blank" rel="noreferrer">Trocar sabores</a>}
              {l.pedido.ordemId && l.etapa !== 'cancelado' && <Link className="nv-link" to={`/producao/${l.pedido.ordemId}`}>Somatório da fábrica</Link>}
              {l.cliente?.id && <Link className="nv-link" to={`/clientes/${l.cliente.id}`}>Ficha do cliente</Link>}
              {['recebido', 'em_producao'].includes(l.etapa) && <button className="nv-link" onClick={() => cancelarPedido(l)}>Cancelar pedido</button>}
              {l.etapa === 'cancelado' && <button className="nv-link" onClick={() => acao(l.id, () => linksApi.desfazer(l.pedido.id, 'cancelado'), 'O pedido voltou para Para confirmar.')}>Reabrir pedido</button>}
            </div>
          </div>
        )}
      </div>
    );
  };

  const refeicoes = [['ALMOCO', 'Almoço'], ['JANTAR', 'Jantar'], ['AMBOS', 'Os dois']];
  const campoQtd = (id, rotulo, campo) => (
    <div className="nv-field"><label htmlFor={id}>{rotulo}</label>
      <div className="pd-qtd"><input id={id} inputMode="numeric" value={form[campo]} onChange={(e) => setForm((f) => ({ ...f, [campo]: soDigitos(e.target.value) }))} />
        {campo === 'totalPratos' && <div className="nv-seg">{['10', '20', '30'].map((n) => <button type="button" key={n} aria-pressed={form.totalPratos === n} onClick={() => setForm((f) => ({ ...f, totalPratos: n }))}>{n}</button>)}</div>}
      </div>
    </div>
  );

  return (
    <div className="nv" ref={topo}>
      <div className="page-content">
        <div className="nv-h">
          <h1>Pedidos</h1>
          <div className="nv-acoes">
            {!intro.aberta && <button className="nv-btn" onClick={intro.abrir}>Como funciona</button>}
            <button className={`nv-btn ${criando ? '' : 'pri'}`} aria-expanded={criando} onClick={() => setCriando((x) => !x)}>{criando ? 'Fechar' : 'Novo pedido'}</button>
          </div>
        </div>

        <Intro intro={intro} titulo="Pedidos em quatro passos" passos={INTRO} />
        {erro && <div className="nv-msg err" role="alert" style={{ whiteSpace: 'pre-wrap' }}>{erro}</div>}

        {criando && (
          <form className="nv-card pd-criar" onSubmit={criar}>
            <EscolherCliente clientes={clientes} valor={form.cliente} aoMudar={(cliente) => setForm((f) => ({ ...f, cliente }))} id="pd-cliente" />
            <div className="pd-linha">
              <div className="nv-field"><label>Refeição</label>
                <div className="nv-seg">{refeicoes.map(([v, n]) => <button type="button" key={v} aria-pressed={form.tipoRefeicao === v} onClick={() => setForm((f) => ({ ...f, tipoRefeicao: v }))}>{n}</button>)}</div>
              </div>
              {ambos ? <>{campoQtd('pd-almoco', 'Pratos de almoço', 'pratosAlmoco')}{campoQtd('pd-jantar', 'Pratos de jantar', 'pratosJantar')}</> : campoQtd('pd-pratos', 'Pratos', 'totalPratos')}
              <button className="nv-btn pri" style={{ marginLeft: 'auto' }} disabled={Boolean(porqueNaoCria) || ocupado === 'criar'}>{ocupado === 'criar' ? 'Criando…' : 'Criar pedido'}</button>
            </div>
            {porqueNaoCria && <span className="nv-hint">{porqueNaoCria}</span>}
          </form>
        )}

        <div className="pd-passos" role="group" aria-label="Filtrar por passo">
          {NA_FILA.map((p) => (
            <button key={p.chave} className={p.chave === 'confirmar' && conta.confirmar > 0 ? 'hot' : ''} aria-pressed={filtro === p.chave} onClick={() => { setFiltro(filtro === p.chave ? null : p.chave); setMostrar({}); }}>
              <b>{carregando ? '–' : conta[p.chave]}</b><span>{p.titulo}</span>
            </button>
          ))}
        </div>
        {linhas.length > 4 && <Busca valor={busca} aoMudar={setBusca} dica="Nome, telefone ou código do prato" rotulo="Procurar pedido" />}

        {carregando && <div className="nv-card"><Esqueleto /></div>}
        {!carregando && grupos.length === 0 && (
          <div className="nv-card nv-vazio">
            <b>{busca ? `Nada encontrado para "${busca}"` : filtro ? 'Nenhum pedido neste passo' : 'Nenhum pedido em andamento'}</b>
            {busca ? <button className="nv-btn" onClick={() => setBusca('')}>Limpar busca</button> : !criando && <button className="nv-btn pri" onClick={() => setCriando(true)}>Novo pedido</button>}
          </div>
        )}
        {grupos.map((g) => {
          const n = mostrar[g.chave] || POR_VEZ;
          return (
            <section className="nv-card pd-grupo" key={g.chave}>
              <h2>{g.titulo}<span>{g.linhas.length}</span></h2>
              {g.linhas.slice(0, n).map((l) => linha(l, g.chave))}
              {g.linhas.length > n && <div style={{ padding: '10px 0 12px' }}><button className="nv-btn sm" onClick={() => setMostrar((m) => ({ ...m, [g.chave]: n + 20 }))}>Ver mais {Math.min(20, g.linhas.length - n)}</button></div>}
            </section>
          );
        })}
      </div>
      {pergunta && <Confirmar {...pergunta} aoFechar={() => setPergunta(null)} />}
      <Aviso aviso={aviso} aoFechar={() => setAviso(null)} />
    </div>
  );
}
