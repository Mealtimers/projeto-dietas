import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { linkPublicoApi, linksApi } from '../../services/api';
import '../../styles/novo.css';

// Link em que o cliente monta o próprio cardápio (público, pensado para o celular).
// O servidor é quem valida: aqui a tela só ajuda a pessoa a não errar.

const REFEICAO = { ALMOCO: 'almoço', JANTAR: 'jantar' };
const LIMITE_LISTA_DIRETA = 14; // acima disso o grupo abre por família
const TAMANHO_DO_LOTE_SUGERIDO = 5;
const soNumero = (v) => String(v).replace(/\D/g, '').slice(0, 3);
const descreve = (i) => (i.pesoLivre || !(i.gramagem > 0) ? i.nome : `${i.nome} ${i.gramagem} g`);
// Assinatura do cardápio: diz se a troca mudou alguma coisa (não deixa salvar o que está igual).
const assinar = (pratos, obs) => JSON.stringify([pratos.map((p) => [p.quantidade, p.itens.map((i) => [i.preparoId, i.gramagem])]), (obs || '').trim()]);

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
  const equipe = troca || new URLSearchParams(window.location.search).get('equipe') === '1';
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
  const [original, setOriginal] = useState('');        // troca: como o cardápio estava, para saber se algo mudou
  const [porProteina, setPorProteina] = useState({});  // família da proteína -> { pratos, variacoes } (equipe)

  useEffect(() => {
    const carregar = troca ? linksApi.cardapio(pedidoId) : linkPublicoApi.abrir(token, equipe);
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
        }
      })
      .catch((err) => setFalha(err.response?.data?.error || (troca ? 'Não consegui abrir o pedido.' : 'Não consegui abrir o link. Confira a internet e tente de novo.')));
  }, [token, pedidoId]);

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
      : <Centro titulo="Pedido enviado" texto="Recebemos o seu cardápio. A equipe confirma o valor pelo WhatsApp antes de produzir." />;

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
    if (resta <= 0 || editando) setTela('revisar');
    setEditando(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Trocar: abre o prato na montagem já marcado, para mudar só o que o cliente pediu.
  const trocar = (p) => {
    setEditando(p.id);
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
    setTela('montar');
    window.scrollTo({ top: 0 });
  };
  const desistirDaTroca = () => { setEditando(null); setEscolha({}); setTela('revisar'); };

  const tirar = (id) => {
    const saiu = pratos.find((p) => p.id === id);
    if (saiu) setRecusados((r) => [...r, saiu.itens[0].preparoId]);
    const novos = pratos.filter((p) => p.id !== id);
    setPratos(novos);
    setQtd(Math.max(Math.min(5, total - novos.reduce((s, p) => s + p.quantidade, 0)), 1));
  };

  const enviar = async () => {
    setEnviando(true); setErroEnvio(null);
    try {
      const corpo = {
        pratos: pratos.map((p) => ({ quantidade: p.quantidade, itens: p.itens.map((i) => ({ preparoId: i.preparoId, gramagem: i.gramagem })) })),
        observacoes: obs,
      };
      if (troca) await linksApi.trocarCardapio(pedidoId, corpo);
      else await linkPublicoApi.enviar(token, corpo);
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
    setTela('revisar');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const resumoItens = (itens) => itens.slice(1).map(descreve).join(', ');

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
    setTela('revisar');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // ── Revisão ────────────────────────────────────────────────────────────────
  if (tela === 'revisar') {
    const semMudanca = troca && assinar(pratos, obs) === original;
    return (
      <div className="nv lk" style={{ paddingBottom: 40 }}>
        <div className="lk-wrap">
          <div className="lk-marca">Meal Time <i>Dietas</i></div>
          <h1>{troca ? `Trocar sabores de ${dados.cliente}` : 'Seu pedido'}</h1>
          <p className="lk-sub">
            {montados} de {total} pratos em {pratos.length} {pratos.length === 1 ? 'combinação' : 'combinações'}.
            {troca && ' Toque em Trocar no prato que o cliente quer mudar.'}
          </p>
          {troca && dados.emProducao && (
            <div className="lk-recado">
              Este pedido já está em produção. A troca refaz o somatório que a fábrica vê no MealControl;
              se a produção já juntou o pedido no planejamento do dia, avise a cozinha.
            </div>
          )}

          <div className="nv-card" style={{ marginTop: 16, padding: '4px 16px' }}>
            {pratos.map((p) => (
              <div className="lk-item" key={p.id}>
                <b>{p.quantidade}×</b>
                <div>
                  {p.codigo && <span className="nv-cod">{p.codigo}</span>}
                  {descreve(p.itens[0])}
                  {p.itens.length > 1 && <small>{resumoItens(p.itens)}</small>}
                </div>
                <span className="lk-acoes">
                  <button className="lk-tirar" onClick={() => trocar(p)}>Trocar</button>
                  <button className="lk-tirar" onClick={() => tirar(p.id)}>Tirar</button>
                </span>
              </div>
            ))}
            {pratos.length === 0 && <p className="lk-sub" style={{ padding: '14px 0' }}>Nenhum prato montado ainda.</p>}
          </div>

          {faltam > 0 && (
            <button className="lk-cta sec" onClick={() => setTela('montar')}>
              Montar mais {faltam} {faltam === 1 ? 'prato' : 'pratos'}
            </button>
          )}
          {podeSugerir && (
            <button className="lk-cta sec" onClick={sugerir}>Sugerir {faltam === total ? 'o cardápio' : 'o restante'}</button>
          )}

          <div className="lk-grupo">
            <h2>Alguma observação <span>opcional</span></h2>
            <textarea
              id="lk-obs" rows={3} maxLength={1000} style={{ marginTop: 8 }}
              placeholder="Ex.: sem cebola no frango"
              value={obs} onChange={(e) => setObs(e.target.value)}
            />
          </div>

          {erroEnvio && <div className="nv-msg err" style={{ marginTop: 14 }}>{erroEnvio}</div>}
          <button className="lk-cta" onClick={enviar} disabled={faltam > 0 || enviando || pratos.length === 0 || semMudanca}>
            {enviando ? (troca ? 'Salvando…' : 'Enviando…') : troca ? 'Salvar troca' : equipe ? 'Registrar cardápio' : 'Enviar pedido'}
          </button>
          <div className="lk-porque">
            {faltam > 0
              ? `Faltam ${faltam} ${faltam === 1 ? 'prato' : 'pratos'} para fechar os ${total} combinados.`
              : semMudanca ? 'Nada mudou ainda.'
              : troca ? (dados.emProducao ? 'Salvar atualiza o somatório da fábrica.' : 'Salvar refaz o custo. O pedido continua em Para confirmar.')
              : equipe ? 'Depois de registrar, confirme o valor na tela de Pedidos.' : 'A equipe confirma o valor pelo WhatsApp antes de produzir.'}
          </div>
        </div>
      </div>
    );
  }

  // ── Montagem ───────────────────────────────────────────────────────────────
  return (
    <div className="nv lk">
      <div className="lk-wrap">
        <div className="lk-marca">Meal Time <i>Dietas</i></div>
        <h1>{equipe ? `Cardápio de ${dados.cliente || 'cliente'}` : dados.cliente ? `${dados.cliente}, monte seu cardápio` : 'Monte seu cardápio'}</h1>
        <p className="lk-sub">
          {total} pratos de {REFEICAO[dados.tipoRefeicao] || 'refeição'}.{!troca && ' Escolha um prato, diga quantos iguais quer e repita até fechar.'}
        </p>
        {dados.recado && !troca && <div className="lk-recado">{dados.recado}</div>}
        {editando && (
          <div className="nv-card lk-sugere">
            <div>
              <b>Trocando {pratos.find((p) => p.id === editando)?.quantidade}× {descreve(pratos.find((p) => p.id === editando)?.itens[0] || {})}</b>
              <div className="nv-hint">{equipe ? 'Mude só o que o cliente pediu' : 'Mude o que quiser'} e toque em Atualizar prato.</div>
            </div>
            <button className="nv-btn" onClick={desistirDaTroca}>Desistir</button>
          </div>
        )}

        {equipe && !troca && !editando && montados === 0 && (
          <div className="nv-card lk-sugere" style={{ marginTop: 16 }}>
            <div>
              <b>Tem a dieta pronta?</b>
              <div className="nv-hint">Cole o texto ou anexe a foto da dieta e o cardápio sai montado, com a gramagem dela.</div>
            </div>
            <a className="nv-btn pri" href={`/cardapio-pronto?pedido=${token}`}>Colar a dieta</a>
          </div>
        )}

        {equipe && !troca && !editando && faltam > 0 && familiasProteina.length > 0 && (
          <div className="nv-card" style={{ display: 'grid', gap: 10, marginTop: 16 }}>
            <div>
              <b>Montar por proteína</b>
              <div className="nv-hint">Diga quantos pratos de cada proteína e em quantas variações. A sugestão sai com os preparos que mais saem; depois você troca o que quiser.</div>
            </div>
            <div className="lk-porprot">
              <span className="nv-hint">Proteína</span><span className="nv-hint">Pratos</span><span className="nv-hint">Variações</span>
              {familiasProteina.map((f) => (
                <div key={f.nome} style={{ display: 'contents' }}>
                  <span>{f.nome} <small className="nv-hint">({f.opcoes.length} {f.opcoes.length === 1 ? 'preparo' : 'preparos'})</small></span>
                  <input inputMode="numeric" aria-label={`Pratos de ${f.nome}`} value={porProteina[f.nome]?.pratos || ''} onChange={(e) => mudarProteina(f.nome, 'pratos', e.target.value)} placeholder="0" />
                  <input inputMode="numeric" aria-label={`Variações de ${f.nome}`} value={porProteina[f.nome]?.variacoes || ''} onChange={(e) => mudarProteina(f.nome, 'variacoes', e.target.value)} placeholder="-" disabled={!porProteina[f.nome]?.pratos} />
                </div>
              ))}
            </div>
            <div className="nv-acoes" style={{ justifyContent: 'space-between' }}>
              <span className="nv-hint">{porqueProteina || `${somaProteina} de ${faltam === total ? total : `${faltam} que faltam`}${somaProteina < faltam ? `; os outros ${faltam - somaProteina} você monta depois` : ''}.`}</span>
              <button className="nv-btn pri" onClick={gerarPorProteina} disabled={Boolean(porqueProteina)}>Gerar sugestão</button>
            </div>
          </div>
        )}

        {podeSugerir && !editando && !equipe && (
          <div className="nv-card lk-sugere">
            <div>
              <b>Prefere uma sugestão?</b>
              <div className="nv-hint">Fechamos {faltam === total ? `os ${total} pratos` : `os ${faltam} que faltam`} com os preparos que mais saem. Você tira o que não quiser.</div>
            </div>
            <button className="nv-btn" onClick={sugerir}>Sugerir</button>
          </div>
        )}

        {faltam === 0 && !editando && (
          <div className="nv-card lk-sugere" style={{ marginTop: 16 }}>
            <div>
              <b>Os {total} pratos estão montados.</b>
              <div className="nv-hint">Confira o pedido e {equipe ? 'registre' : 'envie'}.</div>
            </div>
            <button className="nv-btn pri" onClick={() => setTela('revisar')}>Ver pedido</button>
          </div>
        )}

        {(faltam > 0 || editando) && grupos.map((g) => (
          <section className="lk-grupo" key={g.chave}>
            <h2>{g.titulo} {!g.obrigatorio && <span>opcional</span>}</h2>
            {!g.obrigatorio && (
              <div className="lk-ops" style={{ marginTop: 8 }}>
                <button
                  className="lk-op" aria-pressed={!escolha[g.chave]}
                  onClick={() => setEscolha((e) => ({ ...e, [g.chave]: null }))}
                >
                  Sem {g.titulo.toLowerCase()}
                </button>
              </div>
            )}
            {(() => {
              // Grupo grande: primeiro a família (Frango, Carne...), depois os preparos dela.
              // Grupo pequeno: tudo de uma vez. A tela mostra a escolha, não o catálogo inteiro.
              const todas = g.familias.flatMap((f) => f.opcoes);
              const grande = todas.length > LIMITE_LISTA_DIRETA;
              const aberta = grande ? g.familias.find((f) => f.nome === familia[g.chave]) : null;
              const opcoes = grande ? (aberta?.opcoes || []) : todas;
              return (
                <>
                  {grande && (
                    <div className="lk-gr" style={{ marginTop: 8 }}>
                      {g.familias.map((f) => (
                        <button
                          key={f.nome} className="lk-g" aria-pressed={familia[g.chave] === f.nome}
                          onClick={() => setFamilia((x) => ({ ...x, [g.chave]: f.nome }))}
                        >
                          {f.nome}
                        </button>
                      ))}
                    </div>
                  )}
                  {opcoes.length > 0 && (
                    <div className="lk-ops" style={{ marginTop: 10 }}>
                      {opcoes.map((o) => (
                        <button
                          key={o.id} className="lk-op" aria-pressed={escolha[g.chave] === o.id}
                          onClick={() => setEscolha((e) => ({ ...e, [g.chave]: o.id }))}
                        >
                          {o.nome}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              );
            })()}
            {escolha[g.chave] && livrePorId.has(escolha[g.chave]) && (
              <div className="lk-gr"><small>Peso livre: a cozinha põe à vontade (conta {livrePorId.get(escolha[g.chave])} g no custo)</small></div>
            )}
            {escolha[g.chave] && !livrePorId.has(escolha[g.chave]) && g.gramagens.some((x) => x > 0) && (
              <div className="lk-gr">
                <small>Quantidade no prato</small>
                {g.gramagens.map((gr) => (
                  <button
                    key={gr} className="lk-g" aria-pressed={gramas[g.chave] === gr}
                    onClick={() => setGramas((x) => ({ ...x, [g.chave]: gr }))}
                  >
                    {gr} g
                  </button>
                ))}
              </div>
            )}
          </section>
        ))}

        {(faltam > 0 || editando) && <section className="lk-grupo">
          <h2>Quantos pratos iguais a este</h2>
          <div className="nv-card lk-qtd">
            <span className="nv-hint">{faltam > 0 ? `Faltam ${faltam} para fechar os ${total}.` : 'Quantidade combinada fechada.'}</span>
            <div className="lk-step">
              <button aria-label="Um a menos" onClick={() => setQtd((q) => Math.max(q - 1, 1))} disabled={qtd <= 1}>−</button>
              {Math.min(qtd, Math.max(faltam, 1))}
              <button aria-label="Um a mais" onClick={() => setQtd((q) => Math.min(q + 1, faltam))} disabled={qtd >= faltam}>+</button>
            </div>
          </div>
          <button className="lk-cta" onClick={adicionar} disabled={Boolean(porque)}>{editando ? 'Atualizar prato' : 'Adicionar ao pedido'}</button>
          <div className="lk-porque">{porque}</div>
        </section>}
      </div>

      <div className="lk-barra">
        <div>
          <div>
            <b>{montados} de {total} pratos</b>
            <small>{pratos.length} {pratos.length === 1 ? 'combinação' : 'combinações'} até aqui</small>
          </div>
          <button onClick={() => (editando ? desistirDaTroca() : setTela('revisar'))} disabled={pratos.length === 0}>Ver pedido</button>
        </div>
      </div>
    </div>
  );
}
