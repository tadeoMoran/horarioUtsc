import { api, sesion } from './api.js';
import * as avisos from './avisos.js';
import { el } from './dom.js';
import { cargarHistorial, iniciarHistorial, reiniciarHistorial } from './historial.js';
import * as horario from './horario.js';
import { iniciarImportacion, reiniciarImportacion } from './importar.js';
import { mostrarError, mostrarMensaje } from './mensajes.js';

const selectorGrupo = document.getElementById('panel-grupo');
const nombreAdmin = document.getElementById('panel-admin');
const pestanaHistorial = document.getElementById('pestana-historial');

const selectorCarrera = document.getElementById('panel-carrera');

const etiquetaGrupo = (g) => `${g.cuatrimestre}° ${g.letra}`;

// Carreras en orden alfabético; dentro de cada una, grupos por cuatrimestre y letra.
const agruparPorCarrera = (grupos) => {
  const porCarrera = new Map();
  for (const g of grupos) {
    if (!porCarrera.has(g.carrera_id)) {
      porCarrera.set(g.carrera_id, { id: g.carrera_id, nombre: g.carrera, grupos: [] });
    }
    porCarrera.get(g.carrera_id).grupos.push(g);
  }
  for (const carrera of porCarrera.values()) {
    carrera.grupos.sort(
      (a, b) => a.cuatrimestre - b.cuatrimestre || a.letra.localeCompare(b.letra),
    );
  }
  return [...porCarrera.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
};

const llenarGrupos = (carreras, carreraId) => {
  const { grupos } = carreras.find((c) => c.id === carreraId);
  selectorGrupo.replaceChildren(
    ...grupos.map((g) => el('option', { value: g.id }, etiquetaGrupo(g))),
  );
};

const cargarGrupo = async (grupoId) => {
  // El historial se limpia al cambiar de grupo; si su pestaña está abierta, se vuelve a pedir.
  reiniciarHistorial();
  const tareas = [horario.cargarHorario(grupoId), avisos.cargarAvisos(grupoId)];
  if (pestanaHistorial.classList.contains('active')) tareas.push(cargarHistorial(grupoId));
  await Promise.all(tareas);
};

const iniciar = async () => {
  const datos = sesion.obtener();
  if (!datos?.token) {
    window.location.replace('index.html');
    return;
  }
  nombreAdmin.textContent = datos.administrador.nombre;

  document.getElementById('panel-salir').addEventListener('click', () => {
    sesion.borrar();
    window.location.replace('index.html');
  });

  horario.iniciarHorario();
  avisos.iniciarAvisos();
  iniciarHistorial();
  iniciarImportacion({
    obtenerGrupoId: () => Number(selectorGrupo.value),
    alImportar: () => horario.cargarHorario(Number(selectorGrupo.value)),
  });
  horario.alActualizarClases(avisos.llenarClases);

  try {
    const grupos = await api.misGrupos();
    if (!grupos.length) {
      mostrarError(
        new Error('Tu cuenta todavía no tiene grupos asignados. Pide que te asignen uno.'),
      );
      return;
    }
    const carreras = agruparPorCarrera(grupos);
    selectorCarrera.replaceChildren(
      ...carreras.map(({ id, nombre }) => el('option', { value: id }, nombre)),
    );
    // Si la sesión venció con un formulario a medias, se vuelve a abrir el grupo de ese borrador.
    const grupoBorrador = grupos.find(
      (g) => g.id === (horario.grupoDelBorrador() ?? avisos.grupoDelBorrador()),
    );
    const inicial = grupoBorrador ?? grupos[0];
    selectorCarrera.value = String(inicial.carrera_id);
    llenarGrupos(carreras, inicial.carrera_id);
    selectorGrupo.value = String(inicial.id);

    // Cambiar de grupo cierra los formularios: si hay algo escrito, se pregunta antes.
    let seleccionPrevia = { carrera: selectorCarrera.value, grupo: selectorGrupo.value };
    const confirmarCambio = () => {
      if (!horario.hayCambiosSinGuardar() && !avisos.hayCambiosSinGuardar()) return true;
      return window.confirm(
        'Tienes un formulario sin guardar. Si cambias de grupo se perderá lo que escribiste. ¿Cambiar de todos modos?',
      );
    };
    const alCambiarSeleccion = (cambioCarrera) => {
      if (!confirmarCambio()) {
        selectorCarrera.value = seleccionPrevia.carrera;
        llenarGrupos(carreras, Number(seleccionPrevia.carrera));
        selectorGrupo.value = seleccionPrevia.grupo;
        return;
      }
      if (cambioCarrera) llenarGrupos(carreras, Number(selectorCarrera.value));
      seleccionPrevia = { carrera: selectorCarrera.value, grupo: selectorGrupo.value };
      reiniciarImportacion();
      cargarGrupo(Number(selectorGrupo.value));
    };
    selectorCarrera.addEventListener('change', () => alCambiarSeleccion(true));
    selectorGrupo.addEventListener('change', () => alCambiarSeleccion(false));
    // El historial puede ser largo: solo se pide cuando se abre su pestaña.
    pestanaHistorial.addEventListener('shown.bs.tab', () =>
      cargarHistorial(Number(selectorGrupo.value)),
    );
    await cargarGrupo(Number(selectorGrupo.value));
    const recuperoClase = horario.restaurarBorrador();
    const recuperoAviso = avisos.restaurarBorrador();
    if (recuperoClase || recuperoAviso) {
      mostrarMensaje(
        'Recuperamos lo que estabas escribiendo antes de que venciera la sesión.',
        'info',
      );
    }
  } catch (error) {
    mostrarError(error);
  }
};

iniciar();
