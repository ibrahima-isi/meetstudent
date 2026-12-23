export interface AbstractEntity {
  id?: number;
  createdAt?: string;
  modifiedAt?: string;
  createdBy?: number;
  modifiedBy?: number;
}

export interface BaseEntity extends AbstractEntity {
  code?: string;
  name: string;
}

export interface Role {
  id?: number;
  name: string;
  description?: string;
}

export interface Address {
  location: string;
  city: string;
  country: string;
}

export type MediaCategory =
  | 'DIPLOMA'
  | 'CERTIFICATE'
  | 'BULLETIN'
  | 'PRESENTATION_VIDEO'
  | 'SCHOOL_LOGO'
  | 'SCHOOL_COVER'
  | 'COURSE_PHOTO'
  | 'PROGRAM_PHOTO'
  | 'USER_PHOTO';

export type VerificationStatus = 'PENDING' | 'VERIFIED' | 'REJECTED';

/**
 * A stored file. Uploads return this; entities reference it by id.
 *
 * `publicUrl` is set ONLY for PUBLIC media and is relative to the server root
 * (e.g. `/uploads/public/x.png`) — NOT to the `/api/v1` base. Resolve it with
 * `MediaService.resolveUrl()` rather than prefixing `environment.apiUrl`.
 *
 * PRIVATE media has `publicUrl: null` and must be fetched as a blob from
 * `GET /api/v1/media/{id}`; a plain `<img src>` sends no Authorization header
 * and gets a 403.
 */
export interface Media {
  id: number;
  category: MediaCategory;
  visibility: 'PUBLIC' | 'PRIVATE';
  verificationStatus: VerificationStatus | null;
  rejectionReason: string | null;
  originalFilename: string;
  contentType: string;
  sizeBytes: number;
  publicUrl: string | null;
}

export type ExpertStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface User extends AbstractEntity {
  firstname: string;
  lastname: string;
  birthday?: string;
  phone?: string | null;
  email: string;
  /** Absent from older payloads; only an explicit `false` means "to confirm". */
  emailVerified?: boolean;
  /** Approval of an Expert (teacher) account; absent for other roles. Sent to the account owner only. */
  expertStatus?: ExpertStatus;
  /** Why an expert was rejected, when the admin gave a reason. */
  expertStatusReason?: string;
  role: Role;
  qualification?: string;
  /** Private media — fetch content via MediaService.blobUrl(id), not <img src>. */
  diplomas?: Media[];
  certificates?: Media[];
  presentationVideo?: Media | null;
  /** Public URL of the current USER_PHOTO. */
  photoUrl?: string;
  wishlist?: School[];
}

export interface Tag extends AbstractEntity {
  name: string;
}

export interface Accreditation extends AbstractEntity {
  name: string;
  /** The API sends only id, code, name and description; nothing else is invented. */
  code?: string;
  description?: string | null;
}

export interface School extends BaseEntity {
  /** Detail response only. The listing source does not establish accreditation. */
  catalogueSourceUrl?: string | null;
  creation?: string;
  address: Address;
  /** Write: id of an already-uploaded media (ADMIN-only upload). */
  logoMediaId?: number;
  coverMediaId?: number;
  /** Read: resolved public media, carries `publicUrl`. */
  logo?: Media | null;
  cover?: Media | null;
  programs?: Program[];
  schoolRates?: SchoolRate[];
  tags?: Tag[];
  accreditations?: Accreditation[];
  // Transient fields for UI compatibility
  type?: string;
  description?: string;
  rating?: number;
  reviewCount?: number;
  /** Absolute image URLs resolved from `logo`/`cover` by the service layer. */
  logoImageUrl?: string;
  coverImageUrl?: string;
}

/** Closed list the API accepts for a programme level. */
export const PROGRAM_LEVELS = ['BTS_DUT', 'LICENCE', 'MASTER', 'DOCTORAT', 'AUTRE'] as const;
export type ProgramLevel = (typeof PROGRAM_LEVELS)[number];

/** Translation key of a level, only for a value of the closed list. */
export function programLevelKey(level: string | null | undefined): string | null {
  return level && (PROGRAM_LEVELS as readonly string[]).includes(level) ? `programDetail.levels.${level}` : null;
}

export interface Program extends BaseEntity {
  /** Detail response only. The listing source does not establish accreditation. */
  catalogueSourceUrl?: string | null;
  /** Optional, plain text. */
  description?: string | null;
  /** Seats the administrator declares open; absent when unknown (0 means full). */
  availableSeats?: number | null;
  /** Yearly fee; absent when unknown. */
  annualFee?: number | null;
  annualFeeCurrency?: 'XOF' | 'USD' | 'EUR' | null;
  level?: ProgramLevel | null;
  duration?: number | null; // In years
  /** Write: media id. Read: resolved `photo`. */
  photoMediaId?: number;
  photo?: Media | null;
  schoolId?: number;
  /** Name of the school the program belongs to; absent when the API has none. */
  schoolName?: string | null;
  schoolCode?: string | null;
  /** Average of the ratings, as the API names it; absent until someone rates. */
  averageRate?: number | null;
  school?: School;
  courses?: Course[];
  programRates?: ProgramRate[];
  accreditations?: Accreditation[];
  // Transient fields for UI compatibility
  rating?: number;
  reviewCount?: number;
  startDate?: string;
  /** Absolute image URL resolved from `photo` by the service layer. */
  photoImageUrl?: string;
}

export interface Course extends BaseEntity {
  durationHours?: number | null;
  semester?: number | null;
  /** Optional, plain text. */
  description?: string | null;
  /** Write: media id. Read: resolved `photo`. */
  photoMediaId?: number;
  photo?: Media | null;
  programId?: number;
  /** Name of the program the course belongs to; absent when the API has none. */
  programName?: string | null;
  /** Average of the ratings, as the API names it; absent until someone rates. */
  averageRate?: number | null;
  program?: Program;
  courseRates?: CourseRate[];
  /** Absolute image URL resolved from `photo` by the service layer. */
  photoImageUrl?: string;
}

export interface Rate extends AbstractEntity {
  note: number;
  comment: string;
  user?: User;
}

export interface SchoolRate extends Rate {
  school?: School;
}

export interface ProgramRate extends Rate {
  program?: Program;
}

export interface CourseRate extends Rate {
  course?: Course;
}

export interface Page<T> {
  content: T[];
  pageable: {
    sort: {
      empty: boolean;
      sorted: boolean;
      unsorted: boolean;
    };
    offset: number;
    pageNumber: number;
    pageSize: number;
    paged: boolean;
    unpaged: boolean;
  };
  last: boolean;
  totalPages: number;
  totalElements: number;
  size: number;
  number: number;
  sort: {
    empty: boolean;
    sorted: boolean;
    unsorted: boolean;
  };
  first: boolean;
  numberOfElements: number;
  empty: boolean;
}

export interface LoginResponse {
  accessToken: string;
  refreshToken: string;
}

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  user?: User;
}
