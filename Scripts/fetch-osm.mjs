// Run from the project folder: node scripts/fetch-osm.mjs
import { mkdir, writeFile } from "node:fs/promises";

const BBOX = "9.966,76.281,9.980,76.291"; // MG Road area: south,west,north,east
const query = `[out:json][timeout:60];(way["highway"](${BBOX});way["building"](${BBOX}););out geom;`;

const res = await fetch("https://overpass-api.de/api/interpreter", {
  method: "POST",
  headers: { "User-Agent": "kerala-drive-game/0.1", Accept: "application/json" },
  body: new URLSearchParams({ data: query }),
});
if (!res.ok) throw new Error(`Download failed: ${res.status}. Wait a minute and retry.`);
const { elements } = await res.json();
await mkdir("public/data", { recursive: true });
await writeFile("public/data/kochi-osm.json", JSON.stringify({ bbox: BBOX, elements }));
console.log(`Saved ${elements.length} roads and buildings`);
