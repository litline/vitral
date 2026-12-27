import { NextFunction, Request, Response } from 'express';
import { injectable } from 'inversify';
import { extname } from 'node:path';

import { IHTTPMiddleware } from '../../http-server/interfaces/http-middleware.interface';

@injectable()
export class SecurityHeaders implements IHTTPMiddleware {
    handle(request: Request, response: Response, next: NextFunction) {
        // Screens must never be framed by other sites (clickjacking)
        response.header('Content-Security-Policy', "frame-ancestors 'none'");
        response.header('X-Frame-Options', 'DENY');
        response.header('X-Content-Type-Options', 'nosniff');
        response.header('Referrer-Policy', 'strict-origin-when-cross-origin');

        // Only for whoever has the link
        if (/^\/(s|claims)\//.test(request.path)) {
            response.header('X-Robots-Tag', 'noindex');
        }

        // Screens and API carry personal data: only static files can be cached
        if (!extname(request.path)) {
            response.header('Cache-Control', 'no-store');
        }

        next();
    }
}
