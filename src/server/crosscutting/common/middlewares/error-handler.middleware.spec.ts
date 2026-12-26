import { getLoggerService } from '@mocks/logger-service.mock';
import { getRequest } from '@mocks/request.mock';
import { getResponse } from '@mocks/response.mock';

import { HTTPError } from '../errors/http-error';

import { ErrorHandler } from './error-handler.middleware';

describe('ErrorHandler', () => {
    const logger = getLoggerService();
    const handler = new ErrorHandler(logger);

    it('should have the 4 parameters Express looks for', () => {
        expect(handler.handle.bind(handler)).toHaveLength(4);
    });

    it('should answer that the request is wrong', () => {
        const response = getResponse();

        handler.handle(Object.assign(new Error('Unexpected token'), { status: 400 }), getRequest(), response, vi.fn());

        expect(response.sendStatus).toHaveBeenCalledWith(400);
        expect(logger.warn).toHaveBeenCalledOnce();
    });

    it('should answer what the code decided', () => {
        const response = getResponse();

        handler.handle(new HTTPError(409, 'QUOTA_EXCEEDED', 'No space'), getRequest(), response, vi.fn());

        expect(response.status).toHaveBeenCalledWith(409);
        expect(response.send).toHaveBeenCalledWith({ message: 'No space', code: 'QUOTA_EXCEEDED', reason: 'No space' });
        expect(logger.error).not.toHaveBeenCalled();
    });

    it('should log it when it is our fault', () => {
        handler.handle(new HTTPError(503, 'UNAVAILABLE', 'Block IO'), getRequest(), getResponse(), vi.fn());

        expect(logger.error).toHaveBeenCalledOnce();
    });

    it('should log and hide any other error', () => {
        const response = getResponse();
        const error = new Error('secret');

        handler.handle(error, getRequest({ path: '/login' }), response, vi.fn());

        expect(logger.error).toHaveBeenCalledWith('Unhandled error', { method: 'GET', path: '/login', error });
        expect(response.status).toHaveBeenCalledWith(500);
        expect(JSON.stringify(vi.mocked(response.send).mock.calls)).not.toContain('secret');
    });

    it('should let Express close an answer that already started', () => {
        const next = vi.fn();
        const error = new Error('late');

        handler.handle(error, getRequest(), Object.assign(getResponse(), { headersSent: true }), next);

        expect(next).toHaveBeenCalledWith(error);
    });
});
