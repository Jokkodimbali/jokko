import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import {
  createApiResponse,
  createPaginatedResponse,
} from '../../../shared/dto/api-response.dto';
import { CategoriesFacade } from '../../application/services/categories-facade.service';
import { API_DOCS } from '../../../core/messages/api-docs.messages';
import { ApiStandardSuccessResponse } from '../../../shared/swagger/api-response-swagger.dto';
import { SWAGGER_RESPONSE_EXAMPLES } from '../../../shared/swagger/swagger-response.examples';

@ApiTags(API_DOCS.categories.tag)
@Controller('categories')
export class CategoriesController {
  constructor(private readonly categoriesFacade: CategoriesFacade) {}

  @Get('structure')
  @ApiOperation({
    summary: 'Lister les catégories actives avec leurs sous-categories',
  })
  async listActiveStructure() {
    const result = await this.categoriesFacade.listActiveCategoryStructure();
    return createApiResponse(
      result,
      'Structure des catégories récupérée avec succès.',
    );
  }

  @Get()
  @ApiOperation({ summary: API_DOCS.categories.listSummary })
  @ApiStandardSuccessResponse({
    status: 200,
    description: API_DOCS.categories.listSuccess,
    messageExample: API_DOCS.categories.listSuccess,
    dataSchema: {
      type: 'array',
      items: {
        type: 'object',
      },
      example: SWAGGER_RESPONSE_EXAMPLES.categories.listData,
    },
  })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  async listActive(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    // Anything that is not a sensible page number falls back to the default.
    const bounded = (
      value: string | undefined,
      fallback: number,
      max: number,
    ) => {
      const parsed = Number.parseInt(value ?? '', 10);
      return parsed >= 1 ? Math.min(parsed, max) : fallback;
    };
    const p = bounded(page, 1, 10_000);
    const l = bounded(limit, 100, 100);
    const result = await this.categoriesFacade.listActiveCategories(p, l);
    return createPaginatedResponse(result.items, result.total, p, l);
  }
}
