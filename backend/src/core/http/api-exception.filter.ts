import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { appMessage } from './app-http.exception';
import {
  ValidationError,
  NotFoundError,
  ConflictError,
} from '../../shared/domain/errors/domain-error';

// Database errors caused by the request itself, not by the server.
const DATABASE_ERRORS: Record<
  string,
  { status: HttpStatus; key: Parameters<typeof appMessage>[0] }
> = {
  // Malformed value, typically a non-UUID identifier in the URL.
  P2007: {
    status: HttpStatus.BAD_REQUEST,
    key: 'VALIDATION_REQUEST_INVALID',
  },
  P2023: {
    status: HttpStatus.BAD_REQUEST,
    key: 'VALIDATION_REQUEST_INVALID',
  },
  P2025: {
    status: HttpStatus.NOT_FOUND,
    key: 'SYSTEM_RESOURCE_NOT_FOUND',
  },
  P2002: { status: HttpStatus.CONFLICT, key: 'SYSTEM_RESOURCE_CONFLICT' },
};

// Errors raised by the framework itself carry no application code.
const FRAMEWORK_ERRORS: Partial<
  Record<number, Parameters<typeof appMessage>[0]>
> = {
  [HttpStatus.NOT_FOUND]: 'SYSTEM_RESOURCE_NOT_FOUND',
  [HttpStatus.TOO_MANY_REQUESTS]: 'SYSTEM_TOO_MANY_REQUESTS',
};

function findDatabaseError(exception: unknown) {
  // Raised by the database trigger that forbids double booking; it can surface
  // from any path creating a booking, including courier assignment.
  if (
    exception instanceof Error &&
    exception.message.includes('overlapping active bookings')
  ) {
    return {
      status: HttpStatus.CONFLICT,
      key: 'RESERVATIONS_TIME_SLOT_UNAVAILABLE' as const,
    };
  }
  // Raw queries report a malformed identifier as a driver error.
  if (
    exception instanceof Error &&
    exception.message.includes('invalid input syntax for type uuid')
  ) {
    return {
      status: HttpStatus.BAD_REQUEST,
      key: 'VALIDATION_REQUEST_INVALID' as const,
    };
  }
  if (
    !(exception instanceof Error) ||
    exception.name !== 'PrismaClientKnownRequestError'
  ) {
    return undefined;
  }
  return DATABASE_ERRORS[(exception as Error & { code?: string }).code ?? ''];
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const fallback = appMessage('SYSTEM_INTERNAL_SERVER_ERROR');

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let errorCode = fallback.code;
    let message: string | string[] = fallback.message;
    const databaseError = findDatabaseError(exception);

    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const res = exception.getResponse() as Record<string, unknown>;
      errorCode = (res?.errorCode as string) ?? fallback.code;
      message = (res?.message as string | string[]) ?? exception.message;
      const frameworkKey = res?.errorCode
        ? undefined
        : FRAMEWORK_ERRORS[statusCode];
      if (frameworkKey) {
        const mapped = appMessage(frameworkKey);
        errorCode = mapped.code;
        message = mapped.message;
      }
      // A refused request is not a server failure, whatever raised it.
      if (!res?.errorCode && !frameworkKey && Number(statusCode) < 500) {
        errorCode = appMessage('VALIDATION_REQUEST_INVALID').code;
      }
      // Nest's parameter pipes (UUID, number...) answer in English.
      if (
        typeof message === 'string' &&
        message.startsWith('Validation failed')
      ) {
        message = appMessage('VALIDATION_REQUEST_INVALID').message;
      }
      if (process.env.NODE_ENV !== 'production' && res?.details !== undefined) {
        response.locals = {
          ...response.locals,
          errorDetails: res.details,
        };
      }
    } else if (exception instanceof NotFoundError) {
      statusCode = HttpStatus.NOT_FOUND;
      errorCode = exception.code;
      message = exception.message;
    } else if (exception instanceof ConflictError) {
      statusCode = HttpStatus.CONFLICT;
      errorCode = exception.code;
      message = exception.message;
    } else if (exception instanceof ValidationError) {
      statusCode = HttpStatus.BAD_REQUEST;
      errorCode = exception.code;
      message = exception.message;
    } else if (databaseError) {
      const mapped = appMessage(databaseError.key);
      statusCode = databaseError.status;
      errorCode = mapped.code;
      message = mapped.message;
    }

    if (Number(statusCode) >= 500) {
      // Query strings can carry tokens: only the method and path are logged.
      const stack = exception instanceof Error ? exception.stack : undefined;
      this.logger.error(
        `${request.method} ${request.url.split('?')[0]} -> ${statusCode}`,
        stack ?? String(exception),
      );
    }

    // Normalize message to always return as string for consistency
    // Each validation message is already a full sentence: drop repeats and keep one full stop.
    const normalizedMessage = Array.isArray(message)
      ? [
          ...new Set(
            message.map((item) => String(item).trim().replace(/\.+$/, '')),
          ),
        ]
          .filter(Boolean)
          .map((item) => `${item}.`)
          .join(' ')
      : message;
    const errorDetails = (response.locals as Record<string, unknown>)[
      'errorDetails'
    ];

    response.status(statusCode).json({
      success: false,
      statusCode,
      errorCode,
      message: normalizedMessage,
      ...(process.env.NODE_ENV !== 'production' && errorDetails
        ? { details: errorDetails }
        : {}),
      timestamp: new Date().toISOString(),
      path: request.url,
    });
  }
}
