import { describe, expect, it } from "vitest";
import {
  ACTIVO_CATEGORY_OPTIONS,
  EQUIPO_OPTIONS_BY_CATEGORY,
  getCategoriaProfile,
  inferCategoriaActivo,
  normalizeCategoriaActivo
} from "./activosCategoria.js";

describe("categoría de aires acondicionados", () => {
  it("incluye una categoría seleccionable con tipos de equipo y campos propios", () => {
    expect(ACTIVO_CATEGORY_OPTIONS.some((item) => item.value === "Aires acondicionados")).toBe(true);
    expect(EQUIPO_OPTIONS_BY_CATEGORY["Aires acondicionados"]).toContain("Minisplit");
    expect(getCategoriaProfile("Aires acondicionados").showsComputeFields).toBe(false);
    const profile = getCategoriaProfile("Aires acondicionados");
    expect(profile.requiredFields).toContain("activo");
    expect(profile.extraFields.map((field) => field.key)).toEqual([
      "capacidad_btu",
      "refrigerante",
      "voltaje",
      "tipo_aire",
      "ubicacion",
      "conector",
      "observaciones"
    ]);
  });

  it("normaliza alias e infiere equipos de climatización", () => {
    expect(normalizeCategoriaActivo("HVAC")).toBe("Aires acondicionados");
    expect(inferCategoriaActivo({ equipo: "Minisplit" })).toBe("Aires acondicionados");
    expect(inferCategoriaActivo({ equipo: "Aire acondicionado central" })).toBe("Aires acondicionados");
    expect(inferCategoriaActivo({ nombre: "EQUIPO DE AIRE ACONDICIONADO CASSETTE 36.000 BTU" })).toBe("Aires acondicionados");
    expect(inferCategoriaActivo({ categoria_activo: "Equipo de trabajo", equipo: "Equipo De Aire Acondicionado Minisplit 18.000 Btu" })).toBe("Aires acondicionados");
    expect(inferCategoriaActivo({ categoria_activo: "Equipo de trabajo", nombre: "Equipo De Aire Acondicionado Cassette 36.000 Btu" })).toBe("Aires acondicionados");
    expect(inferCategoriaActivo({ campos_especificos: { capacidad_btu: "12000" } })).toBe("Aires acondicionados");
    expect(inferCategoriaActivo({ campos_especificos: { ubicacion: "UCI", conector: "POTENCIA 5400 W" } })).toBe("Aires acondicionados");
  });
});
