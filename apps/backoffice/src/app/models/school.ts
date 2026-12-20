import type { Program } from './program';
import { Media, MediaCategory } from './entities';

export interface Tag {
  id?: number;
  name: string;
}

export type SchoolMediaCategory = Extract<MediaCategory, 'SCHOOL_LOGO' | 'SCHOOL_COVER'>;

/** The media embedded in a school: only `id` and `publicUrl` are relied upon. */
export type SchoolMedia = Pick<Media, 'id'> & Partial<Media>;

export interface Address {
  location?: string | null;
  city?: string | null;
  country?: string | null;
}

export interface School {
  id: number;
  code?: string | null;
  name: string;
  address?: Address | null;
  description?: string | null;
  logoMediaId?: number | null;
  coverMediaId?: number | null;
  logo?: SchoolMedia | null;
  cover?: SchoolMedia | null;
  averageRate?: number | null;
  tags?: Tag[] | null;
  programs?: Pick<Program, 'id' | 'name' | 'code'>[] | null;
}

/** Body of POST / PUT `/schools`. Omit the media id and removal flag to keep the current image. */
export interface SchoolInput {
  code?: string;
  name: string;
  address: { location: string; city: string; country: string };
  /** Absent keeps the current description; an empty string clears it. */
  description?: string;
  tags: Tag[];
  logoMediaId?: number;
  coverMediaId?: number;
  removeLogo?: boolean;
  removeCover?: boolean;
  expectedLogoMediaId?: number;
  expectedCoverMediaId?: number;
}
