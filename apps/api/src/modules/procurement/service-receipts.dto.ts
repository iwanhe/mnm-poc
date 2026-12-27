import { ApiProperty } from '@nestjs/swagger';
import { IsInt } from 'class-validator';
import { DateField, IdField, TextField } from '../../platform/http/fields.js';
import { PositiveQuantity } from '../inventory/stock.dto.js';

export class CreateServiceReceiptDto {
  @IdField()
  orderId!: string;

  @ApiProperty({ description: 'Versi PO' })
  @IsInt()
  version!: number;

  @IdField()
  orderLineId!: string;

  @DateField()
  receiptDate!: string;

  @TextField(100)
  reference!: string;

  @PositiveQuantity()
  qty!: string;
}

export class CancelServiceReceiptDto {
  @ApiProperty({ description: 'Versi PO' })
  @IsInt()
  version!: number;

  @TextField(100)
  reason!: string;
}
