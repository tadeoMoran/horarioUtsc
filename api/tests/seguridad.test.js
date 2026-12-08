import { jest } from '@jest/globals';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { crearApp } from '../src/app.js';
import { cargarConfig } from '../src/config/env.js';
import { crearDbDePrueba } from './helpers/db-pglite.js';

// Pruebas de seguridad (casos S-01 a S-11 de docs/pruebas/02-matriz-de-casos.md).

const SECRETO = 'secreto-de-pruebas-0123456789';
const configBase = { DATABASE_URL: 'sin-uso-en-pruebas', JWT_SECRET: SECRETO };

let db;
let app;
let tokenA; // administrador con el grupo 1
let tokenB; // administrador con el grupo 2

const auth = (token) => ({ Authorization: `Bearer ${token}` });

const claseEn = (grupoId, extra = {}) => ({
  grupo_id: grupoId,
  materia: 'Seguridad',
  dia_semana: 3,
  hora_inicio: '09:00',
  hora_fin: '10:00',
  aula: 'Aula 1',
  ...extra,
});

const iniciarSesion = async (correo) => {
  const res = await request(app)
    .post('/api/auth/login')
    .send({ correo, contrasena: 'contrasena-segura-1' });
  return res.body.token;
};

beforeAll(async () => {
  db = await crearDbDePrueba();
  app = crearApp({ db, config: cargarConfig({ ...configBase, NODE_ENV: 'test' }) });

  await db.query("INSERT INTO carrera (nombre) VALUES ('Carrera de prueba')");
  await db.query(
    "INSERT INTO grupo (carrera_id, cuatrimestre, letra) VALUES (1, 10, 'A'), (1, 10, 'B')",
  );
  const hash = await bcrypt.hash('contrasena-segura-1', 4);
  await db.query(
    `INSERT INTO administrador (nombre, correo, contrasena_hash)
     VALUES ('Admin A', 'a@ejemplo.com', $1), ('Admin B', 'b@ejemplo.com', $1)`,
    [hash],
  );
  await db.query(
    'INSERT INTO administrador_grupo (administrador_id, grupo_id) VALUES (1, 1), (2, 2)',
  );
  tokenA = await iniciarSesion('a@ejemplo.com');
  tokenB = await iniciarSesion('b@ejemplo.com');
});

afterAll(() => db.cerrar());

describe('S-01 a S-03: sesión y tokens', () => {
  test('sin token, con esquema incorrecto o sin valor es 401', async () => {
    expect((await request(app).get('/api/admin/grupos')).status).toBe(401);
    const basico = await request(app).get('/api/admin/grupos').set('Authorization', 'Basic abc');
    expect(basico.status).toBe(401);
    const vacio = await request(app).get('/api/admin/grupos').set('Authorization', 'Bearer');
    expect(vacio.status).toBe(401);
  });

  test('un token con un carácter alterado es 401', async () => {
    const alterado = `${tokenA.slice(0, -2)}${tokenA.endsWith('aa') ? 'bb' : 'aa'}`;
    const res = await request(app).get('/api/admin/grupos').set(auth(alterado));
    expect(res.status).toBe(401);
  });

  test('un token firmado con otro secreto es 401', async () => {
    const falso = jwt.sign({ sub: '1' }, 'otro-secreto-distinto-0123456789', { expiresIn: '8h' });
    expect((await request(app).get('/api/admin/grupos').set(auth(falso))).status).toBe(401);
  });

  test('un token caducado es 401', async () => {
    const caducado = jwt.sign({ sub: '1' }, SECRETO, { expiresIn: -60 });
    expect((await request(app).get('/api/admin/grupos').set(auth(caducado))).status).toBe(401);
  });

  test('un token sin firma (alg none) es 401', async () => {
    const codificar = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
    const sinFirma = `${codificar({ alg: 'none', typ: 'JWT' })}.${codificar({ sub: '1' })}.`;
    expect((await request(app).get('/api/admin/grupos').set(auth(sinFirma))).status).toBe(401);
  });

  test('un token firmado con otro algoritmo (HS512) es 401', async () => {
    const otro = jwt.sign({ sub: '1' }, SECRETO, { algorithm: 'HS512' });
    expect((await request(app).get('/api/admin/grupos').set(auth(otro))).status).toBe(401);
  });

  test('el token vence a las 8 horas', () => {
    const { iat, exp } = jwt.decode(tokenA);
    expect(exp - iat).toBe(8 * 60 * 60);
  });
});

describe('S-04: inicio de sesión', () => {
  test('el mensaje es igual con correo inexistente y con contraseña mala', async () => {
    const mala = await request(app)
      .post('/api/auth/login')
      .send({ correo: 'a@ejemplo.com', contrasena: 'incorrecta' });
    const inexistente = await request(app)
      .post('/api/auth/login')
      .send({ correo: 'nadie@ejemplo.com', contrasena: 'incorrecta' });
    expect(mala.status).toBe(401);
    expect(inexistente.status).toBe(401);
    expect(inexistente.body).toEqual(mala.body);
  });

  test('la respuesta nunca incluye el hash de la contraseña', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ correo: 'a@ejemplo.com', contrasena: 'contrasena-segura-1' });
    expect(JSON.stringify(res.body)).not.toMatch(/contrasena_hash|\$2[aby]\$/);
  });
});

describe('S-05: un administrador no toca grupos ajenos', () => {
  test('no puede leer el historial, crear, publicar ni importar en el grupo de otro', async () => {
    const historial = await request(app).get('/api/admin/grupos/1/historial').set(auth(tokenB));
    expect(historial.status).toBe(403);

    const clase = await request(app).post('/api/admin/clases').set(auth(tokenB)).send(claseEn(1));
    expect(clase.status).toBe(403);

    const aviso = await request(app)
      .post('/api/admin/avisos')
      .set(auth(tokenB))
      .send({ grupo_id: 1, tipo: 'general', mensaje: 'intruso' });
    expect(aviso.status).toBe(403);

    const importar = await request(app)
      .post('/api/admin/clases/importar')
      .set(auth(tokenB))
      .send({ grupo_id: 1, filas: [claseEn(1)] });
    expect(importar.status).toBe(403);
  });

  test('no puede editar ni borrar una clase de otro grupo', async () => {
    const creada = await request(app).post('/api/admin/clases').set(auth(tokenA)).send(claseEn(1));
    expect(creada.status).toBe(201);
    const id = creada.body.id;

    const editar = await request(app)
      .patch(`/api/admin/clases/${id}`)
      .set(auth(tokenB))
      .send({ aula: 'Aula hackeada' });
    expect(editar.status).toBe(403);

    const borrar = await request(app).delete(`/api/admin/clases/${id}`).set(auth(tokenB));
    expect(borrar.status).toBe(403);

    const horario = await request(app).get('/api/grupos/1/horario');
    const clase = horario.body.clases.find((c) => c.id === id);
    expect(clase.aula).toBe('Aula 1');
  });

  test('un token de un administrador que ya no existe no ve ningún grupo', async () => {
    const huerfano = jwt.sign({ sub: '999' }, SECRETO, { expiresIn: '1h' });
    const res = await request(app).get('/api/admin/grupos').set(auth(huerfano));
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });
});

describe('S-06: inyección SQL', () => {
  const carga = "' OR 1=1 --";

  test('en el inicio de sesión se trata como texto', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ correo: `a@ejemplo.com${carga}`, contrasena: carga });
    expect([400, 401]).toContain(res.status);
    expect(res.body.token).toBeUndefined();
  });

  test('en parámetros de la URL se rechaza sin llegar a la base', async () => {
    const grupos = await request(app)
      .get('/api/grupos')
      .query({ carrera_id: `1${carga}` });
    expect(grupos.status).toBe(400);
    const horario = await request(app).get(`/api/grupos/1${encodeURIComponent(carga)}/horario`);
    expect(horario.status).toBe(400);
    const dia = await request(app).get('/api/grupos/1/horario').query({ dia: carga });
    expect(dia.status).toBe(400);
  });

  test('en el mensaje de un aviso se guarda literal y las tablas siguen intactas', async () => {
    const peligroso = "x'); DROP TABLE aviso; --";
    const publicado = await request(app)
      .post('/api/admin/avisos')
      .set(auth(tokenA))
      .send({ grupo_id: 1, tipo: 'general', mensaje: peligroso });
    expect(publicado.status).toBe(201);

    const lista = await request(app).get('/api/grupos/1/avisos');
    expect(lista.status).toBe(200);
    expect(lista.body.some((a) => a.mensaje === peligroso)).toBe(true);
  });

  test('en la materia de una clase se guarda literal', async () => {
    const peligroso = "Mate'); DELETE FROM clase; --";
    const res = await request(app)
      .post('/api/admin/clases')
      .set(auth(tokenA))
      .send(claseEn(1, { materia: peligroso, dia_semana: 4 }));
    expect(res.status).toBe(201);
    const horario = await request(app).get('/api/grupos/1/horario');
    expect(horario.body.clases.some((c) => c.materia === peligroso)).toBe(true);
  });
});

describe('S-07: XSS almacenado', () => {
  test('el aviso se devuelve como texto dentro de JSON, sin interpretarse', async () => {
    const script = '<script>alert(1)</script><img src=x onerror=alert(2)>';
    await request(app)
      .post('/api/admin/avisos')
      .set(auth(tokenA))
      .send({ grupo_id: 1, tipo: 'general', mensaje: script });

    const res = await request(app).get('/api/grupos/1/avisos');
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.body.some((a) => a.mensaje === script)).toBe(true);
  });
});

describe('S-08: tamaños y formas de entrada', () => {
  test('un cuerpo de más de 64 kb se rechaza', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ correo: 'a@ejemplo.com', contrasena: 'x'.repeat(70 * 1024) });
    expect(res.status).toBe(413);
  });

  test('un JSON mal formado es 400 y no revela detalles internos', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"correo": ');
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toMatch(/at .*\.js|node_modules|SyntaxError/);
  });

  test('un mensaje de aviso demasiado largo se rechaza', async () => {
    const res = await request(app)
      .post('/api/admin/avisos')
      .set(auth(tokenA))
      .send({ grupo_id: 1, tipo: 'general', mensaje: 'a'.repeat(5000) });
    expect(res.status).toBe(400);
  });

  test('un tipo de aviso fuera de la lista se rechaza', async () => {
    const res = await request(app)
      .post('/api/admin/avisos')
      .set(auth(tokenA))
      .send({ grupo_id: 1, tipo: 'inventado', mensaje: 'hola' });
    expect(res.status).toBe(400);
  });

  test('los ids no numéricos o negativos se rechazan', async () => {
    expect((await request(app).get('/api/clases/abc')).status).toBe(400);
    expect((await request(app).get('/api/clases/-1')).status).toBe(400);
    expect((await request(app).get('/api/grupos/0/horario')).status).toBe(400);
  });

  test('el límite de avisos por consulta no pasa de 100', async () => {
    const res = await request(app).get('/api/grupos/1/avisos').query({ limite: 100000 });
    expect(res.status).toBe(400);
  });
});

describe('S-09: más de 300 filas en el CSV', () => {
  test('se rechaza sin guardar nada', async () => {
    const filas = Array.from({ length: 301 }, (_, i) =>
      claseEn(1, {
        materia: `Materia ${i}`,
        dia_semana: 5,
        hora_inicio: '07:00',
        hora_fin: '08:00',
      }),
    );
    const res = await request(app)
      .post('/api/admin/clases/importar')
      .set(auth(tokenA))
      .send({ grupo_id: 1, filas });
    expect([400, 413, 422]).toContain(res.status);
    const horario = await request(app).get('/api/grupos/1/horario').query({ dia: 5 });
    expect(horario.body.clases).toHaveLength(0);
  });
});

describe('S-11: cabeceras de seguridad y errores', () => {
  test('helmet y la política CSP están activas', async () => {
    const res = await request(app).get('/api/salud');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBeDefined();
    expect(res.headers['strict-transport-security']).toBeDefined();
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  test('un error interno no filtra trazas ni rutas', async () => {
    const fallida = { query: () => Promise.reject(new Error('fallo secreto en /srv/app/db.js')) };
    const silenciar = jest.spyOn(console, 'error').mockImplementation(() => {});
    const appRota = crearApp({
      db: fallida,
      config: cargarConfig({ ...configBase, NODE_ENV: 'test' }),
    });
    const res = await request(appRota).get('/api/salud');
    silenciar.mockRestore();
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Error interno del servidor' });
    expect(JSON.stringify(res.body)).not.toMatch(/secreto|\/srv|\.js/);
  });

  test('una ruta inexistente de la API devuelve 404 en JSON', async () => {
    const res = await request(app).get('/api/no-existe');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/json/);
  });
});

describe('S-10: límite de peticiones (fuera del modo test)', () => {
  let appLimitada;
  let dbLimitada;

  beforeAll(async () => {
    dbLimitada = await crearDbDePrueba();
    appLimitada = crearApp({
      db: dbLimitada,
      config: cargarConfig({ ...configBase, NODE_ENV: 'development' }),
    });
  });
  afterAll(() => dbLimitada.cerrar());

  test('el inicio de sesión se bloquea tras 10 intentos', async () => {
    const estados = [];
    for (let i = 0; i < 12; i += 1) {
      const res = await request(appLimitada)
        .post('/api/auth/login')
        .send({ correo: 'a@ejemplo.com', contrasena: 'mala' });
      estados.push(res.status);
    }
    expect(estados.slice(0, 10).every((e) => e === 401)).toBe(true);
    expect(estados.slice(10)).toEqual([429, 429]);
  });

  test('la API general se bloquea tras 120 peticiones por minuto', async () => {
    const estados = [];
    for (let i = 0; i < 125; i += 1) {
      estados.push((await request(appLimitada).get('/api/salud')).status);
    }
    expect(estados.filter((e) => e === 200).length).toBeLessThanOrEqual(120);
    expect(estados.at(-1)).toBe(429);
  });
});
