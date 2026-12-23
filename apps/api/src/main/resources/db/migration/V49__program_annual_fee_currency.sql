-- Existing fees are denominated in FCFA. Keep every stored numeric amount unchanged.
ALTER TABLE programs ADD COLUMN annual_fee_currency VARCHAR(3) NOT NULL DEFAULT 'XOF';
ALTER TABLE programs ADD CONSTRAINT ck_programs_annual_fee_currency
    CHECK (annual_fee_currency IN ('XOF', 'USD', 'EUR'));
