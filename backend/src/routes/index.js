const express = require('express');
const router = express.Router();

router.use('/grupos', require('./grupos.routes'));
router.use('/alimentos', require('./alimentos.routes'));
router.use('/preparos', require('./preparos.routes'));
router.use('/clientes', require('./clientes.routes'));
router.use('/pedidos', require('./pedidos.routes'));
router.use('/aprovacoes', require('./aprovacoes.routes'));
router.use('/ordens-producao', require('./ordens.routes'));
router.use('/lotes',           require('./lotes.routes'));
router.use('/solicitacoes',    require('./solicitacoes.routes'));
router.use('/admin',           require('./admin.routes'));
router.use('/mealcontrol',     require('./mealcontrol.routes'));
// Pedidos pelo link: liberado só para administrador por enquanto (pedido do Talison em 13/12/2026).
// Para abrir a todos, tirar o requireAdmin daqui e a condição do item no menu (Layout.jsx).
router.use('/links',           require('../middlewares/auth').requireAdmin, require('./links.routes'));

module.exports = router;
