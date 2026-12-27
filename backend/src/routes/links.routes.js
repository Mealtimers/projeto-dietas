'use strict';

// Lado da vendedora: criar o link, acompanhar, confirmar com o valor e marcar entregue.
const express = require('express');
const router  = express.Router();
const links   = require('../services/linkPedido.service');
const crmVinculo = require('../services/crmVinculo.service');
const crmPedido  = require('../services/crmPedido.service');

// Erro que nós mesmos escrevemos (com status) volta com a frase, inclusive "não consegui ler a dieta" (502/503).
// Erro inesperado segue para o tratador geral, que não mostra detalhe.
const responder = (fn) => async (req, res, next) => {
  try { await fn(req, res); }
  catch (err) { if (err.status) return res.status(err.status).json({ error: err.message }); next(err); }
};

router.get('/', responder(async (req, res) => {
  const lista = await links.listar();
  res.json({ links: lista, embalagem: lista.embalagem, regras: { minPratos: links.MIN_PRATOS, maxPratos: links.MAX_PRATOS, validadeDias: links.VALIDADE_PADRAO_DIAS } });
}));

router.post('/', responder(async (req, res) => {
  const link = await links.criar({ ...(req.body || {}), criadoPor: req.user?.usuario || null });
  crmVinculo.vincularEmSegundoPlano(link.clienteId);
  res.status(201).json(link);
}));

// Cardápio pronto: lê texto/foto (nada gravado), traz o último do cliente e cria o pedido já montado.
const pronto = require('../services/cardapioPronto.service');
router.post('/cardapio-pronto/ler', express.json({ limit: '20mb' }), responder(async (req, res) => res.json(await pronto.ler(req.body || {}))));
router.get('/cardapio-pronto/ultimo/:clienteId', responder(async (req, res) => res.json(await pronto.ultimoDoCliente(req.params.clienteId))));
router.get('/cardapio-pronto/pedido/:token', responder(async (req, res) => res.json(await pronto.pedidoParaDieta(req.params.token))));
router.post('/cardapio-pronto/pedido/:token', responder(async (req, res) => res.status(201).json(await pronto.preencherComDieta(req.params.token, req.body || {}))));
router.post('/cardapio-pronto', responder(async (req, res) => {
  const r = await pronto.criarPronto({ ...(req.body || {}), criadoPor: req.user?.usuario || null });
  if (r.cliente?.id) crmVinculo.vincularEmSegundoPlano(r.cliente.id);
  res.status(201).json(r);
}));

// Montar agora: a equipe, logada, monta pelo cliente (vê o mix de legumes peso livre).
router.get('/montar/:token', responder(async (req, res) => res.json(await links.abrir(req.params.token, { equipe: true }))));
router.post('/montar/:token', responder(async (req, res) => res.status(201).json(await links.enviar(req.params.token, req.body || {}))));

// Passos 3 e 4 pelo código do pedido: servem para pedido de link e para pedido das telas antigas.
// Confirmado e entregue também viram uma linha na ficha do cliente no CRM (sem segurar a tela).
router.post('/pedido/:pedidoId/confirmar', responder(async (req, res) => {
  const r = await links.confirmarPedido(req.params.pedidoId, req.body || {});
  crmPedido.registrarEmSegundoPlano(r.pedidoId, 'confirmado');
  res.json(r);
}));
router.post('/pedido/:pedidoId/entregar', responder(async (req, res) => {
  const r = await links.entregarPedido(req.params.pedidoId);
  crmPedido.registrarEmSegundoPlano(req.params.pedidoId, 'entregue');
  res.json(r);
}));
router.post('/pedido/:pedidoId/cancelar', responder(async (req, res) => res.json(await links.cancelarPedido(req.params.pedidoId))));
router.post('/pedido/:pedidoId/desfazer', responder(async (req, res) => res.json(await links.desfazer(req.params.pedidoId, req.body?.de))));
// Troca de sabores: abre o cardápio atual do pedido na tela de montar e grava a troca.
router.get('/pedido/:pedidoId/cardapio', responder(async (req, res) => res.json(await links.cardapioDoPedido(req.params.pedidoId))));
router.put('/pedido/:pedidoId/cardapio', responder(async (req, res) => res.json(await links.trocarPratos(req.params.pedidoId, req.body || {}))));

router.post('/:id/renovar', responder(async (req, res) => res.json(await links.renovar(req.params.id))));
router.delete('/:id', responder(async (req, res) => { await links.cancelar(req.params.id); res.status(204).send(); }));
router.post('/:id/confirmar', responder(async (req, res) => {
  const r = await links.confirmar(req.params.id, req.body || {});
  crmPedido.registrarEmSegundoPlano(r.pedidoId, 'confirmado');
  res.json(r);
}));
router.post('/:id/entregar', responder(async (req, res) => {
  const r = await links.entregar(req.params.id);
  res.json(r);
}));

module.exports = router;
