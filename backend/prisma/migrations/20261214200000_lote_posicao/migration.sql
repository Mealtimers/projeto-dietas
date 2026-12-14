-- Ordem das combinações do pedido: o código de cada refeição (T01, T02...) segue esta ordem.
ALTER TABLE "LoteCardapio" ADD COLUMN "posicao" INTEGER NOT NULL DEFAULT 0;
