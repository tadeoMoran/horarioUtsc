import { z } from 'zod';

const id = z.coerce.number().int().positive();
const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Usa el formato HH:MM');
const texto = (max) => z.string().trim().min(1).max(max);
// Texto opcional que se puede borrar: '' o null quedan como null.
const textoBorrable = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((v) => v || null);

export const CAMPOS_HISTORIAL = [
  'creada',
  'eliminada',
  'materia',
  'docente',
  'dia_semana',
  'hora_inicio',
  'hora_fin',
  'aula',
  'estado',
  'cancelada_hasta',
  'aviso_editado',
  'aviso_retirado',
];

export const esquemas = {
  paramsId: z.object({ id }),

  consultaGrupos: z.object({ carrera_id: id.optional() }),

  consultaHorario: z.object({ dia: z.coerce.number().int().min(1).max(7).optional() }),

  consultaLista: z.object({ limite: z.coerce.number().int().min(1).max(100).default(50) }),

  // Filtros del historial: rango de fechas (día local), administrador y campo cambiado.
  consultaHistorial: z
    .object({
      limite: z.coerce.number().int().min(1).max(100).default(50),
      desde: z.iso.date().optional(),
      hasta: z.iso.date().optional(),
      administrador_id: id.optional(),
      campo: z.enum(CAMPOS_HISTORIAL).optional(),
      antes: id.optional(),
    })
    .refine((q) => !q.desde || !q.hasta || q.desde <= q.hasta, {
      message: 'La fecha "desde" no puede ser posterior a "hasta"',
      path: ['desde'],
    }),

  dispositivo: z.object({
    grupo_id: id,
    token_push: z.string().regex(/^Expo(nent)?PushToken\[[^\]]+\]$/, 'Token de Expo inválido'),
  }),

  login: z.object({
    correo: z.string().trim().toLowerCase().email().max(160),
    contrasena: z.string().min(1).max(200),
  }),

  claseNueva: z.object({
    grupo_id: id,
    materia: texto(120),
    docente: texto(120).optional(),
    dia_semana: z.number().int().min(1).max(7),
    hora_inicio: hora,
    hora_fin: hora,
    aula: texto(40),
  }),

  filaImportada: z.object({
    materia: texto(120),
    docente: texto(120).optional(),
    dia_semana: z.number().int().min(1).max(7),
    hora_inicio: hora,
    hora_fin: hora,
    aula: texto(40),
  }),

  importacion: z.object({
    grupo_id: id,
    solo_validar: z.boolean().default(false),
    filas: z
      .array(z.unknown())
      .min(1, 'El archivo no tiene clases')
      .max(300, 'Máximo 300 clases por archivo'),
  }),

  claseCambios: z
    .object({
      materia: texto(120),
      docente: textoBorrable(120),
      dia_semana: z.number().int().min(1).max(7),
      hora_inicio: hora,
      hora_fin: hora,
      aula: texto(40),
      estado: z.enum(['normal', 'aula_cambiada', 'cancelada']),
      // Solo con estado «cancelada»: último día cancelado. null = hasta nuevo aviso.
      cancelada_hasta: z.iso.date().nullable(),
    })
    .partial()
    .refine((c) => Object.keys(c).length > 0, 'Indica al menos un campo a cambiar'),

  avisoNuevo: z.object({
    grupo_id: id,
    clase_id: id.optional(),
    tipo: z.enum(['cambio_aula', 'clase_cancelada', 'general']),
    mensaje: texto(500),
  }),

  avisoCambios: z.object({ mensaje: texto(500) }),
};
