import { ContainerModule } from 'inversify';

import { IHTTPController } from '../crosscutting/http-server/interfaces';

import { TagsController } from './controllers/tags.controller';
import { ITagService } from './interfaces/tag.service.interface';
import { TagService } from './services/tag.service';
import { TagsTokens } from './tags.tokens';

const tagsModule = new ContainerModule(({ bind }) => {
    bind<ITagService>(TagsTokens.ITagService).to(TagService).inSingletonScope();
    bind<IHTTPController>(TagsTokens.ITagsController).to(TagsController);
});

export { tagsModule, TagsTokens };
