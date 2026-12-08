// Nombre del grupo elegido arriba del panel, para decir a quién le llega cada aviso.
export const nombreGrupoActual = () => {
  const grupo = document.getElementById('panel-grupo').selectedOptions[0]?.textContent ?? '';
  const carrera = document.getElementById('panel-carrera').selectedOptions[0]?.textContent ?? '';
  return carrera ? `${grupo} de ${carrera}` : grupo;
};
