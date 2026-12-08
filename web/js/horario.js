import { api, EVENTO_SESION_VENCIDA } from './api.js';
import { borradores } from './borradores.js';
import { CANTIDAD_COLORES_MATERIA, DIAS } from './constantes.js';
import { el, icono, indiceColor } from './dom.js';
import { fechaLarga, proximaFecha } from './fechas.js';
import { nombreGrupoActual } from './grupo-actual.js';
import { mostrarError, mostrarMensaje } from './mensajes.js';

const DIAS_VISIBLES = [1, 2, 3, 4, 5]; // Lunes a viernes: no hay clases en fin de semana.

const formulario = document.getElementById('horario-formulario');
const contenedorFormulario = document.getElementById('horario-formulario-contenedor');
const tituloFormulario = document.getElementById('horario-formulario-titulo');
const lista = document.getElementById('horario-lista');
const semana = document.getElementById('horario-semana');
const selectorDias = document.getElementById('horario-dias');
const botonAgregar = document.getElementById('horario-agregar');
const camposSoloEdicion = document.querySelectorAll('[data-solo-edicion]');

// `confirmando`: { id, accion: 'cancelar' | 'eliminar' } mientras una tarjeta pide confirmación.
const estado = {
  grupoId: null,
  dia: 1,
  clases: [],
  editandoId: null,
  confirmando: null,
  formularioSucio: false,
};
let alCambiarClases = () => {};

export const clasesActuales = () => estado.clases;
export const alActualizarClases = (fn) => {
  alCambiarClases = fn;
};
export const hayCambiosSinGuardar = () =>
  !contenedorFormulario.classList.contains('d-none') && estado.formularioSucio;

const diaDeHoy = () => {
  const dia = ((new Date().getDay() + 6) % 7) + 1;
  return DIAS_VISIBLES.includes(dia) ? dia : 1;
};

// ---------- foco ----------

// Tras volver a dibujar, el foco regresa a la tarjeta en la que se trabajaba (la que se ve:
// lista del día en pantallas chicas o cuadrícula semanal en anchas).
const enfocar = (claseId, selector = 'button') => {
  const tarjetas = document.querySelectorAll(`[data-clase-id="${claseId}"]`);
  const visible = [...tarjetas].find((t) => t.offsetParent !== null);
  const destino = visible?.querySelector(selector) ?? botonAgregar;
  destino.focus();
};

// ---------- tarjetas ----------

const etiquetaEstado = (clase) => {
  if (clase.estado === 'aula_cambiada') {
    return el('span', { clase: 'hu-ficha hu-ficha--cambio' }, icono('geo-alt'), ' Aula cambió');
  }
  return null;
};

const botonAccion = ({ icon, texto, etiqueta, variante = 'outline-primary', alClic }) =>
  el(
    'button',
    {
      type: 'button',
      clase: `btn btn-sm btn-${variante}`,
      'aria-label': etiqueta,
      onclick: alClic,
    },
    icono(icon),
    ` ${texto}`,
  );

const pedirConfirmacion = (clase, accion) => {
  estado.confirmando = { id: clase.id, accion };
  renderizar();
  enfocar(clase.id, accion === 'cancelar' ? 'input' : '.btn-danger');
};

const accionesNormales = (clase) => {
  const cancelada = clase.estado === 'cancelada';
  return [
    botonAccion({
      icon: 'pencil',
      texto: 'Editar',
      etiqueta: `Editar ${clase.materia}`,
      alClic: () => abrirFormulario(clase),
    }),
    cancelada
      ? botonAccion({
          icon: 'arrow-counterclockwise',
          texto: 'Restablecer',
          etiqueta: `Restablecer ${clase.materia}`,
          alClic: () => cambiarEstado(clase, { estado: 'normal' }),
        })
      : botonAccion({
          icon: 'x-circle',
          texto: 'Cancelar clase',
          etiqueta: `Cancelar clase ${clase.materia}`,
          alClic: () => pedirConfirmacion(clase, 'cancelar'),
        }),
    botonAccion({
      icon: 'trash',
      texto: 'Eliminar',
      etiqueta: `Eliminar ${clase.materia}`,
      variante: 'outline-danger',
      alClic: () => pedirConfirmacion(clase, 'eliminar'),
    }),
  ];
};

// Al responder «No», el foco vuelve al botón que abrió la pregunta.
const cerrarConfirmacion = (clase) => {
  const accion = estado.confirmando?.accion;
  estado.confirmando = null;
  renderizar();
  enfocar(
    clase.id,
    accion === 'cancelar' ? '[aria-label^="Cancelar clase"]' : '[aria-label^="Eliminar"]',
  );
};

const botonNo = (clase) =>
  el(
    'button',
    {
      type: 'button',
      clase: 'btn btn-sm btn-outline-secondary',
      onclick: () => cerrarConfirmacion(clase),
    },
    'No',
  );

const confirmacionEliminar = (clase) =>
  el(
    'div',
    { clase: 'hu-confirmacion w-100', role: 'group', 'aria-label': `Eliminar ${clase.materia}` },
    el('p', { clase: 'small mb-2' }, '¿Eliminar esta clase del horario? No se puede deshacer.'),
    el(
      'div',
      { clase: 'd-flex gap-2 flex-wrap' },
      el(
        'button',
        { type: 'button', clase: 'btn btn-sm btn-danger', onclick: () => eliminar(clase) },
        'Sí, eliminar',
      ),
      botonNo(clase),
    ),
  );

// Cancelar avisa al grupo, así que se confirma diciendo a quién y por cuánto tiempo.
// La tarjeta se dibuja dos veces (lista y semana): cada copia necesita su propio grupo de radios,
// o la copia oculta se queda con la opción marcada.
let confirmacionesCreadas = 0;
const confirmacionCancelar = (clase) => {
  const fecha = proximaFecha(clase.dia_semana);
  confirmacionesCreadas += 1;
  const nombre = `cancelar-${clase.id}-${confirmacionesCreadas}`;
  const opcion = (valor, texto, marcada) => {
    const id = `${nombre}-${valor}`;
    return el(
      'div',
      { clase: 'form-check' },
      el('input', {
        type: 'radio',
        clase: 'form-check-input',
        id,
        name: nombre,
        value: valor,
        checked: marcada,
      }),
      el('label', { clase: 'form-check-label small', for: id }, texto),
    );
  };
  const caja = el(
    'div',
    { clase: 'hu-confirmacion w-100', role: 'group', 'aria-label': `Cancelar ${clase.materia}` },
    el(
      'p',
      { clase: 'small mb-2' },
      `¿Cancelar ${clase.materia}? Se avisará al grupo ${nombreGrupoActual()} por notificación.`,
    ),
    el(
      'fieldset',
      { clase: 'mb-2' },
      el('legend', { clase: 'visually-hidden' }, '¿Por cuánto tiempo?'),
      opcion('fecha', `Solo el ${fechaLarga(fecha)}`, true),
      opcion('indefinida', 'Hasta nuevo aviso', false),
    ),
    el(
      'div',
      { clase: 'd-flex gap-2 flex-wrap' },
      el(
        'button',
        {
          type: 'button',
          clase: 'btn btn-sm btn-danger',
          onclick: () => {
            const elegida = caja.querySelector(`input[name="${nombre}"]:checked`)?.value ?? 'fecha';
            cambiarEstado(clase, {
              estado: 'cancelada',
              cancelada_hasta: elegida === 'fecha' ? fecha : null,
            });
          },
        },
        'Sí, cancelar',
      ),
      botonNo(clase),
    ),
  );
  return caja;
};

const acciones = (clase) => {
  const { confirmando } = estado;
  if (confirmando?.id !== clase.id) return accionesNormales(clase);
  return confirmando.accion === 'cancelar'
    ? confirmacionCancelar(clase)
    : confirmacionEliminar(clase);
};

const bloqueAulaOSello = (clase) => {
  if (clase.estado !== 'cancelada') {
    return el(
      'div',
      { clase: 'hu-clase__aula' },
      el('div', { clase: 'hu-rotulo' }, 'Aula'),
      el('div', { clase: 'hu-carbon fs-5' }, clase.aula),
    );
  }
  return el(
    'div',
    { clase: 'hu-clase__aula' },
    el('span', { clase: 'hu-sello' }, 'Cancelada'),
    el(
      'div',
      { clase: 'small text-secondary mt-2' },
      clase.cancelada_hasta ? `Solo el ${fechaLarga(clase.cancelada_hasta)}` : 'Hasta nuevo aviso',
    ),
  );
};

// La cabecera dice qué lugar ocupa la clase en su día («Clase 2 de 3»): el día ya se ve arriba.
const tarjetaClase = (clase, indice, delMismoDia) =>
  el(
    'li',
    { clase: `hu-cupon hu-clase hu-clase--${clase.estado}`, 'data-clase-id': clase.id },
    el(
      'div',
      { clase: 'hu-cupon__cabecera' },
      el(
        'span',
        { clase: 'd-flex align-items-center gap-2' },
        el('span', {
          clase: `hu-punto hu-materia-${indiceColor(clase.materia, CANTIDAD_COLORES_MATERIA)}`,
          'aria-hidden': 'true',
        }),
        `Clase ${indice + 1} de ${delMismoDia.length}`,
      ),
      etiquetaEstado(clase),
    ),
    el(
      'div',
      { clase: 'd-flex gap-3 align-items-start flex-wrap p-3' },
      el(
        'div',
        { clase: 'flex-grow-1' },
        el('div', { clase: 'hu-carbon fs-5 hu-hora' }, `${clase.hora_inicio} – ${clase.hora_fin}`),
        el('div', { clase: 'fw-semibold hu-clase__materia' }, clase.materia),
        clase.docente
          ? el('div', { clase: 'small text-secondary' }, icono('person'), ` ${clase.docente}`)
          : null,
      ),
      bloqueAulaOSello(clase),
      el(
        'div',
        { clase: 'd-flex align-items-center gap-2 flex-wrap w-100 hu-clase__acciones' },
        acciones(clase),
      ),
    ),
  );

// ---------- vistas ----------

const delDia = (dia) => estado.clases.filter((c) => c.dia_semana === dia);

const renderizarDias = () => {
  const fragmento = document.createDocumentFragment();
  for (const dia of DIAS_VISIBLES) {
    const activo = dia === estado.dia;
    const conteo = delDia(dia).length;
    fragmento.append(
      el(
        'li',
        { clase: 'nav-item' },
        el(
          'button',
          {
            type: 'button',
            clase: `nav-link${activo ? ' active' : ''}`,
            'aria-pressed': String(activo),
            onclick: () => {
              estado.dia = dia;
              estado.confirmando = null;
              renderizar();
            },
          },
          DIAS[dia],
          conteo ? el('span', { clase: 'ms-2 small hu-contador' }, `(${conteo})`) : null,
        ),
      ),
    );
  }
  selectorDias.replaceChildren(fragmento);
};

const renderizarLista = () => {
  const clases = delDia(estado.dia);
  if (!clases.length) {
    lista.replaceChildren(
      el(
        'li',
        { clase: 'text-secondary py-4' },
        `No hay clases el ${DIAS[estado.dia].toLowerCase()}. Usa «Agregar clase» para empezar.`,
      ),
    );
    return;
  }
  lista.replaceChildren(...clases.map(tarjetaClase));
};

// En pantallas anchas se ve la semana completa en cinco columnas.
const renderizarSemana = () => {
  semana.replaceChildren(
    ...DIAS_VISIBLES.map((dia) => {
      const clases = delDia(dia);
      const tituloId = `semana-dia-${dia}`;
      return el(
        'section',
        { clase: 'hu-semana__dia', id: `horario-semana-${dia}`, 'aria-labelledby': tituloId },
        el(
          'h3',
          { clase: 'h6 fw-bold mb-2', id: tituloId },
          DIAS[dia],
          el('span', { clase: 'ms-2 small text-secondary hu-contador' }, `(${clases.length})`),
        ),
        clases.length
          ? el(
              'ul',
              { clase: 'list-unstyled d-flex flex-column gap-2 mb-0' },
              ...clases.map(tarjetaClase),
            )
          : el('p', { clase: 'small text-secondary' }, 'Sin clases'),
      );
    }),
  );
};

const renderizar = () => {
  renderizarDias();
  renderizarLista();
  renderizarSemana();
};

export const cargarHorario = async (grupoId) => {
  estado.grupoId = grupoId;
  cerrarFormulario();
  lista.replaceChildren(
    el('li', { clase: 'text-secondary py-4', role: 'status' }, 'Cargando horario…'),
  );
  semana.replaceChildren(
    el('p', { clase: 'text-secondary py-4', role: 'status' }, 'Cargando horario…'),
  );
  try {
    estado.clases = (await api.horario(grupoId)).clases;
    renderizar();
    alCambiarClases(estado.clases);
  } catch (error) {
    lista.replaceChildren();
    semana.replaceChildren();
    mostrarError(error);
  }
};

const recargar = async () => {
  estado.clases = (await api.horario(estado.grupoId)).clases;
  estado.confirmando = null;
  renderizar();
  alCambiarClases(estado.clases);
};

// ---------- formulario ----------

function abrirFormulario(clase = null) {
  estado.editandoId = clase?.id ?? null;
  estado.confirmando = null;
  estado.formularioSucio = false;
  formulario.reset();
  formulario.classList.remove('was-validated');
  tituloFormulario.textContent = clase ? 'Editar clase' : 'Agregar clase';
  camposSoloEdicion.forEach((campo) => campo.classList.toggle('d-none', !clase));

  formulario.elements.dia_semana.value = String(clase?.dia_semana ?? estado.dia);
  if (clase) {
    formulario.elements.materia.value = clase.materia;
    formulario.elements.docente.value = clase.docente ?? '';
    formulario.elements.hora_inicio.value = clase.hora_inicio;
    formulario.elements.hora_fin.value = clase.hora_fin;
    formulario.elements.aula.value = clase.aula;
    formulario.elements.estado.value = clase.estado;
  }
  contenedorFormulario.classList.remove('d-none');
  formulario.elements.materia.focus();
}

function cerrarFormulario() {
  const editaba = estado.editandoId;
  estado.editandoId = null;
  estado.formularioSucio = false;
  contenedorFormulario.classList.add('d-none');
  return editaba;
}

const valoresFormulario = () => {
  const f = formulario.elements;
  return {
    materia: f.materia.value.trim(),
    dia_semana: Number(f.dia_semana.value),
    hora_inicio: f.hora_inicio.value,
    hora_fin: f.hora_fin.value,
    aula: f.aula.value.trim(),
  };
};

const guardar = async (evento) => {
  evento.preventDefault();
  formulario.classList.add('was-validated');
  if (!formulario.checkValidity()) return;

  const boton = formulario.querySelector('[type="submit"]');
  boton.disabled = true;
  try {
    const valores = valoresFormulario();
    const docente = formulario.elements.docente.value.trim();
    let id = estado.editandoId;
    if (id) {
      await api.actualizarClase(id, {
        ...valores,
        docente,
        estado: formulario.elements.estado.value,
      });
      mostrarMensaje('Clase actualizada.');
    } else {
      const creada = await api.crearClase({
        grupo_id: estado.grupoId,
        ...valores,
        ...(docente && { docente }),
      });
      id = creada.id;
      mostrarMensaje('Clase agregada.');
    }
    estado.dia = valores.dia_semana;
    cerrarFormulario();
    await recargar();
    enfocar(id);
  } catch (error) {
    mostrarError(error);
  } finally {
    boton.disabled = false;
  }
};

const cambiarEstado = async (clase, cambios) => {
  try {
    await api.actualizarClase(clase.id, cambios);
    let texto = `${clase.materia} se restableció. Se avisó al grupo.`;
    if (cambios.estado === 'cancelada') {
      texto = cambios.cancelada_hasta
        ? `${clase.materia} quedó cancelada solo el ${fechaLarga(cambios.cancelada_hasta)}. Se avisó al grupo.`
        : `${clase.materia} quedó cancelada hasta nuevo aviso. Se avisó al grupo.`;
    }
    mostrarMensaje(texto);
    await recargar();
    enfocar(clase.id);
  } catch (error) {
    mostrarError(error);
  }
};

const eliminar = async (clase) => {
  try {
    await api.eliminarClase(clase.id);
    mostrarMensaje(`${clase.materia} se eliminó del horario.`);
    await recargar();
    botonAgregar.focus();
  } catch (error) {
    mostrarError(error);
  }
};

// ---------- borrador (sesión vencida) ----------

const guardarBorrador = () => {
  if (contenedorFormulario.classList.contains('d-none')) return;
  const f = formulario.elements;
  borradores.guardar('clase', {
    grupoId: estado.grupoId,
    editandoId: estado.editandoId,
    campos: Object.fromEntries(
      ['materia', 'docente', 'estado', 'dia_semana', 'hora_inicio', 'hora_fin', 'aula'].map(
        (nombre) => [nombre, f[nombre].value],
      ),
    ),
  });
};

export const grupoDelBorrador = () => borradores.ver('clase')?.grupoId ?? null;

// Se llama después de cargar el horario del grupo. Devuelve true si había algo que recuperar.
export const restaurarBorrador = () => {
  const borrador = borradores.ver('clase');
  borradores.borrar('clase');
  if (!borrador || borrador.grupoId !== estado.grupoId) return false;
  const clase = estado.clases.find((c) => c.id === borrador.editandoId) ?? null;
  abrirFormulario(clase);
  for (const [nombre, valor] of Object.entries(borrador.campos)) {
    formulario.elements[nombre].value = valor;
  }
  estado.formularioSucio = true;
  return true;
};

export const iniciarHorario = () => {
  estado.dia = diaDeHoy();
  botonAgregar.addEventListener('click', () => abrirFormulario());
  document.getElementById('horario-cancelar').addEventListener('click', () => {
    const editaba = cerrarFormulario();
    if (editaba) enfocar(editaba);
    else botonAgregar.focus();
  });
  formulario.addEventListener('submit', guardar);
  formulario.addEventListener('input', () => {
    estado.formularioSucio = true;
  });
  window.addEventListener(EVENTO_SESION_VENCIDA, guardarBorrador);
};
