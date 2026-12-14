-- Keep the preflight and index builds on a stable set of references.
LOCK TABLE schools, programs, courses IN SHARE MODE;

DO $$
DECLARE
    duplicate_id integer;
BEGIN
    SELECT media_id INTO duplicate_id
    FROM (
        SELECT logo_media_id AS media_id FROM schools
        UNION ALL SELECT cover_media_id FROM schools
        UNION ALL SELECT photo_media_id FROM programs
        UNION ALL SELECT photo_media_id FROM courses
    ) images
    WHERE media_id IS NOT NULL
    GROUP BY media_id
    HAVING count(*) > 1
    ORDER BY media_id
    LIMIT 1;

    IF FOUND THEN
        RAISE EXCEPTION 'Duplicate entity image media_id=%. Resolve shared school, program or course images before retrying V39.', duplicate_id;
    END IF;
END $$;

-- Each new attachment has one eligible slot by category (EntityImageValidator).
CREATE UNIQUE INDEX uk_schools_logo_media ON schools (logo_media_id) WHERE logo_media_id IS NOT NULL;
CREATE UNIQUE INDEX uk_schools_cover_media ON schools (cover_media_id) WHERE cover_media_id IS NOT NULL;
CREATE UNIQUE INDEX uk_programs_photo_media ON programs (photo_media_id) WHERE photo_media_id IS NOT NULL;
CREATE UNIQUE INDEX uk_courses_photo_media ON courses (photo_media_id) WHERE photo_media_id IS NOT NULL;
