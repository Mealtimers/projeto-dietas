const prisma = require('../lib/prisma');

// O MealControl usa esta lista para achar a ficha de cada item das ordens. Preparo
// desativado continua dentro de pedido já feito (e o mix "peso livre" é sempre
// desativado no catálogo), por isso ele vem junto, com `ativo: false`. Quem só quer
// o catálogo em uso pede ?ativos=1.
const listar = async (req, res, next) => {
  try {
    const preparos = await prisma.preparoAlimento.findMany({
      where: req.query.ativos === '1' ? { ativo: true } : {},
      orderBy: { nome: 'asc' },
      include: {
        alimento: {
          include: {
            grupo: { select: { id: true, nome: true } },
          },
        },
      },
    });
    res.json(preparos);
  } catch (err) {
    next(err);
  }
};

module.exports = { listar };
