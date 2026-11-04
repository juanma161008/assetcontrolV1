import { describe, expect, it } from "vitest";
import { buildMaintenanceOrderHtml } from "./emailDocuments.js";

describe("orden de firma para aires acondicionados", () => {
  it("muestra datos HVAC para el usuario y el interventor sin especificaciones de computador", () => {
    const html = buildMaintenanceOrderHtml({
      activo: {
        activo: "22409",
        nombre: "AIRE ACONDICIONADO CASSETTE 60000 BTU",
        categoria_activo: "Aires acondicionados",
        campos_especificos: {
          capacidad_btu: "60.000 BTU",
          refrigerante: "R-410A",
          voltaje: "220 V",
          tipo_aire: "Cassette",
          ubicacion: "Hospitalización Ginecología",
          conector: "Potencia consumo: 17610 W"
        }
      },
      mantenimiento: { tipo: "Preventivo", descripcion: "Limpieza del equipo" },
      factura: { estadoOrden: "Pendiente Interventor" }
    });

    expect(html).toContain("Tipo de refrigerante:");
    expect(html).toContain("R-410A");
    expect(html).toContain("Conector / potencia:");
    expect(html).toContain("17610 W");
    expect(html).toContain("Ubicación:");
    expect(html).toContain("Pendiente de autorización del interventor");
    expect(html).not.toContain("RAM / disco:");
    expect(html).not.toContain("Procesador:</b>");
  });

  it("detecta un aire por su equipo aunque la categoría antigua sea genérica", () => {
    const html = buildMaintenanceOrderHtml({
      activo: {
        categoria_activo: "Equipo de trabajo",
        equipo: "Equipo De Aire Acondicionado Minisplit 18.000 Btu",
        campos_especificos: { refrigerante: "R-410A" }
      }
    });

    expect(html).toContain("Tipo de refrigerante:");
    expect(html).not.toContain("RAM / disco:");
  });
});
