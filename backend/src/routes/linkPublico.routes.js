'use strict';

// Lado do cliente: abre o link pelo código e envia o cardápio montado. Sem login.
const express   = require('express');
const rateLimit = require('express-rate-limit');
const router    = express.Router();
const links     = require('../services/linkPedido.service');

router.use(rateLimit({
  windowMs: 15 * 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Muitas tentativas. Aguarde alguns minutos e tente de novo.' },
}));

const responder = (fn) => async (req, res, next) => {
  try { await fn(req, res); }
  catch (err) { if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message }); next(err); }
};

router.get('/:token', responder(async (req, res) => res.json(await links.abrir(req.params.token, { equipe: req.query.equipe === '1' }))));
router.post('/:token/enviar', responder(async (req, res) => res.status(201).json(await links.enviar(req.params.token, req.body || {}))));

module.exports = router;
