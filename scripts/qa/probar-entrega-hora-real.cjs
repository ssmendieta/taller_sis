// Entorno temporal para ABC-457. Requiere una base LOCAL de pruebas explícita.
const { createRequire } = require('node:module');
const { createServer } = require('node:http');
const { spawn } = require('node:child_process');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
if (process.env.RUN_DB_INTEGRATION !== 'true' ||
    !/^(logistica_qa_|taller_qa_)/.test(process.env.DB_DATABASE || '') ||
    !['127.0.0.1', 'localhost', '::1'].includes(process.env.DB_HOST || '')) {
  throw new Error('Define RUN_DB_INTEGRATION=true, DB_HOST local y DB_DATABASE con prefijo logistica_qa_ o taller_qa_.');
}
process.chdir(path.join(root, 'services/logistica-service'));
process.env.TS_NODE_PROJECT = path.join(process.cwd(), 'tsconfig.json');
const req = createRequire(path.join(process.cwd(), 'package.json'));
req('ts-node/register');
const { crearEntornoLogistica } = req('./src/test-soporte/logistica-http-postgres.ts');

(async () => {
  let entorno, gateway;
  try {
    entorno = await crearEntornoLogistica('457', true);
    const fecha = new Intl.DateTimeFormat('en-CA', { timeZone:'America/La_Paz', year:'numeric', month:'2-digit', day:'2-digit' })
      .format(new Date(Date.now() - 2 * 86400000));
    const f = await entorno.sembrar(fecha);
    await entorno.ds.query("INSERT INTO boletas_envio_items (boleta_id,referencia,cantidad) VALUES ($1,'LOTE-QA-457',10)", [f.boleta]);
    gateway = createServer(async (request, response) => {
      if (!/^\/api\/logistica\/(rutas|historial)\//.test(request.url || '')) {
        response.writeHead(404); response.end(); return;
      }
      try {
        const chunks = [];
        for await (const chunk of request) chunks.push(chunk);
        const body = Buffer.concat(chunks);
        const upstream = await fetch(entorno.base + request.url.replace('/api/logistica', ''), {
          method:request.method, headers:{Authorization:request.headers.authorization || '', 'Content-Type':'application/json'},
          ...(body.length ? {body} : {}), signal:AbortSignal.timeout(5000),
        });
        response.writeHead(upstream.status, {'Content-Type':'application/json'});
        response.end(await upstream.text());
      } catch (error) {
        response.writeHead(502, {'Content-Type':'application/json'}); response.end(JSON.stringify({message:error.message}));
      }
    });
    await new Promise((resolve) => gateway.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${gateway.address().port}`;
    const child = spawn(process.execPath, ['--test','scripts/entrega-hora-real.integracion.test.mjs'], {
      cwd:path.join(root,'frontend'), stdio:'inherit', env:{...process.env,
        TALLER_QA457_BASE:base, TALLER_QA457_RUTA:f.ruta, TALLER_QA457_PARADA:f.parada},
    });
    const code = await new Promise((resolve,reject) => {child.on('exit',resolve);child.on('error',reject);});
    process.exitCode = code || 0;
  } finally {
    if (gateway) await new Promise((resolve) => gateway.close(resolve));
    if (entorno) await entorno.cerrar();
  }
})().catch((error) => {console.error(error);process.exitCode=1;});
