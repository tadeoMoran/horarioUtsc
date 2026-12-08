import { useCallback, useEffect, useMemo } from 'react';
import { horariosService } from '@/servicios/horariosService';
import { sincronizarRecordatorios } from '@/servicios/recordatorios';
import { estadoVigente, fechaIso } from '@/utilidades/horario';
import { useRecursoConCache } from './useRecursoConCache';

export const useHorario = (grupoId) => {
  const cargar = useCallback(() => horariosService.horario(grupoId), [grupoId]);
  const recurso = useRecursoConCache(`horario:${grupoId}`, cargar);

  // Las cancelaciones con fecha vencida se tratan como normales, también sin conexión.
  const clases = useMemo(() => {
    const hoy = fechaIso(new Date());
    return (recurso.datos ?? []).map((clase) => estadoVigente(clase, hoy));
  }, [recurso.datos]);

  // Si el administrador mueve o cancela una clase, sus recordatorios se ajustan solos.
  useEffect(() => {
    if (recurso.datos) sincronizarRecordatorios(clases).catch(() => {});
  }, [recurso.datos, clases]);

  return { ...recurso, clases };
};
