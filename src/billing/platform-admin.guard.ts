import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { isPlatformAdmin } from './ad-free';

/**
 * Libera só para os administradores da plataforma (você),
 * definidos na variável PLATFORM_ADMIN_EMAILS. Usar depois do AuthGuard.
 */
@Injectable()
export class PlatformAdminGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    const email = req.firebase?.email ?? req.user?.email;
    const verified = req.firebase?.email_verified;
    if (!isPlatformAdmin(email, verified)) {
      throw new ForbiddenException('Acesso restrito à administração da plataforma.');
    }
    return true;
  }
}
