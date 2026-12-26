import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import { sqlStateOf } from '../db/retryable-error.js';
import type { ErrorDto } from './error.dto.js';
import type { AppRequest } from './request-context.js';

type Problem = Pick<ErrorDto, 'code' | 'message'> & {
  status: number;
  details?: ErrorDto['details'];
};

const BY_STATUS: Record<number, Omit<Problem, 'status'>> = {
  400: { code: 'BAD_REQUEST', message: 'Request tidak bisa dibaca' },
  404: { code: 'NOT_FOUND', message: 'Data atau alamat tidak ditemukan' },
  413: { code: 'PAYLOAD_TOO_LARGE', message: 'Data yang dikirim terlalu besar' },
  415: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Format data tidak didukung' },
};

/** Error database yang wajar terjadi. Selain ini dianggap bug dan dijawab 500. */
const BY_SQLSTATE: Record<string, Problem> = {
  '23505': { status: 409, code: 'DUPLICATE', message: 'Data yang sama sudah ada' },
  '40001': { status: 503, code: 'BUSY', message: 'Sistem sedang sibuk. Coba lagi.' },
  '40P01': { status: 503, code: 'BUSY', message: 'Sistem sedang sibuk. Coba lagi.' },
};

const UNEXPECTED: Problem = {
  status: 500,
  code: 'INTERNAL_ERROR',
  message: 'Terjadi kesalahan di server. Coba lagi beberapa saat.',
};

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const { correlationId } = http.getRequest<AppRequest>().tenant;
    const response = http.getResponse<Response>();
    const { status, code, message, details = null } = problemOf(exception);

    // Detail teknis hanya masuk log. User cukup menyebutkan correlationId.
    if (status >= 500) {
      this.logger.error(
        `${code} correlationId=${correlationId}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }
    if (response.headersSent) {
      response.end();
      return;
    }
    response.status(status).json({ code, message, details, correlationId } satisfies ErrorDto);
  }
}

function problemOf(exception: unknown): Problem {
  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    const body = exception.getResponse();
    if (typeof body === 'object' && 'code' in body) return { status, ...(body as ErrorDto) };
    return { status, ...(BY_STATUS[status] ?? UNEXPECTED) };
  }
  // Error dari pembaca body Express, misalnya JSON rusak atau terlalu besar.
  const status = (exception as { status?: unknown } | undefined)?.status;
  if (typeof status === 'number' && BY_STATUS[status]) return { status, ...BY_STATUS[status] };

  return BY_SQLSTATE[sqlStateOf(exception) ?? ''] ?? UNEXPECTED;
}
