/** Konteks minimum untuk membuka transaksi, termasuk sebelum user diketahui (login). */
export interface TenantContext {
  organizationId: string;
  correlationId: string;
  ip?: string | undefined;
}

/** Siapa yang menjalankan request ini, dan untuk organisasi mana. */
export interface ActorContext extends TenantContext {
  userId: string;
  roles: readonly string[];
  /** BU yang ditugaskan ke user. Pakai fungsi di `auth/bu-access.ts`, jangan dibaca langsung. */
  buIds: readonly string[];
}
