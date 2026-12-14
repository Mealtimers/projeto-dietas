-- E-mail do cliente passa a ser opcional (a vendedora costuma ter só o WhatsApp).
ALTER TABLE "Cliente" ALTER COLUMN "email" DROP NOT NULL;
