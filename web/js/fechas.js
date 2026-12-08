import { DIAS } from './constantes.js';

const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

const dosDigitos = (n) => String(n).padStart(2, '0');

const aIso = (fecha) =>
  `${fecha.getFullYear()}-${dosDigitos(fecha.getMonth() + 1)}-${dosDigitos(fecha.getDate())}`;

// Próximo día con ese `dia_semana` (1 = lunes), contando hoy. Devuelve AAAA-MM-DD local.
export const proximaFecha = (diaSemana, hoy = new Date()) => {
  const diaHoy = ((hoy.getDay() + 6) % 7) + 1;
  const fecha = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  fecha.setDate(fecha.getDate() + ((diaSemana - diaHoy + 7) % 7));
  return aIso(fecha);
};

// «miércoles 9 de diciembre» a partir de AAAA-MM-DD.
export const fechaLarga = (iso) => {
  const [anio, mes, dia] = iso.split('-').map(Number);
  const fecha = new Date(anio, mes - 1, dia);
  const diaSemana = ((fecha.getDay() + 6) % 7) + 1;
  return `${DIAS[diaSemana].toLowerCase()} ${dia} de ${MESES[mes - 1]}`;
};
