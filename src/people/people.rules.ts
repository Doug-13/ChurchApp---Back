// Regras de pessoas sem conta no app (Member com userId nulo).

type Membership = { role: string; extraPermissions?: unknown } | null;

const extra = (m: Membership, key: string): boolean | undefined => {
  const value = (m?.extraPermissions as Record<string, unknown> | null)?.[key];
  return typeof value === 'boolean' ? value : undefined;
};

/** Cadastrar, editar e excluir: a mesma permissão "Gerenciar membros" do app. */
export function canManagePeople(m: Membership): boolean {
  if (!m) return false;
  if (m.role === 'OWNER') return true;
  return extra(m, 'canManageMembers') ?? m.role === 'ADMIN';
}

/** Ver: líderes para cima, ou quem pode gerenciar membros. */
export function canViewPeople(m: Membership): boolean {
  return (
    !!m && (['OWNER', 'ADMIN', 'LEADER'].includes(m.role) || canManagePeople(m))
  );
}

/** Menor de 18 anos. O nascimento é guardado ao meio-dia em UTC. */
export function isMinor(birthday?: Date | null, now = new Date()): boolean {
  if (!birthday) return false;
  const adultAt = new Date(birthday);
  adultAt.setUTCFullYear(adultAt.getUTCFullYear() + 18);
  adultAt.setUTCHours(0, 0, 0, 0);
  return now < adultAt;
}
