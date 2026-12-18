import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { FileInterceptor } from '@nestjs/platform-express';
import { RoleUtilisateur } from '@prisma/client';
import { memoryStorage } from 'multer';
import { CurrentUser } from '../../../auth/security/current-user.decorator';
import type { AuthUser } from '../../../auth/security/auth-user.type';
import { JwtAuthGuard } from '../../../auth/security/jwt-auth.guard';
import {
  appHttpException,
  appMessage,
} from '../../../core/http/app-http.exception';
import { createApiResponse } from '../../../shared/dto/api-response.dto';
import { CloudinaryMediaService } from '../../../shared/media/cloudinary-media.service';
import { Roles, RolesGuard } from '../../../shared/guards/roles.guard';
import { AdminServiceStructureService } from '../../application/services/admin-service-structure.service';
import { ApplyCategorySpaceDto } from '../dto/apply-category-space.dto';
import { AssignServiceSubCategoriesDto } from '../dto/assign-service-subcategories.dto';
import { BulkCreateServiceCategoriesDto } from '../dto/bulk-create-service-categories.dto';
import { BulkCreateServiceSubCategoriesDto } from '../dto/bulk-create-service-subcategories.dto';
import { UpdateServiceSubCategoryDto } from '../dto/update-service-subcategory.dto';
import { CreateServiceSubCategoryDto } from '../dto/create-service-subcategory.dto';

type UploadedServiceImageFile = {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
};

const allowedServiceImageMimeTypes = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/svg+xml',
]);

@ApiTags('Administration - Structure des services')
@ApiBearerAuth()
@Controller('admin/service-structure')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AdminServiceStructureController {
  constructor(
    private readonly serviceStructure: AdminServiceStructureService,
    private readonly cloudinaryMedia: CloudinaryMediaService,
  ) {}

  @Get()
  @Roles(RoleUtilisateur.ADMIN)
  @ApiOperation({ summary: "Récupérer l'arborescence des services" })
  async getStructure(@CurrentUser() user: AuthUser) {
    const result = await this.serviceStructure.getStructure(user);
    return createApiResponse(
      result,
      appMessage('ADMIN_SERVICE_STRUCTURE_RETRIEVED').message,
    );
  }

  @Post('categories/bulk')
  @Roles(RoleUtilisateur.ADMIN)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Importer plusieurs catégories de services' })
  async bulkCreateCategories(
    @CurrentUser() user: AuthUser,
    @Body() dto: BulkCreateServiceCategoriesDto,
  ) {
    const result = await this.serviceStructure.bulkCreateCategories(
      user,
      dto.categories,
    );
    return createApiResponse(
      result,
      appMessage('ADMIN_CATEGORIES_BULK_CREATED').message,
    );
  }

  @Post('subcategories')
  @Roles(RoleUtilisateur.ADMIN)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Créer une sous-catégorie de services' })
  async createSubCategory(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateServiceSubCategoryDto,
  ) {
    const result = await this.serviceStructure.createSubCategory(user, dto);
    return createApiResponse(
      result,
      appMessage('ADMIN_SERVICE_SUBCATEGORY_CREATED').message,
    );
  }

  @Post('subcategories/bulk')
  @Roles(RoleUtilisateur.ADMIN)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Importer plusieurs sous-catégories de services' })
  async bulkCreateSubCategories(
    @CurrentUser() user: AuthUser,
    @Body() dto: BulkCreateServiceSubCategoriesDto,
  ) {
    const result = await this.serviceStructure.bulkCreateSubCategories(
      user,
      dto.subCategories,
    );
    return createApiResponse(
      result,
      appMessage('ADMIN_SERVICE_SUBCATEGORIES_CREATED').message,
    );
  }

  @Patch('categories/:categoryId/subcategories')
  @Roles(RoleUtilisateur.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Affecter les sous-catégories à une catégorie' })
  async assignSubCategories(
    @CurrentUser() user: AuthUser,
    @Param('categoryId') categoryId: string,
    @Body() dto: AssignServiceSubCategoriesDto,
  ) {
    const result = await this.serviceStructure.assignSubCategories(
      user,
      categoryId,
      dto,
    );
    return createApiResponse(
      result,
      appMessage('ADMIN_SERVICE_SUBCATEGORIES_ASSIGNED').message,
    );
  }

  @Patch('categories/:categoryId/subcategories/space')
  @Roles(RoleUtilisateur.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Appliquer le type d’espace à toute une catégorie' })
  async applyCategorySpace(
    @CurrentUser() user: AuthUser,
    @Param('categoryId') categoryId: string,
    @Body() dto: ApplyCategorySpaceDto,
  ) {
    const result = await this.serviceStructure.applyCategorySpace(
      user,
      categoryId,
      dto.professionalSpaceType,
    );
    return createApiResponse(
      result,
      'Type d’espace appliqué à toute la catégorie.',
    );
  }

  @Delete('categories/:categoryId')
  @Roles(RoleUtilisateur.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Supprimer définitivement une catégorie vide',
  })
  async deleteEmptyCategory(
    @CurrentUser() user: AuthUser,
    @Param('categoryId') categoryId: string,
  ) {
    const result = await this.serviceStructure.deleteEmptyCategory(
      user,
      categoryId,
    );
    return createApiResponse(
      result,
      appMessage('ADMIN_SERVICE_CATEGORY_DELETED').message,
    );
  }

  @Patch('subcategories/:subCategoryId')
  @Roles(RoleUtilisateur.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Définir le type d’espace d’une sous-catégorie' })
  async updateSubCategory(
    @CurrentUser() user: AuthUser,
    @Param('subCategoryId') subCategoryId: string,
    @Body() dto: UpdateServiceSubCategoryDto,
  ) {
    const result = await this.serviceStructure.updateSubCategory(
      user,
      subCategoryId,
      dto.professionalSpaceType ?? null,
    );
    return createApiResponse(result, 'Sous-catégorie mise à jour.');
  }

  @Delete('subcategories/:subCategoryId')
  @Roles(RoleUtilisateur.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Supprimer définitivement une sous-catégorie non affectée',
  })
  async deleteUnusedSubCategory(
    @CurrentUser() user: AuthUser,
    @Param('subCategoryId') subCategoryId: string,
  ) {
    const result = await this.serviceStructure.deleteUnusedSubCategory(
      user,
      subCategoryId,
    );
    return createApiResponse(
      result,
      appMessage('ADMIN_SERVICE_SUBCATEGORY_DELETED').message,
    );
  }

  @Post('images')
  @Roles(RoleUtilisateur.ADMIN)
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(
    FileInterceptor('image', {
      storage: memoryStorage(),
      limits: { fileSize: 2 * 1024 * 1024 },
      fileFilter: (_request, file, callback) => {
        if (!allowedServiceImageMimeTypes.has(file.mimetype)) {
          callback(appHttpException('VALIDATION_REQUEST_INVALID'), false);
          return;
        }
        callback(null, true);
      },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Importer une image de catégorie' })
  async uploadCategoryImage(
    @UploadedFile() file: UploadedServiceImageFile | undefined,
  ) {
    if (!file) {
      throw appHttpException('VALIDATION_REQUEST_INVALID');
    }

    const uploaded = await this.cloudinaryMedia
      .upload({
        buffer: file.buffer,
        originalName: file.originalname || 'service-category',
        mimeType: file.mimetype,
        folder: 'jokko/service-categories',
      })
      .catch(() => {
        throw appHttpException('VALIDATION_REQUEST_INVALID');
      });
    return createApiResponse(
      { imageUrl: uploaded.secureUrl },
      appMessage('ADMIN_SERVICE_IMAGE_UPLOADED').message,
    );
  }
}
