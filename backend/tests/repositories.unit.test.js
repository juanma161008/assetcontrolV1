import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../src/infrastructure/database/postgres.js", () => ({
  default: {
    query: vi.fn(),
    connect: vi.fn()
  }
}));

import pool from "../src/infrastructure/database/postgres.js";
import ActivoPgRepository from "../src/infrastructure/repositories/ActivoPgRepository.js";
import EntidadPgRepository from "../src/infrastructure/repositories/EntidadPgRepository.js";
import LogPgRepository from "../src/infrastructure/repositories/LogPgRepository.js";
import MantenimientoPgRepository from "../src/infrastructure/repositories/MantenimientoPgRepository.js";
import OrdenPgRepository from "../src/infrastructure/repositories/OrdenPgRepository.js";
import PermisoPgRepository from "../src/infrastructure/repositories/PermisoPgRepository.js";
import UsuarioPgRepository from "../src/infrastructure/repositories/UsuarioPgRepository.js";

const poolClient = {
  query: vi.fn(),
  release: vi.fn()
};

describe("Postgres repositories", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pool.connect.mockResolvedValue(poolClient);
    poolClient.query.mockReset();
    poolClient.release.mockReset();
  });

  it("ActivoPgRepository findAll, findById, create, update y delete", async () => {
    const repo = new ActivoPgRepository();

    pool.query.mockResolvedValueOnce({ rows: [{ id: 2 }] });
    const all = await repo.findAll();
    expect(all).toEqual([{ id: 2 }]);
    expect(pool.query).toHaveBeenNthCalledWith(
      1,
      "SELECT * FROM activos ORDER BY id DESC"
    );

    pool.query.mockResolvedValueOnce({ rows: [{ id: 9 }] });
    const found = await repo.findById(9);
    expect(found).toEqual({ id: 9 });
    expect(pool.query).toHaveBeenNthCalledWith(
      2,
      "SELECT * FROM activos WHERE id=$1",
      [9]
    );

    const createData = {
      sede: "A",
      numeroReporte: "R1",
      nombre: "Activo",
      serial: "S1",
      areaPrincipal: "TI",
      areaSecundaria: "Soporte",
      equipo: "Laptop",
      marca: "Dell",
      modelo: "M1",
      procesador: "i7",
      ram: "16GB",
      tipoDisco: "SSD",
      hdd: "0",
      os: "Linux",
      estado: "Disponible",
      entidad_id: 1
    };
    pool.query.mockResolvedValueOnce({ rows: [{ id: 11 }] });
    const created = await repo.create(createData);
    expect(created).toEqual({ id: 11 });
    expect(pool.query).toHaveBeenCalledTimes(3);

    pool.query.mockResolvedValueOnce({ rows: [{ id: 11, estado: "OK" }] });
    const updated = await repo.update(11, createData);
    expect(updated).toEqual({ id: 11, estado: "OK" });
    expect(pool.query).toHaveBeenCalledTimes(4);

    pool.query.mockResolvedValueOnce({ rows: [] });
    await repo.delete(11);
    expect(pool.query).toHaveBeenNthCalledWith(
      5,
      "DELETE FROM activos WHERE id=$1",
      [11]
    );
  });

  it("EntidadPgRepository findAll y create", async () => {
    const repo = new EntidadPgRepository();

    pool.query.mockResolvedValueOnce({ rows: [{ id: 1 }] });
    const all = await repo.findAll();
    expect(all).toEqual([{ id: 1 }]);

    pool.query.mockResolvedValueOnce({ rows: [{ id: 2, nombre: "Cliente X" }] });
    const created = await repo.create({
      nombre: "Cliente X",
      tipo: "Cliente",
      direccion: "Calle 1",
      telefono: "123",
      email: "x@x.com"
    });
    expect(created).toEqual({ id: 2, nombre: "Cliente X" });
    expect(pool.query).toHaveBeenCalledTimes(2);
  });

  it("LogPgRepository create y findAll", async () => {
    const repo = new LogPgRepository();

    pool.query.mockResolvedValueOnce({ rows: [] });
    await repo.create({
      usuario_id: 1,
      accion: "CREAR",
      entidad: "ACTIVO",
      entidad_id: 5,
      antes: null,
      despues: { ok: true },
      ip: "127.0.0.1"
    });
    expect(pool.query).toHaveBeenCalledTimes(1);

    pool.query.mockResolvedValueOnce({ rows: [{ id: 8 }] });
    const logs = await repo.findAll();
    expect(logs).toEqual([{ id: 8 }]);
    expect(pool.query).toHaveBeenCalledTimes(2);
  });

  it("MantenimientoPgRepository findAll, create, update y delete", async () => {
    const repo = new MantenimientoPgRepository();

    pool.query.mockResolvedValueOnce({ rows: [{ id: 1 }] });
    const all = await repo.findAll();
    expect(all).toEqual([{ id: 1 }]);

    const data = {
      fecha: "2026-01-01",
      tipo: "Preventivo",
      descripcion: "OK",
      activo_id: 2,
      tecnico_id: 4,
      estado: "Pendiente"
    };

    pool.query.mockResolvedValueOnce({ rows: [{ numero_reporte: "REP-001" }] });
    pool.query.mockResolvedValueOnce({ rows: [{ id: 3 }] });
    const created = await repo.create(data);
    expect(created).toEqual({ id: 3 });

    pool.query.mockResolvedValueOnce({ rows: [{ id: 3, estado: "Finalizado" }] });
    const updated = await repo.update(3, {
      ...data,
      estado: "Finalizado",
      numeroReporte: "RPT-001"
    });
    expect(updated).toEqual({ id: 3, estado: "Finalizado" });
    expect(pool.query).toHaveBeenNthCalledWith(
      4,
      expect.stringContaining("numero_reporte=CASE WHEN $9 THEN $7 ELSE numero_reporte END"),
      ["2026-01-01", "Preventivo", "OK", 2, 4, "Finalizado", "RPT-001", true, true, 3]
    );

    pool.query.mockResolvedValueOnce({ rows: [{ id: 3, tecnico_id: null }] });
    const updatedWithNullTecnico = await repo.update(3, { tecnico_id: null, numeroReporte: null });
    expect(updatedWithNullTecnico).toEqual({ id: 3, tecnico_id: null });
    expect(pool.query).toHaveBeenNthCalledWith(
      5,
      expect.stringContaining("numero_reporte=CASE WHEN $9 THEN $7 ELSE numero_reporte END"),
      [null, null, null, null, null, null, null, true, true, 3]
    );

    pool.query.mockResolvedValueOnce({ rows: [] });
    await repo.delete(3);
    expect(pool.query).toHaveBeenNthCalledWith(
      6,
      "DELETE FROM mantenimientos WHERE id=$1",
      [3]
    );
  });

  it("OrdenPgRepository create, firmar y findById", async () => {
    const repo = new OrdenPgRepository();

    pool.query.mockResolvedValueOnce({ rows: [{ id: 10, numero: "OT-10" }] });
    const created = await repo.create({
      numero: "OT-10",
      fecha: "2026-01-01",
      estado: "Pendiente",
      creado_por: 1
    });
    expect(created).toEqual({ id: 10, numero: "OT-10" });

    pool.query.mockResolvedValueOnce({ rows: [] });
    pool.query.mockResolvedValueOnce({ rows: [] });
    await repo.firmar(10, "base64", 1);
    expect(pool.query).toHaveBeenCalledTimes(3);

    pool.query.mockResolvedValueOnce({ rows: [{ id: 10, estado: "Firmada" }] });
    const found = await repo.findById(10);
    expect(found).toEqual({ id: 10, estado: "Firmada" });
    expect(pool.query).toHaveBeenLastCalledWith(expect.stringContaining("m.numero_reporte"), [10]);
    expect(pool.query).toHaveBeenLastCalledWith(
      expect.stringContaining("e.id = COALESCE(a.entidad_id, m.entidad_id)"),
      [10]
    );
  });

  it("OrdenPgRepository incluye puntos de red sin activo en el informe tecnico", async () => {
    const repo = new OrdenPgRepository();
    pool.query.mockResolvedValueOnce({ rows: [] });

    await repo.findMantenimientosAprobadosPorPeriodo({
      entidadIds: [4],
      desde: "2026-08-01",
      hasta: "2026-09-01"
    });

    expect(pool.query).toHaveBeenCalledWith(
      expect.stringContaining("LEFT JOIN activos a ON a.id = m.activo_id"),
      [[4], "2026-08-01", "2026-09-01", null]
    );
    expect(pool.query).toHaveBeenCalledWith(
      expect.stringContaining("COALESCE(NULLIF(a.equipo, ''), 'Punto de Red') AS equipo"),
      [[4], "2026-08-01", "2026-09-01", null]
    );
    expect(pool.query).toHaveBeenCalledWith(
      expect.stringContaining("LOWER(TRIM(e.nombre)) = LOWER(TRIM(m.sede))"),
      [[4], "2026-08-01", "2026-09-01", null]
    );
    expect(pool.query).toHaveBeenCalledWith(
      expect.stringContaining("WHEN $4::text IS NULL THEN NOT"),
      [[4], "2026-08-01", "2026-09-01", null]
    );
    expect(pool.query).toHaveBeenCalledWith(
      expect.stringContaining("'aires acondicionados', 'aire acondicionado', 'hvac', 'climatizacion'"),
      [[4], "2026-08-01", "2026-09-01", null]
    );
    expect(pool.query).toHaveBeenCalledWith(
      expect.stringContaining("COALESCE(a.campos_especificos, '{}'::jsonb) ?| ARRAY["),
      [[4], "2026-08-01", "2026-09-01", null]
    );
    expect(pool.query).toHaveBeenCalledWith(
      expect.stringContaining("'tipo_aire', 'sede_archivo'"),
      [[4], "2026-08-01", "2026-09-01", null]
    );
    expect(pool.query).not.toHaveBeenCalledWith(
      expect.stringContaining("'ubicacion', 'conector'"),
      expect.anything()
    );
  });

  it("OrdenPgRepository filtra informes por categoría de activo", async () => {
    const repo = new OrdenPgRepository();
    pool.query.mockResolvedValueOnce({ rows: [] });

    await repo.findMantenimientosAprobadosPorPeriodo({
      entidadIds: [4],
      desde: "2026-08-01",
      hasta: "2026-09-01",
      categoriaActivo: "Aires acondicionados"
    });

    expect(pool.query).toHaveBeenCalledWith(
      expect.stringContaining("LOWER(TRIM(COALESCE(a.categoria_activo, ''))) IN ("),
      [[4], "2026-08-01", "2026-09-01", "Aires acondicionados"]
    );
    expect(pool.query).toHaveBeenCalledWith(
      expect.stringContaining("LOWER(TRIM(COALESCE(o.categoria_activo, ''))) IN ("),
      [[4], "2026-08-01", "2026-09-01", "Aires acondicionados"]
    );
    expect(pool.query).toHaveBeenCalledWith(
      expect.stringContaining("CONCAT_WS(' ', a.equipo, a.nombre, a.activo) ILIKE ANY"),
      [[4], "2026-08-01", "2026-09-01", "Aires acondicionados"]
    );
    expect(pool.query).toHaveBeenCalledWith(
      expect.stringContaining("~* '(^|[^[:alnum:]])split([^[:alnum:]]|$)'"),
      [[4], "2026-08-01", "2026-09-01", "Aires acondicionados"]
    );
    expect(pool.query).toHaveBeenCalledWith(
      expect.stringContaining("'capacidad_btu', 'btu', 'refrigerante', 'tipo_refrigerante'"),
      [[4], "2026-08-01", "2026-09-01", "Aires acondicionados"]
    );
  });

  it("UsuarioPgRepository busca interventores HVAC con rol separado por entidad", async () => {
    const repo = new UsuarioPgRepository();
    pool.query.mockResolvedValueOnce({ rows: [] });
    pool.query.mockResolvedValueOnce({ rows: [{ id: 21, nombre: "Interventor HVAC" }] });

    const interventores = await repo.findInterventoresByEntidades([4], "Aires acondicionados");

    expect(interventores).toEqual([{ id: 21, nombre: "Interventor HVAC" }]);
    expect(pool.query).toHaveBeenLastCalledWith(
      expect.stringContaining("WHERE u.rol_id = $1 AND ue.entidad_id = ANY($2::int[])"),
      [5, [4]]
    );
  });

  it("UsuarioPgRepository expone el rol HVAC en el catálogo de creación de usuarios", async () => {
    const repo = new UsuarioPgRepository();
    pool.query.mockResolvedValueOnce({ rows: [
      { id: 1, nombre: "Administrador" },
      { id: 2, nombre: "Tecnico" },
      { id: 3, nombre: "Usuario" },
      { id: 4, nombre: "Interventor" }
    ] });

    const roles = await repo.findRoles();

    expect(roles).toContainEqual({ id: 5, nombre: "Interventor Aires acondicionados" });
  });

  it("MantenimientoPgRepository buildNextNumeroReporte genera el siguiente numero correctamente", async () => {
    const repo = new MantenimientoPgRepository();
    pool.query.mockResolvedValueOnce({ rows: [{ numero_reporte: "REP-001" }, { numero_reporte: "REP-100" }] });

    const next = await repo.buildNextNumeroReporte();
    expect(next).toBe("REP-101");
  });

  it("PermisoPgRepository mapea permisos por rol", async () => {
    const repo = new PermisoPgRepository();

    pool.query.mockResolvedValueOnce({
      rows: [{ nombre: "VER_ACTIVOS" }, { nombre: "CREAR_ACTIVO" }]
    });

    const permisos = await repo.getPermisosByRol(2);
    expect(permisos).toEqual(["VER_ACTIVOS", "CREAR_ACTIVO"]);
    expect(pool.query).toHaveBeenCalledWith(expect.stringContaining("SELECT p.nombre"), [2]);
  });

  it("UsuarioPgRepository findByEmail, create y findById", async () => {
    const repo = new UsuarioPgRepository();

    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, email: "u@x.com" }] });
    const byEmail = await repo.findByEmail("u@x.com");
    expect(byEmail).toEqual({ id: 1, email: "u@x.com" });

    repo.passwordHistoryTableReady = true;
    poolClient.query.mockImplementation(async (sql) => {
      if (String(sql).includes("INSERT INTO usuarios")) {
        return { rows: [{ id: 2, email: "n@x.com" }] };
      }
      return { rows: [] };
    });

    const created = await repo.create({
      nombre: "Nuevo",
      email: "n@x.com",
      password: "hash",
      rol_id: 3
    });
    expect(created).toEqual({ id: 2, email: "n@x.com" });
    expect(pool.connect).toHaveBeenCalledTimes(1);
    expect(poolClient.release).toHaveBeenCalledTimes(1);

    pool.query.mockResolvedValueOnce({ rows: [{ id: 2, nombre: "Nuevo" }] });
    const byId = await repo.findById(2);
    expect(byId).toEqual({ id: 2, nombre: "Nuevo" });
  });

  it("UsuarioPgRepository getRecentPasswordHashes devuelve historial reciente", async () => {
    const repo = new UsuarioPgRepository();
    repo.passwordHistoryTableReady = true;

    pool.query.mockResolvedValueOnce({
      rows: [
        { password_hash: "hash-a" },
        { password_hash: "hash-b" }
      ]
    });

    const hashes = await repo.getRecentPasswordHashes(7, 2);
    expect(hashes).toEqual(["hash-a", "hash-b"]);
    expect(pool.query).toHaveBeenCalledWith(
      expect.stringContaining("SELECT password_hash"),
      [7, 2]
    );
  });
});
