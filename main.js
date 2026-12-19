import * as THREE from 'three';

const width = window.innerWidth;
const height = window.innerHeight;

const heightScale = 100; // Scale factor for terrain height

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x7EC0EE);

const camera = new THREE.PerspectiveCamera(45, width / height, 1, 20000);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.setSize(width, height);
document.body.appendChild(renderer.domElement);

const noise = new Noise(Math.random() * 1000);

// Lights
const sun = new THREE.DirectionalLight(0xFCD440, 2.5);
sun.position.set(500, 800, 300);
scene.add(sun);
scene.add(new THREE.AmbientLight(0x7EC0EE, 0.8));

// Terrain
const size = 100, segs = 128;
const geometry = new THREE.PlaneGeometry(size * segs, size * segs, segs - 1, segs - 1);
geometry.rotateX(-Math.PI / 2);                 // lay it flat (XZ plane)

const pos = geometry.attributes.position;
for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    // non-integer inputs + real amplitude
    pos.setY(i, noise.noise(x / 1000, z / 1000) * heightScale);
}

geometry.computeVertexNormals();

geometry.computeBoundingBox();

// Color the terrain based on height
const colors = [];

var min = Infinity;
var max = -Infinity;

for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / heightScale; // Normalize height to [0, 1]
    if (y < min) min = y;
    if (y > max) max = y;
    const color = noise.color(y);
    colors.push(color.r, color.g, color.b);
}
console.log(`Terrain height range: min=${min}, max=${max}`);
geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));

const terrain = new THREE.Mesh(geometry, new THREE.MeshPhongMaterial({ vertexColors: true }));





scene.add(terrain);

// Animation: orbit the terrain
let a = 0;
renderer.setAnimationLoop(() => {
    camera.position.set(Math.cos(a) * 3000, 1200, Math.sin(a) * 3000);
    camera.lookAt(0, 100, 0);
    a += 0.003;
    renderer.render(scene, camera);
});