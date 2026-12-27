import { ApiProperty } from '@nestjs/swagger';

export class DocumentLinkDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  docNo!: string;
}
