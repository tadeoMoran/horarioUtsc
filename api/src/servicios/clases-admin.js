import { ErrorHttp } from '../middleware/errores.js';
import * as avisos from '../repositorios/avisos.js';
import * as clases from '../repositorios/clases.js';
import * as historial from '../repositorios/historial.js';
import { exigirAccesoGrupo } from './acceso.js';
import { enviarPushDeAviso } from './avisos.js';

const exigirRangoValido = (inicio, fin) => {
  // HH:MM ordena igual como texto que como hora.
  if (fin <= inicio) throw new ErrorHttp(400, 'La hora de fin debe ser posterior a la de inicio');
};

const exigirSinTraslape = async (db, datos) => {
  if (await clases.hayTraslape(db, datos)) {
    throw new ErrorHttp(409, 'Ya hay otra clase de este grupo en ese horario');
  }
};

const describir = (c) => `${c.materia} · día ${c.dia_semana} · ${c.hora_inicio}-${c.hora_fin}`;

export const crearClase = async (db, adminId, datos) => {
  await exigirAccesoGrupo(db, adminId, datos.grupo_id);
  exigirRangoValido(datos.hora_inicio, datos.hora_fin);
  await exigirSinTraslape(db, {
    grupoId: datos.grupo_id,
    dia: datos.dia_semana,
    inicio: datos.hora_inicio,
    fin: datos.hora_fin,
  });

  const claseId = await db.transaction(async (tx) => {
    const materiaId = await clases.obtenerOCrearMateria(tx, datos.materia, datos.docente);
    const id = await clases.insertar(tx, {
      grupoId: datos.grupo_id,
      materiaId,
      dia: datos.dia_semana,
      inicio: datos.hora_inicio,
      fin: datos.hora_fin,
      aula: datos.aula,
      docente: datos.docente,
    });
    await historial.registrar(tx, {
      grupoId: datos.grupo_id,
      claseId: id,
      administradorId: adminId,
      campo: 'creada',
      nuevo: describir(datos),
    });
    return id;
  });
  return clases.buscarPorId(db, claseId);
};

const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

// Hoy en Monterrey como AAAA-MM-DD; las fechas AAAA-MM-DD se comparan bien como texto.
export const hoyLocal = (ahora = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Monterrey' }).format(ahora);

// «martes 15 de diciembre» a partir de AAAA-MM-DD (sin depender de la zona del servidor).
export const fechaLarga = (iso) => {
  const fecha = new Date(`${iso}T12:00:00Z`);
  const parte = (opciones) =>
    new Intl.DateTimeFormat('es-MX', { ...opciones, timeZone: 'UTC' }).format(fecha);
  return `${parte({ weekday: 'long' })} ${fecha.getUTCDate()} de ${parte({ month: 'long' })}`;
};

// Decide si un cambio merece avisar al grupo y con qué texto. Si cambian varias cosas a la vez
// se manda un solo aviso, el más importante: cancelación > restablecida > aula > horario.
export const avisoPorCambio = (actual, nuevo) => {
  const dia = DIAS[nuevo.dia_semana - 1];
  const materia = nuevo.materia;
  if (nuevo.estado === 'cancelada' && actual.estado !== 'cancelada') {
    const horas = `(${actual.hora_inicio}-${actual.hora_fin})`;
    return {
      tipo: 'clase_cancelada',
      titulo: 'Clase cancelada',
      mensaje: nuevo.cancelada_hasta
        ? `Se cancela ${materia} del ${fechaLarga(nuevo.cancelada_hasta)} ${horas}. Las semanas siguientes la clase es normal.`
        : `Se cancela ${materia} del ${dia} ${horas} hasta nuevo aviso.`,
    };
  }
  if (actual.estado === 'cancelada' && nuevo.estado === 'normal') {
    return {
      tipo: 'general',
      titulo: 'Clase restablecida',
      mensaje: `${materia} del ${dia} vuelve a darse a las ${nuevo.hora_inicio} en ${nuevo.aula}.`,
    };
  }
  const aulaCambio = nuevo.aula !== actual.aula;
  if (aulaCambio || (nuevo.estado === 'aula_cambiada' && actual.estado !== 'aula_cambiada')) {
    const antes = aulaCambio ? ` (antes ${actual.aula})` : '';
    return {
      tipo: 'cambio_aula',
      titulo: 'Cambio de aula',
      mensaje: `${materia} del ${dia} ahora es en ${nuevo.aula}${antes}.`,
    };
  }
  const horarioCambio = ['dia_semana', 'hora_inicio', 'hora_fin'].some(
    (campo) => nuevo[campo] !== actual[campo],
  );
  if (horarioCambio) {
    return {
      tipo: 'general',
      titulo: 'Cambio de horario',
      mensaje: `${materia} pasa al ${dia} de ${nuevo.hora_inicio} a ${nuevo.hora_fin}.`,
    };
  }
  return null;
};

const CAMPOS_CON_HISTORIAL = [
  'materia',
  'docente',
  'dia_semana',
  'hora_inicio',
  'hora_fin',
  'aula',
  'estado',
  'cancelada_hasta',
];

export const actualizarClase = async (db, notificar, adminId, claseId, cambios) => {
  const actual = await clases.buscarPorId(db, claseId);
  if (!actual) throw new ErrorHttp(404, 'Clase no encontrada');
  await exigirAccesoGrupo(db, adminId, actual.grupo_id);

  const nuevo = {
    materia: cambios.materia ?? actual.materia,
    dia_semana: cambios.dia_semana ?? actual.dia_semana,
    hora_inicio: cambios.hora_inicio ?? actual.hora_inicio,
    hora_fin: cambios.hora_fin ?? actual.hora_fin,
    aula: cambios.aula ?? actual.aula,
    docente: cambios.docente === undefined ? actual.docente : cambios.docente,
  };
  const aulaCambio = nuevo.aula !== actual.aula;
  // Cambiar el aula marca la clase como cambiada, salvo que el administrador indique otro estado
  // o la clase ya esté cancelada.
  nuevo.estado =
    cambios.estado ?? (aulaCambio && actual.estado === 'normal' ? 'aula_cambiada' : actual.estado);
  // La fecha límite solo existe mientras la clase está cancelada.
  nuevo.cancelada_hasta = null;
  if (nuevo.estado === 'cancelada') {
    nuevo.cancelada_hasta =
      cambios.cancelada_hasta === undefined ? actual.cancelada_hasta : cambios.cancelada_hasta;
  }
  if (nuevo.cancelada_hasta && nuevo.cancelada_hasta < hoyLocal()) {
    throw new ErrorHttp(400, 'La fecha de la cancelación ya pasó');
  }

  exigirRangoValido(nuevo.hora_inicio, nuevo.hora_fin);
  const cambioHorario = ['dia_semana', 'hora_inicio', 'hora_fin'].some(
    (campo) => nuevo[campo] !== actual[campo],
  );
  if (cambioHorario) {
    await exigirSinTraslape(db, {
      grupoId: actual.grupo_id,
      dia: nuevo.dia_semana,
      inicio: nuevo.hora_inicio,
      fin: nuevo.hora_fin,
      ignorarId: claseId,
    });
  }

  const cambioParaAvisar = avisoPorCambio(actual, nuevo);
  let avisoAutomatico = null;

  await db.transaction(async (tx) => {
    const materiaId =
      nuevo.materia === actual.materia
        ? actual.materia_id
        : await clases.obtenerOCrearMateria(tx, nuevo.materia);
    await clases.actualizar(tx, claseId, {
      materiaId,
      dia: nuevo.dia_semana,
      inicio: nuevo.hora_inicio,
      fin: nuevo.hora_fin,
      aula: nuevo.aula,
      estado: nuevo.estado,
      canceladaHasta: nuevo.cancelada_hasta,
      docente: nuevo.docente,
    });
    for (const campo of CAMPOS_CON_HISTORIAL) {
      if (nuevo[campo] === actual[campo]) continue;
      await historial.registrar(tx, {
        grupoId: actual.grupo_id,
        claseId,
        administradorId: adminId,
        campo,
        anterior: actual[campo] == null ? null : String(actual[campo]),
        nuevo: nuevo[campo] == null ? null : String(nuevo[campo]),
      });
    }
    // El aviso se guarda en la misma transacción que el cambio: o quedan los dos o ninguno.
    if (cambioParaAvisar) {
      avisoAutomatico = await avisos.insertar(tx, {
        grupoId: actual.grupo_id,
        claseId,
        administradorId: adminId,
        tipo: cambioParaAvisar.tipo,
        mensaje: cambioParaAvisar.mensaje,
      });
    }
  });
  // El push va después de confirmar los datos, para no avisar de algo que se revirtió.
  if (avisoAutomatico) {
    await enviarPushDeAviso(notificar, avisoAutomatico, cambioParaAvisar.titulo);
  }
  return clases.buscarPorId(db, claseId);
};

export const eliminarClase = async (db, adminId, claseId) => {
  const actual = await clases.buscarPorId(db, claseId);
  if (!actual) throw new ErrorHttp(404, 'Clase no encontrada');
  await exigirAccesoGrupo(db, adminId, actual.grupo_id);

  await db.transaction(async (tx) => {
    await historial.registrar(tx, {
      grupoId: actual.grupo_id,
      claseId: null,
      administradorId: adminId,
      campo: 'eliminada',
      anterior: describir(actual),
    });
    await clases.eliminar(tx, claseId);
  });
};
