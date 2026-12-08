-- Up Migration

-- Una cancelación puede valer solo hasta una fecha (la próxima clase). Si es NULL, la clase
-- sigue cancelada hasta que alguien la restablezca. Pasada la fecha, la API la trata como normal.
ALTER TABLE clase ADD COLUMN cancelada_hasta DATE;

-- Down Migration

ALTER TABLE clase DROP COLUMN cancelada_hasta;
