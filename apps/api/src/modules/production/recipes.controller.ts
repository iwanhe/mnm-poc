import { Body, Controller, Inject, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { CommandEndpoint, CreateEndpoint, ReadEndpoint } from '../../platform/http/endpoints.js';
import { VersionDto } from '../../platform/http/fields.js';
import { IdempotencyKey } from '../../platform/idempotency/idempotency-key.decorator.js';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import {
  CreateRecipeDto,
  ListRecipesQuery,
  RecipePageDto,
  RecipeVersionDto,
  RetireRecipeDto,
  UpdateRecipeVersionDto,
} from './recipes.dto.js';
import { RecipesService } from './recipes.service.js';

const READ = 'recipe.read';
const CREATE = 'recipe.create';

@ApiTags('recipes')
@Controller()
export class RecipesController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(RecipesService) private readonly recipes: RecipesService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @ReadEndpoint('recipes', {
    operationId: 'listRecipes',
    summary: 'Recipe di BU user, satu per item',
    permission: READ,
    type: RecipePageDto,
  })
  list(@Actor() ctx: ActorContext, @Query() query: ListRecipesQuery): Promise<RecipePageDto> {
    return this.db.run(ctx, (tx) => this.recipes.list(tx, ctx, query));
  }

  @CreateEndpoint('recipes', {
    operationId: 'createRecipe',
    summary: 'Buat recipe beserta versi pertamanya. Hasilnya id versi itu',
    permission: CREATE,
    type: CreatedDocumentDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: CreateRecipeDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'recipe.create', key, body, (tx) =>
      this.recipes.create(tx, ctx, body),
    );
  }

  @ReadEndpoint('recipe-versions/:id', {
    operationId: 'getRecipeVersion',
    summary: 'Isi satu versi beserta riwayat approval',
    permission: READ,
    type: RecipeVersionDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<RecipeVersionDto> {
    return this.db.run(ctx, (tx) => this.recipes.detail(tx, ctx, id));
  }

  @CommandEndpoint('recipe-versions/:id', {
    operationId: 'updateRecipeVersion',
    summary: 'Ubah draft atau yang ditolak; seluruh isinya diganti',
    permission: CREATE,
    method: 'put',
  })
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...content }: UpdateRecipeVersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.recipes.update(tx, ctx, id, version, content));
  }

  @CommandEndpoint('recipe-versions/:id/submit', {
    operationId: 'submitRecipeVersion',
    summary: 'Ajukan ke Manajer Produksi',
    permission: CREATE,
  })
  submit(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.recipes.submit(tx, ctx, id, version));
  }

  @CommandEndpoint('recipe-versions/:id/withdraw', {
    operationId: 'withdrawRecipeVersion',
    summary: 'Tarik kembali menjadi draft',
    permission: CREATE,
  })
  withdraw(@Actor() ctx: ActorContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.db.run(ctx, (tx) => this.recipes.withdraw(tx, ctx, id));
  }

  @CreateEndpoint('recipe-versions/:id/revise', {
    operationId: 'reviseRecipeVersion',
    summary: 'Buat versi baru dengan isi yang sama',
    permission: CREATE,
    type: CreatedDocumentDto,
  })
  revise(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'recipe.revise', key, { id }, (tx) =>
      this.recipes.revise(tx, ctx, id),
    );
  }

  @CommandEndpoint('recipe-versions/:id/retire', {
    operationId: 'retireRecipeVersion',
    summary: 'Hentikan versi yang berlaku',
    permission: 'recipe.retire',
  })
  retire(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, reason }: RetireRecipeDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.recipes.retire(tx, ctx, id, version, reason));
  }
}
