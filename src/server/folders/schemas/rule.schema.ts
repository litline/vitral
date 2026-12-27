import { ID_PARAMS } from '../../crosscutting/common/schemas/id-params.schema';

const object = (properties: Record<string, object>) => ({
    type: 'object',
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
});
const ITEMS = {
    type: 'array',
    maxItems: 50,
    items: {
        oneOf: [
            object({ tag: { type: 'integer', minimum: 1, maximum: 999_999_999 } }),
            object({ folder: ID_PARAMS.properties.id }),
        ],
    },
};

/** `FolderRule` */
export const RULE = object({
    all: { type: 'array', maxItems: 20, items: object({ any: { ...ITEMS, minItems: 1 } }) },
    none: ITEMS,
});
