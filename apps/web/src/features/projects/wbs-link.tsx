import type { components } from '@mbms/api-client';
import Link from '@mui/material/Link';

/** Pekerjaan proyek yang menanggung satu dokumen. */
export function WbsLink(props: { wbs: components['schemas']['WbsLinkDto']; linked: boolean }) {
  const { wbs, linked } = props;
  const label = `${wbs.projectNo} ${wbs.code} ${wbs.name}`;
  return linked ? <Link href={`/proyek/${wbs.projectId}`}>{label}</Link> : label;
}
