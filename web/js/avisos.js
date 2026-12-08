import { api, EVENTO_SESION_VENCIDA } from './api.js';
import { borradores } from './borradores.js';
import { DIAS, TIPOS_AVISO } from './constantes.js';
import { el, formatearFecha, icono } from './dom.js';
import { nombreGrupoActual } from './grupo-actual.js';
import { mostrarError, mostrarMensaje } from './mensajes.js';

const formulario = document.getElementById('avisos-formulario');
const selectorClase = document.getElementById('aviso-clase');
const mensaje = document.getElementById('aviso-mensaje');
const contador = document.getElementById('aviso-contador');
const lista = document.getElementById('avisos-lista');
const destino = document.getElementById('aviso-destino');
const botonPublicar = document.getElementById('aviso-publicar');
const confirmacion = document.getElementById('aviso-confirmacion');
const textoConfirmacion = document.getElementById('aviso-confirmacion-texto');
const botonConfirmar = document.getElementById('aviso-confirmar');

const MAXIMO = 500;
const ICONOS_TIPO = { cambio_aula: 'geo-alt', clase_cancelada: 'x-circle', general: 'megaphone' };

let grupoId = null;
let avisos = [];
// Tarjeta abierta para corregir o retirar: { id, accion: 'corregir' | 'retirar' }.
let trabajando = null;

export const hayCambiosSinGuardar = () => mensaje.value.trim() !== '';

export const llenarClases = (clases) => {
  const opciones = clases.map((c) =>
    el('option', { value: c.id }, `${DIAS[c.dia_semana]} ${c.hora_inicio} · ${c.materia}`),
  );
  selectorClase.replaceChildren(
    el('option', { value: '' }, 'Ninguna (aviso del grupo)'),
    ...opciones,
  );
};

// ---------- lista de avisos publicados ----------

const enfocarAviso = (id, selector = 'button') => {
  const tarjeta = lista.querySelector(`[data-aviso-id="${id}"]`);
  (tarjeta?.querySelector(selector) ?? mensaje).focus();
};

const abrir = (aviso, accion) => {
  trabajando = { id: aviso.id, accion };
  renderizarLista();
  enfocarAviso(aviso.id, accion === 'corregir' ? 'textarea' : '.btn-danger');
};

const cerrar = (aviso) => {
  trabajando = null;
  renderizarLista();
  enfocarAviso(aviso.id);
};

const botonVolver = (aviso) =>
  el(
    'button',
    { type: 'button', clase: 'btn btn-sm btn-outline-secondary', onclick: () => cerrar(aviso) },
    'Cancelar',
  );

const formularioCorreccion = (aviso) => {
  const idCampo = `corregir-${aviso.id}`;
  const campo = el('textarea', {
    id: idCampo,
    clase: 'form-control mb-2',
    rows: '3',
    maxlength: String(MAXIMO),
    required: true,
  });
  campo.value = aviso.mensaje;
  return el(
    'form',
    {
      clase: 'hu-confirmacion',
      novalidate: true,
      onsubmit: async (evento) => {
        evento.preventDefault();
        const texto = campo.value.trim();
        if (!texto) {
          campo.classList.add('is-invalid');
          campo.focus();
          return;
        }
        try {
          await api.editarAviso(aviso.id, texto);
          mostrarMensaje('Aviso corregido. No se envió otra notificación.');
          trabajando = null;
          await cargarAvisos(grupoId);
          enfocarAviso(aviso.id);
        } catch (error) {
          mostrarError(error);
        }
      },
    },
    el('label', { clase: 'form-label small fw-semibold', for: idCampo }, 'Texto corregido'),
    campo,
    el(
      'p',
      { clase: 'small text-secondary mb-2' },
      'Los alumnos verán el texto nuevo con la marca «Editado». No llega otra notificación.',
    ),
    el(
      'div',
      { clase: 'd-flex gap-2' },
      el('button', { type: 'submit', clase: 'btn btn-sm btn-primary' }, 'Guardar corrección'),
      botonVolver(aviso),
    ),
  );
};

const confirmacionRetiro = (aviso) =>
  el(
    'div',
    { clase: 'hu-confirmacion', role: 'group', 'aria-label': 'Retirar aviso' },
    el(
      'p',
      { clase: 'small mb-2' },
      '¿Retirar este aviso? Desaparece de la app, pero la notificación que ya llegó a los teléfonos no se puede borrar.',
    ),
    el(
      'div',
      { clase: 'd-flex gap-2' },
      el(
        'button',
        {
          type: 'button',
          clase: 'btn btn-sm btn-danger',
          onclick: async () => {
            try {
              await api.retirarAviso(aviso.id);
              mostrarMensaje('Aviso retirado de la app.');
              trabajando = null;
              await cargarAvisos(grupoId);
              mensaje.focus();
            } catch (error) {
              mostrarError(error);
            }
          },
        },
        'Sí, retirar',
      ),
      botonVolver(aviso),
    ),
  );

const accionesAviso = (aviso) => {
  if (trabajando?.id === aviso.id) {
    return trabajando.accion === 'corregir'
      ? formularioCorreccion(aviso)
      : confirmacionRetiro(aviso);
  }
  return el(
    'div',
    { clase: 'd-flex gap-2' },
    el(
      'button',
      {
        type: 'button',
        clase: 'btn btn-sm btn-outline-primary',
        onclick: () => abrir(aviso, 'corregir'),
      },
      icono('pencil'),
      ' Corregir',
    ),
    el(
      'button',
      {
        type: 'button',
        clase: 'btn btn-sm btn-outline-danger',
        onclick: () => abrir(aviso, 'retirar'),
      },
      icono('eye-slash'),
      ' Retirar',
    ),
  );
};

const tarjetaAviso = (aviso) =>
  el(
    'li',
    { clase: 'hu-cupon', 'data-aviso-id': aviso.id },
    el(
      'div',
      { clase: 'hu-cupon__cabecera' },
      el(
        'span',
        {},
        icono(ICONOS_TIPO[aviso.tipo] ?? 'megaphone'),
        ` ${TIPOS_AVISO[aviso.tipo] ?? aviso.tipo}`,
      ),
      el(
        'span',
        { clase: 'hu-cupon__cabecera--secundario' },
        formatearFecha(aviso.fecha),
        aviso.editado_en ? ' · Editado' : '',
      ),
    ),
    el('p', { clase: 'p-3 mb-0' }, aviso.mensaje),
    el('div', { clase: 'px-3 pb-3' }, accionesAviso(aviso)),
  );

const renderizarLista = () => {
  lista.replaceChildren(
    ...(avisos.length
      ? avisos.map(tarjetaAviso)
      : [el('li', { clase: 'text-secondary py-3' }, 'Todavía no hay avisos para este grupo.')]),
  );
};

export const cargarAvisos = async (id) => {
  if (id !== grupoId) trabajando = null;
  grupoId = id;
  destino.replaceChildren('Se enviará a: ', el('strong', {}, nombreGrupoActual()));
  ocultarConfirmacion();
  lista.replaceChildren(
    el('li', { clase: 'text-secondary py-3', role: 'status' }, 'Cargando avisos…'),
  );
  try {
    avisos = await api.avisos(id);
    renderizarLista();
  } catch (error) {
    lista.replaceChildren();
    mostrarError(error);
  }
};

// ---------- publicar ----------

function ocultarConfirmacion() {
  confirmacion.classList.add('d-none');
  botonPublicar.classList.remove('d-none');
}

// Primer paso: revisar el formulario y preguntar, nombrando al grupo que recibe el aviso.
const pedirConfirmacion = (evento) => {
  evento.preventDefault();
  formulario.classList.add('was-validated');
  if (!formulario.checkValidity()) return;
  textoConfirmacion.textContent = `¿Publicar este aviso para ${nombreGrupoActual()}? Llegará como notificación a los teléfonos del grupo.`;
  botonPublicar.classList.add('d-none');
  confirmacion.classList.remove('d-none');
  botonConfirmar.focus();
};

const publicar = async () => {
  botonConfirmar.disabled = true;
  try {
    const f = formulario.elements;
    await api.publicarAviso({
      grupo_id: grupoId,
      tipo: 'general',
      mensaje: f.mensaje.value.trim(),
      ...(f.clase_id.value && { clase_id: Number(f.clase_id.value) }),
    });
    mostrarMensaje(`Aviso publicado para ${nombreGrupoActual()}.`);
    formulario.reset();
    formulario.classList.remove('was-validated');
    actualizarContador();
    await cargarAvisos(grupoId);
    mensaje.focus();
  } catch (error) {
    mostrarError(error);
  } finally {
    botonConfirmar.disabled = false;
  }
};

const actualizarContador = () => {
  contador.textContent = `${mensaje.value.length} / ${mensaje.maxLength}`;
};

// ---------- borrador (sesión vencida) ----------

const guardarBorrador = () => {
  if (!hayCambiosSinGuardar()) return;
  borradores.guardar('aviso', {
    grupoId,
    mensaje: mensaje.value,
    claseId: formulario.elements.clase_id.value,
  });
};

export const grupoDelBorrador = () => borradores.ver('aviso')?.grupoId ?? null;

export const restaurarBorrador = () => {
  const borrador = borradores.ver('aviso');
  borradores.borrar('aviso');
  if (!borrador || borrador.grupoId !== grupoId) return false;
  mensaje.value = borrador.mensaje;
  formulario.elements.clase_id.value = borrador.claseId;
  actualizarContador();
  return true;
};

export const iniciarAvisos = () => {
  formulario.addEventListener('submit', pedirConfirmacion);
  botonConfirmar.addEventListener('click', publicar);
  document.getElementById('aviso-revisar').addEventListener('click', () => {
    ocultarConfirmacion();
    mensaje.focus();
  });
  mensaje.addEventListener('input', () => {
    actualizarContador();
    ocultarConfirmacion();
  });
  actualizarContador();
  window.addEventListener(EVENTO_SESION_VENCIDA, guardarBorrador);
};
