import type { components } from '@mbms/api-client';

type Schemas = components['schemas'];

export type Reconciliation = Schemas['ReconciliationDto'];
export type StatementLine = Schemas['StatementLineDto'];
export type BankEntry = Schemas['BankEntryDto'];
