import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Staff, StaffDetails } from '@models/staff';
import { API_URL } from './api-config';

@Injectable({ providedIn: 'root' })
export class StaffService {
  private readonly http = inject(HttpClient);
  private readonly base = inject(API_URL) + '/admin/staff';

  list() {
    return this.http.get<Staff[]>(this.base);
  }

  invite(details: StaffDetails & { email: string }) {
    return this.http.post<Staff>(this.base, details);
  }

  update(id: number, details: StaffDetails & { revision: number }) {
    return this.http.patch<Staff>(`${this.base}/${id}`, details);
  }

  setEnabled(id: number, enabled: boolean, revision: number) {
    return this.http.put<Staff>(`${this.base}/${id}/status`, { enabled, revision });
  }

  resend(id: number) {
    return this.http.post<Staff>(`${this.base}/${id}/resend`, null);
  }
}
