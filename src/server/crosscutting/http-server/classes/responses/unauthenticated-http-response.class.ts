import { BaseError } from '../../../common/errors/base-error';
import { EHTTPErrorCode } from '../../enums/http-error-code.enum';
import { ErrorHTTPResponse } from './error-http-response.class';

export class UnauthenticatedHTTPResponse extends ErrorHTTPResponse {
    constructor(reason = 'Missing or invalid session.') {
        const message = 'Unauthorized';
        const error = new BaseError(message, EHTTPErrorCode.UNAUTHORIZED, reason);

        super(error);

        this.code = 401;
    }
}
