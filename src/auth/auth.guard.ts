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

    const user = await this.prisma.user.upsert({
      where: { firebaseUid },
      create: { firebaseUid, email, name, photoUrl },
      update: { email, name, photoUrl },
    });

    req.user = user; // user do banco (não o decoded)
    req.firebase = decoded;
    return true;
  }
}
