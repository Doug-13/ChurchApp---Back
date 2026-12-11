/**
 * Converte URLs assinadas do R2 (que expiram em 1 hora) já salvas no banco
 * em links permanentes /files/view/{key}.
 *
 * Uso (rodar uma vez, depois do deploy do backend):
 *   PUBLIC_API_URL=https://churchapp-back.onrender.com npx ts-node scripts/migrate-signed-urls.ts          # só mostra
 *   PUBLIC_API_URL=https://churchapp-back.onrender.com npx ts-node scripts/migrate-signed-urls.ts --apply  # grava
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const APPLY = process.argv.includes('--apply');
const BASE = (process.env.PUBLIC_API_URL || '').replace(/\/+$/, '');

if (!BASE) {
  console.error('Defina PUBLIC_API_URL');
  process.exit(1);
}

/** Extrai a chave users/.../uploads/... de uma URL assinada do R2. */
export function toPermanent(url: unknown): unknown {
  if (typeof url !== 'string') return url;
  if (!/r2\.cloudflarestorage\.com|X-Amz-Signature/i.test(url)) return url;
  const m = url.match(/\/(users\/[^/?#]+\/uploads\/[^?#]+)/);
  if (!m) return url;
  const key = decodeURIComponent(m[1]);
  return `${BASE}/files/view/${key.split('/').map(encodeURIComponent).join('/')}`;
}

function deep(value: any): any {
  if (typeof value === 'string') return toPermanent(value);
  if (Array.isArray(value)) return value.map(deep);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, deep(v)]));
  }
  return value;
}

const same = (a: any, b: any) => JSON.stringify(a) === JSON.stringify(b);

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
      const next = deep(row[f]);
      if (!same(next, row[f])) data[f] = next;
    }
    if (Object.keys(data).length) {
      changed++;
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
  await run('Event',
    await prisma.event.findMany({ select: { id: true, coverImageUrl: true, galleryUrls: true, blocks: true } }),
    ['coverImageUrl', 'galleryUrls', 'blocks'], (id, data) => prisma.event.update({ where: { id }, data }));
  if (!APPLY) console.log('\nNada foi gravado. Rode com --apply para gravar.');
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
