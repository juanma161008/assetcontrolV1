import { describe, expect, it, vi } from "vitest";
import GenerarReporteTecnicoPreventivos from "../src/application/reportes/GenerarReporteTecnicoPreventivos.js";

const makeRow = (id, tipo, equipo = "Minisplit") => ({
  orden_id: id,
  orden_numero: `OT-${id}`,
  orden_estado: "Aprobada",
  tipo,
  descripcion: `Servicio ${tipo}`,
  fecha: "2026-08-10",
  area_principal: "Oficina",
  entidad_id: 7,
  entidad_nombre: "Entidad de prueba",
  activo_id: id,
  activo_codigo: `AC-${id}`,
  equipo,
  categoria_activo: "Aires acondicionados"
});

describe("GenerarReporteTecnicoPreventivos", () => {
  it("genera reportes de aires acondicionados por separado para preventivos y correctivos", async () => {
    const rows = [
      makeRow(1, "Preventivo"),
      makeRow(2, "Predictivo"),
      makeRow(3, "Correctivo"),
      makeRow(7, "Calibración")
    ];
    const ordenRepo = {
      findMantenimientosAprobadosPorPeriodo: vi.fn(async ({ categoriaActivo }) =>
        rows.filter((row) => !categoriaActivo || row.categoria_activo === categoriaActivo)
      )
    };
    const pdfService = {
      generarEvidenciasLote: vi.fn(async () => new Map()),
      generarPdfDesdeHtml: vi.fn(async () => Buffer.from("pdf"))
    };
    const useCase = new GenerarReporteTecnicoPreventivos(ordenRepo, pdfService);

    const base = {
      entidadIds: [7],
      year: 2026,
      month: 8,
      dirigidoA: "Entidad de prueba",
      ciudad: "Bello",
      categoriaActivo: "Aires acondicionados"
    };
    const preventivo = await useCase.execute({ ...base, categoria: "preventivo" });
    const correctivo = await useCase.execute({ ...base, categoria: "correctivo" });

    expect(ordenRepo.findMantenimientosAprobadosPorPeriodo).toHaveBeenNthCalledWith(1, {
      entidadIds: [7],
      desde: "2026-08-01",
      hasta: "2026-09-01",
      categoriaActivo: "Aires acondicionados"
    });
    expect(preventivo.totalOrdenes).toBe(2);
    expect(correctivo.totalOrdenes).toBe(2);
    expect(preventivo.nombreArchivo).toContain("Preventivo-Aires-Acondicionados");
    expect(correctivo.nombreArchivo).toContain("Correctivo-Aires-Acondicionados");
  });

  it("incluye Predictivo en preventivos y conserva los correctivos generales fuera de aires", async () => {
    const rows = [
      { ...makeRow(4, "Predictivo", "Desktop"), categoria_activo: "Computadores" },
      makeRow(5, "Predictivo"),
      { ...makeRow(6, "Correctivo", "Desktop"), categoria_activo: "Computadores" }
    ];
    const ordenRepo = {
      findMantenimientosAprobadosPorPeriodo: vi.fn(async ({ categoriaActivo }) =>
        rows.filter((row) => categoriaActivo === "Aires acondicionados"
          ? row.categoria_activo === "Aires acondicionados"
          : row.categoria_activo !== "Aires acondicionados")
      )
    };
    const pdfService = {
      generarEvidenciasLote: vi.fn(async () => new Map()),
      generarPdfDesdeHtml: vi.fn(async () => Buffer.from("pdf"))
    };
    const useCase = new GenerarReporteTecnicoPreventivos(ordenRepo, pdfService);
    const base = {
      entidadIds: [7],
      year: 2026,
      month: 8,
      dirigidoA: "Entidad de prueba",
      ciudad: "Bello",
      categoriaActivo: ""
    };

    const preventivoGeneral = await useCase.execute({ ...base, categoria: "preventivo" });
    const correctivoGeneral = await useCase.execute({ ...base, categoria: "correctivo" });

    expect(preventivoGeneral.totalOrdenes).toBe(1);
    expect(correctivoGeneral.totalOrdenes).toBe(1);
    expect(ordenRepo.findMantenimientosAprobadosPorPeriodo).toHaveBeenNthCalledWith(1, {
      entidadIds: [7],
      desde: "2026-08-01",
      hasta: "2026-09-01",
      categoriaActivo: null
    });
  });
});
