/** Siapa yang menjalankan request ini, dan untuk organisasi mana. */
export interface ActorContext {
  organizationId: string;
  userId: string;
  roles: readonly string[];
  /** Business Unit yang boleh diakses user. Diperiksa di service, bukan oleh RLS. */
  buIds: readonly string[];
  correlationId: string;
}
