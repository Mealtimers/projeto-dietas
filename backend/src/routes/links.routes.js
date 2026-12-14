'use strict';

// Lado da vendedora: criar o link, acompanhar, confirmar com o valor e marcar entregue.
const express = require('express');
const router  = express.Router();
const links   = require('../services/linkPedido.service');
const crmVinculo = require('../services/crmVinculo.service');

// Erro de regra (status 4xx) volta com a frase; o resto segue para o tratador geral.
const responder = (fn) => async (req, res, next) => {
  try { await fn(req, res); }
  catch (err) { if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message }); next(err); }
};

router.get('/', responder(async (req, res) => {
  res.json({ links: await links.listar(), regras: { minPratos: links.MIN_PRATOS, maxPratos: links.MAX_PRATOS, validadeDias: links.VALIDADE_PADRAO_DIAS } });
}));

router.post('/', responder(async (req, res) => {
  const link = await links.criar({ ...(req.body || {}), criadoPor: req.user?.usuario || null });
  crmVinculo.vincularEmSegundoPlano(link.clienteId);
  res.status(201).json(link);
}));

// Passos 3 e 4 pelo código do pedido: servem para pedido de link e para pedido das telas antigas.
router.post('/pedido/:pedidoId/confirmar', responder(async (req, res) => res.json(await links.confirmarPedido(req.params.pedidoId, req.body || {}))));
router.post('/pedido/:pedidoId/entregar',  responder(async (req, res) => res.json(await links.entregarPedido(req.params.pedidoId))));
// Troca de sabores: abre o cardápio atual do pedido na tela de montar e grava a troca.
router.get('/pedido/:pedidoId/cardapio', responder(async (req, res) => res.json(await links.cardapioDoPedido(req.params.pedidoId))));
router.put('/pedido/:pedidoId/cardapio', responder(async (req, res) => res.json(await links.trocarPratos(req.params.pedidoId, req.body || {}))));

router.delete('/:id', responder(async (req, res) => { await links.cancelar(req.params.id); res.status(204).send(); }));
router.post('/:id/confirmar', responder(async (req, res) => res.json(await links.confirmar(req.params.id, req.body || {}))));
router.post('/:id/entregar',  responder(async (req, res) => res.json(await links.entregar(req.params.id))));

module.exports = router;
