import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { PostgresConnectionOptions } from 'typeorm/driver/postgres/PostgresConnectionOptions';
import { AppDataSource } from '../database/data-source';
import { ProduccionSchema1710000000002 } from '../database/migrations/1710000000002-ProduccionSchema';
import { OrdenesCodigoSecuencia1710000000007 } from '../database/migrations/1710000000007-OrdenesCodigoSecuencia';
import { ResultadosConformes1710000000014 } from '../database/migrations/1710000000014-ResultadosConformes';
import { TipoResultadoCalidad1710000000015 } from '../database/migrations/1710000000015-TipoResultadoCalidad';
import { Lotes1710000000016 } from '../database/migrations/1710000000016-Lotes';
import { EventosOutbox1710000000017 } from '../database/migrations/1710000000017-EventosOutbox';
import { Demandas1710000000024 } from '../database/migrations/1710000000024-Demandas';
import { RelacionOrdenDemanda1710000000032 } from '../database/migrations/1710000000032-RelacionOrdenDemanda';
import { EventoOutbox } from '../integraciones/outbox/entities/evento-outbox.entity';
import { validarProductoTerminadoIngresadoV1 } from '../integraciones/contratos/producto-terminado-ingresado-v1.validator';
import { AvancesProduccion } from '../avances_produccion/entities/avances_produccion.entity';
import { ResultadoConforme } from '../calidad/entities/resultado-conforme.entity';
import { TipoResultadoCalidad } from '../calidad/entities/tipo-resultado-calidad.enum';
import { CalidadService } from '../calidad/calidad.service';
import { OrdenProduccion } from '../ordenes/entities/orden-produccion.entity';
import { Demanda } from '../demanda/entities/demanda.entity';
import { DemandaItem } from '../demanda/entities/demanda-item.entity';
import { Lote } from './entities/lote.entity';
import { LotesService } from './lotes.service';
import { LotesModule } from './lotes.module';

describe('ABC-294: modelo de lote', () => {
  it('registra orden, cantidad conforme, codigo unico, responsable y fecha automatica', async () => {
    const source = new DataSource({ type: 'postgres', entities: [Lote, OrdenProduccion, Demanda, DemandaItem] });
    await (source as unknown as { buildMetadatas(): Promise<void> }).buildMetadatas();
    const metadata = source.getMetadata(Lote);
    expect(metadata.uniques.map((unique) => unique.name)).toContain('uq_lotes_codigo');
    expect(metadata.findColumnWithPropertyName('cantidad')).toMatchObject({ type: 'numeric', precision: 14, scale: 4 });
    expect(metadata.findColumnWithPropertyName('fechaHora')).toMatchObject({ type: 'timestamptz', isCreateDate: true });
    expect(metadata.foreignKeys[0]).toMatchObject({ name: 'fk_lote_orden', onDelete: 'RESTRICT' });
    expect(metadata.checks.map((check) => check.name)).toEqual(expect.arrayContaining(['ck_lote_codigo', 'ck_lote_cantidad', 'ck_lote_responsable']));
  });
});

const describeReal = process.env.LOTES_DB_REAL === '1' ? describe : describe.skip;

describeReal('ABC-294: persistencia y asignacion atomica de lotes', () => {
  const schema = `abc294_test_${process.pid}_${Date.now()}`;
  let source: DataSource;
  let service: LotesService;
  let schemaCreado = false;
  let secuencia = 0;
  let app: INestApplication;
  let base: string;
  const httpFetch = global.fetch;
  const options = (): PostgresConnectionOptions => ({
    ...(AppDataSource.options as PostgresConnectionOptions), schema,
    entities: [Lote, OrdenProduccion, Demanda, DemandaItem, ResultadoConforme, AvancesProduccion, EventoOutbox], migrations: [],
  });

  beforeAll(async () => {
    source = new DataSource(options());
    await source.initialize();
    const runner = source.createQueryRunner();
    await runner.startTransaction();
    try {
      await runner.query(`CREATE SCHEMA "${schema}"`);
      await runner.query(`SET LOCAL search_path TO "${schema}"`);
      await new ProduccionSchema1710000000002().up(runner);
      await new OrdenesCodigoSecuencia1710000000007().up(runner);
      await new ResultadosConformes1710000000014().up(runner);
      await new TipoResultadoCalidad1710000000015().up(runner);
      await new Lotes1710000000016().up(runner);
      await new EventosOutbox1710000000017().up(runner);
      // ordenes_produccion.demanda_id (ABC-432) es parte de la entidad que lee el servicio.
      await new Demandas1710000000024().up(runner);
      await new RelacionOrdenDemanda1710000000032().up(runner);
      await runner.query("INSERT INTO recetas (producto_codigo,producto_nombre) VALUES ('R1','Producto')");
      await runner.commitTransaction();
      schemaCreado = true;
    } catch (error) {
      await runner.rollbackTransaction();
      throw error;
    } finally {
      await runner.release();
    }
    service = new LotesService(source);
    const module = await Test.createTestingModule({
      imports: [TypeOrmModule.forRoot(options()), LotesModule],
    }).compile();
    app = module.createNestApplication();
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
  }, 30000);

  afterAll(async () => {
    await app?.close();
    if (schemaCreado && !source.isInitialized) await source.initialize();
    if (source?.isInitialized) {
      try {
        if (schemaCreado) await source.query(`DROP SCHEMA "${schema}" CASCADE`);
      } finally {
        await source.destroy();
      }
    }
  });

  async function prepararOrden(conformes = [10, 13], defectos = 5) {
    const [orden] = await source.query(`INSERT INTO "${schema}".ordenes_produccion
      (codigo,receta_id,cantidad_solicitada,fecha_programada,responsable_usuario_id)
      VALUES ($1,1,100,CURRENT_DATE,42) RETURNING id::text AS id`, [`O-L-${++secuencia}`]);
    await source.getRepository(AvancesProduccion).save({ orden_id: orden.id, cantidad_producida: 100, usuario_responsable_id: '42' });
    const calidad = new CalidadService(source.getRepository(ResultadoConforme), source);
    for (const cantidad of conformes) await calidad.registrarConforme({ ordenId: Number(orden.id), cantidad }, 42);
    if (defectos) await calidad.registrarResultado({ ordenId: Number(orden.id), cantidad: defectos,
      tipo: TipoResultadoCalidad.DEFECTUOSO, causaDefecto: 'Sellado incompleto' }, 43);
    return Number(orden.id);
  }

  it('ABC-438: persiste un evento válido por lote con sus datos exactos, también tras reconectar', async () => {
    const ordenId = await prepararOrden();
    const lote = await service.create({ ordenId, codigo: 'L-OUTBOX-VALIDO', cantidad: 1.2345 }, 42);
    await source.destroy();
    await source.initialize();
    const avisos = await source.getRepository(EventoOutbox).findBy({ aggregateType: 'Lote', aggregateId: lote.id });
    expect(avisos).toHaveLength(1);
    const evento = validarProductoTerminadoIngresadoV1(avisos[0].payload);
    expect(avisos[0]).toMatchObject({ eventId: evento.eventId, correlationId: evento.correlationId,
      eventType: evento.eventType, estado: 'PENDIENTE', intentos: 0, messageId: null });
    expect(evento.data).toEqual({ loteId: lote.id, loteCodigo: lote.codigo, ordenId,
      ordenCodigo: (await source.getRepository(OrdenProduccion).findOneByOrFail({ id: ordenId })).codigo,
      productoId: '1', cantidadConforme: '1.2345', fechaIngreso: lote.fechaHora.toISOString() });
    await expect(service.create({ ordenId, codigo: lote.codigo, cantidad: 1 }, 42)).rejects.toMatchObject({ status: 409 });
    expect(await source.getRepository(EventoOutbox).countBy({ aggregateType: 'Lote', aggregateId: lote.id })).toBe(1);
  });

  it('ABC-438: un fallo del outbox revierte el lote en la misma transacción', async () => {
    const ordenId = await prepararOrden();
    const anteriores = await source.getRepository(EventoOutbox).count();
    await source.query(`ALTER TABLE "${schema}".eventos_outbox ADD CONSTRAINT ck_abc438_fallo
      CHECK (payload #>> '{data,loteCodigo}' <> 'L-OUTBOX-FALLA')`);
    try {
      await expect(service.create({ ordenId, codigo: 'L-OUTBOX-FALLA', cantidad: 2 }, 42))
        .rejects.toMatchObject({ driverError: { code: '23514' } });
      expect(await source.getRepository(Lote).countBy({ codigo: 'L-OUTBOX-FALLA' })).toBe(0);
      expect(await source.getRepository(EventoOutbox).count()).toBe(anteriores);
    } finally {
      await source.query(`ALTER TABLE "${schema}".eventos_outbox DROP CONSTRAINT ck_abc438_fallo`);
    }
  });

  it('ABC-438: un lote rechazado por exceder los conformes no deja un aviso', async () => {
    const ordenId = await prepararOrden([2]);
    const anteriores = await source.getRepository(EventoOutbox).count();
    await expect(service.create({ ordenId, codigo: 'L-OUTBOX-EXCESO', cantidad: 3 }, 42)).rejects.toMatchObject({ status: 409 });
    expect(await source.getRepository(Lote).countBy({ codigo: 'L-OUTBOX-EXCESO' })).toBe(0);
    expect(await source.getRepository(EventoOutbox).count()).toBe(anteriores);
  });

  it('asigna 23 conformes de registros 10+13 y persiste responsable y fecha tras reconectar', async () => {
    const ordenId = await prepararOrden();
    const resultados = await source.getRepository(ResultadoConforme).find({ where: { ordenId: String(ordenId) }, order: { id: 'ASC' } });
    const lote = await service.create({ ordenId, codigo: 'L-PERSIST', cantidad: 23 }, 42);
    await source.destroy();
    await source.initialize();
    const guardado = await source.getRepository(Lote).findOneOrFail({ where: { id: lote.id }, relations: { orden: true } });
    expect(guardado).toMatchObject({ codigo: 'L-PERSIST', ordenId: String(ordenId), cantidad: '23.0000', responsableUsuarioId: '42' });
    expect(guardado.fechaHora.getTime()).toBe(lote.fechaHora.getTime());
    expect(Number.isNaN(guardado.fechaHora.getTime())).toBe(false);
    expect(String(guardado.orden.id)).toBe(String(ordenId));
    expect(await source.getRepository(ResultadoConforme).find({ where: { ordenId: String(ordenId) }, order: { id: 'ASC' } })).toEqual(resultados);
  });

  it('409: codigo repetido en otra orden no crea registros parciales', async () => {
    const ordenId = await prepararOrden();
    const otraOrden = await prepararOrden();
    await service.create({ ordenId, codigo: 'L-DUP', cantidad: 10 }, 42);
    const anteriores = await source.getRepository(Lote).find({ order: { id: 'ASC' } });
    await expect(service.create({ ordenId: otraOrden, codigo: 'L-DUP', cantidad: 1 }, 43)).rejects.toMatchObject({ status: 409 });
    expect(await source.getRepository(Lote).find({ order: { id: 'ASC' } })).toEqual(anteriores);
    expect(await source.getRepository(Lote).countBy({ ordenId: String(otraOrden) })).toBe(0);
  });

  it('409: tras asignar 10 de 23 rechaza 14 y conserva los 13 sin asignar', async () => {
    const ordenId = await prepararOrden();
    await service.create({ ordenId, codigo: 'L-PARCIAL', cantidad: 10 }, 42);
    const repository = source.getRepository(Lote);
    const anteriores = await repository.find({ where: { ordenId: String(ordenId) } });
    await expect(service.create({ ordenId, codigo: 'L-EXCESO', cantidad: 14 }, 43)).rejects.toMatchObject({ status: 409 });
    expect(await repository.find({ where: { ordenId: String(ordenId) } })).toEqual(anteriores);
    expect(await repository.countBy({ codigo: 'L-EXCESO' })).toBe(0);
    await service.create({ ordenId, codigo: 'L-RESTO', cantidad: 13 }, 43);
    expect(await repository.countBy({ ordenId: String(ordenId) })).toBe(2);
  });

  it('409: no incluye los defectos ni conformes de otras ordenes en la disponibilidad', async () => {
    const ordenId = await prepararOrden();
    await prepararOrden([95], 5);
    await expect(service.create({ ordenId, codigo: 'L-NO-DEFECTOS', cantidad: 24 }, 42)).rejects.toMatchObject({ status: 409 });
    expect(await source.getRepository(Lote).countBy({ ordenId: String(ordenId) })).toBe(0);
  });

  it('409: una orden sin conformes no admite lote', async () => {
    const ordenId = await prepararOrden([], 5);
    await expect(service.create({ ordenId, codigo: 'L-SIN-CONFORMES', cantidad: 1 }, 42)).rejects.toMatchObject({ status: 409 });
    expect(await source.getRepository(Lote).countBy({ ordenId: String(ordenId) })).toBe(0);
  });

  it('serializa asignaciones simultaneas y rechaza el exceso sin insertar el segundo lote', async () => {
    const ordenId = await prepararOrden([23]);
    const results = await Promise.allSettled([
      service.create({ ordenId, codigo: 'L-SIMULTANEO-A', cantidad: 14 }, 42),
      service.create({ ordenId, codigo: 'L-SIMULTANEO-B', cantidad: 14 }, 43),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const fallo = results.find((result) => result.status === 'rejected') as PromiseRejectedResult;
    expect(fallo.reason.getStatus()).toBe(409);
    const lotes = await source.getRepository(Lote).findBy({ ordenId: String(ordenId) });
    expect(lotes).toHaveLength(1);
    expect(lotes[0].cantidad).toBe('14.0000');
    expect(await source.getRepository(EventoOutbox).countBy({ aggregateType: 'Lote', aggregateId: lotes[0].id })).toBe(1);
  });

  it('la unicidad en BD protege el codigo simultaneo en ordenes distintas y devuelve 409', async () => {
    const a = await prepararOrden();
    const b = await prepararOrden();
    const results = await Promise.allSettled([
      service.create({ ordenId: a, codigo: 'L-SIMULTANEO-DUP', cantidad: 1 }, 42),
      service.create({ ordenId: b, codigo: 'L-SIMULTANEO-DUP', cantidad: 1 }, 43),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const fallo = results.find((result) => result.status === 'rejected') as PromiseRejectedResult;
    expect(fallo.reason.getStatus()).toBe(409);
    expect(await source.getRepository(Lote).countBy({ codigo: 'L-SIMULTANEO-DUP' })).toBe(1);
  });

  it.each([
    ['L-DB-0', '0', '42', '23514'],
    ['L-DB-NEG', '-1', '42', '23514'],
    ['L-DB-NAN', 'NaN', '42', '23514'],
    ['', '1', '42', '23514'],
    ['   ', '1', '42', '23514'],
    [' L-ESPACIO ', '1', '42', '23514'],
    ['L-DB-RESP', '1', '0', '23514'],
  ])('BD rechaza codigo=%s cantidad=%s responsable=%s sin guardar', async (codigo, cantidad, responsable, code) => {
    const ordenId = await prepararOrden();
    await expect(source.query(`INSERT INTO "${schema}".lotes
      (codigo,orden_id,cantidad,responsable_usuario_id) VALUES ($1,$2,$3,$4)`, [codigo, ordenId, cantidad, responsable]))
      .rejects.toMatchObject({ driverError: { code } });
    expect(await source.getRepository(Lote).countBy({ ordenId: String(ordenId) })).toBe(0);
  });

  it('BD rechaza la orden inexistente y el codigo duplicado incluso sin usar el servicio', async () => {
    await expect(source.query(`INSERT INTO "${schema}".lotes
      (codigo,orden_id,cantidad,responsable_usuario_id) VALUES ('L-DB-SIN-ORDEN',999999,1,42)`))
      .rejects.toMatchObject({ driverError: { code: '23503' } });
    const ordenId = await prepararOrden();
    await service.create({ ordenId, codigo: 'L-DB-DUP', cantidad: 1 }, 42);
    await expect(source.query(`INSERT INTO "${schema}".lotes
      (codigo,orden_id,cantidad,responsable_usuario_id) VALUES ('L-DB-DUP',$1,1,42)`, [ordenId]))
      .rejects.toMatchObject({ driverError: { code: '23505', constraint: 'uq_lotes_codigo' } });
    expect(await source.getRepository(Lote).countBy({ codigo: 'L-DB-DUP' })).toBe(1);
  });

  it('revierte y reaplica la migracion en el esquema aislado', async () => {
    const runner = source.createQueryRunner();
    await runner.startTransaction();
    try {
      await runner.query(`SET LOCAL search_path TO "${schema}"`);
      const migration = new Lotes1710000000016();
      await migration.down(runner);
      expect((await runner.query("SELECT to_regclass('lotes') AS tabla"))[0].tabla).toBeNull();
      await migration.up(runner);
      expect((await runner.query('SELECT COUNT(*)::int AS total FROM lotes'))[0].total).toBe(0);
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
    }
  });

  describe('subtarea 4: respuestas HTTP y estado persistido', () => {
    let permisos: string[];

    beforeEach(() => {
      permisos = ['calidad.registrar_conformes', 'ordenes.consultar'];
      jest.spyOn(global, 'fetch').mockImplementation(async () => new Response(JSON.stringify({
        id: '42', rol: 'Encargado de Producción', permisos: permisos.map((codigo) => ({ codigo })),
      }), { status: 200, headers: { 'content-type': 'application/json' } }));
    });

    afterEach(() => jest.restoreAllMocks());

    async function crear(body: unknown, conSesion = true) {
      const response = await httpFetch(`${base}/lotes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(conSesion ? { Authorization: 'Bearer prueba' } : {}) },
        body: JSON.stringify(body),
      });
      return { status: response.status, body: await response.json() };
    }

    async function consultar(ordenId: number) {
      const orden = await source.getRepository(OrdenProduccion).findOneByOrFail({ id: ordenId });
      const response = await httpFetch(`${base}/lotes/orden/${orden.codigo}`, {
        headers: { Authorization: 'Bearer prueba' },
      });
      return { status: response.status, body: await response.json() };
    }

    const lotesGuardados = () => source.getRepository(Lote).find({ order: { id: 'ASC' } });

    it('201/200: asigna 23 conformes de 10+13, persiste y consulta los mismos datos sin alterar calidad', async () => {
      const ordenId = await prepararOrden();
      const calidad = await source.getRepository(ResultadoConforme).find({ order: { id: 'ASC' } });
      const avances = await source.getRepository(AvancesProduccion).find({ order: { id: 'ASC' } });
      const respuesta = await crear({ ordenId, codigo: 'L-HTTP-VALIDO', cantidad: 23 });
      expect(respuesta.status).toBe(201);
      expect(respuesta.body).toMatchObject({
        ordenId: String(ordenId), codigo: 'L-HTTP-VALIDO', cantidad: '23.0000', responsableUsuarioId: '42',
      });
      const guardado = await source.getRepository(Lote).findOneByOrFail({ id: respuesta.body.id });
      expect(JSON.parse(JSON.stringify(guardado))).toEqual(respuesta.body);
      expect(guardado.fechaHora).toBeInstanceOf(Date);
      const consulta = await consultar(ordenId);
      expect(consulta.status).toBe(200);
      expect(consulta.body).toEqual([expect.objectContaining(respuesta.body)]);
      // ABC-440: el aviso a Inventarios se lee del outbox real y empieza pendiente.
      expect(consulta.body[0].aviso).toMatchObject({ estado: 'PENDIENTE', intentos: 0, error: null, proximoIntento: null });
      expect(Number.isNaN(Date.parse(consulta.body[0].aviso.fecha))).toBe(false);
      expect(await source.getRepository(ResultadoConforme).find({ order: { id: 'ASC' } })).toEqual(calidad);
      expect(await source.getRepository(AvancesProduccion).find({ order: { id: 'ASC' } })).toEqual(avances);
    });

    it.each(['misma orden', 'otra orden'])('409: codigo duplicado global en %s no cambia ningun lote', async (alcance) => {
      const ordenId = await prepararOrden();
      const destino = alcance === 'misma orden' ? ordenId : await prepararOrden();
      const codigo = `L-HTTP-DUP-${destino}`;
      expect((await crear({ ordenId, codigo, cantidad: 5 })).status).toBe(201);
      const anteriores = await lotesGuardados();
      const respuesta = await crear({ ordenId: destino, codigo: ` ${codigo} `, cantidad: 1 });
      expect(respuesta).toMatchObject({ status: 409, body: {
        statusCode: 409, message: 'Ya existe un lote con este código',
      } });
      expect(await lotesGuardados()).toEqual(anteriores);
      expect(await source.getRepository(Lote).countBy({ codigo })).toBe(1);
    });

    it('409: asignados 10 de 23, rechaza 14, conserva el saldo y despues permite asignar los 13 restantes', async () => {
      const ordenId = await prepararOrden();
      expect((await crear({ ordenId, codigo: 'L-HTTP-PARCIAL', cantidad: 10 })).status).toBe(201);
      const anteriores = await lotesGuardados();
      const respuesta = await crear({ ordenId, codigo: 'L-HTTP-EXCESO', cantidad: 14 });
      expect(respuesta).toMatchObject({ status: 409, body: {
        statusCode: 409, message: 'La cantidad supera los conformes disponibles sin asignar de la orden',
      } });
      expect(await lotesGuardados()).toEqual(anteriores);
      expect(await source.getRepository(Lote).countBy({ codigo: 'L-HTTP-EXCESO' })).toBe(0);
      expect((await crear({ ordenId, codigo: 'L-HTTP-RESTO', cantidad: 13 })).status).toBe(201);
      const lotes = await source.getRepository(Lote).findBy({ ordenId: String(ordenId) });
      expect(lotes.map((lote) => lote.cantidad).sort()).toEqual(['10.0000', '13.0000']);
    });

    it('404: una orden inexistente no deja registros parciales', async () => {
      const anteriores = await lotesGuardados();
      const respuesta = await crear({ ordenId: 999999, codigo: 'L-HTTP-SIN-ORDEN', cantidad: 1 });
      expect(respuesta).toMatchObject({ status: 404, body: { statusCode: 404, message: 'Orden con id 999999 no encontrada' } });
      expect(await lotesGuardados()).toEqual(anteriores);
    });

    it.each([0, -1, 1.5])('400: referencia de orden invalida %s no guarda datos', async (ordenId) => {
      const anteriores = await lotesGuardados();
      expect((await crear({ ordenId, codigo: 'L-HTTP-ORDEN-INVALIDA', cantidad: 1 })).status).toBe(400);
      expect(await lotesGuardados()).toEqual(anteriores);
    });

    it.each([0, -1])('400: cantidad no positiva %s no guarda datos', async (cantidad) => {
      const ordenId = await prepararOrden();
      const anteriores = await lotesGuardados();
      expect((await crear({ ordenId, codigo: 'L-HTTP-CANTIDAD-INVALIDA', cantidad })).status).toBe(400);
      expect(await lotesGuardados()).toEqual(anteriores);
    });

    it('403: un usuario autenticado sin el permiso de creacion solo puede consultar y no altera la BD', async () => {
      const ordenId = await prepararOrden();
      expect((await crear({ ordenId, codigo: 'L-HTTP-ANTES-PERMISO', cantidad: 5 })).status).toBe(201);
      const anteriores = await lotesGuardados();
      permisos = ['ordenes.consultar', 'ordenes.registrar_avance'];
      expect(await crear({ ordenId, codigo: 'L-HTTP-SIN-PERMISO', cantidad: 1 }))
        .toMatchObject({ status: 403, body: { statusCode: 403, message: 'No tiene permisos para esta operación' } });
      expect(await lotesGuardados()).toEqual(anteriores);
      expect((await consultar(ordenId)).status).toBe(200);
    });

    it('403: permiso de creacion no habilita la consulta sin ordenes.consultar', async () => {
      const ordenId = await prepararOrden();
      expect((await crear({ ordenId, codigo: 'L-HTTP-LECTURA-PROTEGIDA', cantidad: 5 })).status).toBe(201);
      const anteriores = await lotesGuardados();
      permisos = ['calidad.registrar_conformes'];
      expect((await consultar(ordenId)).status).toBe(403);
      expect(await lotesGuardados()).toEqual(anteriores);
    });

    it('401: sin sesion no se registra ningun lote', async () => {
      const ordenId = await prepararOrden();
      const anteriores = await lotesGuardados();
      expect((await crear({ ordenId, codigo: 'L-HTTP-SIN-SESION', cantidad: 1 }, false)).status).toBe(401);
      expect(await lotesGuardados()).toEqual(anteriores);
    });

    it('500: un fallo despues del INSERT revierte el lote completo', async () => {
      const ordenId = await prepararOrden();
      const anteriores = await lotesGuardados();
      const appSource = app.get(DataSource);
      const originalRunner = appSource.createQueryRunner.bind(appSource);
      let insertEjecutado = false;
      jest.spyOn(appSource, 'createQueryRunner').mockImplementation((mode) => {
        const runner = originalRunner(mode);
        const query = runner.query.bind(runner);
        jest.spyOn(runner, 'query').mockImplementation(async (sql, parameters, structured) => {
          const result = await query(sql, parameters, structured);
          if (typeof sql === 'string' && sql.startsWith('INSERT INTO') && sql.includes('"lotes"')) {
            insertEjecutado = true;
            throw new Error('Fallo simulado despues de insertar el lote');
          }
          return result;
        });
        return runner;
      });
      expect((await crear({ ordenId, codigo: 'L-HTTP-ROLLBACK', cantidad: 1 })).status).toBe(500);
      expect(insertEjecutado).toBe(true);
      expect(await lotesGuardados()).toEqual(anteriores);
    });
  });
});
