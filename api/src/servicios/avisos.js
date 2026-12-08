import { ErrorHttp } from '../middleware/errores.js';
import * as avisos from '../repositorios/avisos.js';
import * as catalogo from '../repositorios/catalogo.js';
import * as clases from '../repositorios/clases.js';
import * as historial from '../repositorios/historial.js';
import { exigirAccesoGrupo } from './acceso.js';

const TITULOS = {
  cambio_aula: 'Cambio de aula',
  clase_cancelada: 'Clase cancelada',
  general: 'Aviso',
};

export const listarAvisos = async (db, grupoId, limite) => {
  if (!(await catalogo.existeGrupo(db, grupoId))) throw new ErrorHttp(404, 'Grupo no encontrado');
  return avisos.listarPorGrupo(db, grupoId, limite);
};

// Avisa al grupo por push. `titulo` solo se indica cuando el aviso nace de un cambio de clase.
export const enviarPushDeAviso = (notificar, aviso, titulo = TITULOS[aviso.tipo]) =>
  notificar({
    grupoId: aviso.grupo_id,
    titulo,
    cuerpo: aviso.mensaje,
    datos: { aviso_id: aviso.id, clase_id: aviso.clase_id, tipo: aviso.tipo },
  });

export const publicarAviso = async (db, notificar, adminId, datos) => {
  await exigirAccesoGrupo(db, adminId, datos.grupo_id);
  if (datos.clase_id) {
    const clase = await clases.buscarPorId(db, datos.clase_id);
    if (!clase || clase.grupo_id !== datos.grupo_id) {
      throw new ErrorHttp(400, 'La clase indicada no pertenece a ese grupo');
    }
  }
  const aviso = await avisos.insertar(db, {
    grupoId: datos.grupo_id,
    claseId: datos.clase_id,
    administradorId: adminId,
    tipo: datos.tipo,
    mensaje: datos.mensaje,
  });
  await enviarPushDeAviso(notificar, aviso);
  return aviso;
};

// El historial guarda hasta 200 caracteres por valor; el aviso puede tener 500.
const recortar = (texto) => (texto.length > 200 ? `${texto.slice(0, 199)}…` : texto);

const avisoDelAdmin = async (db, adminId, avisoId) => {
  const aviso = await avisos.buscarPorId(db, avisoId);
  if (!aviso) throw new ErrorHttp(404, 'Aviso no encontrado');
  await exigirAccesoGrupo(db, adminId, aviso.grupo_id);
  return aviso;
};

// Corregir no vuelve a notificar: los alumnos ven el texto nuevo marcado como editado.
export const editarAviso = async (db, adminId, avisoId, { mensaje }) => {
  const actual = await avisoDelAdmin(db, adminId, avisoId);
  if (actual.mensaje === mensaje) return actual;
  return db.transaction(async (tx) => {
    await historial.registrar(tx, {
      grupoId: actual.grupo_id,
      claseId: actual.clase_id,
      administradorId: adminId,
      campo: 'aviso_editado',
      anterior: recortar(actual.mensaje),
      nuevo: recortar(mensaje),
    });
    return avisos.actualizarMensaje(tx, avisoId, mensaje);
  });
};

// Retirar lo quita de la app; la notificación que ya llegó a los teléfonos no se puede borrar.
export const retirarAviso = async (db, adminId, avisoId) => {
  const actual = await avisoDelAdmin(db, adminId, avisoId);
  await db.transaction(async (tx) => {
    await historial.registrar(tx, {
      grupoId: actual.grupo_id,
      claseId: actual.clase_id,
      administradorId: adminId,
      campo: 'aviso_retirado',
      anterior: recortar(actual.mensaje),
    });
    await avisos.eliminar(tx, avisoId);
  });
};
