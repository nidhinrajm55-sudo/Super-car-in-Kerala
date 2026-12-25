import * as THREE from "three/webgpu";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const ROAD_WIDTH = {
  trunk: 14,
  primary: 12,
  secondary: 10,
  tertiary: 8,
  residential: 6,
  service: 4,
  footway: 2,
};

/**
 * Loads `/data/kochi-osm.json` (if available) and builds real OpenStreetMap
 * extruded buildings and road meshes in the Kerala world.
 */
export async function loadKochiOsmData() {
  try {
    const res = await fetch("/data/kochi-osm.json");
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.bbox || !Array.isArray(data?.elements)) return null;
    return data;
  } catch {
    return null;
  }
}

export function buildKochiOsmLayer({
  osmData,
  root,
  colliderGroup,
  groundGroup,
  groundY,
  roadMaterial,
  originX = -120,
  originZ = -20,
}) {
  if (!osmData?.bbox || !Array.isArray(osmData?.elements)) return null;

  const [south, west, north, east] = osmData.bbox.split(",").map(Number);
  const lat0 = (south + north) / 2;
  const lon0 = (west + east) / 2;
  const M = 111320;
  const cosLat = Math.cos((lat0 * Math.PI) / 180);

  const project = ({ lat, lon }) =>
    new THREE.Vector2((lon - lon0) * M * cosLat, (lat - lat0) * M);

  const roadGeos = [];
  const buildingGeos = [];

  for (const way of osmData.elements) {
    if (!way.geometry || way.geometry.length < 2) continue;
    const pts = way.geometry.map(project);

    if (way.tags?.building) {
      if (pts.length < 4) continue;
      const levels = parseFloat(way.tags["building:levels"]) || 2;
      const geo = new THREE.ExtrudeGeometry(new THREE.Shape(pts), {
        depth: levels * 3.2,
        bevelEnabled: false,
      });
      geo.rotateX(-Math.PI / 2);
      geo.translate(originX, groundY, originZ);
      buildingGeos.push(geo);
    } else if (way.tags?.highway) {
      const width = ROAD_WIDTH[way.tags.highway] ?? 5;
      for (let i = 1; i < pts.length; i += 1) {
        const a = pts[i - 1];
        const d = pts[i].clone().sub(a);
        const len = d.length();
        if (len < 0.2) continue;
        const geo = new THREE.PlaneGeometry(len + width * 0.5, width);
        geo.rotateX(-Math.PI / 2).rotateY(d.angle());
        geo.translate(
          originX + a.x + d.x / 2,
          groundY + 0.04 + width * 0.001,
          originZ - (a.y + d.y / 2),
        );
        roadGeos.push(geo);
      }
    }
  }

  let osmRoadsMesh = null;
  if (roadGeos.length > 0) {
    const mergedRoads = mergeGeometries(roadGeos, false);
    osmRoadsMesh = new THREE.Mesh(mergedRoads, roadMaterial);
    osmRoadsMesh.receiveShadow = true;
    osmRoadsMesh.userData.keralaRoadSurface = true;
    groundGroup.add(osmRoadsMesh);
  }

  let osmBuildingsMesh = null;
  if (buildingGeos.length > 0) {
    const mergedBuildings = mergeGeometries(buildingGeos, false);
    const buildingMat = new THREE.MeshStandardMaterial({
      color: 0xe6d9c3,
      roughness: 0.88,
      metalness: 0.02,
    });
    osmBuildingsMesh = new THREE.Mesh(mergedBuildings, buildingMat);
    osmBuildingsMesh.castShadow = true;
    osmBuildingsMesh.receiveShadow = true;
    root.add(osmBuildingsMesh);

    const colliderMesh = new THREE.Mesh(
      mergedBuildings,
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    colliderGroup.add(colliderMesh);
  }

  return { osmRoadsMesh, osmBuildingsMesh };
}
