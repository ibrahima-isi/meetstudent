import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpContext, HttpContextToken } from '@angular/common/http';
import { Observable } from 'rxjs';
import { Tag } from '@models/school';
import { API_URL } from './api-config';

// Identifies a draft locally without retaining its text or sending a new header.
export const TAG_DRAFT = new HttpContextToken<string | null>(() => null);

@Injectable({ providedIn: 'root' })
export class TagService {
  private readonly http = inject(HttpClient);
  private readonly base = `${inject(API_URL)}/tags`;

  /** Every tag (the endpoint is not paginated). */
  list(): Observable<Tag[]> {
    return this.http.get<Tag[]>(this.base);
  }

  create(name: string, draft = crypto.randomUUID()): Observable<Tag> {
    const context = new HttpContext().set(TAG_DRAFT, draft);
    return this.http.post<Tag>(this.base, { name }, { context });
  }

  delete(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/${id}`);
  }
}
