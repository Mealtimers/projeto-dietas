import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { linksApi, clientesApi } from '../../services/api';
import { getUser } from '../../auth';
import '../../styles/novo.css';

// Cardápio pronto (pedido da Thaís, 15/12/2026): cola o texto ou anexa a foto do
// cardápio que o cliente já tem, confere e vira pedido montado, sem prato a prato.
const MIN_PRATOS = 5;
const MAX_PRATOS = 200;
const MAX_FOTOS = 4;
const NOME_GRUPO = { proteina: 'Proteína', carboidrato: 'Carboidrato', leguminosa: 'Feijão e grãos', legume: 'Legume', molho: 'Molho' };
const ORDEM = ['proteina', 'carboidrato', 'leguminosa', 'legume', 'molho'];
const REFEICAO = { ALMOCO: 'Almoço', JANTAR: 'Jantar' };
const CLIENTE_VAZIO = { clienteId: '', novo: false, nome: '', telefone: '', email: '' };

/** Reduz a foto (lado maior 2000 px, JPEG) para subir rápido e caber no limite. */
function comprimir(arquivo) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(arquivo);
    const img = new Image();
    img.onload = () => {
      const escala = Math.min(1, 2000 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * escala); c.height = Math.round(img.height * escala);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve({ nome: arquivo.name, tipo: 'image/jpeg', base64: c.toDataURL('image/jpeg', 0.85) });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('foto')); };
    img.src = url;
  });
}

const dataCurta = (d) => (d ? new Date(d).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '');

export default function CardapioProntoPage() {
  // Aberto pelo "Montar agora" de um pedido já criado (?pedido=<token>): a dieta preenche aquele pedido.
  const tokenPedido = new URLSearchParams(window.location.search).get('pedido');
  const [pedido, setPedido]     = useState(null);   // { cliente, totalPratos, tipoRefeicao, jaTemCardapio, vencido }
  const [clientes, setClientes] = useState([]);
  const [cliente, setCliente]   = useState(CLIENTE_VAZIO);
  const [texto, setTexto]       = useState('');
  const [fotos, setFotos]       = useState([]);
  const [refeicaoPadrao, setRefeicaoPadrao] = useState('ALMOCO');
  const [leitura, setLeitura]   = useState(null);   // { pratos, avisos, grupos, origem }
  const [observacoes, setObservacoes] = useState('');
  const [ocupado, setOcupado]   = useState(null);
  const [erro, setErro]         = useState(null);
  const [feito, setFeito]       = useState(null);
  const chaveIntro = `dietas_intro_cardapio_pronto_v1_${getUser() || 'anon'}`;
  const [intro, setIntro]       = useState(() => { try { return !localStorage.getItem(chaveIntro); } catch { return false; } });
  const fecharIntro = () => { setIntro(false); try { localStorage.setItem(chaveIntro, '1'); } catch { /* só fecha */ } };

  const carregarClientes = () => clientesApi.listar().then((res) => setClientes(res.data));
  useEffect(() => {
    if (tokenPedido) {
      linksApi.pedidoParaDieta(tokenPedido).then((res) => { setPedido(res.data); setRefeicaoPadrao(res.data.tipoRefeicao === 'JANTAR' ? 'JANTAR' : 'ALMOCO'); })
        .catch((err) => setErro(err.response?.data?.error || 'Não consegui abrir o pedido.'));
      return;
    }
    carregarClientes().catch(() => setErro('Não consegui carregar os clientes. Atualize a página.'));
  }, [tokenPedido]);

  const setC = (campo) => (e) => setCliente((c) => ({ ...c, [campo]: e.target.value }));

  const anexar = async (e) => {
    const arquivos = [...(e.target.files || [])].filter((f) => f.type.startsWith('image/'));
    e.target.value = '';
    if (!arquivos.length) return;
    try {
      const novas = await Promise.all(arquivos.slice(0, MAX_FOTOS).map(comprimir));
      setFotos((f) => [...f, ...novas].slice(0, MAX_FOTOS));
    } catch { setErro('Não consegui abrir uma das fotos. Tente outra.'); }
  };

  const ler = async () => {
    setOcupado('ler'); setErro(null); setFeito(null);
    try {
      const res = await linksApi.lerCardapioPronto({ texto, refeicaoPadrao, imagens: fotos.map((f) => ({ tipo: f.tipo, base64: f.base64 })) });
      setLeitura({ ...res.data, origem: 'leitura' });
    } catch (err) {
      setErro(err.response?.data?.error || 'Não consegui ler agora. Tente de novo.');
    } finally { setOcupado(null); }
  };

  const repetir = async () => {
    setOcupado('repetir'); setErro(null); setFeito(null);
    try {
      const res = await linksApi.ultimoCardapio(cliente.clienteId);
      if (!res.data.pratos.length) { setErro('Este cliente ainda não tem pedido com cardápio montado.'); return; }
      setLeitura({ ...res.data, origem: `último pedido, de ${dataCurta(res.data.quando)}` });
    } catch (err) {
      setErro(err.response?.data?.error || 'Não consegui buscar o último pedido.');
    } finally { setOcupado(null); }
  };

  // ── edição da conferência ──
  const mudarPrato = (i, campo, valor) => setLeitura((l) => ({ ...l, pratos: l.pratos.map((p, k) => (k === i ? { ...p, [campo]: valor } : p)) }));
  const mudarItem = (i, j, campo, valor) => setLeitura((l) => ({
    ...l, pratos: l.pratos.map((p, k) => (k !== i ? p : { ...p, itens: p.itens.map((it, m) => (m === j ? { ...it, [campo]: valor } : it)) })),
  }));
  const escolherItem = (i, j, preparoId) => setLeitura((l) => ({
    ...l, pratos: l.pratos.map((p, k) => (k !== i ? p : { ...p, itens: p.itens.map((it, m) => {
      if (m !== j) return it;
      const livre = pesoLivre.has(preparoId);
      return { ...it, preparoId, pesoLivre: livre, gramagem: livre ? pesoLivre.get(preparoId) : (it.pesoLivre ? null : it.gramagem) };
    }) })),
  }));
  const tirarItem = (i, j) => setLeitura((l) => ({ ...l, pratos: l.pratos.map((p, k) => (k !== i ? p : { ...p, itens: p.itens.filter((_, m) => m !== j) })) }));
  const tirarPrato = (i) => setLeitura((l) => ({ ...l, pratos: l.pratos.filter((_, k) => k !== i) }));
  const adicionarItem = (i, chave) => setLeitura((l) => ({
    ...l, pratos: l.pratos.map((p, k) => (k !== i ? p : { ...p, itens: [...p.itens, { chave, preparoId: null, lido: '', gramagem: null }].sort((a, b) => ORDEM.indexOf(a.chave) - ORDEM.indexOf(b.chave)) })),
  }));

  const opcoes = useMemo(() => {
    const m = {};
    for (const g of leitura?.grupos || []) m[g.chave] = g.familias;
    return m;
  }, [leitura?.grupos]);
  // id do mix "peso livre" -> gramagem que conta no custo e na produção
  const pesoLivre = useMemo(() => {
    const m = new Map();
    for (const g of leitura?.grupos || []) for (const f of g.familias) for (const o of f.opcoes) if (o.pesoLivre) m.set(o.id, o.gramagem);
    return m;
  }, [leitura?.grupos]);

  const soma = useMemo(() => {
    const s = { ALMOCO: 0, JANTAR: 0 };
    for (const p of leitura?.pratos || []) s[p.refeicao === 'JANTAR' ? 'JANTAR' : 'ALMOCO'] += Number(p.quantidade) || 0;
    return s;
  }, [leitura]);
  const total = soma.ALMOCO + soma.JANTAR;

  const porqueNao = (() => {
    if (!leitura) return '';
    if (!pedido && !cliente.novo && !cliente.clienteId) return 'Escolha o cliente.';
    if (!pedido && cliente.novo && cliente.nome.trim().length < 3) return 'Digite o nome do cliente.';
    if (!pedido && cliente.novo && cliente.telefone.replace(/\D/g, '').length < 10) return 'Digite o WhatsApp com DDD.';
    if (!leitura.pratos.length) return 'Não há pratos.';
    for (const [i, p] of leitura.pratos.entries()) {
      if (!(Number(p.quantidade) >= 1)) return `Prato ${i + 1}: diga a quantidade.`;
      if (!p.itens.length) return `Prato ${i + 1}: sem itens.`;
      if (p.itens.some((it) => !it.preparoId)) return `Prato ${i + 1}: escolha o item marcado em amarelo.`;
      if (p.itens.some((it) => !(Number(it.gramagem) >= (it.chave === 'molho' ? 0 : 10)) || it.gramagem === null || it.gramagem === '')) return `Prato ${i + 1}: falta gramagem.`;
    }
    if (total < MIN_PRATOS || total > MAX_PRATOS) return `O pedido vai de ${MIN_PRATOS} a ${MAX_PRATOS} pratos (agora são ${total}).`;
    return '';
  })();

  const criar = async () => {
    if (porqueNao) return;
    setOcupado('criar'); setErro(null);
    if (pedido) {
      try {
        await linksApi.preencherDieta(tokenPedido, {
          observacoes,
          pratos: leitura.pratos.map((p) => ({ quantidade: Number(p.quantidade), itens: p.itens.map((it) => ({ preparoId: it.preparoId, gramagem: Number(it.gramagem) })) })),
        });
        setFeito(`Cardápio de ${pedido.cliente.nome} registrado, ${total} pratos de ${pedido.tipoRefeicao === 'JANTAR' ? 'jantar' : 'almoço'}. Ele está em Pedidos, no passo Para confirmar.`);
        setPedido((x) => ({ ...x, jaTemCardapio: true, totalPratos: total })); setLeitura(null); setTexto(''); setFotos([]); setObservacoes('');
      } catch (err) {
        setErro(err.response?.data?.error || 'Não consegui registrar o cardápio.');
      } finally { setOcupado(null); }
      return;
    }
    try {
      const corpo = {
        observacoes,
        pratos: leitura.pratos.map((p) => ({ quantidade: Number(p.quantidade), refeicao: p.refeicao, itens: p.itens.map((it) => ({ preparoId: it.preparoId, gramagem: Number(it.gramagem), lido: it.lido })) })),
      };
      if (cliente.novo) corpo.novoCliente = { nome: cliente.nome, telefone: cliente.telefone, email: cliente.email };
      else corpo.clienteId = cliente.clienteId;
      const res = await linksApi.criarCardapioPronto(corpo);
      const { pratosAlmoco: a, pratosJantar: j } = res.data;
      setFeito(`Pedido de ${res.data.cliente?.nome} criado${a && j ? `: ${a} de almoço e ${j} de jantar` : `: ${a || j} pratos de ${a ? 'almoço' : 'jantar'}`}. Ele está em Pedidos, no passo Para confirmar.`);
      if (cliente.novo) carregarClientes().catch(() => {});
      setLeitura(null); setTexto(''); setFotos([]); setObservacoes(''); setCliente(CLIENTE_VAZIO);
    } catch (err) {
      setErro(err.response?.data?.error || 'Não consegui criar o pedido.');
    } finally { setOcupado(null); }
  };

  return (
    <div className="nv">
      <div className="page-content" style={{ display: 'grid', gap: 16 }}>
        <div className="nv-h">
          <div>
            <h1>{pedido ? `Dieta de ${pedido.cliente.nome}` : 'Cardápio pronto'}</h1>
            <p>{pedido
              ? `Pedido de ${pedido.totalPratos} pratos de ${pedido.tipoRefeicao === 'JANTAR' ? 'jantar' : 'almoço'}. Cole o texto ou anexe a foto da dieta e o cardápio sai montado.`
              : 'Para o cliente que já tem a dieta: cole o texto ou anexe a foto e o pedido sai montado.'}</p>
          </div>
        </div>

        {intro && !pedido && (
          <div className="nv-card" style={{ display: 'grid', gap: 8 }}>
            <span className="nv-cap">Como funciona</span>
            <div><b>1. Cliente.</b> Escolha o cliente. Se ele sempre come o mesmo, toque em Repetir o último pedido.</div>
            <div><b>2. Cardápio.</b> Cole o texto (WhatsApp, planilha, dieta do nutricionista) ou anexe a foto da folha, e toque em Ler cardápio.</div>
            <div><b>3. Conferir.</b> Cada prato aparece com a quantidade, a refeição e os itens ligados ao cardápio da fábrica, com a gramagem da dieta. O que não achei fica em amarelo para você escolher.</div>
            <div><b>4. Criar pedido.</b> Almoço e jantar viram dois pedidos, com código, custo e etiqueta como os outros. Ele cai em Pedidos, no passo Para confirmar.</div>
            <div className="nv-acoes" style={{ justifyContent: 'flex-start', marginTop: 4 }}>
              <button className="nv-btn sm pri" onClick={fecharIntro}>Entendi</button>
              <button className="nv-btn sm" onClick={fecharIntro}>Pular</button>
            </div>
          </div>
        )}

        {erro  && <div className="nv-msg err" style={{ whiteSpace: 'pre-wrap' }}>{erro}</div>}
        {feito && <div className="nv-msg ok">{feito} <Link to="/" className="nv-link">Abrir Pedidos</Link></div>}

        {pedido?.jaTemCardapio && !feito && <div className="nv-msg err">Este pedido já tem cardápio. Para mudar, abra o pedido em Pedidos e toque em Trocar sabores.</div>}

        {!pedido && !tokenPedido && <div className="nv-card" style={{ display: 'grid', gap: 12 }}>
          <span className="nv-cap">1. Cliente</span>
          <div className="nv-form" style={{ gridTemplateColumns: cliente.novo ? '2fr 1fr 1fr' : '2fr auto' }}>
            {!cliente.novo ? (
              <>
                <div className="nv-field">
                  <label htmlFor="cp-cliente">Cliente</label>
                  <select id="cp-cliente" value={cliente.clienteId} onChange={setC('clienteId')}>
                    <option value="">Escolha</option>
                    {clientes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
                  </select>
                </div>
                <button type="button" className="nv-btn" disabled={!cliente.clienteId || ocupado === 'repetir'} onClick={repetir}>
                  {ocupado === 'repetir' ? 'Buscando…' : 'Repetir o último pedido'}
                </button>
              </>
            ) : (
              <>
                <div className="nv-field"><label htmlFor="cp-nome">Nome do cliente</label><input id="cp-nome" value={cliente.nome} onChange={setC('nome')} /></div>
                <div className="nv-field"><label htmlFor="cp-fone">WhatsApp com DDD</label><input id="cp-fone" inputMode="tel" value={cliente.telefone} onChange={setC('telefone')} placeholder="53 99999-0000" /></div>
                <div className="nv-field"><label htmlFor="cp-email">E-mail <span className="nv-hint">opcional</span></label><input id="cp-email" inputMode="email" value={cliente.email} onChange={setC('email')} /></div>
              </>
            )}
          </div>
          <span className="nv-hint">
            <button type="button" className="nv-link" onClick={() => setCliente((c) => ({ ...CLIENTE_VAZIO, novo: !c.novo }))}>
              {cliente.novo ? 'Escolher cliente já cadastrado' : 'Cliente novo'}
            </button>
          </span>
        </div>}

        {(!pedido || !pedido.jaTemCardapio) && <div className="nv-card" style={{ display: 'grid', gap: 12 }}>
          <span className="nv-cap">{pedido ? '1. Dieta' : '2. Cardápio'}</span>
          <div className="nv-field">
            <label htmlFor="cp-texto">{pedido ? 'Cole a dieta' : 'Cole o cardápio'} <span className="nv-hint">ou anexe a foto abaixo</span></label>
            <textarea id="cp-texto" rows={7} value={texto} onChange={(e) => setTexto(e.target.value)}
              placeholder={pedido
                ? 'Ex.:\n4x frango 130g, arroz parb 100g, batata doce 80g, legumes peso livre\n4x carne moída 120g, arroz 100g, feijão 80g, brócolis 80g'
                : 'Ex.:\n5x Almoço: 150g frango desfiado, 100g arroz integral, 80g feijão, 80g brócolis\n5x Jantar: 130g carne moída, 120g purê de batata, 80g legumes'} />
          </div>
          <div className="nv-acoes" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <label className="nv-btn sm" style={{ cursor: fotos.length >= MAX_FOTOS ? 'default' : 'pointer', opacity: fotos.length >= MAX_FOTOS ? 0.45 : 1 }}>
                Anexar foto
                <input type="file" accept="image/*" multiple hidden disabled={fotos.length >= MAX_FOTOS} onChange={anexar} />
              </label>
              {fotos.map((f, i) => (
                <span key={i} className="nv-pill mute">
                  {f.nome.length > 22 ? `${f.nome.slice(0, 20)}…` : f.nome}{' '}
                  <button type="button" className="nv-link" aria-label={`Tirar ${f.nome}`} onClick={() => setFotos((l) => l.filter((_, k) => k !== i))}>tirar</button>
                </span>
              ))}
              {!pedido && <>
                <span className="nv-hint">Sem refeição escrita, conta como</span>
                <select value={refeicaoPadrao} onChange={(e) => setRefeicaoPadrao(e.target.value)} style={{ width: 'auto' }} aria-label="Refeição quando o cardápio não diz">
                  <option value="ALMOCO">Almoço</option><option value="JANTAR">Jantar</option>
                </select>
              </>}
            </div>
            <button className="nv-btn pri" disabled={(!texto.trim() && !fotos.length) || ocupado === 'ler'} onClick={ler}>
              {ocupado === 'ler' ? 'Lendo… (até 1 minuto)' : pedido ? 'Ler dieta' : 'Ler cardápio'}
            </button>
          </div>
        </div>}

        {leitura && (
          <div className="nv-card" style={{ display: 'grid', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'baseline' }}>
              <span className="nv-cap">{pedido ? '2.' : '3.'} Conferir {leitura.origem && leitura.origem !== 'leitura' ? `(${leitura.origem})` : ''}</span>
              <span className="nv-hint">
                {leitura.pratos.length} {leitura.pratos.length === 1 ? 'combinação' : 'combinações'}, {total} pratos
                {!pedido && soma.ALMOCO > 0 && soma.JANTAR > 0 ? `: ${soma.ALMOCO} de almoço e ${soma.JANTAR} de jantar` : ''}
              </span>
            </div>
            {pedido && total > 0 && total !== pedido.totalPratos && (
              <div className="nv-msg" style={{ background: 'var(--warn-bg)', color: 'var(--warn)', fontWeight: 500 }}>
                O pedido foi criado com {pedido.totalPratos} pratos e a dieta tem {total}. Ao registrar, o pedido fica com {total}.
              </div>
            )}
            {leitura.avisos?.length > 0 && (
              <div className="nv-msg" style={{ background: 'var(--warn-bg)', color: 'var(--warn)', fontWeight: 500 }}>
                {leitura.avisos.map((a, i) => <div key={i}>{a}</div>)}
              </div>
            )}

            {leitura.pratos.map((p, i) => {
              const faltam = ORDEM.filter((k) => opcoes[k]); // dieta pode ter dois do mesmo grupo (arroz e batata)
              return (
                <div key={i} className="cp-prato">
                  <div className="cp-prato-topo">
                    <b>Prato {i + 1}</b>
                    <label className="cp-mini">Qtd
                      <input inputMode="numeric" value={p.quantidade} onChange={(e) => mudarPrato(i, 'quantidade', e.target.value.replace(/\D/g, ''))} aria-label={`Quantidade do prato ${i + 1}`} />
                    </label>
                    {!pedido && (
                      <select value={p.refeicao} onChange={(e) => mudarPrato(i, 'refeicao', e.target.value)} aria-label={`Refeição do prato ${i + 1}`}>
                        {Object.entries(REFEICAO).map(([v, n]) => <option key={v} value={v}>{n}</option>)}
                      </select>
                    )}
                    <button type="button" className="nv-btn sm" onClick={() => tirarPrato(i)}>Tirar prato</button>
                  </div>
                  {p.itens.map((it, j) => (
                    <div key={j} className={`cp-item ${it.preparoId ? '' : 'falta'}`}>
                      <span className="nv-hint">{NOME_GRUPO[it.chave]}</span>
                      <div>
                        <select value={it.preparoId || ''} onChange={(e) => escolherItem(i, j, e.target.value || null)} aria-label={`${NOME_GRUPO[it.chave]} do prato ${i + 1}`}>
                          <option value="">{it.lido ? `Escolha no lugar de "${it.lido}"` : 'Escolha'}</option>
                          {(opcoes[it.chave] || []).map((f) => (
                            <optgroup key={f.nome} label={f.nome}>
                              {f.opcoes.map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}
                            </optgroup>
                          ))}
                        </select>
                        {it.preparoId && it.lido && <div className="nv-hint" style={{ marginTop: 2 }}>no cardápio: {it.lido}</div>}
                      </div>
                      {it.pesoLivre
                        ? <span className="nv-hint" title={`Conta ${it.gramagem} g no custo e na produção`}>peso livre</span>
                        : (
                          <label className="cp-mini">
                            <input inputMode="numeric" value={it.gramagem ?? ''} onChange={(e) => mudarItem(i, j, 'gramagem', e.target.value === '' ? null : Number(e.target.value.replace(/\D/g, '')))} aria-label={`Gramagem de ${NOME_GRUPO[it.chave]} do prato ${i + 1}`} />g
                          </label>
                        )}
                      <button type="button" className="nv-link" onClick={() => tirarItem(i, j)}>tirar</button>
                    </div>
                  ))}
                  {faltam.length > 0 && (
                    <select value="" onChange={(e) => e.target.value && adicionarItem(i, e.target.value)} style={{ width: 'auto', justifySelf: 'start' }} aria-label={`Adicionar item ao prato ${i + 1}`}>
                      <option value="">+ Adicionar item</option>
                      {faltam.map((k) => <option key={k} value={k}>{NOME_GRUPO[k]}</option>)}
                    </select>
                  )}
                </div>
              );
            })}

            <div className="nv-field">
              <label htmlFor="cp-obs">Observações <span className="nv-hint">opcional, vai junto no pedido</span></label>
              <textarea id="cp-obs" rows={2} value={observacoes} onChange={(e) => setObservacoes(e.target.value)} />
            </div>
            <div className="nv-acoes" style={{ justifyContent: 'space-between' }}>
              <span className="nv-hint">{porqueNao}</span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="nv-btn" onClick={() => setLeitura(null)}>Descartar</button>
                <button className="nv-btn pri" disabled={Boolean(porqueNao) || ocupado === 'criar'} onClick={criar}>
                  {ocupado === 'criar' ? (pedido ? 'Registrando…' : 'Criando…') : pedido ? 'Registrar cardápio' : 'Criar pedido'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
