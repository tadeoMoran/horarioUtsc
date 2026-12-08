import {
  agruparPorCarrera,
  agruparPorDia,
  clasesDelDia,
  estadoVigente,
  fechaIso,
  idsEnCurso,
  situacionDelDia,
  textoCancelacion,
} from '../horario';
import {
  aMinutos,
  diaSemanaDe,
  fechasDeLaSemana,
  formatearActualizacion,
  formatearAntiguedad,
  formatearDuracion,
  formatearFechaLarga,
} from '../tiempo';

const clase = (id, inicio, fin, estado = 'normal', dia = 2) => ({
  id,
  dia_semana: dia,
  hora_inicio: inicio,
  hora_fin: fin,
  estado,
});

const martes = [
  clase(3, '10:30', '12:10', 'cancelada'),
  clase(1, '07:00', '08:40'),
  clase(2, '08:40', '10:20', 'aula_cambiada'),
];

describe('tiempo', () => {
  test('el día de la semana empieza en lunes', () => {
    expect(diaSemanaDe(new Date(2026, 8, 28))).toBe(1); // lunes
    expect(diaSemanaDe(new Date(2026, 8, 30))).toBe(3);
    expect(diaSemanaDe(new Date(2026, 9, 4))).toBe(7); // domingo
  });

  test('convierte horas a minutos y formatea fechas', () => {
    expect(aMinutos('08:40')).toBe(520);
    expect(formatearFechaLarga(new Date(2026, 8, 29))).toBe('Martes, 29 de septiembre');
  });

  test('formatea duraciones', () => {
    expect(formatearDuracion(25)).toBe('25 min');
    expect(formatearDuracion(65)).toBe('1 h 05 min');
    expect(formatearDuracion(120)).toBe('2 h');
  });

  test('formatea la última actualización y la antigüedad de un aviso', () => {
    const ahora = new Date(2026, 8, 29, 9, 0);
    expect(formatearActualizacion(new Date(2026, 8, 29, 6, 45), ahora)).toBe('hoy, 06:45');
    expect(formatearActualizacion(new Date(2026, 8, 28, 18, 10), ahora)).toBe('ayer, 18:10');
    expect(formatearActualizacion(new Date(2026, 8, 25, 18, 10), ahora)).toBe('hace 3 días');
    expect(formatearAntiguedad(new Date(2026, 8, 29, 8, 40), ahora)).toBe('Hace 20 min');
    expect(formatearAntiguedad(new Date(2026, 8, 29, 7, 0), ahora)).toBe('Hace 2 h');
    expect(formatearAntiguedad(new Date(2026, 8, 28, 9, 0), ahora)).toBe('Ayer');
  });

  test('la semana va de lunes a viernes', () => {
    const semana = fechasDeLaSemana(new Date(2026, 8, 30)); // miércoles
    expect(semana.map((s) => s.fecha.getDate())).toEqual([28, 29, 30, 1, 2]);
  });
});

describe('horario del día', () => {
  test('ordena las clases por hora', () => {
    expect(clasesDelDia(martes, 2).map((c) => c.id)).toEqual([1, 2, 3]);
    expect(clasesDelDia(martes, 3)).toEqual([]);
  });

  test('en curso: hay clase ahora y la siguiente espera', () => {
    const s = situacionDelDia(clasesDelDia(martes, 2), aMinutos('08:15'));
    expect(s.fase).toBe('en_curso');
    expect(s.actual.id).toBe(1);
    expect(s.siguiente.id).toBe(2);
    expect(s.minutosParaSiguiente).toBe(25);
    expect(s.minutosParaTerminar).toBe(25);
  });

  test('por empezar: antes de la primera clase', () => {
    const s = situacionDelDia(clasesDelDia(martes, 2), aMinutos('06:30'));
    expect(s.fase).toBe('por_empezar');
    expect(s.siguiente.id).toBe(1);
    expect(s.minutosParaSiguiente).toBe(30);
  });

  test('la clase cancelada nunca es «la que sigue»', () => {
    const s = situacionDelDia(clasesDelDia(martes, 2), aMinutos('10:25'));
    expect(s.siguiente).toBeNull();
    expect(s.fase).toBe('terminado');
  });

  test('sin clases y fin de jornada', () => {
    expect(situacionDelDia([], aMinutos('09:00')).fase).toBe('sin_clases');
    expect(situacionDelDia(clasesDelDia(martes, 2), aMinutos('13:00')).fase).toBe('terminado');
  });

  test('el límite de fin ya no cuenta como en curso', () => {
    expect([...idsEnCurso(clasesDelDia(martes, 2), aMinutos('08:40'))]).toEqual([2]);
  });

  test('agrupa por día, en orden', () => {
    const grupos = agruparPorDia([clase(9, '07:00', '08:00', 'normal', 4), ...martes]);
    expect(grupos.map((g) => g.dia)).toEqual([2, 4]);
    expect(grupos[0].clases.map((c) => c.id)).toEqual([1, 2, 3]);
  });
});

describe('grupos por carrera', () => {
  const grupo = (id, carreraId, carrera, cuatrimestre, letra) => ({
    id,
    carrera_id: carreraId,
    carrera,
    cuatrimestre,
    letra,
  });

  test('ordena las carreras alfabéticamente y sus grupos por cuatrimestre y letra', () => {
    const carreras = agruparPorCarrera([
      grupo(1, 2, 'Ing. en Mecatrónica', 3, 'B'),
      grupo(2, 1, 'Ing. Industrial', 10, 'A'),
      grupo(3, 2, 'Ing. en Mecatrónica', 1, 'C'),
      grupo(4, 2, 'Ing. en Mecatrónica', 3, 'A'),
    ]);
    expect(carreras.map((c) => c.nombre)).toEqual(['Ing. en Mecatrónica', 'Ing. Industrial']);
    expect(carreras[0].grupos.map((g) => g.id)).toEqual([3, 4, 1]);
  });

  test('sin grupos no hay carreras', () => {
    expect(agruparPorCarrera([])).toEqual([]);
  });
});

describe('cancelación por fecha', () => {
  const cancelada = (hasta) => ({
    ...clase(9, '07:00', '08:40', 'cancelada'),
    cancelada_hasta: hasta,
  });

  test('la fecha local se escribe como AAAA-MM-DD', () => {
    expect(fechaIso(new Date(2026, 11, 9))).toBe('2026-12-09');
  });

  test('una cancelación vencida vuelve a ser normal y una vigente se respeta', () => {
    expect(estadoVigente(cancelada('2026-12-08'), '2026-12-09')).toMatchObject({
      estado: 'normal',
      cancelada_hasta: null,
    });
    expect(estadoVigente(cancelada('2026-12-09'), '2026-12-09').estado).toBe('cancelada');
    expect(estadoVigente(cancelada(null), '2030-01-01').estado).toBe('cancelada');
  });

  test('explica hasta cuándo dura la cancelación', () => {
    expect(textoCancelacion(cancelada('2026-12-09'))).toBe('Solo el miércoles, 9 de diciembre');
    expect(textoCancelacion(cancelada(null))).toBe('Hasta nuevo aviso');
  });
});
