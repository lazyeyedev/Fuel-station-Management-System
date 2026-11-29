-- 004_pump_readings.sql
-- Pump test litres (fuel drawn to check a pump and poured back into the tank)
-- must not count as sales, so they are recorded and subtracted. Also records
-- who entered each reading and when it was last changed.

ALTER TABLE pump_readings
    ADD COLUMN test_litres DECIMAL(14,3) NOT NULL DEFAULT 0 AFTER closing_reading,
    ADD COLUMN recorded_by INT UNSIGNED NULL,
    ADD COLUMN updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    ADD CONSTRAINT fk_pump_readings_user
        FOREIGN KEY (recorded_by) REFERENCES users(id) ON DELETE SET NULL;

-- Rebuild the calculated columns so they leave the test litres out
ALTER TABLE pump_readings
    DROP COLUMN sales_amount,
    DROP COLUMN litres_sold;

ALTER TABLE pump_readings
    ADD COLUMN litres_sold DECIMAL(14,3)
        GENERATED ALWAYS AS (closing_reading - opening_reading - test_litres) STORED
        AFTER test_litres,
    ADD COLUMN sales_amount DECIMAL(14,2)
        GENERATED ALWAYS AS ((closing_reading - opening_reading - test_litres) * unit_price) STORED
        AFTER unit_price;
