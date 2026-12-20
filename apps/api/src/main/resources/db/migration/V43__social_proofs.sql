CREATE TABLE social_proofs (
    digest varchar(255) PRIMARY KEY,
    purpose varchar(255) NOT NULL,
    user_id integer REFERENCES users(id) ON DELETE CASCADE,
    password_version integer,
    session_id varchar(255),
    provider varchar(255) NOT NULL,
    issuer varchar(255) NOT NULL,
    subject varchar(255) NOT NULL,
    email varchar(255),
    expires_at timestamptz NOT NULL
);
CREATE INDEX social_proofs_expiry_idx ON social_proofs (expires_at);
