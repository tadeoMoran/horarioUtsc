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
const opcionCancelada = document.querySelector('#clase-estado option[value="cancelada"]');
const errorInicio = document.getElementById('clase-inicio-error');
const errorFin = document.getElementById('clase-fin-error');
const HUECO_MINIMO = 10; // minutos: huecos más cortos son solo el cambio de salón.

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

const opcionMenu = ({ icon, texto, etiqueta, peligro = false, alClic }) =>
  el(
    'li',
    {},
    el(
      'button',
      {
        type: 'button',
        clase: `dropdown-item${peligro ? ' text-danger' : ''}`,
        'aria-label': etiqueta,
        onclick: alClic,
      },
      icono(icon),
      ` ${texto}`,
    ),
  );

// Lo que avisa al grupo o no se puede deshacer va dentro de «Más», lejos del clic de paso.
const menuMas = (clase, cancelada) =>
  el(
    'div',
    { clase: 'dropdown' },
    el(
      'button',
      {
        type: 'button',
        clase: 'btn btn-sm btn-outline-primary',
        'data-bs-toggle': 'dropdown',
        'aria-expanded': 'false',
        'aria-label': `Más acciones para ${clase.materia}`,
      },
      icono('three-dots'),
      ' Más',
    ),
    el(
      'ul',
      { clase: 'dropdown-menu dropdown-menu-end' },
      cancelada
        ? null
        : opcionMenu({
            icon: 'x-circle',
            texto: 'Cancelar clase',
            etiqueta: `Cancelar clase ${clase.materia}`,
            alClic: () => pedirConfirmacion(clase, 'cancelar'),
          }),
      opcionMenu({
        icon: 'trash',
        texto: 'Eliminar',
        etiqueta: `Eliminar ${clase.materia}`,
        peligro: true,
        alClic: () => pedirConfirmacion(clase, 'eliminar'),
      }),
    ),
  );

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
      : null,
    menuMas(clase, cancelada),
  ];
};

// Al responder «No» (o con Esc), el foco vuelve al menú que abrió la pregunta.
const cerrarConfirmacion = (clase) => {
  estado.confirmando = null;
  renderizar();
  enfocar(clase.id, '[aria-label^="Más acciones"]');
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
    {
      clase: `hu-cupon hu-clase hu-clase--${clase.estado}${
        estado.editandoId === clase.id ? ' hu-clase--editando' : ''
      }`,
      'data-clase-id': clase.id,
    },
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

const minutos = (hora) => {
  const [h, m] = hora.split(':').map(Number);
  return h * 60 + m;
};

// Horas libres entre dos clases del mismo día (las clases nunca se traslapan).
const huecosDelDia = (clases) =>
  clases.slice(1).flatMap((siguiente, i) => {
    const anterior = clases[i];
    const libre = minutos(siguiente.hora_inicio) - minutos(anterior.hora_fin);
    return libre >= HUECO_MINIMO
      ? [{ dia: siguiente.dia_semana, inicio: anterior.hora_fin, fin: siguiente.hora_inicio }]
      : [];
  });

// Un hueco se puede llenar directo: abre «Agregar clase» con el día y las horas puestos.
const tarjetaHueco = (hueco) =>
  el(
    'li',
    { clase: 'hu-hueco-fila' },
    el(
      'button',
      {
        type: 'button',
        clase: 'hu-hueco',
        'aria-label': `Agregar clase el ${DIAS[hueco.dia].toLowerCase()} de ${hueco.inicio} a ${hueco.fin}`,
        onclick: () => abrirFormulario(null, hueco),
      },
      el('span', { clase: 'hu-hora' }, `Libre ${hueco.inicio} – ${hueco.fin}`),
      el('span', { clase: 'hu-hueco__accion' }, icono('plus-lg'), ' Agregar aquí'),
    ),
  );

// Clases y huecos del día, en orden de hora.
const elementosDelDia = (clases) => {
  const huecos = huecosDelDia(clases);
  return clases.flatMap((clase, i) => {
    const tarjeta = tarjetaClase(clase, i, clases);
    const hueco = huecos.find((h) => h.inicio === clase.hora_fin);
    return hueco
      ? [
          { inicio: clase.hora_inicio, fin: clase.hora_fin, nodo: tarjeta },
          { ...hueco, nodo: tarjetaHueco(hueco) },
        ]
      : [{ inicio: clase.hora_inicio, fin: clase.hora_fin, nodo: tarjeta }];
  });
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
  lista.replaceChildren(...elementosDelDia(clases).map((e) => e.nodo));
};

// En pantallas anchas se ve la semana completa en cinco columnas, alineadas por hora: cada
// fila es un tramo entre dos horas en que empieza o termina alguna clase de la semana, así que
// las 08:40 del lunes quedan a la misma altura que las del viernes.
const renderizarSemana = () => {
  const horas = [
    ...new Set(
      DIAS_VISIBLES.flatMap((dia) => delDia(dia).flatMap((c) => [c.hora_inicio, c.hora_fin])),
    ),
  ].sort();
  const fila = (hora) => horas.indexOf(hora) + 1;
  semana.style.gridTemplateRows = `auto repeat(${Math.max(horas.length - 1, 1)}, auto)`;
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
              { clase: 'list-unstyled mb-0 hu-semana__clases' },
              ...elementosDelDia(clases).map(({ inicio, fin, nodo }) => {
                nodo.style.gridRow = `${fila(inicio)} / ${fila(fin)}`;
                return nodo;
              }),
            )
          : el('p', { clase: 'small text-secondary hu-semana__vacio' }, 'Sin clases'),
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

// `hueco` ({ dia, inicio, fin }) llena el día y las horas al agregar desde un hueco libre.
function abrirFormulario(clase = null, hueco = null) {
  estado.editandoId = clase?.id ?? null;
  estado.confirmando = null;
  estado.formularioSucio = false;
  formulario.reset();
  formulario.classList.remove('was-validated');
  validarHoras();
  tituloFormulario.textContent = clase
    ? `Editar: ${clase.materia} (${DIAS[clase.dia_semana].toLowerCase()} ${clase.hora_inicio})`
    : 'Agregar clase';
  camposSoloEdicion.forEach((campo) => campo.classList.toggle('d-none', !clase));
  // Cancelar se hace con el botón de la tarjeta, que pregunta por cuánto tiempo y a quién avisa.
  // «Cancelada» solo aparece para conservar ese estado al editar una clase ya cancelada.
  const yaCancelada = clase?.estado === 'cancelada';
  opcionCancelada.hidden = !yaCancelada;
  opcionCancelada.disabled = !yaCancelada;

  formulario.elements.dia_semana.value = String(clase?.dia_semana ?? hueco?.dia ?? estado.dia);
  if (hueco) {
    formulario.elements.hora_inicio.value = hueco.inicio;
    formulario.elements.hora_fin.value = hueco.fin;
  }
  if (clase) {
    formulario.elements.materia.value = clase.materia;
    formulario.elements.docente.value = clase.docente ?? '';
    formulario.elements.hora_inicio.value = clase.hora_inicio;
    formulario.elements.hora_fin.value = clase.hora_fin;
    formulario.elements.aula.value = clase.aula;
    formulario.elements.estado.value = clase.estado;
  }
  contenedorFormulario.classList.remove('d-none');
  renderizar();
  contenedorFormulario.scrollIntoView({ block: 'nearest' });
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

// Fin después del inicio y sin chocar con otra clase del mismo día. Se revisa aquí para
// nombrar la clase con la que choca; la API vuelve a revisarlo al guardar.
function validarHoras() {
  const { hora_inicio: inicio, hora_fin: fin, dia_semana: dia } = formulario.elements;
  inicio.setCustomValidity('');
  fin.setCustomValidity('');
  errorInicio.textContent = 'Indica la hora.';
  errorFin.textContent = 'Indica la hora.';
  if (!inicio.value || !fin.value) return;
  if (fin.value <= inicio.value) {
    fin.setCustomValidity('fin-antes');
    errorFin.textContent = 'Debe ser después del inicio.';
    return;
  }
  const choque = estado.clases.find(
    (c) =>
      c.dia_semana === Number(dia.value) &&
      c.id !== estado.editandoId &&
      c.hora_inicio < fin.value &&
      inicio.value < c.hora_fin,
  );
  if (choque) {
    const texto = `Choca con ${choque.materia} (${choque.hora_inicio} – ${choque.hora_fin}).`;
    inicio.setCustomValidity(texto);
    fin.setCustomValidity(texto);
    errorInicio.textContent = texto;
    errorFin.textContent = '';
  }
}

const guardar = async (evento) => {
  evento.preventDefault();
  validarHoras();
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
    // Sin las palomitas verdes: el error de la API no es de un campo en particular.
    formulario.classList.remove('was-validated');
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
  const botonCancelarFormulario = document.getElementById('horario-cancelar');
  botonCancelarFormulario.addEventListener('click', () => {
    const editaba = cerrarFormulario();
    renderizar();
    if (editaba) enfocar(editaba);
    else botonAgregar.focus();
  });
  formulario.addEventListener('submit', guardar);
  formulario.addEventListener('input', () => {
    estado.formularioSucio = true;
    if (formulario.classList.contains('was-validated')) validarHoras();
  });
  // Esc cierra la confirmación abierta, o el formulario si no tiene nada escrito.
  document.addEventListener('keydown', (evento) => {
    if (evento.key !== 'Escape' || evento.defaultPrevented) return;
    if (estado.confirmando) {
      const clase = estado.clases.find((c) => c.id === estado.confirmando.id);
      if (clase) cerrarConfirmacion(clase);
      return;
    }
    const enFormulario = contenedorFormulario.contains(document.activeElement);
    if (enFormulario && !estado.formularioSucio) botonCancelarFormulario.click();
  });
  window.addEventListener(EVENTO_SESION_VENCIDA, guardarBorrador);
};
