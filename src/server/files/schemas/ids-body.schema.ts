import { ID_PARAMS } from '../../crosscutting/common/schemas/id-params.schema';

/** Changes over many files at once */
export const IDS_BODY = {
    type: 'object',
    properties: {
        ids: { type: 'array', minItems: 1, maxItems: 1000, uniqueItems: true, items: ID_PARAMS.properties.id },
    },
    required: ['ids'],
    additionalProperties: false,
};
