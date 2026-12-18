import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { ApiResponse } from '../../../core/http/api-response.models';
import { unwrapApiResponse } from '../../../core/http/api-response.utils';
import { AdminKycProfile, AdminPaginatedResult } from './admin.models';

@Injectable({ providedIn: 'root' })
export class AdminKycService {
  private readonly http = inject(HttpClient);
  private readonly kycUrl = `${environment.apiUrl}/admin/kyc`;

  listPending(limit = 12, offset = 0): Observable<AdminPaginatedResult<AdminKycProfile>> {
    return this.http
      .get<ApiResponse<AdminKycProfile[]>>(this.kycUrl, {
        params: { status: 'EN_ATTENTE', limit, offset },
      })
      .pipe(
        map((response) => ({
          items: unwrapApiResponse(response),
          pagination: response.meta?.[
            'pagination'
          ] as AdminPaginatedResult<AdminKycProfile>['pagination'],
        })),
      );
  }

  get(profileId: string): Observable<AdminKycProfile> {
    return this.http
      .get<ApiResponse<AdminKycProfile>>(`${this.kycUrl}/${profileId}`)
      .pipe(map((response) => unwrapApiResponse(response)));
  }

  approve(profileId: string): Observable<AdminKycProfile> {
    return this.http
      .patch<ApiResponse<AdminKycProfile>>(`${this.kycUrl}/${profileId}/approve`, {})
      .pipe(map((response) => unwrapApiResponse(response)));
  }

  reject(profileId: string, reason: string): Observable<AdminKycProfile> {
    return this.http
      .patch<ApiResponse<AdminKycProfile>>(`${this.kycUrl}/${profileId}/reject`, { reason })
      .pipe(map((response) => unwrapApiResponse(response)));
  }
}
