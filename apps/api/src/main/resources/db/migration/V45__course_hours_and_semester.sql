-- Existing courses may have no recorded teaching hours or semester.
ALTER TABLE courses
    ADD COLUMN duration_hours integer CHECK (duration_hours > 0),
    ADD COLUMN semester integer CHECK (semester > 0);
