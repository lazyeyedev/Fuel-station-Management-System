-- 003_configuration.sql
-- Makes the station fully configurable: brand name, per-tank alert levels,
-- and which tank feeds each nozzle (needed to work out each tank's sales correctly).

ALTER TABLE stations
    ADD COLUMN brand_name VARCHAR(100) NULL AFTER name;

ALTER TABLE tanks
    ADD COLUMN low_level_pct TINYINT UNSIGNED NOT NULL DEFAULT 25,
    ADD COLUMN warning_level_pct TINYINT UNSIGNED NOT NULL DEFAULT 40;

ALTER TABLE nozzles
    ADD COLUMN tank_id INT UNSIGNED NULL,
    ADD CONSTRAINT fk_nozzles_tank
        FOREIGN KEY (tank_id) REFERENCES tanks(id) ON DELETE SET NULL;
