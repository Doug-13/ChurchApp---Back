-- Informações de contribuição (dízimos e ofertas) por igreja
ALTER TABLE "Church" ADD COLUMN IF NOT EXISTS "giving" JSONB;
