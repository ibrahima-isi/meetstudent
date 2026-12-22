-- Existing administrators retain full access. A non-null empty string grants profile only.
ALTER TABLE users ADD COLUMN staff_permissions varchar(1024);
ALTER TABLE users ADD COLUMN staff_disabled boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN staff_invitation varchar(16)
    CHECK (staff_invitation IN ('PENDING', 'FAILED'));
ALTER TABLE users ADD COLUMN staff_revision integer NOT NULL DEFAULT 0;
