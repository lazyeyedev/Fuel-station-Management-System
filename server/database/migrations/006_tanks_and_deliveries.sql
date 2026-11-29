-- 006_tanks_and_deliveries.sql
-- Deliveries belong to a shift and record what the waybill said against what
-- was actually received. Each tank gets one dip per shift.

ALTER TABLE fuel_receipts
    ADD COLUMN shift_id INT UNSIGNED NULL AFTER station_id,
    ADD COLUMN vehicle_number VARCHAR(50) NULL,
    ADD COLUMN driver_name VARCHAR(150) NULL,
    ADD COLUMN notes TEXT NULL,
    ADD CONSTRAINT fk_fuel_receipts_shift
        FOREIGN KEY (shift_id) REFERENCES shifts(id) ON DELETE SET NULL;

ALTER TABLE fuel_receipt_items
    ADD COLUMN litres_ordered DECIMAL(14,3) NULL AFTER fuel_type_id;

ALTER TABLE tank_readings
    ADD COLUMN updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    ADD UNIQUE KEY uq_tank_shift (tank_id, shift_id);

CREATE INDEX idx_fuel_receipts_shift ON fuel_receipts(shift_id);
