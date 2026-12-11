/**
 * Regras do plano sem anúncios (puras, sem banco, fáceis de testar).
 */
export type AdFreeFields = {
  adFree?: boolean | null;
  adFreeUntil?: Date | string | null;
};

export function isAdFreeActive(church: AdFreeFields | null | undefined, now = new Date()): boolean {
  if (!church?.adFree) return false;
  if (!church.adFreeUntil) return true; // sem data de fim = vitalício
  return new Date(church.adFreeUntil).getTime() > now.getTime();
}

/** E-mails com acesso ao painel da plataforma (PLATFORM_ADMIN_EMAILS=a@x.com,b@y.com). */
export function isPlatformAdmin(email?: string | null, emailVerified?: boolean): boolean {
  if (!email || emailVerified === false) return false;
  const list = (process.env.PLATFORM_ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(email.trim().toLowerCase());
}
