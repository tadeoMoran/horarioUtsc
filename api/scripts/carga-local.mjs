// Prueba de carga local de la API (casos H-01 a H-05 de docs/pruebas/02-matriz-de-casos.md).
//
// Levanta la API en este mismo equipo con Postgres en memoria (PGlite) y le aplica carga con
// autocannon. Como la base es local y está en el mismo proceso, mide el código de la API y
// de Express, NO la latencia de Neon ni de Render. Sirve para comparar versiones del código
// y para detectar cuellos de botella propios, no para predecir tiempos en producción.
//
// Uso (desde la raíz):  node api/scripts/carga-local.mjs [segundos]
// Necesita red la primera vez: descarga autocannon con npx, sin agregarlo al proyecto.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import bcrypt from 'bcryptjs';
import { crearApp } from '../src/app.js';
import { cargarConfig } from '../src/config/env.js';
import { crearDbDePrueba } from '../tests/helpers/db-pglite.js';

const ejecutar = promisify(execFile);
const SEGUNDOS = Number(process.argv[2] ?? 10);
const PUERTO = 3199;
const USUARIOS = [50, 100, 200];

// NODE_ENV=test desactiva el límite de peticiones: aquí interesa medir el procesamiento, y el
// límite (120 por minuto por IP) se comprueba por separado en api/tests/seguridad.test.js.
const config = cargarConfig({
  DATABASE_URL: 'sin-uso',
  JWT_SECRET: 'secreto-de-carga-0123456789',
  NODE_ENV: 'test',
});

const db = await crearDbDePrueba();
// El helper de pruebas ejecuta una sentencia por consulta, así que el archivo se parte por ';'.
const semilla = (await readFile(new URL('../seeds/desarrollo.sql', import.meta.url), 'utf8'))
  .replace(/--.*$/gm, '')
  .split(';')
  .map((sentencia) => sentencia.trim())
  .filter(Boolean);
for (const sentencia of semilla) await db.query(sentencia);

// Un horario más cercano a uno real: 5 días con 6 clases cada uno, y 60 avisos.
const hash = await bcrypt.hash('contrasena-de-carga', 4);
await db.query(
  "INSERT INTO administrador (nombre, correo, contrasena_hash) VALUES ('Carga', 'carga@ejemplo.com', $1)",
  [hash],
);
await db.query('INSERT INTO administrador_grupo (administrador_id, grupo_id) VALUES (1, 1)');
const horas = ['07:00', '08:40', '10:30', '12:10', '14:00', '15:40'];
for (let dia = 1; dia <= 5; dia += 1) {
  for (let i = 0; i < horas.length - 1; i += 1) {
    if (dia === 2 && i < 3) continue; // el martes ya viene del archivo de datos
    await db.query(
      `INSERT INTO clase (grupo_id, materia_id, dia_semana, hora_inicio, hora_fin, aula, estado)
       VALUES (1, $1, $2, $3, $4, $5, 'normal')`,
      [(i % 3) + 1, dia, horas[i], horas[i + 1], `Aula ${i + 1}`],
    );
  }
}
for (let i = 0; i < 60; i += 1) {
  await db.query(
    "INSERT INTO aviso (grupo_id, administrador_id, tipo, mensaje) VALUES (1, 1, 'general', $1)",
    [`Aviso de carga número ${i + 1}`],
  );
}

const servidor = crearApp({ db, config }).listen(PUERTO);
const base = `http://127.0.0.1:${PUERTO}`;

// Importante: el servidor corre en este mismo proceso, así que autocannon se lanza de forma
// asíncrona. Con spawnSync el bucle de eventos se bloquea y la API no podría responder.
const medir = async (ruta, conexiones) => {
  const argumentos = [
    '-y',
    'autocannon',
    '--json',
    '-c',
    conexiones,
    '-d',
    SEGUNDOS,
    `${base}${ruta}`,
  ];
  const { stdout } = await ejecutar('npx', argumentos.map(String), {
    shell: true,
    maxBuffer: 64 * 1024 * 1024,
  });
  const j = JSON.parse(stdout);
  return {
    ruta,
    conexiones,
    rps: Math.round(j.requests.average),
    p50: j.latency.p50,
    p97_5: j.latency.p97_5,
    p99: j.latency.p99,
    max: j.latency.max,
    ok: j['2xx'],
    errores: j.errors + j.timeouts + j.non2xx,
  };
};

const rutas = ['/api/grupos/1/horario', '/api/grupos/1/avisos?limite=50', '/api/salud'];
const filas = [];
for (const ruta of rutas) {
  for (const c of USUARIOS) {
    process.stderr.write(`Midiendo ${ruta} con ${c} usuarios (${SEGUNDOS} s)...\n`);
    filas.push(await medir(ruta, c));
  }
}

servidor.close();
await db.cerrar();

console.log(`\nCarga local, ${SEGUNDOS} s por medición. Latencias en milisegundos.\n`);
console.log(
  '| Ruta | Usuarios | Peticiones/s | p50 | p97.5 | p99 | Máx | Respuestas 2xx | Errores |',
);
console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
for (const f of filas) {
  console.log(
    `| \`${f.ruta}\` | ${f.conexiones} | ${f.rps} | ${f.p50} | ${f.p97_5} | ${f.p99} | ${f.max} | ${f.ok} | ${f.errores} |`,
  );
}
