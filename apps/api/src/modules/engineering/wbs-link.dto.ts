import { ApiProperty } from '@nestjs/swagger';

/** Pekerjaan proyek yang menanggung satu dokumen. */
export class WbsLinkDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  projectId!: string;

  @ApiProperty()
  projectNo!: string;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  name!: string;
}

export const wbsLink = {
  select: { id: true, code: true, name: true, project: { select: { id: true, projectNo: true } } },
} as const;

export const toWbsLink = ({
  project,
  ...wbs
}: {
  id: string;
  code: string;
  name: string;
  project: { id: string; projectNo: string };
}): WbsLinkDto => ({ ...wbs, projectId: project.id, projectNo: project.projectNo });
