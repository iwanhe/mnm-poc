import type { components } from '@mbms/api-client';

type Schemas = components['schemas'];

export type IssueRequest = Schemas['IssueRequestDetailDto'];
export type IssueRequestLine = Schemas['IssueRequestLineDto'];
export type ToolLoan = Schemas['ToolLoanDetailDto'];
export type Created = Schemas['CreatedDocumentDto'];

export const ISSUE_REQUEST_STATUSES: Record<Schemas['IssueRequestStatus'], string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Menunggu approval',
  REJECTED: 'Ditolak',
  APPROVED: 'Disetujui',
  ISSUED: 'Sudah dikeluarkan',
  CLOSED: 'Ditutup',
};

export const TOOL_LOAN_STATUSES: Record<Schemas['ToolLoanStatus'], string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Menunggu approval',
  REJECTED: 'Ditolak',
  APPROVED: 'Disetujui',
  BORROWED: 'Dipinjam',
  RETURNED: 'Dikembalikan',
  CANCELLED: 'Dibatalkan',
};
