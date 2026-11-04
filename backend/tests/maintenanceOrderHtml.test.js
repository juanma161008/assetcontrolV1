import { describe, expect, it } from "vitest";
import { buildMaintenanceOrderHtml } from "../src/infrastructure/pdf/maintenanceOrderHtml.js";

describe("orden de mantenimiento HVAC", () => {
  it("incluye especificaciones HVAC y firmas/autorización sin campos de computador", () => {
    const html = buildMaintenanceOrderHtml({
      activo: {
        activo: "22409",
        nombre: "AIRE ACONDICIONADO CASSETTE 60000 BTU",
        equipo: "Cassette 60.000 BTU",
        marca: "LG",
        modelo: "AUUQ60GH5",
        serial: "6E1M037R",
        categoria_activo: "Aires acondicionados",
        sede: "Hospital Marco Fidel Suárez (Autopista)",
        campos_especificos: {
          capacidad_btu: "60.000 BTU",
          refrigerante: "R-410A",
          voltaje: "220 V",
          tipo_aire: "Cassette",
          ubicacion: "Hospitalización Ginecología",
          conector: "Potencia consumo: 17610 W",
          observaciones: "Mantenimiento HVAC"
        }
      },
      mantenimiento: {
        id: 8,
        tipo: "Preventivo",
        estado: "Programado",
        descripcion: "Limpieza y prueba del equipo"
      },
      factura: { numeroOrden: "OT-AC-008", estadoOrden: "Pendiente Interventor" }
    });

    expect(html).toContain("Tipo de refrigerante:");
    expect(html).toContain("R-410A");
    expect(html).toContain("Potencia consumo: 17610 W");
    expect(html).toContain("Hospitalización Ginecología");
    expect(html).toContain("60.000 BTU");
    expect(html).toContain("Pendiente de autorización del interventor");
    expect(html).not.toContain("RAM / disco:");
    expect(html).not.toContain("Procesador:</b>");
  });

  it("conserva los datos informáticos para categorías que no son HVAC", () => {
    const html = buildMaintenanceOrderHtml({
      activo: { categoria_activo: "Equipo de trabajo", procesador: "Core i5", ram: "16GB", tipodisco: "SSD" }
    });

    expect(html).toContain("Procesador:");
    expect(html).toContain("RAM / disco:");
  });

  it("reconoce ficha HVAC por nombre incluso con categoría antigua genérica", () => {
    const html = buildMaintenanceOrderHtml({
      activo: {
        categoria_activo: "Equipo de trabajo",
        equipo: "Equipo De Aire Acondicionado Minisplit 18.000 Btu",
        campos_especificos: { refrigerante: "R-410A", conector: "Potencia 1680 W" }
      }
    });

    expect(html).toContain("Tipo de refrigerante:");
    expect(html).not.toContain("RAM / disco:");
  });
});
