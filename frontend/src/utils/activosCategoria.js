const ACTIVO_CATEGORY_OPTIONS = [
  {
    value: "Equipo de trabajo",
    shortLabel: "Trabajo",
    tone: "neutral",
    aliases: ["computo", "pc", "portatil", "desktop"]
  },
  {
    value: "Impresora / Escaner",
    shortLabel: "Impresion",
    tone: "warning",
    aliases: ["impresion", "scanner", "escaner", "multifuncional"]
  },
  {
    value: "Infraestructura",
    shortLabel: "Infra",
    tone: "danger",
    aliases: ["red", "networking", "switch", "ap", "rack"]
  },
  {
    value: "Telefono",
    shortLabel: "Telefonia",
    tone: "success",
    aliases: ["telefonia", "celular", "voip"]
  },
  {
    value: "Aires acondicionados",
    shortLabel: "Aires",
    tone: "neutral",
    aliases: ["aire acondicionado", "hvac", "climatizacion", "climatizador"]
  }
];

const EQUIPO_OPTIONS_BY_CATEGORY = {
  "Equipo de trabajo": [
    "Laptop",
    "Desktop",
    "All In One",
    "Ergotron",
    "Thin Client",
    "Tablet",
    "Workstation",
    "Monitor",
    "Otro equipo de trabajo"
  ],
  "Impresora / Escaner": [
    "Impresora",
    "Escaner",
    "Multifuncional",
    "Plotter",
    "Impresora termica",
    "Otro impresora / escaner"
  ],
  Infraestructura: [
    "Switch",
    "Access Point",
    "Rack",
    "Router",
    "Firewall",
    "Patch Panel",
    "Servidor",
    "UPS",
    "Camara",
    "Otro infraestructura"
  ],
  Telefono: [
    "Telefono IP",
    "Telefono analogico",
    "Celular corporativo",
    "Diadema",
    "Radio",
    "Otro telefono"
  ],
  "Aires acondicionados": [
    "Minisplit",
    "Split",
    "Cassette",
    "Aire acondicionado central",
    "Aire acondicionado portátil",
    "Otro aire acondicionado"
  ]
};

const CATEGORY_SUMMARY_KEYS = {
  "Equipo de trabajo": "trabajo",
  "Impresora / Escaner": "impresion",
  Infraestructura: "infraestructura",
  Telefono: "telefonia",
  "Aires acondicionados": "airesAcondicionados"
};

const CATEGORY_EXTRA_FIELDS = {
  "Impresora / Escaner": [
    { key: "ip", label: "IP / Hostname", placeholder: "Ej: 192.168.1.50" },
    { key: "conectividad", label: "Conectividad", placeholder: "USB / Ethernet / WiFi" },
    { key: "tecnologia", label: "Tecnologia", placeholder: "Laser / Tinta / Termica" },
    { key: "contador", label: "Contador de impresiones", placeholder: "Ej: 12000" }
  ],
  Infraestructura: [
    { key: "ip", label: "IP / Gestion", placeholder: "IP de gestion" },
    { key: "mac", label: "MAC", placeholder: "MAC del equipo" },
    { key: "rack", label: "Rack / Ubicacion", placeholder: "Rack, cuarto o piso" },
    { key: "puerto", label: "Puerto / VLAN", placeholder: "Puerto, VLAN, patch" }
  ],
  Telefono: [
    { key: "extension", label: "Extension", placeholder: "Ej: 1234" },
    { key: "numero_linea", label: "Numero de linea", placeholder: "Linea o SIM" },
    { key: "imei", label: "IMEI", placeholder: "IMEI del equipo" },
    { key: "mac", label: "MAC", placeholder: "MAC del dispositivo" }
  ],
  "Aires acondicionados": [
    { key: "capacidad_btu", label: "Capacidad (BTU)", placeholder: "Ej: 12000 BTU" },
    { key: "refrigerante", label: "Tipo de refrigerante", placeholder: "Ej: R-410A" },
    { key: "voltaje", label: "Voltaje", placeholder: "Ej: 220 V" },
    { key: "tipo_aire", label: "Sistema / tecnología", placeholder: "Minisplit, cassette, inverter..." },
    { key: "ubicacion", label: "Ubicación / área", placeholder: "Ubicación de instalación" },
    { key: "conector", label: "Conector / potencia", placeholder: "Datos del conector o potencia" },
    { key: "observaciones", label: "Observaciones", placeholder: "Observaciones del equipo" }
  ]
};

const normalizeSearchValue = (value = "") =>
  String(value ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
const normalizeImportKey = (value = "") => normalizeSearchValue(value).replace(/[^a-z0-9]/g, "");

const getNormalizedWordSet = (...values) => {
  return new Set(
    values
      .map((item) => normalizeSearchValue(item))
      .join(" ")
      .split(/[^a-z0-9]+/g)
      .filter(Boolean)
  );
};

const hasAnyNormalizedPhrase = (source = "", phrases = []) => {
  const normalizedSource = normalizeSearchValue(source);
  return (Array.isArray(phrases) ? phrases : []).some((phrase) =>
    normalizedSource.includes(normalizeSearchValue(phrase))
  );
};

const hasAnyNormalizedToken = (tokenSet, tokens = []) => {
  return (Array.isArray(tokens) ? tokens : []).some((token) =>
    tokenSet.has(normalizeImportKey(token))
  );
};

const normalizeCategoriaActivo = (value = "") => {
  const normalizedValue = normalizeSearchValue(value);
  if (!normalizedValue) return "";

  const matched = ACTIVO_CATEGORY_OPTIONS.find((option) => {
    if (normalizeSearchValue(option.value) === normalizedValue) {
      return true;
    }
    return option.aliases.some((alias) => normalizeSearchValue(alias) === normalizedValue);
  });

  return matched?.value || "";
};

const inferCategoriaActivo = (item = {}) => {
  const explicitCategory = normalizeCategoriaActivo(
    item.categoria_activo ?? item.categoriaActivo ?? item.categoria ?? ""
  );

  const sourceText = [
    item.equipo,
    item.nombre,
    item.activo,
    item.marca,
    item.modelo
  ].filter(Boolean).join(" ");
  const tokenSet = getNormalizedWordSet(sourceText);
  const camposEspecificos = item.campos_especificos ?? item.camposEspecificos ?? {};
  const hasHvacFields = Boolean(
    camposEspecificos?.capacidad_btu || camposEspecificos?.btu ||
    camposEspecificos?.refrigerante || camposEspecificos?.tipo_refrigerante ||
    camposEspecificos?.voltaje || camposEspecificos?.tipo_aire ||
    camposEspecificos?.ubicacion || camposEspecificos?.conector ||
    camposEspecificos?.observaciones || camposEspecificos?.sede_archivo
  );
  const hasHvacEquipment =
    hasAnyNormalizedPhrase(sourceText, ["aire acondicionado", "aires acondicionados", "hvac", "climatizador"]) ||
    hasAnyNormalizedToken(tokenSet, ["hvac", "minisplit", "split", "cassette", "climatizador"]);

  if (explicitCategory === "Aires acondicionados" || hasHvacEquipment || hasHvacFields) {
    return "Aires acondicionados";
  }
  if (explicitCategory) return explicitCategory;

  if (
    hasAnyNormalizedPhrase(sourceText, ["impresora", "escaner", "scanner", "multifuncional", "plotter"]) ||
    hasAnyNormalizedToken(tokenSet, ["impresora", "escaner", "scanner", "multifuncional", "plotter"])
  ) {
    return "Impresora / Escaner";
  }

  if (
    hasAnyNormalizedPhrase(sourceText, ["access point", "patch panel", "rack", "switch", "router", "firewall", "servidor"]) ||
    hasAnyNormalizedToken(tokenSet, ["ap", "rack", "switch", "router", "firewall", "patch", "servidor", "server", "ups", "ont", "modem", "nvr", "dvr"])
  ) {
    return "Infraestructura";
  }

  if (
    hasAnyNormalizedPhrase(sourceText, ["telefono ip", "telefono analogico", "celular", "movil", "diadema", "voip", "telefono"]) ||
    hasAnyNormalizedToken(tokenSet, ["telefono", "celular", "movil", "diadema", "voip", "handset"])
  ) {
    return "Telefono";
  }

  if (
    hasAnyNormalizedPhrase(sourceText, ["laptop", "portatil", "desktop", "escritorio", "all in one", "aio", "thin client", "tablet", "workstation", "ergotron", "ergotrom"]) ||
    hasAnyNormalizedToken(tokenSet, ["laptop", "portatil", "desktop", "escritorio", "allinone", "aio", "tablet", "workstation", "pc", "ergotron", "ergotrom"])
  ) {
    return "Equipo de trabajo";
  }

  if (item.os || item.tipoRam || item.ram || item.tipoDisco || item.hdd || item.procesador) {
    return "Equipo de trabajo";
  }

  return "Equipo de trabajo";
};

const getCategoriaProfile = (categoria = "") => {
  const normalizedCategory = normalizeCategoriaActivo(categoria);
  const extraFields = CATEGORY_EXTRA_FIELDS[normalizedCategory] || [];

  switch (normalizedCategory) {
    case "Impresora / Escaner":
      return {
        description: "Usa esta categoria para impresoras, multifuncionales y escaneres.",
        requiredFields: ["categoria_activo", "entidad_id", "areaPrincipal", "equipo", "marca", "modelo", "serial"],
        showsComputeFields: false,
        extraFields
      };
    case "Infraestructura":
      return {
        description: "Usa esta categoria para switch, access point, rack, router y demas activos de red.",
        requiredFields: ["categoria_activo", "entidad_id", "areaPrincipal", "equipo", "marca", "modelo", "serial"],
        showsComputeFields: false,
        extraFields
      };
    case "Telefono":
      return {
        description: "Usa esta categoria para telefonia IP, moviles corporativos y diademas.",
        requiredFields: ["categoria_activo", "entidad_id", "areaPrincipal", "equipo", "marca", "modelo", "serial"],
        showsComputeFields: false,
        extraFields
      };
    case "Aires acondicionados":
      return {
        description: "Usa esta categoria para equipos de climatizacion y aire acondicionado.",
        requiredFields: ["categoria_activo", "entidad_id", "activo", "equipo", "marca", "modelo", "serial"],
        showsComputeFields: false,
        extraFields
      };
    default:
      return {
        description: "Usa esta categoria para computadores, portatiles y equipos de usuario final.",
        requiredFields: ["categoria_activo", "entidad_id", "areaPrincipal", "equipo", "marca", "modelo"],
        showsComputeFields: true,
        extraFields
      };
  }
};

export {
  ACTIVO_CATEGORY_OPTIONS,
  CATEGORY_SUMMARY_KEYS,
  EQUIPO_OPTIONS_BY_CATEGORY,
  getCategoriaProfile,
  inferCategoriaActivo,
  normalizeCategoriaActivo
};
