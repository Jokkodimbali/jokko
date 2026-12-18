import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RoleUtilisateur } from '@prisma/client';
import { CurrentUser } from '../../../auth/security/current-user.decorator';
import type { AuthUser } from '../../../auth/security/auth-user.type';
import { JwtAuthGuard } from '../../../auth/security/jwt-auth.guard';
import { appMessage } from '../../../core/http/app-http.exception';
import {
  createApiResponse,
  createPaginatedResponse,
} from '../../../shared/dto/api-response.dto';
import { Roles, RolesGuard } from '../../../shared/guards/roles.guard';
import { RejectKycDto } from '../../../professionals/presentation/dto/reject-kyc.dto';
import { AdminMedicalCredentialsService } from '../../application/services/admin-medical-credentials.service';
import { ListMedicalCredentialsQueryDto } from '../dto/list-medical-credentials-query.dto';

@ApiTags('Administration - Diplômes médicaux')
@ApiBearerAuth()
@Controller('admin/medical-credentials')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AdminMedicalCredentialsController {
  constructor(
    private readonly medicalCredentials: AdminMedicalCredentialsService,
  ) {}

  @Get()
  @Roles(RoleUtilisateur.ADMIN)
  @ApiOperation({ summary: 'Lister les diplômes médicaux à vérifier' })
  async listPending(
    @CurrentUser() user: AuthUser,
    @Query() query: ListMedicalCredentialsQueryDto,
  ) {
    const result = await this.medicalCredentials.listPending(user, query);
    const response = createPaginatedResponse(
      result.items,
      result.total,
      Math.floor(result.offset / result.limit) + 1,
      result.limit,
    );
    response.message = appMessage(
      'ADMIN_MEDICAL_CREDENTIALS_RETRIEVED',
    ).message;
    return response;
  }

  @Patch(':professionalId/certify')
  @Roles(RoleUtilisateur.ADMIN)
  @ApiOperation({ summary: 'Certifier les diplômes médicaux du médecin' })
  async certify(
    @CurrentUser() user: AuthUser,
    @Param('professionalId') professionalId: string,
  ) {
    const result = await this.medicalCredentials.certify(user, professionalId);
    return createApiResponse(
      result,
      appMessage('ADMIN_MEDICAL_CREDENTIALS_CERTIFIED').message,
    );
  }

  @Patch(':professionalId/reject')
  @Roles(RoleUtilisateur.ADMIN)
  @ApiOperation({ summary: 'Rejeter les diplômes médicaux du médecin' })
  async reject(
    @CurrentUser() user: AuthUser,
    @Param('professionalId') professionalId: string,
    @Body() body: RejectKycDto,
  ) {
    const result = await this.medicalCredentials.reject(
      user,
      professionalId,
      body.reason,
    );
    return createApiResponse(
      result,
      appMessage('ADMIN_MEDICAL_CREDENTIALS_REJECTED').message,
    );
  }
}
