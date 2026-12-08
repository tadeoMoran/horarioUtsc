export const listarPorGrupo = async (db, grupoId, limite) => {
  const { rows } = await db.query(
    `SELECT id, grupo_id, clase_id, tipo, mensaje, fecha, editado_en
     FROM aviso WHERE grupo_id = $1
     ORDER BY fecha DESC, id DESC LIMIT $2`,
    [grupoId, limite],
  );
  return rows;
};

export const insertar = async (db, a) => {
  const { rows } = await db.query(
    `INSERT INTO aviso (grupo_id, clase_id, administrador_id, tipo, mensaje)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, grupo_id, clase_id, tipo, mensaje, fecha, editado_en`,
    [a.grupoId, a.claseId ?? null, a.administradorId, a.tipo, a.mensaje],
  );
  return rows[0];
};

export const buscarPorId = async (db, id) => {
  const { rows } = await db.query(
    `SELECT id, grupo_id, clase_id, tipo, mensaje, fecha, editado_en FROM aviso WHERE id = $1`,
    [id],
  );
  return rows[0] ?? null;
};

export const actualizarMensaje = async (db, id, mensaje) => {
  const { rows } = await db.query(
    `UPDATE aviso SET mensaje = $2, editado_en = now() WHERE id = $1
     RETURNING id, grupo_id, clase_id, tipo, mensaje, fecha, editado_en`,
    [id, mensaje],
  );
  return rows[0];
};

export const eliminar = async (db, id) => {
  await db.query('DELETE FROM aviso WHERE id = $1', [id]);
};
