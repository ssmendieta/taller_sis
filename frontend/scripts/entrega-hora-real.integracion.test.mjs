import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { createServer } from 'vite';

// Componentes reales + HTTP real del entorno QA + PostgreSQL. No hay navegador.
// El entorno de soporte emula únicamente Auth y no usa datos compartidos.
const base = process.env.TALLER_QA457_BASE;
const rutaId = process.env.TALLER_QA457_RUTA;
const paradaId = process.env.TALLER_QA457_PARADA;

test('ABC-457: entrega tardía, corrección y consulta persistida por componentes y HTTP', {
  skip: !(base && rutaId && paradaId), timeout: 30000,
}, async (t) => {
  const claves = ['fetch', 'document', 'sessionStorage', 'localStorage', '__usuarioHttp457'];
  const originales = claves.map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  const httpFetch = globalThis.fetch;
  let vite, raiz, Pagina, token = 'gestion';
  const peticiones = [];
  const textoDe = (n) => n == null ? '' : typeof n === 'string' ? n : Array.isArray(n) ? n.map(textoDe).join(' ') : textoDe(n.children);
  const texto = () => textoDe(raiz?.toJSON()).replace(/\s+/g, ' ').trim();
  const boton = (label) => raiz.root.find((n) => n.type === 'button' && (n.props['aria-label'] === label || textoDe(n.children) === label));
  const campo = (id) => raiz.root.find((n) => n.type === 'textarea' && n.props.id === id);
  async function esperar(condicion) {
    for (let i = 0; i < 100; i++) {
      if (condicion()) return;
      await act(async () => { await new Promise((r) => setTimeout(r, 25)); });
    }
    assert.ok(condicion(), texto());
  }
  async function montar() {
    await act(async () => { raiz = Renderer.create(React.createElement(MemoryRouter, { initialEntries: [`/logistica/rutas/${rutaId}`] },
      React.createElement(Routes, null, React.createElement(Route, { path: '/logistica/rutas/:id', element: React.createElement(Pagina) })))); });
    await esperar(() => texto().includes('Paradas y entregas') && !texto().includes('Cargando historial'));
  }
  async function enviar() {
    const form = raiz.root.find((n) => n.type === 'form' && n.findAll((h) => h.props.id === `entrega-observacion-${paradaId}`).length > 0);
    await act(async () => { await form.props.onSubmit({ preventDefault() {} }); });
  }
  try {
    globalThis.document = { title: '' };
    globalThis.sessionStorage = { getItem: () => token };
    globalThis.localStorage = { getItem: () => null };
    globalThis.__usuarioHttp457 = { id:'42', permisos:['logistica.rutas.consultar','logistica.rutas.gestionar'] };
    globalThis.fetch = async (url, opciones = {}) => {
      peticiones.push({ url:String(url), method:opciones.method || 'GET', body:opciones.body ? JSON.parse(opciones.body) : null });
      return httpFetch(url, opciones);
    };
    vite = await createServer({ configFile:false, server:{middlewareMode:true,hmr:false},
      optimizeDeps:{noDiscovery:true,include:[]}, esbuild:{jsx:'automatic'},
      define:{'import.meta.env.VITE_API_URL':JSON.stringify(base)},
      plugins:[{name:'sesion-http457-prueba',enforce:'pre',transform(_c,id){
        if(id.replaceAll('\\','/').endsWith('/context/SesionContext.jsx')) return 'export function useSesion(){return {usuario:globalThis.__usuarioHttp457};}';
      }}],
    });
    ({ default:Pagina } = await vite.ssrLoadModule('/src/pages/RutaDetallePage.jsx'));

    await t.test('carga la ruta pendiente desde el backend real', async () => {
      await montar(); assert.match(texto(), /Pendiente/);
      assert.ok(peticiones.some((p) => p.url.endsWith(`/api/logistica/historial/rutas/${rutaId}`)));
    });
    await t.test('el backend rechaza sin motivo y la pantalla conserva lo escrito', async () => {
      await act(async () => boton('Registrar entrega de la parada 1').props.onClick());
      await act(async () => campo(`entrega-observacion-${paradaId}`).props.onChange({target:{value:'Recibido en almacén'}}));
      await enviar(); assert.match(texto(), /indica el motivo del retraso/);
      assert.equal(campo(`entrega-observacion-${paradaId}`).props.value,'Recibido en almacén');
    });
    let horaGuardada;
    await t.test('registrar el motivo guarda la entrega y muestra hora, autor y diferencia', async () => {
      await act(async () => campo(`entrega-observacion-${paradaId}-motivo-retraso`).props.onChange({target:{value:'Cierre de vía'}}));
      await enviar(); await esperar(() => texto().includes('Motivo: Cierre de vía'));
      assert.match(texto(), /Hora real:/); assert.match(texto(), /min de retraso/); assert.match(texto(), /usuario #42/);
      const post = peticiones.filter((p) => p.method === 'POST').at(-1);
      assert.deepEqual(post.body,{observacion:'Recibido en almacén',motivoRetraso:'Cierre de vía'});
      const hist = await (await httpFetch(`${base}/api/logistica/historial/rutas/${rutaId}`,{headers:{Authorization:'Bearer lectura'}})).json();
      assert.equal(hist.paradas[0].motivoRetraso,'Cierre de vía');
      assert.ok(hist.paradas[0].diferenciaMinutos > 30);
      horaGuardada = hist.paradas[0].entregadaEn;
    });
    await t.test('una nueva consulta de solo lectura conserva los datos y no permite editar', async () => {
      await act(async () => raiz.unmount()); raiz = null; token = 'lectura';
      globalThis.__usuarioHttp457 = {id:'42',permisos:['logistica.rutas.consultar']};
      await montar(); assert.match(texto(), /Detalle de solo lectura/); assert.match(texto(), /Motivo: Cierre de vía/);
      assert.equal(raiz.root.findAllByType('textarea').length,0);
    });
    await t.test('una segunda entrega responde 409 y conserva la hora registrada', async () => {
      const res = await httpFetch(`${base}/api/logistica/rutas/${rutaId}/paradas/${paradaId}/entrega`,{
        method:'POST',headers:{Authorization:'Bearer gestion','Content-Type':'application/json'},body:JSON.stringify({motivoRetraso:'Repetida'}),
      });
      assert.equal(res.status,409);
      const hist = await (await httpFetch(`${base}/api/logistica/historial/rutas/${rutaId}`,{headers:{Authorization:'Bearer lectura'}})).json();
      assert.equal(hist.paradas[0].entregadaEn,horaGuardada);
    });
  } finally {
    if(raiz) await act(async()=>raiz.unmount());
    await vite?.close();
    for(const[k,d]of originales){if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];}
  }
});
