import { Media } from './entities';
import { Accreditation } from './accreditation';

export interface CourseAccreditation {
  courseId: number;
  accreditationId: number;
  accreditation?: Accreditation | null;
  startsAt: number;
  endsAt: number;
}

/** Older courses may have no duration or semester. */
export interface Course {
  id: number;
  code?: string | null;
  name: string;
  description?: string | null;
  durationHours?: number | null;
  semester?: number | null;
  programId?: number | null;
  photoMediaId?: number | null;
  photo?: (Pick<Media, 'id'> & Partial<Media>) | null;
  averageRate?: number | null;
}

/**
 * Body of POST / PUT `/courses`. The API patches on PUT: an omitted `code` or
 * `photoMediaId` keeps the stored value (it can never be cleared).
 */
export interface CourseInput {
  code?: string;
  name: string;
  description?: string;
  durationHours?: number;
  semester?: number;
  programId: number;
  photoMediaId?: number;
}
