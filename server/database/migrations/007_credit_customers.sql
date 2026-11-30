-- 007_credit_customers.sql
-- Credit sales record the price, vehicle and slip; customer payments belong to
-- a shift so cash paid in lands in that shift's cash box.

ALTER TABLE credit_sales
    ADD COLUMN unit_price DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER litres,
    ADD COLUMN vehicle_number VARCHAR(50) NULL,
    ADD COLUMN slip_number VARCHAR(100) NULL,
    ADD COLUMN recorded_by INT UNSIGNED NULL,
    ADD CONSTRAINT fk_credit_sales_recorder
        FOREIGN KEY (recorded_by) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE customer_payments
    ADD COLUMN shift_id INT UNSIGNED NULL AFTER customer_id,
    ADD CONSTRAINT fk_customer_payments_shift
        FOREIGN KEY (shift_id) REFERENCES shifts(id) ON DELETE SET NULL;

ALTER TABLE shift_closings
    ADD COLUMN customer_cash DECIMAL(14,2) NOT NULL DEFAULT 0 AFTER cash_submitted;

CREATE INDEX idx_credit_sales_shift ON credit_sales(shift_id);
CREATE INDEX idx_customer_payments_shift ON customer_payments(shift_id);
