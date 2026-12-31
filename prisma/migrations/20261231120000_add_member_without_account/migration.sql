-- Dados de pessoas cadastradas pela igreja sem conta no app. Só adiciona colunas opcionais.
ALTER TABLE "Member" ADD COLUMN     "birthday" TIMESTAMP(3),
ADD COLUMN     "city" VARCHAR(80),
ADD COLUMN     "consentAt" TIMESTAMP(3),
ADD COLUMN     "email" VARCHAR(160),
ADD COLUMN     "guardianName" VARCHAR(120),
ADD COLUMN     "guardianPhone" VARCHAR(40),
ADD COLUMN     "neighborhood" VARCHAR(80),
ADD COLUMN     "number" VARCHAR(20),
ADD COLUMN     "registeredById" TEXT,
ADD COLUMN     "street" VARCHAR(120);
