import * as THREE from "three/webgpu";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const { bbox, elements } = await (await fetch("/data/kochi-osm.json")).json();
const [south, west, north, east] = bbox.split(",").map(Number);
const lat0 = (south + north) / 2;
const lon0 = (west + east) / 2;
const M = 111320; // metres per degree
const project = ({ lat, lon }) =>
  new THREE.Vector2((lon - lon0) * M * Math.cos((lat0 * Math.PI) / 180), (lat - lat0) * M);

const ROAD_WIDTH = { trunk: 14, primary: 12, secondary: 10, tertiary: 8, residential: 6, service: 4, footway: 2 };
const roads = [];
const buildings = [];

for (const way of elements) {
  if (!way.geometry || way.geometry.length < 2) continue;
  const pts = way.geometry.map(project);
  if (way.tags?.building) {
    if (pts.length < 4) continue;
    const levels = parseFloat(way.tags["building:levels"]) || 2; // guessed when untagged
    const geo = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: levels * 3.2, bevelEnabled: false });
    buildings.push(geo.rotateX(-Math.PI / 2));
  } else if (way.tags?.highway) {
    const width = ROAD_WIDTH[way.tags.highway] ?? 5;
    for (let i = 1; i < pts.length; i += 1) {
      const a = pts[i - 1];
      const d = pts[i].clone().sub(a);
      const geo = new THREE.PlaneGeometry(d.length() + width * 0.5, width);
      geo.rotateX(-Math.PI / 2).rotateY(d.angle());
      geo.translate(a.x + d.x / 2, 0.1 + width * 0.002, -(a.y + d.y / 2));
      roads.push(geo);
    }
  }
}

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xaec4cf);
scene.add(new THREE.HemisphereLight(0xffffff, 0x446644, 2));
const sun = new THREE.DirectionalLight(0xfff1d6, 2);
sun.position.set(300, 500, 200);
scene.add(sun);

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(2000, 2000).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0x4f7f45 }),
);
scene.add(ground);

function addMerged(list, color) {
  if (list.length) scene.add(new THREE.Mesh(mergeGeometries(list), new THREE.MeshStandardMaterial({ color })));
}
addMerged(roads, 0x33373a);
addMerged(buildings, 0xe6d9c3);

const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 1, 5000);
camera.position.set(0, 450, 550);
const renderer = new THREE.WebGPURenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
document.body.appendChild(renderer.domElement);
const controls = new OrbitControls(camera, renderer.domElement);
addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
renderer.setAnimationLoop(() => {
  controls.update();
  renderer.render(scene, camera);
});
