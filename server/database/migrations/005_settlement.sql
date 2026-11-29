-- 005_settlement.sql
-- Shift closing keeps the full breakdown it was closed with, and bank
-- deposits are recorded so cash collected can be checked against cash banked.

ALTER TABLE shift_closings
    ADD COLUMN cash_submitted DECIMAL(14,2) NOT NULL DEFAULT 0 AFTER expected_sales,
    ADD COLUMN attendant_expenses DECIMAL(14,2) NOT NULL DEFAULT 0 AFTER total_expenses,
    ADD COLUMN office_expenses DECIMAL(14,2) NOT NULL DEFAULT 0 AFTER attendant_expenses,
    ADD COLUMN cash_difference DECIMAL(14,2) NOT NULL DEFAULT 0 AFTER variance;

ALTER TABLE payments
    ADD COLUMN recorded_by INT UNSIGNED NULL,
    ADD CONSTRAINT fk_payments_user
        FOREIGN KEY (recorded_by) REFERENCES users(id) ON DELETE SET NULL;

CREATE TABLE bank_deposits (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    station_id INT UNSIGNED NOT NULL,
    shift_id INT UNSIGNED NULL,
    deposit_date DATE NOT NULL,
    amount DECIMAL(14,2) NOT NULL,
    bank_name VARCHAR(100) NOT NULL,
    slip_number VARCHAR(100) NOT NULL,
    recorded_by INT UNSIGNED NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_deposit_slip (station_id, bank_name, slip_number),
    CONSTRAINT fk_bank_deposits_station
        FOREIGN KEY (station_id) REFERENCES stations(id) ON DELETE RESTRICT,
    CONSTRAINT fk_bank_deposits_shift
        FOREIGN KEY (shift_id) REFERENCES shifts(id) ON DELETE SET NULL,
    CONSTRAINT fk_bank_deposits_user
        FOREIGN KEY (recorded_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX idx_bank_deposits_date ON bank_deposits(station_id, deposit_date);
