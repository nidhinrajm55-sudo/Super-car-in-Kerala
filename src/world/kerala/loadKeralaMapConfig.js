const MAP_CONFIG_PATH = "/data/kerala.maps3d.json";
const WORLD_BOUNDS = Object.freeze({
  minX: -340,
  maxX: 320,
  minZ: -380,
  maxZ: 380,
});

function finiteCoordinate(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function getPolygonRing(raw) {
  const polygon = raw?.params?.areaSelected?.polygon;
  if (polygon?.type !== "Polygon" || !Array.isArray(polygon.coordinates)) {
    throw new Error("Maps3D export is missing a Polygon selection");
  }

  const [ring] = polygon.coordinates;
  if (!Array.isArray(ring) || ring.length < 4) {
    throw new Error("Maps3D Polygon has no usable outer ring");
  }

  for (const point of ring) {
    if (!Array.isArray(point) || point.length < 2 || !finiteCoordinate(point[0]) || !finiteCoordinate(point[1])) {
      throw new Error("Maps3D Polygon contains an invalid coordinate");
    }
  }

  return ring;
}

function deriveBounds(ring) {
  const bounds = {
    minLng: Infinity,
    maxLng: -Infinity,
    minLat: Infinity,
    maxLat: -Infinity,
  };

  for (const [lng, lat] of ring) {
    bounds.minLng = Math.min(bounds.minLng, lng);
    bounds.maxLng = Math.max(bounds.maxLng, lng);
    bounds.minLat = Math.min(bounds.minLat, lat);
    bounds.maxLat = Math.max(bounds.maxLat, lat);
  }

  if (bounds.minLng === bounds.maxLng || bounds.minLat === bounds.maxLat) {
    throw new Error("Maps3D Polygon has zero-sized geographic bounds");
  }

  return Object.freeze(bounds);
}

function createProjection(bounds, worldBounds = WORLD_BOUNDS) {
  const lngSpan = bounds.maxLng - bounds.minLng;
  const latSpan = bounds.maxLat - bounds.minLat;

  return Object.freeze({
    worldBounds,
    toWorld(lng, lat) {
      return {
        x: worldBounds.minX + ((lng - bounds.minLng) / lngSpan) * (worldBounds.maxX - worldBounds.minX),
        z: worldBounds.minZ + ((lat - bounds.minLat) / latSpan) * (worldBounds.maxZ - worldBounds.minZ),
      };
    },
  });
}

export const DEFAULT_KERALA_GEO_CONFIG = Object.freeze({
  source: Object.freeze({
    format: "procedural-fallback",
    configVersion: null,
    savedAt: null,
    sourceName: "Kerala",
    sourceKind: "procedural",
    exportCrs: null,
    exportUnit: null,
  }),
  region: Object.freeze({
    name: "Kerala",
    bounds: Object.freeze({
      minLng: 74.864068,
      maxLng: 77.412361,
      minLat: 8.293532,
      maxLat: 12.796056,
    }),
  }),
  sourceSettings: Object.freeze({}),
  projection: createProjection({
    minLng: 74.864068,
    maxLng: 77.412361,
    minLat: 8.293532,
    maxLat: 12.796056,
  }),
});

export function normalizeMaps3DConfig(raw) {
  if (raw?.format !== "maps3d-project") {
    throw new Error("Unsupported Maps3D export format");
  }

  const ring = getPolygonRing(raw);
  const bounds = deriveBounds(ring);
  const params = raw.params ?? {};
  const area = params.areaSelected ?? {};

  return Object.freeze({
    source: Object.freeze({
      format: raw.format,
      configVersion: raw.configVersion ?? null,
      savedAt: raw.savedAt ?? null,
      sourceName: area.sourceName ?? "Kerala",
      sourceKind: area.sourceKind ?? "polygon",
      exportCrs: params.exportCrs ?? null,
      exportUnit: params.exportUnit ?? null,
    }),
    region: Object.freeze({
      name: area.sourceName ?? "Kerala",
      bounds,
      polygon: raw.params.areaSelected.polygon,
    }),
    sourceSettings: Object.freeze({
      roads: params.roads ?? null,
      buildings: params.buildings ?? null,
      water: params.water ?? null,
      landCover: params.landCover ?? null,
      imagerySelected: params.imagerySelected ?? null,
      elevationDataset: params.elevationDataset ?? null,
      elevationExaggeration: params.elevationExaggeration ?? null,
    }),
    projection: createProjection(bounds),
  });
}

export async function loadKeralaMapConfig(url = MAP_CONFIG_PATH) {
  try {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Maps3D request failed: ${response.status} ${response.statusText}`);
    }
    return normalizeMaps3DConfig(await response.json());
  } catch (error) {
    console.warn("[kerala] Maps3D config unavailable; using procedural geographic fallback.", error);
    return DEFAULT_KERALA_GEO_CONFIG;
  }
}
