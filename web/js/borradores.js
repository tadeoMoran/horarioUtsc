// Borradores de formularios que sobreviven al regreso al login (misma pestaña).
const prefijo = 'horarioutsc.borrador.';

export const borradores = {
  guardar: (clave, datos) => sessionStorage.setItem(prefijo + clave, JSON.stringify(datos)),
  ver: (clave) => {
    try {
      return JSON.parse(sessionStorage.getItem(prefijo + clave));
    } catch {
      return null;
    }
  },
  borrar: (clave) => sessionStorage.removeItem(prefijo + clave),
};
