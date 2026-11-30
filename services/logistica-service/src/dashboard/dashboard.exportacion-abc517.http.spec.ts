import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PermisoLogisticaGuard } from '../auth/permiso-logistica.guard';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { prepararExportacionKpis } from './exportacion-kpis';

describe('ABC-517: descarga de KPIs de Logística por HTTP', () => {
  let app: INestApplication;
  let base: string;
  const httpFetch = global.fetch;
  const obtenerDatosExportacion = jest.fn();

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({
      controllers: [DashboardController],
      providers: [PermisoLogisticaGuard, { provide: DashboardService, useValue: { obtenerDatosExportacion } }],
    }).compile();
    app = modulo.createNestApplication();
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
  });

  afterAll(async () => { await app?.close(); });

  beforeEach(() => {
    obtenerDatosExportacion.mockReset();
    obtenerDatosExportacion.mockResolvedValue(prepararExportacionKpis('logistica', {}, []));
    jest.spyOn(global, 'fetch').mockImplementation(async (url, init) => {
      if (!url.toString().includes('/me')) return httpFetch(url, init);
      const token = new Headers(init?.headers).get('authorization')?.replace(/^Bearer\s+/i, '');
      if (token !== 'lectura' && token !== 'sin-permiso') return new Response('{}', { status: 401 });
      return new Response(JSON.stringify({ id: '42', permisos: token === 'lectura' ? ['logistica.rutas.consultar'] : [] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
  });

  afterEach(() => { jest.restoreAllMocks(); });

  const pedir = (ruta: string, token: string | null = 'lectura') => fetch(`${base}/dashboard/kpis/exportacion/${ruta}`,
    { headers: token ? { Authorization: `Bearer ${token}` } : {} });

  it.each([
    ['pdf', 'application/pdf', '%PDF-'],
    ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'PK'],
  ])('descarga %s con el periodo solicitado y sin caché', async (formato, tipo, firma) => {
    const respuesta = await pedir(`${formato}?desde=2026-11-09&hasta=2026-11-15`);
    expect(respuesta.status).toBe(200);
    expect(respuesta.headers.get('content-type')).toBe(tipo);
    expect(respuesta.headers.get('content-disposition')).toContain('attachment; filename="kpis-logistica');
    expect(respuesta.headers.get('cache-control')).toBe('no-store');
    expect(Buffer.from(await respuesta.arrayBuffer()).subarray(0, firma.length).toString()).toBe(firma);
    expect(obtenerDatosExportacion).toHaveBeenCalledWith(expect.objectContaining({ desde: '2026-11-09', hasta: '2026-11-15' }));
  });

  it('la ruta de datos de ABC-516 sigue respondiendo JSON', async () => {
    const respuesta = await pedir('datos');
    expect(respuesta.headers.get('content-type')).toContain('application/json');
    expect(await respuesta.json()).toMatchObject({ area: 'logistica', filas: [] });
  });

  it('rechaza sin sesión, sin permiso, formato desconocido y parámetros inválidos', async () => {
    expect((await pedir('pdf', null)).status).toBe(401);
    expect((await pedir('pdf', 'sin-permiso')).status).toBe(403);
    for (const ruta of ['csv', 'pdf?desde=incorrecta', 'xlsx?otro=1']) expect((await pedir(ruta)).status).toBe(400);
    expect(obtenerDatosExportacion).not.toHaveBeenCalled();
  });
});
