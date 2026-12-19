/**
 * Limpa do banco os links de imagens que ainda apontam para o Firebase Storage.
 *
 * As imagens novas já vão para o Cloudflare R2. O Firebase Storage antigo
 * responde "402 Payment Required", então esses arquivos não podem mais ser
 * baixados nem copiados para o R2: o app mostra imagem quebrada.
 * Este script troca esses links por vazio (o app mostra o placeholder),
 * para o usuário enviar a imagem de novo, que já irá para o R2.
 *
 * Uso:
 *   npx ts-node scripts/clear-firebase-urls.ts          # só mostra
 *   npx ts-node scripts/clear-firebase-urls.ts --apply  # grava
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const APPLY = process.argv.includes('--apply');

export const isFirebaseUrl = (v: unknown): boolean =>
  typeof v === 'string' && /firebasestorage\.googleapis\.com|\.firebasestorage\.app/i.test(v);

/** Campo único vira null; listas perdem os itens do Firebase. */
export function clean(value: unknown): unknown {
  if (Array.isArray(value)) return value.filter((v) => !isFirebaseUrl(v));
  return isFirebaseUrl(value) ? null : value;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

async function run(
  label: string,
  rows: any[],
  fields: string[],
  update: (id: string, data: any) => Promise<unknown>,
) {
  let changed = 0;
  for (const row of rows) {
    const data: any = {};
    for (const f of fields) {
      const next = clean(row[f]);
      if (!same(next, row[f])) data[f] = next;
    }
    if (Object.keys(data).length) {
      changed++;
      console.log(`  ${label} ${row.id}: ${Object.keys(data).join(', ')}`);
      if (APPLY) await update(row.id, data);
    }
  }
  console.log(`${label}: ${changed} registro(s) ${APPLY ? 'atualizado(s)' : 'a atualizar'}`);
}

async function main() {
  await run('User', await prisma.user.findMany({ select: { id: true, photoUrl: true } }), ['photoUrl'],
    (id, data) => prisma.user.update({ where: { id }, data }));
  await run('Member', await prisma.member.findMany({ select: { id: true, photoUrl: true } }), ['photoUrl'],
    (id, data) => prisma.member.update({ where: { id }, data }));
  await run('Church', await prisma.church.findMany({ select: { id: true, logoUrl: true } }), ['logoUrl'],
    (id, data) => prisma.church.update({ where: { id }, data }));
  await run('Cell', await prisma.cell.findMany({ select: { id: true, photoUrl: true, galleryUrls: true } }),
    ['photoUrl', 'galleryUrls'], (id, data) => prisma.cell.update({ where: { id }, data }));
  await run('NewsPost', await prisma.newsPost.findMany({ select: { id: true, coverUrl: true } }), ['coverUrl'],
    (id, data) => prisma.newsPost.update({ where: { id }, data }));
  await run('Event', await prisma.event.findMany({ select: { id: true, coverImageUrl: true, galleryUrls: true } }),
    ['coverImageUrl', 'galleryUrls'], (id, data) => prisma.event.update({ where: { id }, data }));
  if (!APPLY) console.log('\nNada foi gravado. Rode com --apply para gravar.');
}

if (require.main === module) {
  main()
    .catch((e) => { console.error(e); process.exit(1); })
    .finally(() => prisma.$disconnect());
}
