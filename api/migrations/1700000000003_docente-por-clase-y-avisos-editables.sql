-- Up Migration

-- El docente pasa de la materia a la clase: la misma materia la dan docentes distintos en
-- cada grupo, y corregir el docente de un grupo no debe cambiar el de los demás.
ALTER TABLE clase ADD COLUMN docente VARCHAR(120);
UPDATE clase SET docente = m.docente FROM materia m WHERE m.id = clase.materia_id;

-- Un aviso publicado se puede corregir; la app muestra que fue editado.
ALTER TABLE aviso ADD COLUMN editado_en TIMESTAMPTZ;

-- Down Migration

ALTER TABLE aviso DROP COLUMN editado_en;
ALTER TABLE clase DROP COLUMN docente;
