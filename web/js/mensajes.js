import { el, icono } from './dom.js';

const contenedor = () => document.getElementById('panel-mensajes');
const DURACION_EXITO_MS = 8000;

// Los mensajes flotan en la esquina inferior: se ven sin importar dónde está la pantalla.
// Los errores se quedan hasta que se cierran; los éxitos se van solos, pero no mientras
// el puntero o el foco estén encima.
export const mostrarMensaje = (texto, tipo = 'success') => {
  const alerta = el(
    'div',
    {
      clase: `alert alert-${tipo} alert-dismissible fade show shadow-sm mb-0`,
      role: tipo === 'danger' ? 'alert' : 'status',
    },
    icono(tipo === 'danger' ? 'exclamation-triangle' : 'check-circle'),
    ' ',
    texto,
    el('button', {
      type: 'button',
      clase: 'btn-close',
      'data-bs-dismiss': 'alert',
      'aria-label': 'Cerrar mensaje',
    }),
  );
  contenedor().replaceChildren(alerta);
  if (tipo === 'danger') return;

  let temporizador;
  const programarCierre = () => {
    clearTimeout(temporizador);
    temporizador = setTimeout(() => alerta.remove(), DURACION_EXITO_MS);
  };
  const pausar = () => clearTimeout(temporizador);
  alerta.addEventListener('mouseenter', pausar);
  alerta.addEventListener('focusin', pausar);
  alerta.addEventListener('mouseleave', programarCierre);
  alerta.addEventListener('focusout', programarCierre);
  programarCierre();
};

export const mostrarError = (error) => {
  const detalle = (error.detalle ?? []).map((d) => `${d.campo}: ${d.mensaje}`).join(' · ');
  mostrarMensaje(detalle ? `${error.message} (${detalle})` : error.message, 'danger');
};
