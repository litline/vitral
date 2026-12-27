import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { ValidateBody, ValidateParams } from '../../crosscutting/common/middlewares';
import { ID_PARAMS } from '../../crosscutting/common/schemas/id-params.schema';
import { CreatedHTTPResponse, HTTPResponse } from '../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPRoute } from '../../crosscutting/http-server/interfaces';

import { IClaimService } from '../interfaces/claim.service.interface';
import { ISharedService } from '../interfaces/shared.service.interface';
import { SharesTokens } from '../shares.tokens';

const { id: ID } = ID_PARAMS.properties;
const PASS = { type: 'string', minLength: 1, maxLength: 1000 };
const SECRET = { type: 'string', minLength: 1, maxLength: 100 };
const text = (maxLength: number) => ({ type: 'string', maxLength, pattern: '\\S' });
const object = (properties: Record<string, object>, optional: string[] = []) => ({
    type: 'object',
    properties,
    required: Object.keys(properties).filter((key) => !optional.includes(key)),
    additionalProperties: false,
});
const CLAIM = {
    ...object(
        {
            secret: SECRET,
            reason: { enum: ['copyright', 'other'] },
            name: text(200),
            email: { type: 'string', maxLength: 320, pattern: '^\\S+@\\S+$' },
            work: text(500),
            text: text(4000),
            fileIds: { type: 'array', maxItems: 10_000, uniqueItems: true, items: ID },
            truthful: { const: true },
        },
        ['name', 'email', 'work', 'fileIds'],
    ),
    if: { properties: { reason: { const: 'copyright' } } },
    then: { required: ['name', 'email', 'work'] },
};

/** The only door without an account. It only reads what is in the link, and the rest of the API does not know it */
@injectable()
export class SharedController implements IHTTPController {
    public readonly path = '/shared/:id';
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(SharesTokens.ISharedService) private readonly sharedService: ISharedService,
        @inject(SharesTokens.IClaimService) private readonly claimService: Pick<IClaimService, 'create'>,
    ) {
        const post = (path: string, action: IHTTPRoute['action'], schema: object, params = ID_PARAMS): IHTTPRoute => ({
            method: EHTTPMethod.POST,
            path,
            action: action.bind(this),
            middlewares: { before: [new ValidateParams(params), new ValidateBody(schema)] },
        });

        this.routes = [
            post(
                '/open',
                this.open,
                object({ secret: SECRET, password: { type: 'string', maxLength: 200 }, pass: PASS }, [
                    'password',
                    'pass',
                ]),
            ),
            post(
                '/connections',
                this.connect,
                object({ pass: PASS, sdp: { type: 'string', minLength: 1, maxLength: 65_536 } }),
            ),
            post(
                '/downloads',
                this.downloads,
                object({
                    pass: PASS,
                    fileIds: { type: 'array', minItems: 1, maxItems: 100, uniqueItems: true, items: ID },
                }),
            ),
            post('/claims', this.claim, CLAIM),
            post('/files/:fileId/download', this.download, object({ pass: PASS }), {
                type: 'object',
                properties: { id: ID, fileId: ID } as typeof ID_PARAMS.properties,
                required: ['id', 'fileId'],
            }),
        ];
    }

    public async open({ params, body }: Request, response: Response) {
        const shared = await this.sharedService.open(
            params['id'] as string,
            body.secret,
            body.password,
            body.pass,
        );

        await new HTTPResponse(shared, {}).reply(response);
    }

    public async connect({ params, body }: Request, response: Response) {
        const sdp = await this.sharedService.connect(params['id'] as string, body.pass, body.sdp);

        await new HTTPResponse({ sdp }, {}).reply(response);
    }

    public async claim({ params, body }: Request, response: Response) {
        const receipt = await this.claimService.create(params['id'] as string, body);

        await new CreatedHTTPResponse(receipt).reply(response);
    }

    public async download({ params, body }: Request, response: Response) {
        const { id, fileId } = params as Record<string, string>;

        await new HTTPResponse(await this.sharedService.download(id, fileId, body.pass), {}).reply(response);
    }

    public async downloads({ params, body }: Request, response: Response) {
        const downloads = await this.sharedService.downloads(params['id'] as string, body.fileIds, body.pass);

        await new HTTPResponse(downloads, {}).reply(response);
    }
}
