/** Konteks minimum untuk membuka transaksi, termasuk sebelum user diketahui (login). */
export interface TenantContext {
  organizationId: string;
  correlationId: string;
}

/** Siapa yang menjalankan request ini, dan untuk organisasi mana. */
export interface ActorContext extends TenantContext {
  userId: string;
  roles: readonly string[];
  /** Business Unit yang boleh diakses user. Diperiksa di service, bukan oleh RLS. */
  buIds: readonly string[];
}
