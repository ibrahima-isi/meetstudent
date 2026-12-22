-- Remember the account independently of its mutable login address.
ALTER TABLE users ADD COLUMN bootstrap_admin boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX users_one_bootstrap_admin ON users (bootstrap_admin) WHERE bootstrap_admin;
