import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';

/**
 * Global exception filter that formats all errors into the standard
 * { error: { code, message, details } } shape from 08-api-contracts.md.
 */
@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const reply = ctx.getResponse<FastifyReply>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_ERROR';
    let message = 'An unexpected error occurred';
    let details: unknown = {};

    if (exception instanceof Error && exception.message.includes('SHIFT_OUT_OF_STOCK')) {
      status = HttpStatus.CONFLICT;
      code = 'INSUFFICIENT_STOCK';
      message = 'Out of stock. Refresh the menu and check the quantity.';
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const response = exception.getResponse();
      if (typeof response === 'object' && response !== null) {
        const resp = response as Record<string, unknown>;
        // If already in our error format, pass through
        if (resp.error && typeof resp.error === 'object') {
          void reply.status(status).send(response);
          return;
        }
        code = (resp.error as string) ?? this.statusToCode(status);
        message = (resp.message as string) ?? message;
        details = resp.details ?? {};
      } else if (typeof response === 'string') {
        message = response;
        code = this.statusToCode(status);
      }
    } else if (exception instanceof Error) {
      this.logger.error(exception.message, exception.stack);
      message = exception.message;
    }

    void reply.status(status).send({
      error: { code, message, details },
    });
  }

  private statusToCode(status: number): string {
    switch (status) {
      case 400:
        return 'BAD_REQUEST';
      case 401:
        return 'UNAUTHORIZED';
      case 403:
        return 'FORBIDDEN';
      case 404:
        return 'NOT_FOUND';
      case 409:
        return 'CONFLICT';
      case 422:
        return 'UNPROCESSABLE_ENTITY';
      case 429:
        return 'TOO_MANY_REQUESTS';
      default:
        return 'INTERNAL_ERROR';
    }
  }
}
