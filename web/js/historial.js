import { api } from './api.js';
import { DIAS, ESTADOS, ETIQUETAS_CAMPO } from './constantes.js';
import { el, formatearFecha } from './dom.js';
import { fechaLarga } from './fechas.js';
import { mostrarError } from './mensajes.js';

const cuerpo = document.getElementById('historial-cuerpo');
const formulario = document.getElementById('historial-filtros');
const selectorAdministrador = document.getElementById('historial-administrador');
const selectorCampo = document.getElementById('historial-campo');
const campoDesde = document.getElementById('historial-desde');
const campoHasta = document.getElementById('historial-hasta');
const botonMas = document.getElementById('historial-mas');
const POR_PAGINA = 50;

let grupoActual = null;
let limpiandoPorCambioDeGrupo = false;
let ultimoId = null; // Último cambio mostrado: «Ver cambios anteriores» pide los de antes.
// Cada consulta lleva un número; una respuesta que llega después de otra consulta más nueva
// (por ejemplo, al cambiar dos filtros seguidos) se descarta para no pisar lo que se ve.
let consultaActual = 0;

const legible = (campo, valor) => {
  if (valor === null || valor === undefined) return '—';
  if (campo === 'dia_semana') return DIAS[valor] ?? valor;
  if (campo === 'estado') return ESTADOS[valor] ?? valor;
  if (campo === 'cancelada_hasta') return fechaLarga(valor);
  return valor;
};

const describirCambio = (cambio) => {
  if (cambio.campo === 'creada') return legible(cambio.campo, cambio.valor_nuevo);
  if (cambio.campo === 'eliminada') return legible(cambio.campo, cambio.valor_anterior);
  if (cambio.campo === 'aviso_retirado') return cambio.valor_anterior;
  return `${legible(cambio.campo, cambio.valor_anterior)} → ${legible(cambio.campo, cambio.valor_nuevo)}`;
};

const fila = (cambio) =>
  el(
    'tr',
    {},
    el('td', { clase: 'text-nowrap hu-hora' }, formatearFecha(cambio.fecha)),
    el('td', {}, cambio.administrador),
    el('td', {}, ETIQUETAS_CAMPO[cambio.campo] ?? cambio.campo),
    el('td', {}, describirCambio(cambio)),
  );

const filtrosActivos = () => Object.fromEntries(new FormData(formulario));

// «Desde» no puede ser posterior a «Hasta»: se marca en el formulario y no se consulta.
const rangoValido = () => {
  const valido = !campoDesde.value || !campoHasta.value || campoDesde.value <= campoHasta.value;
  campoDesde.classList.toggle('is-invalid', !valido);
  campoDesde.setAttribute('aria-invalid', String(!valido));
  return valido;
};

const actualizarBotonMas = (recibidos) => {
  botonMas.classList.toggle('d-none', recibidos < POR_PAGINA);
};

const filaVacia = (mensaje) =>
  el('tr', {}, el('td', { colspan: '4', clase: 'text-secondary py-3' }, mensaje));

const llenarOpcionesCampo = () => {
  selectorCampo.replaceChildren(
    el('option', { value: '' }, 'Todo'),
    ...Object.entries(ETIQUETAS_CAMPO).map(([valor, etiqueta]) =>
      el('option', { value: valor }, etiqueta),
    ),
  );
};

// Solo se ofrecen los administradores que hicieron cambios en este grupo.
const llenarOpcionesAdministrador = async (grupoId) => {
  const administradores = await api.administradoresHistorial(grupoId);
  selectorAdministrador.replaceChildren(
    el('option', { value: '' }, 'Todos'),
    ...administradores.map(({ id, nombre }) => el('option', { value: id }, nombre)),
  );
};

export const cargarHistorial = async (grupoId) => {
  const cambiaGrupo = grupoId !== grupoActual;
  grupoActual = grupoId;
  consultaActual += 1;
  const consulta = consultaActual;
  try {
    if (cambiaGrupo) {
      limpiandoPorCambioDeGrupo = true;
      formulario.reset(); // El evento `reset` se dispara de inmediato y se ignora.
      limpiandoPorCambioDeGrupo = false;
      await llenarOpcionesAdministrador(grupoId);
      if (consulta !== consultaActual) return;
    }
    if (!rangoValido()) {
      cuerpo.replaceChildren(filaVacia('Corrige el rango de fechas para ver el historial.'));
      actualizarBotonMas(0);
      return;
    }
    const filtros = filtrosActivos();
    cuerpo.replaceChildren(filaVacia('Cargando historial…'));
    const cambios = await api.historial(grupoId, filtros);
    // Llegó tarde: ya hay una consulta más nueva o se cambió de grupo mientras esperaba.
    if (consulta !== consultaActual || grupoId !== grupoActual) return;
    ultimoId = cambios.at(-1)?.id ?? null;
    actualizarBotonMas(cambios.length);
    const hayFiltros = Object.values(filtros).some(Boolean);
    cuerpo.replaceChildren(
      ...(cambios.length
        ? cambios.map(fila)
        : [
            filaVacia(
              hayFiltros
                ? 'Ningún cambio coincide con los filtros.'
                : 'Aún no hay cambios registrados.',
            ),
          ]),
    );
  } catch (error) {
    mostrarError(error);
  }
};

const verMas = async () => {
  botonMas.disabled = true;
  try {
    const cambios = await api.historial(grupoActual, { ...filtrosActivos(), antes: ultimoId });
    cuerpo.append(...cambios.map(fila));
    ultimoId = cambios.at(-1)?.id ?? ultimoId;
    actualizarBotonMas(cambios.length);
  } catch (error) {
    mostrarError(error);
  } finally {
    botonMas.disabled = false;
  }
};

// Llamar cuando cambia el grupo: el historial se vuelve a pedir al abrir su pestaña.
export const reiniciarHistorial = () => {
  grupoActual = null;
};

export const iniciarHistorial = () => {
  llenarOpcionesCampo();
  const recargar = () => cargarHistorial(grupoActual);
  formulario.addEventListener('change', recargar);
  botonMas.addEventListener('click', verMas);
  // `reset` limpia los campos después del evento, así que se recarga en el siguiente ciclo.
  formulario.addEventListener('reset', () => {
    if (!limpiandoPorCambioDeGrupo) setTimeout(recargar);
  });
};
