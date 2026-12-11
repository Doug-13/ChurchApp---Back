import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { admin, initFirebaseAdmin } from "./firebase-admin";

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private prisma: PrismaService) {
    initFirebaseAdmin();
  }

  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();

    const auth = req.headers.authorization || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
    if (!token) throw new UnauthorizedException("Token ausente");

    let decoded: admin.auth.DecodedIdToken;
    try {
      decoded = await admin.auth().verifyIdToken(token);
    } catch {
      throw new UnauthorizedException("Token inválido");
    }

    // garante User no banco
    const firebaseUid = decoded.uid;
    const email = decoded.email ?? null;
    const name = (decoded.name as string) ?? null;
    const photoUrl = (decoded.picture as string) ?? null;

    // Só grava no banco quando o usuário é novo ou o e-mail mudou.
    // Nome e foto são editados no app (PATCH /users/me) e não devem ser
    // sobrescritos pelos dados do token a cada requisição.
    let user = await this.prisma.user.findUnique({ where: { firebaseUid } });

    if (!user) {
      user = await this.prisma.user.upsert({
        where: { firebaseUid },
        create: { firebaseUid, email, name, photoUrl },
        update: {},
      });
    } else if (email && user.email !== email) {
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: { email },
      });
    }

    req.user = user; // user do banco (não o decoded)
    req.firebase = decoded;
    return true;
  }
}
