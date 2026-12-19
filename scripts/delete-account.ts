/**
 * Apaga todos os dados de uma conta a partir do e-mail, com a mesma regra do
 * DELETE /users/me (banco, arquivos no R2 e login no Firebase). Se a pessoa for
 * a única na igreja dela, a igreja inteira é apagada junto.
 *
 * Uso (com o .env de produção):
 *   npx ts-node scripts/delete-account.ts pessoa@email.com           # só mostra o que será apagado
 *   npx ts-node scripts/delete-account.ts pessoa@email.com --apply   # apaga de verdade
 */
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { UsersService } from '../src/users/users.service';

async function main() {
  const email = (process.argv[2] || '').trim().toLowerCase();
  const APPLY = process.argv.includes('--apply');
  if (!email || email.startsWith('--')) {
    console.error('Informe o e-mail: npx ts-node scripts/delete-account.ts pessoa@email.com [--apply]');
    process.exit(1);
  }

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  const prisma = app.get(PrismaService);
  const users = app.get(UsersService);

  try {
    const found = await prisma.user.findMany({
      where: { email: { equals: email, mode: 'insensitive' } },
      select: { id: true, name: true, email: true, firebaseUid: true },
    });
    if (found.length === 0) {
      console.log(`Nenhuma conta encontrada com o e-mail ${email}.`);
      return;
    }

    for (const u of found) {
      const memberships = await prisma.churchMember.findMany({
        where: { userId: u.id },
        select: {
          role: true,
          status: true,
          churchId: true,
          church: { select: { name: true, _count: { select: { members: true } } } },
        },
      });
      console.log(`\nConta: ${u.name ?? '(sem nome)'} <${u.email}> id=${u.id}`);
      for (const m of memberships) {
        const alone = m.role === 'OWNER' && m.church._count.members === 1;
        console.log(
          `  - ${m.church.name} (${m.role}, ${m.status}, ${m.church._count.members} vínculo(s))` +
            (alone ? '  → a igreja inteira será apagada' : ''),
        );
      }

      if (!APPLY) continue;
      await users.deleteAccount(u.id);
      console.log('  ✓ Conta apagada.');
    }

    if (!APPLY) console.log('\nNada foi apagado. Rode de novo com --apply para apagar.');
  } finally {
    await app.close();
  }
}

main().catch((e) => {
  console.error(e?.message ?? e);
  process.exit(1);
});
