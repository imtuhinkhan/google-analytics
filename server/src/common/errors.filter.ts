import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { GoogleApiError } from '../google/analytics-api';
import { ReconnectRequiredError } from '../google/google-auth.service';
import { NotConnectedError } from '../realtime/property-sync.service';

/** Turns Google and connection errors into clear JSON for the front end. */
@Catch()
export class ErrorsFilter implements ExceptionFilter {
  private readonly log = new Logger('Errors');

  catch(err: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    if (res.headersSent) return;
    if (err instanceof HttpException) {
      res.status(err.getStatus()).json(err.getResponse());
      return;
    }
    if (err instanceof ReconnectRequiredError) {
      res.status(409).json({ statusCode: 409, code: 'reconnect_required', message: 'Reconnect your Google account' });
      return;
    }
    if (err instanceof NotConnectedError) {
      res.status(409).json({ statusCode: 409, code: 'not_connected', message: err.message });
      return;
    }
    if (err instanceof GoogleApiError) {
      const status = err.isQuota ? 429 : err.isPermission ? 403 : 502;
      res.status(status).json({ statusCode: status, code: 'google_error', message: err.message });
      return;
    }
    this.log.error(err instanceof Error ? err.stack : String(err));
    res.status(500).json({ statusCode: 500, message: 'Something went wrong' });
  }
}
