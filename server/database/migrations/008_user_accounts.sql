-- 008_user_accounts.sql
-- Staff accounts: a temporary password must be changed at first sign-in, and
-- bumping token_version signs a user out everywhere (password reset or change).

ALTER TABLE users
    ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT FALSE AFTER active,
    ADD COLUMN token_version INT UNSIGNED NOT NULL DEFAULT 0 AFTER must_change_password;
