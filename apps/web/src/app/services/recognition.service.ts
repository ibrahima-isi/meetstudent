import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Page } from '@models/entities';
import { environment } from '../../environments/environment';

export type RecognitionTarget = 'schools' | 'programs';

/** Decision years are as precise as the source allows. Year ranges do not establish current validity. */
export interface Recognition {
  authority: 'MESRI' | 'ANAQ-Sup' | 'CAMES';
  kind: 'APPROVAL' | 'PROVISIONAL_APPROVAL' | 'EXTENSION' | 'AUTHORIZATION' | 'ACCREDITATION' | 'REFUSAL' | 'RECOGNITION';
  reference: string;
  sourceUrl: string;
  startsAt: number | null;
  endsAt: number | null;
  scope: string | null;
  programId: number | null;
  programName: string | null;
}

@Injectable({ providedIn: 'root' })
export class RecognitionService {
  private readonly http = inject(HttpClient);

  list(target: RecognitionTarget, id: number, page: number) {
    return this.http.get<Page<Recognition>>(`${environment.apiUrl}/${target}/${id}/recognitions`, {
      params: { page, size: 3 },
    });
  }
}
