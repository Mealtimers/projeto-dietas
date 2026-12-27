import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { linkPublicoApi, linksApi } from '../../services/api';
import { isAuthenticated } from '../../auth';
import { Aviso, Icone, REFEICAO } from '../../components/ui';
import '../../styles/novo.css';

// Link em que o cliente monta o próprio cardápio (público, pensado para o celular).
// O servidor é quem valida: aqui a tela só ajuda a pessoa a não errar.

const LIMITE_LISTA_DIRETA = 14; // acima disso o grupo abre por família
const TAMANHO_DO_LOTE_SUGERIDO = 5;
const soNumero = (v) => String(v).replace(/\D/g, '').slice(0, 3);
const descreve = (i) => (i.pesoLivre || !(i.gramagem > 0) ? i.nome : `${i.nome} ${i.gramagem} g`);
// Assinatura do cardápio: diz se a troca mudou alguma coisa (não deixa salvar o que está igual).
const assinar = (pratos, obs) => JSON.stringify([pratos.map((p) => [p.quantidade, p.itens.map((i) => [i.preparoId, i.gramagem])]), (obs || '').trim()]);

// Rascunho: o cliente fecha o link, volta amanhã e continua de onde parou (fica só no aparelho dele).
const chaveRascunho = (token) => `dietas_rascunho_${token}`;
const lerRascunho = (token) => { try { return JSON.parse(localStorage.getItem(chaveRascunho(token))); } catch { return null; } };
const guardarRascunho = (token, dados) => { try { if (dados) localStorage.setItem(chaveRascunho(token), JSON.stringify(dados)); else localStorage.removeItem(chaveRascunho(token)); } catch { /* sem armazenamento */ } };

function ListaDePratos({ pratos, acoes }) {
  return (
    <div className="nv-card" style={{ marginTop: 16, padding: '2px 16px' }}>
      {pratos.map((p, i) => (
        <div className="lk-item" key={p.id ?? i}>
          <b>{p.quantidade}×</b>
          <div>
            {p.codigo && <span className="nv-cod">{p.codigo}</span>}<strong>{descreve(p.itens[0])}</strong>
            {p.itens.length > 1 && <small>{p.itens.slice(1).map(descreve).join(', ')}</small>}
          </div>
          {acoes && <span className="lk-acoes">{acoes(p)}</span>}
        </div>
      ))}
    </div>
  );
}

// Depois de enviar, o mesmo link mostra o que foi pedido e em que passo está.
function Enviado({ dados, pratos }) {
  const passos = [['recebido', 'Recebido'], ['em_producao', 'Em produção'], ['entregue', 'Entregue']];
  const passo = dados.passo || 'recebido';
  const onde = passos.findIndex(([c]) => c === passo);
  if (passo === 'cancelado') return <Centro titulo="Este pedido foi cancelado" texto="Fale com quem te atendeu na Meal Time para fazer outro." />;
  return (
    <div className="nv lk" style={{ paddingBottom: 40 }}>
      <div className="lk-wrap lk-tela">
        <div className="lk-fim" style={{ marginTop: 26 }}><Icone nome="certo" tam={34} /></div>
        <h1 tabIndex={-1}>{passo === 'recebido' ? 'Recebemos o seu cardápio' : passo === 'em_producao' ? 'Seu pedido está na cozinha' : 'Pedido entregue'}</h1>
        {passo === 'recebido' && <p className="lk-sub">Agora a equipe te chama no WhatsApp para combinar o valor.</p>}
        <ol className="lk-anda">{passos.map(([c, n], i) => <li key={c} className={i <= onde ? 'sim' : ''} aria-current={i === onde ? 'step' : undefined}>{n}</li>)}</ol>
        {dados.proximo && <a className="lk-cta" style={{ display: 'grid', placeItems: 'center', textDecoration: 'none', color: '#fff' }} href={`/monte/${dados.proximo.token}`}>Montar o {REFEICAO[dados.proximo.tipoRefeicao]}, {dados.proximo.totalPratos} pratos</a>}
        <h2 style={{ marginTop: 24 }}>{dados.totalPratos} pratos de {REFEICAO[dados.tipoRefeicao]}</h2>
        <ListaDePratos pratos={dados.pratos?.length ? dados.pratos : pratos} />
      </div>
    </div>
  );
}

function Centro({ titulo, texto }) {
  return (
    <div className="nv lk">
      <div className="lk-wrap lk-centro">
        <div className="lk-marca">Meal Time <i>Dietas</i></div>
        <h1 style={{ marginTop: 18 }}>{titulo}</h1>
        <p className="lk-sub">{texto}</p>
      </div>
    </div>
  );
}

export default function MonteCardapioPage() {
  const { token, pedidoId } = useParams();
  // Troca: a equipe abre o cardápio que o cliente já mandou para trocar um sabor (rota /trocar/:pedidoId).
  const troca = Boolean(pedidoId);
  // Quando é a equipe montando pelo cliente (aberto pela tela de Pedidos), mudam só os textos.
  // Vale só para quem está logado: o cliente que puser ?equipe=1 no endereço vê a tela dele.
  const equipe = troca || (new URLSearchParams(window.location.search).get('equipe') === '1' && isAuthenticated());
  const [dados, setDados]   = useState(null);
  const [falha, setFalha]   = useState(null);
  const [tela, setTela]     = useState('montar');      // montar | revisar | enviado
  const [pratos, setPratos] = useState([]);            // [{ id, quantidade, itens: [{ chave, preparoId, nome, gramagem }] }]
  const [escolha, setEscolha] = useState({});          // chave -> preparoId
  const [gramas, setGramas]   = useState({});          // chave -> gramagem
  const [familia, setFamilia] = useState({});          // chave -> família aberta (só nos grupos grandes)
  const [qtd, setQtd]       = useState(1);
  const [obs, setObs]       = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erroEnvio, setErroEnvio] = useState(null);
  const [rodada, setRodada] = useState(0);             // muda a cada sugestão, para variar as combinações
  const [recusados, setRecusados] = useState([]);      // proteínas que o cliente tirou: a sugestão não traz de volta
  const [editando, setEditando] = useState(null);      // id do prato que está sendo trocado
  const editandoRef = useRef(null);
  const [original, setOriginal] = useState('');        // troca: como o cardápio estava, para saber se algo mudou
  const [porProteina, setPorProteina] = useState({});  // família da proteína -> { pratos, variacoes } (equipe)
  const [aberta, setAberta] = useState('proteina');    // qual parte do prato está aberta
  const [comecou, setComecou] = useState(false);       // cliente: já escolheu montar prato a prato
  const [aviso, setAviso] = useState(null);
  const [modo, setModo] = useState('prato');           // equipe: prato | proteina

  // Voltar do celular: volta UMA tela, nunca sai do link. A base é a montagem (na troca, a revisão).
  const base = troca ? 'revisar' : 'montar';
  const telaRef = useRef(tela); telaRef.current = tela;
  const irPara = (nova) => {
    if (nova !== base || editandoRef.current) {
      const marca = nova === 'montar' ? 'editar' : nova;
      if (window.history.state?.lk !== marca) window.history.pushState({ ...window.history.state, lk: marca }, '');
    }
    setTela(nova);
    setAviso(null);
    window.scrollTo({ top: 0 });
  };
  const voltar = () => window.history.back();
  useEffect(() => {
    const aoVoltar = (e) => {
      if (telaRef.current === 'enviado') return;
      const lk = e.state?.lk;
      editandoRef.current = null; setEditando(null); setEscolha({});
      setTela(lk === 'revisar' ? 'revisar' : base);
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('popstate', aoVoltar);
    return () => window.removeEventListener('popstate', aoVoltar);
  }, []);

  useEffect(() => {
    const carregar = troca ? linksApi.cardapio(pedidoId) : equipe ? linksApi.montar(token) : linkPublicoApi.abrir(token);
    carregar
      .then((res) => {
        setDados(res.data);
        const g = {};
        (res.data.grupos || []).forEach((grupo) => { g[grupo.chave] = grupo.padrao; });
        setGramas(g);
        setQtd(Math.min(5, res.data.totalPratos || 1));
        if (troca) {
          const atuais = (res.data.pratos || []).map((p, i) => ({ id: i + 1, ...p }));
          setPratos(atuais);
          setOriginal(assinar(atuais, res.data.observacoes || ''));
          setObs(res.data.observacoes || '');
          setTela('revisar');
        } else if (res.data.situacao === 'aberto') {
          const guardado = lerRascunho(token);
          const existe = new Set(res.data.grupos.flatMap((x) => x.familias.flatMap((y) => y.opcoes.map((o) => o.id))));
          const bons = (guardado?.pratos || []).filter((p) => p.itens?.length && p.itens.every((i) => existe.has(i.preparoId)));
          const soma = bons.reduce((s, p) => s + p.quantidade, 0);
          if (bons.length && soma <= res.data.totalPratos) {
            setPratos(bons); setObs(guardado.obs || ''); setComecou(true);
            setQtd(Math.max(Math.min(5, res.data.totalPratos - soma), 1));
            setAviso({ texto: 'Guardamos o que você já tinha montado.' });
          }
        }
      })
      .catch((err) => setFalha(err.response?.data?.error || (troca ? 'Não consegui abrir o pedido.' : 'Não consegui abrir o link. Confira a internet e tente de novo.')));
  }, [token, pedidoId]);

  useEffect(() => {
    if (troca || dados?.situacao !== 'aberto' || tela === 'enviado') return;
    guardarRascunho(token, pratos.length ? { pratos, obs } : null);
  }, [pratos, obs, dados, tela]);

  const grupos  = dados?.grupos || [];
  const total   = dados?.totalPratos || 0;
  // o prato que está sendo trocado sai da conta até voltar
  const montados = pratos.filter((p) => p.id !== editando).reduce((s, p) => s + p.quantidade, 0);
  const faltam  = Math.max(total - montados, 0);

  const nomePorId = useMemo(() => {
    const m = new Map();
    grupos.forEach((g) => g.familias.forEach((f) => f.opcoes.forEach((o) => m.set(o.id, o.nome))));
    return m;
  }, [grupos]);
  // Mix de legumes "peso livre" (só a equipe vê): id -> gramagem que conta no custo e na produção
  const livrePorId = useMemo(() => {
    const m = new Map();
    grupos.forEach((g) => g.familias.forEach((f) => f.opcoes.forEach((o) => { if (o.pesoLivre) m.set(o.id, o.gramagem); })));
    return m;
  }, [grupos]);

  if (falha) return <Centro titulo={troca ? 'Pedido indisponível' : 'Link indisponível'} texto={falha} />;
  if (!dados) return <Centro titulo={troca ? 'Abrindo o pedido' : 'Abrindo o seu cardápio'} texto="Só um instante." />;
  if (dados.situacao === 'expirado') return <Centro titulo="Este link venceu" texto="Peça um novo para quem te atendeu na Meal Time." />;
  if (troca && tela === 'enviado')
    return (
      <Centro
        titulo="Troca salva"
        texto={dados.emProducao
          ? 'O somatório da fábrica já foi atualizado com a troca. Pode fechar esta aba.'
          : 'Pode fechar esta aba. O pedido continua em Para confirmar, com o custo já refeito.'}
      />
    );
  if (dados.situacao === 'enviado' || tela === 'enviado')
    return equipe
      ? <Centro titulo="Cardápio registrado" texto="Pode fechar esta aba. O pedido está em Para confirmar, na tela de Pedidos." />
      : <Enviado dados={dados} pratos={pratos} />;

  const obrigatorioFaltando = grupos.find((g) => g.obrigatorio && !escolha[g.chave]);
  const porque = faltam === 0
    ? (troca ? 'Todos os pratos já estão no pedido. Para mudar um, toque em Trocar.' : 'Você já montou todos os pratos combinados.')
    : obrigatorioFaltando ? `Escolha a ${obrigatorioFaltando.titulo.toLowerCase()} para continuar.` : '';

  const adicionar = () => {
    const itens = grupos
      .filter((g) => escolha[g.chave])
      .map((g) => (livrePorId.has(escolha[g.chave])
        ? { chave: g.chave, preparoId: escolha[g.chave], nome: nomePorId.get(escolha[g.chave]), gramagem: livrePorId.get(escolha[g.chave]), pesoLivre: true }
        : { chave: g.chave, preparoId: escolha[g.chave], nome: nomePorId.get(escolha[g.chave]), gramagem: gramas[g.chave] }));
    const antes = pratos.find((p) => p.id === editando);
    // Prato da dieta com dois do mesmo grupo (arroz e batata): a troca mexe no primeiro e o segundo fica.
    if (antes) {
      const vistos = new Set();
      for (const i of antes.itens) { if (vistos.has(i.chave)) itens.push(i); vistos.add(i.chave); }
      const ordem = grupos.map((g) => g.chave);
      itens.sort((a, b) => ordem.indexOf(a.chave) - ordem.indexOf(b.chave));
    }
    const prato = { id: editando || Date.now(), codigo: antes?.codigo, quantidade: Math.min(qtd, faltam), itens };
    // trocado volta para o mesmo lugar da lista (a posição dá o número do código)
    const novos = editando ? pratos.map((p) => (p.id === editando ? prato : p)) : [...pratos, prato];
    const resta = total - novos.reduce((s, p) => s + p.quantidade, 0);
    setPratos(novos);
    setEscolha({});                       // a gramagem escolhida fica, para o próximo prato
    setQtd(Math.max(Math.min(5, resta), 1));
    setAberta('proteina');
    if (editando) { voltar(); return; }     // volta para a revisão, de onde a troca saiu
    if (resta <= 0) irPara('revisar');
    else { setAviso({ texto: `${prato.quantidade} ${prato.quantidade === 1 ? 'prato adicionado' : 'pratos adicionados'}. Faltam ${resta}.` }); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  };

  // Trocar: abre o prato na montagem já marcado, para mudar só o que o cliente pediu.
  const trocar = (p) => {
    setEditando(p.id); editandoRef.current = p.id; setAberta(null);
    setEscolha(Object.fromEntries([...p.itens].reverse().map((i) => [i.chave, i.preparoId])));
    setGramas((g) => ({ ...g, ...Object.fromEntries([...p.itens].reverse().filter((i) => !i.pesoLivre).map((i) => [i.chave, i.gramagem])) }));
    setFamilia((f) => {
      const x = { ...f };
      for (const i of [...p.itens].reverse()) { // com dois do mesmo grupo, vale o primeiro
        const fam = grupos.find((g) => g.chave === i.chave)?.familias.find((ff) => ff.opcoes.some((o) => o.id === i.preparoId));
        if (fam) x[i.chave] = fam.nome;
      }
      return x;
    });
    setQtd(p.quantidade);
    irPara('montar');
  };

  const tirar = (id) => {
    const saiu = pratos.find((p) => p.id === id);
    if (saiu) setRecusados((r) => [...r, saiu.itens[0].preparoId]);
    const novos = pratos.filter((p) => p.id !== id);
    setPratos(novos);
    setQtd(Math.max(Math.min(5, total - novos.reduce((s, p) => s + p.quantidade, 0)), 1));
    const antes = pratos;
    setAviso({ texto: 'Prato retirado.', desfazer: () => { setPratos(antes); setRecusados((r) => r.slice(0, -1)); } });
  };

  const enviar = async () => {
    setEnviando(true); setErroEnvio(null);
    try {
      const corpo = {
        pratos: pratos.map((p) => ({ quantidade: p.quantidade, itens: p.itens.map((i) => ({ preparoId: i.preparoId, gramagem: i.gramagem })) })),
        observacoes: obs,
      };
      if (troca) await linksApi.trocarCardapio(pedidoId, corpo);
      else if (equipe) await linksApi.registrar(token, corpo);
      else {
        await linkPublicoApi.enviar(token, corpo);
        // busca de novo para saber se falta montar a outra refeição; se falhar, segue com o que tem
        await linkPublicoApi.abrir(token).then((r) => setDados(r.data)).catch(() => {});
      }
      guardarRascunho(token, null);
      setAviso(null);
      setTela('enviado');
      window.scrollTo({ top: 0 });
    } catch (err) {
      setErroEnvio(err.response?.data?.error || (troca ? 'Não consegui salvar a troca. Tente de novo.' : 'Não consegui enviar. Confira a internet e tente de novo.'));
    } finally {
      setEnviando(false);
    }
  };

  // Montar por proteína (15/12/2026, pedido da Thaís): a equipe diz quantos pratos de
  // cada proteína e em quantas variações; cada variação leva um preparo diferente da
  // família (os que mais saem primeiro) e acompanhamentos que vão girando.
  const familiasProteina = grupos.find((g) => g.chave === 'proteina')?.familias.filter((f) => f.nome !== 'Outros') || [];
  const linhasProteina = familiasProteina
    .map((f) => {
      const pr = Number(porProteina[f.nome]?.pratos) || 0;
      const v = Number(porProteina[f.nome]?.variacoes) || 0;
      return { familia: f, pratos: pr, variacoes: Math.min(Math.max(v || 1, 1), pr || 1) };
    })
    .filter((l) => l.pratos > 0);
  const somaProteina = linhasProteina.reduce((s, l) => s + l.pratos, 0);
  const porqueProteina = somaProteina === 0 ? 'Diga quantos pratos de cada proteína.'
    : somaProteina > faltam ? `Passou ${somaProteina - faltam} do total: ${faltam === total ? `são ${total} pratos` : `faltam ${faltam}`}.`
    : '';
  const mudarProteina = (nome, campo, valor) => setPorProteina((x) => {
    const atual = { pratos: '', variacoes: '', ...x[nome], [campo]: soNumero(valor) };
    // variações acompanham os pratos até a pessoa mexer nelas: uma a cada 5 pratos
    if (campo === 'pratos' && !x[nome]?.mexeuVariacoes) atual.variacoes = atual.pratos ? String(Math.max(1, Math.round(Number(atual.pratos) / 5))) : '';
    if (campo === 'variacoes') atual.mexeuVariacoes = true;
    return { ...x, [nome]: atual };
  });
  const gerarPorProteina = () => {
    if (porqueProteina) return;
    const naOrdem = ordem.proteina || [];
    const acompanhamentos = grupos.filter((g) => g.chave !== 'proteina' && (ordem[g.chave] || []).length > 0);
    let giro = rodada;                                   // cada variação puxa o próximo acompanhamento
    const novos = [];
    for (const l of linhasProteina) {
      const ops = l.familia.opcoes.map((o) => o.id);
      const preferidos = [...ops].sort((a, b) => {
        const ia = naOrdem.indexOf(a), ib = naOrdem.indexOf(b);
        return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
      });
      const aceitos = preferidos.filter((id) => !recusados.includes(id));
      const lista = aceitos.length > 0 ? aceitos : preferidos;
      const base = Math.floor(l.pratos / l.variacoes), sobra = l.pratos % l.variacoes;
      for (let i = 0; i < l.variacoes; i++) {
        const proteinaId = lista[i % lista.length];
        const g0 = grupos.find((g) => g.chave === 'proteina');
        const itens = [{ chave: 'proteina', preparoId: proteinaId, nome: nomePorId.get(proteinaId), gramagem: gramas.proteina ?? g0.padrao }];
        for (const g of acompanhamentos) {
          const id = ordem[g.chave][giro % ordem[g.chave].length];
          itens.push({ chave: g.chave, preparoId: id, nome: nomePorId.get(id), gramagem: gramas[g.chave] ?? g.padrao });
        }
        giro += 1;
        const assinatura = itens.map((x) => x.preparoId).join('|');
        const quantidade = base + (i < sobra ? 1 : 0);
        const igual = novos.find((n) => n.assinatura === assinatura);
        if (igual) igual.quantidade += quantidade;
        else novos.push({ id: Date.now() + novos.length, quantidade, itens, assinatura });
      }
    }
    setPratos([...pratos, ...novos.map(({ assinatura, ...p }) => p)]);
    setRodada(giro);
    setPorProteina({});
    setEscolha({});
    irPara('revisar');
  };

  // Sugestão: fecha os pratos que faltam com os preparos que mais saem, em lotes de 5,
  // um preparo diferente por lote. O cliente tira o que não quiser.
  const ordem = dados.sugestao || {};
  const podeSugerir = faltam > 0 && (ordem.proteina || []).length > 0;
  const sugerir = () => {
    const nLotes = Math.max(1, Math.round(faltam / TAMANHO_DO_LOTE_SUGERIDO));
    const base = Math.floor(faltam / nLotes), sobra = faltam % nLotes;
    const jaNoPedido = new Set(pratos.flatMap((p) => p.itens.map((x) => x.preparoId)));
    const novos = [];
    for (let i = 0; i < nLotes; i++) {
      const itens = grupos
        .filter((g) => (ordem[g.chave] || []).length > 0)
        .map((g) => {
          // primeiro o que o cliente ainda não tem no pedido; se já tem de tudo, roda a lista inteira
          const aceitos = ordem[g.chave].filter((id) => !recusados.includes(id));
          const todos = aceitos.length > 0 ? aceitos : ordem[g.chave];
          const ineditos = todos.filter((id) => !jaNoPedido.has(id));
          const lista = ineditos.length > 0 ? ineditos : todos;
          const preparoId = lista[(i + (ineditos.length > 0 ? 0 : rodada)) % lista.length];
          return { chave: g.chave, preparoId, nome: nomePorId.get(preparoId), gramagem: gramas[g.chave] ?? g.padrao };
        });
      const assinatura = itens.map((x) => x.preparoId).join('|');
      const quantidade = base + (i < sobra ? 1 : 0);
      const igual = novos.find((n) => n.assinatura === assinatura);
      if (igual) igual.quantidade += quantidade;            // mesma combinação: soma em vez de duplicar a linha
      else novos.push({ id: Date.now() + i, quantidade, itens, assinatura });
    }
    setPratos([...pratos, ...novos.map(({ assinatura, ...p }) => p)]);
    setRodada((r) => r + 1);
    setEscolha({});
    irPara('revisar');
  };

  const plural = (n) => `${n} ${n === 1 ? 'prato' : 'pratos'}`;
  const marca = <div className="lk-marca">Meal Time <i>Dietas</i></div>;

  // ── Revisão ────────────────────────────────────────────────────────────────
  if (tela === 'revisar') {
    const semMudanca = troca && assinar(pratos, obs) === original;
    return (
      <div className="nv lk" style={{ paddingBottom: 90 }}>
        <div className="lk-wrap lk-tela" key="revisar">
          {marca}
          <h1>{troca ? `Trocar sabores de ${dados.cliente}` : faltam > 0 ? `Faltam ${plural(faltam)}` : equipe ? `Cardápio de ${dados.cliente}` : 'Confira o seu pedido'}</h1>
          <p className="lk-sub">{montados} de {total} pratos de {REFEICAO[dados.tipoRefeicao] || 'refeição'}{troca && '. Toque em Trocar no prato que o cliente quer mudar'}.</p>
          {troca && dados.emProducao && <div className="lk-recado">Este pedido já está na fábrica. Se a cozinha já juntou ele na produção do dia, avise da troca.</div>}

          {pratos.length > 0 && <ListaDePratos pratos={pratos} acoes={(p) => <><button className="lk-tirar" onClick={() => trocar(p)}>Trocar</button><button className="lk-tirar" onClick={() => tirar(p.id)}>Tirar</button></>} />}

          {faltam > 0 && <>
            {podeSugerir && <button className="lk-cta" onClick={sugerir}>Completar com sugestão</button>}
            <button className="lk-cta sec" onClick={() => { setComecou(true); setAberta('proteina'); if (troca) irPara('montar'); else voltar(); }}>Montar {faltam === 1 ? 'o que falta' : `os ${faltam} que faltam`}</button>
          </>}

          {(faltam === 0 || troca) && (
            <div className="nv-field" style={{ marginTop: 20 }}>
              <label htmlFor="lk-obs">Alguma observação? <span className="nv-hint">opcional</span></label>
              <textarea id="lk-obs" rows={2} maxLength={1000} placeholder="Ex.: sem cebola no frango" value={obs} onChange={(e) => setObs(e.target.value)} />
            </div>
          )}
          {erroEnvio && <div className="nv-msg err" role="alert" style={{ marginTop: 14 }}>{erroEnvio}</div>}
          {faltam === 0 && <>
            <button className="lk-cta" onClick={enviar} disabled={enviando || pratos.length === 0 || semMudanca}>
              {enviando ? (troca ? 'Salvando…' : 'Enviando…') : semMudanca ? 'Nada mudou ainda' : troca ? 'Salvar troca' : equipe ? 'Registrar cardápio' : 'Enviar pedido'}
            </button>
            {!troca && !equipe && <div className="lk-porque">O valor você combina no WhatsApp, antes de produzir.</div>}
          </>}
        </div>
        <Aviso aviso={aviso} aoFechar={() => setAviso(null)} />
      </div>
    );
  }

  // ── Montagem ───────────────────────────────────────────────────────────────
  // Uma parte do prato aberta por vez: escolheu, ela fecha com a resposta e a próxima abre.
  const escolher = (chave, id) => {
    setEscolha((e) => ({ ...e, [chave]: id }));
    const i = grupos.findIndex((g) => g.chave === chave);
    const prox = editando ? null : grupos.slice(i + 1).find((g) => escolha[g.chave] === undefined);
    setAberta(prox ? prox.chave : null);
    setTimeout(() => document.getElementById(prox ? `sec-${prox.chave}` : 'sec-qtd')?.scrollIntoView({ behavior: 'smooth', block: prox ? 'start' : 'center' }), 60);
  };
  const emEdicao = pratos.find((p) => p.id === editando);
  const inicioCliente = !equipe && !comecou && !editando && pratos.length === 0;
  const montando = (faltam > 0 || editando) && !inicioCliente && (modo === 'prato' || editando || !equipe);

  const secao = (g) => {
    const id = escolha[g.chave];
    const estaAberta = aberta === g.chave;
    const todas = g.familias.flatMap((f) => f.opcoes);
    const grande = todas.length > LIMITE_LISTA_DIRETA;
    const fam = grande ? g.familias.find((f) => f.nome === familia[g.chave]) || g.familias[0] : null;
    const livre = id && livrePorId.has(id);
    return (
      <section className={`lk-sec${estaAberta ? ' aberta' : ''}`} id={`sec-${g.chave}`} key={g.chave}>
        <button className="lk-sec-topo" aria-expanded={estaAberta} onClick={() => setAberta(estaAberta ? null : g.chave)}>
          <span>{id !== undefined && <small>{g.titulo}</small>}<b>{id ? nomePorId.get(id) : id === null ? `Sem ${g.titulo.toLowerCase()}` : g.titulo}</b></span>
          <span className={`marca${id !== undefined ? ' sim' : ''}`}><Icone nome="certo" tam={16} /></span>
        </button>
        {estaAberta && (
          <div className="lk-sec-corpo">
            {grande && <div className="lk-fams">{g.familias.map((f) => <button key={f.nome} className="lk-g" aria-pressed={fam.nome === f.nome} onClick={() => setFamilia((x) => ({ ...x, [g.chave]: f.nome }))}>{f.nome}</button>)}</div>}
            <div className="lk-ops">
              {(grande ? fam.opcoes : todas).map((o) => <button key={o.id} className="lk-op" aria-pressed={id === o.id} onClick={() => escolher(g.chave, o.id)}>{o.nome}</button>)}
              {!g.obrigatorio && <button className="lk-op nada" aria-pressed={id === null} onClick={() => escolher(g.chave, null)}>Sem {g.titulo.toLowerCase()}</button>}
            </div>
          </div>
        )}
        {!estaAberta && livre && <div className="lk-gramas nv-hint">A cozinha põe à vontade. Conta {livrePorId.get(id)} g no custo.</div>}
        {!estaAberta && id && !livre && g.gramagens.filter((x) => x > 0).length > 1 && (
          <div className="lk-gramas" role="group" aria-label={`Quantidade de ${nomePorId.get(id)}`}>
            {g.gramagens.map((gr) => <button key={gr} className="lk-g" aria-pressed={gramas[g.chave] === gr} onClick={() => setGramas((x) => ({ ...x, [g.chave]: gr }))}>{gr} g</button>)}
          </div>
        )}
      </section>
    );
  };

  return (
    <div className="nv lk">
      <div className="lk-wrap lk-tela" key={editando ? 'editar' : inicioCliente ? 'inicio' : 'montar'}>
        {marca}
        <h1>{editando ? 'Trocar prato' : equipe ? `Cardápio de ${dados.cliente || 'cliente'}` : inicioCliente ? `${dados.cliente ? `${dados.cliente}, m` : 'M'}onte seu cardápio` : pratos.length ? 'Próximo prato' : 'Primeiro prato'}</h1>
        <p className="lk-sub">
          {editando ? `${emEdicao?.quantidade}× ${descreve(emEdicao?.itens[0] || {})}. Toque no que quer mudar.`
            : inicioCliente || equipe ? `São ${total} pratos de ${REFEICAO[dados.tipoRefeicao] || 'refeição'}.`
            : 'Escolha o que vai no prato. Depois diga quantos iguais você quer.'}
        </p>
        {dados.recado && inicioCliente && <div className="lk-recado">{dados.recado}</div>}

        {inicioCliente && (
          <div className="lk-caminhos">
            {podeSugerir && <button className="lk-caminho pri" onClick={sugerir}><b>Quero uma sugestão</b><span>Vem pronto com os pratos que mais saem. Você troca o que quiser.</span><Icone nome="seta" /></button>}
            <button className="lk-caminho" onClick={() => setComecou(true)}><b>Quero escolher prato por prato</b><span>Você decide a proteína e os acompanhamentos.</span><Icone nome="seta" /></button>
          </div>
        )}

        {equipe && !troca && !editando && faltam > 0 && (
          <div className="nv-acoes" style={{ justifyContent: 'space-between', margin: '18px 0 4px' }}>
            {familiasProteina.length > 0 && <div className="nv-seg"><button aria-pressed={modo === 'prato'} onClick={() => setModo('prato')}>Prato a prato</button><button aria-pressed={modo === 'proteina'} onClick={() => setModo('proteina')}>Por proteína</button></div>}
            {montados === 0 && <a className="nv-btn" href={`/cardapio-pronto?pedido=${token}`}>Colar a dieta</a>}
          </div>
        )}

        {equipe && !troca && !editando && modo === 'proteina' && faltam > 0 && (
          <div className="nv-card nv-entra" style={{ display: 'grid', gap: 12, marginTop: 10 }}>
            <div className="lk-porprot">
              <span className="nv-hint">Proteína</span><span className="nv-hint">Pratos</span><span className="nv-hint">Variações</span>
              {familiasProteina.map((f) => (
                <div key={f.nome} style={{ display: 'contents' }}>
                  <span>{f.nome} <small className="nv-hint">({f.opcoes.length})</small></span>
                  <input inputMode="numeric" aria-label={`Pratos de ${f.nome}`} value={porProteina[f.nome]?.pratos || ''} onChange={(e) => mudarProteina(f.nome, 'pratos', e.target.value)} placeholder="0" />
                  <input inputMode="numeric" aria-label={`Variações de ${f.nome}`} value={porProteina[f.nome]?.variacoes || ''} onChange={(e) => mudarProteina(f.nome, 'variacoes', e.target.value)} placeholder="-" disabled={!porProteina[f.nome]?.pratos} />
                </div>
              ))}
            </div>
            <button className="lk-cta" style={{ marginTop: 0 }} onClick={gerarPorProteina} disabled={Boolean(porqueProteina)}>Gerar sugestão</button>
            <div className="lk-porque" style={{ marginTop: 0 }}>{porqueProteina || (somaProteina < faltam ? `${somaProteina} pratos. Os outros ${faltam - somaProteina} você monta depois.` : `${somaProteina} pratos, fecha o pedido.`)}</div>
          </div>
        )}

        {faltam === 0 && !editando && <button className="lk-cta" onClick={() => irPara('revisar')}>Conferir os {total} pratos</button>}

        {montando && <div style={{ marginTop: 18 }}>{grupos.map(secao)}</div>}
        {montando && (
          <section className="lk-sec" id="sec-qtd" style={{ padding: 16 }}>
            <div className="lk-qtd-pe">
              <div><b style={{ fontSize: 16 }}>Quantos iguais?</b><div className="nv-hint">{editando ? `Até ${faltam}` : `Faltam ${faltam} no pedido`}</div></div>
              <div className="lk-step">
                <button aria-label="Um a menos" onClick={() => setQtd((q) => Math.max(q - 1, 1))} disabled={qtd <= 1}>−</button>
                <span aria-live="polite">{Math.min(qtd, Math.max(faltam, 1))}</span>
                <button aria-label="Um a mais" onClick={() => setQtd((q) => Math.min(q + 1, faltam))} disabled={qtd >= faltam}>+</button>
              </div>
            </div>
            <button className="lk-cta" onClick={adicionar} disabled={Boolean(porque)}>{porque ? porque.replace(' para continuar.', '') : editando ? 'Salvar este prato' : `Adicionar ${plural(Math.min(qtd, Math.max(faltam, 1)))}`}</button>
          </section>
        )}
        {editando && <button className="lk-cta sec" onClick={voltar}>Deixar como estava</button>}
      </div>

      {!inicioCliente && !editando && (
        <div className="lk-barra">
          <div className="trilho" style={{ maxWidth: 'none', padding: 0, margin: 0, display: 'block' }}><i style={{ transform: `scaleX(${total ? montados / total : 0})` }} /></div>
          <div><b>{montados} de {total} pratos</b><button onClick={() => irPara('revisar')} disabled={pratos.length === 0}>Ver pedido</button></div>
        </div>
      )}
      <Aviso aviso={aviso} aoFechar={() => setAviso(null)} />
    </div>
  );
}
