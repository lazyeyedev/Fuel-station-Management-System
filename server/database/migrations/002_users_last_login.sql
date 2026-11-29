-- 002_users_last_login.sql
-- Records when each user last signed in (shown to admins later, useful in audits).

ALTER TABLE users
    ADD COLUMN last_login_at DATETIME NULL AFTER active;
