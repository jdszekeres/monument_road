import * as THREE from 'three';

import { loadCarModel, isWheelMesh } from './car.js';

const width = window.innerWidth;
const height = window.innerHeight;



let wheelMeshes = null; // found once, after the model loads

// World-space boxes of each wheel; falls back to the whole car if none are found.
function getWheelBoxes(car) {
    car.updateMatrixWorld(true);
    if (wheelMeshes.length) return wheelMeshes.map((m) => new THREE.Box3().setFromObject(m));
    return [new THREE.Box3().setFromObject(car)];
}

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
    const x = pos.getX(i), z = pos.getZ(i);
    if (y < min) min = y;
    if (y > max) max = y;
    const color = noise.color(x, y, z);
    colors.push(color.r, color.g, color.b);
}
console.log(`Terrain height range: min=${min}, max=${max}`);
geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));

const terrain = new THREE.Mesh(geometry, new THREE.MeshPhongMaterial({ vertexColors: true }));

scene.add(terrain);

const N = segs;                                 // vertices per side
const cell = (size * segs) / (segs - 1);        // distance between vertices
const half = (size * segs) / 2;

function groundHeight(x, z) {
    // clamp so off-map positions use the edge height instead of nothing
    const gx = THREE.MathUtils.clamp((x + half) / cell, 0, N - 1.0001);
    const gz = THREE.MathUtils.clamp((z + half) / cell, 0, N - 1.0001);
    const ix = Math.floor(gx), iz = Math.floor(gz);
    const u = gx - ix, v = gz - iz;
    const h = (i, j) => pos.getY(j * N + i);
    const ha = h(ix, iz), hb = h(ix, iz + 1), hc = h(ix + 1, iz + 1), hd = h(ix + 1, iz);
    return (u + v <= 1)
        ? ha + u * (hd - ha) + v * (hb - ha)
        : hc + (1 - u) * (hb - hc) + (1 - v) * (hd - hc);
}

function terrainNormal(x, z) {
    const e = 20; // world units; larger = smoother tilt
    const h = groundHeight(x, z);
    return new THREE.Vector3(
        -(groundHeight(x + e, z) - h) / e,
        1,
        -(groundHeight(x, z + e) - h) / e
    ).normalize();
}


//from https://www.cgtrader.com/items/3717069/download-page
const carStartY = groundHeight(0, 0);
loadCarModel(scene, 'assets/zarooq+sand+racer.glb', new THREE.Vector3(0, carStartY, 0), new THREE.Euler(0, 0, 0), new THREE.Vector3(1, 1, 1));


let keyPress = {};

document.addEventListener('keydown', (event) => {
    keyPress[event.key] = true;
});
document.addEventListener('keyup', (event) => {
    keyPress[event.key] = false;
});

const ACCEL = 40;      // units/s^2
const TURN_RATE = .05; // rad/s
const FRICTION = 0.5;  // fraction of speed kept after 1 second

let speed = 0;

const UP = new THREE.Vector3(0, 1, 0);

let heading = 0; // yaw, tracked separately from the tilt
const yawQ = new THREE.Quaternion();
const tiltQ = new THREE.Quaternion();
const targetQ = new THREE.Quaternion();
const boxCenter = new THREE.Vector3();

const timer = new THREE.Timer();

renderer.setAnimationLoop((timestamp) => {
    timer.update(timestamp);
    const delta = timer.getDelta();

    const car = scene.getObjectByName('Car');
    if (car) {
        // find the wheels once
        if (wheelMeshes === null) {
            wheelMeshes = [];
            car.traverse((c) => { if (isWheelMesh(c)) wheelMeshes.push(c); });
        }

        // throttle / brake
        if (keyPress['w']) speed += ACCEL * delta;
        if (keyPress['s']) speed -= ACCEL * delta;
        speed *= Math.pow(FRICTION, delta);

        // steering: scales with speed but is capped, so it works at low speed
        // and doesn't spin the car at high speed (reverses when backing up)
        const steer = TURN_RATE * THREE.MathUtils.clamp(speed / 10, -1, 1);
        if (keyPress['a']) heading += steer * delta;
        if (keyPress['d']) heading -= steer * delta;

        // move horizontally along the heading (yaw only, no tilt)
        const forward = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
        car.position.addScaledVector(forward, speed * delta);

        // keep the car on the map
        const limit = half - cell;
        car.position.x = THREE.MathUtils.clamp(car.position.x, -limit, limit);
        car.position.z = THREE.MathUtils.clamp(car.position.z, -limit, limit);

        // average terrain normal under the wheels
        const avgNormal = new THREE.Vector3();
        for (const box of getWheelBoxes(car)) {
            box.getCenter(boxCenter);
            avgNormal.add(terrainNormal(boxCenter.x, boxCenter.z));
        }
        avgNormal.normalize();

        //spin wheels
        for (const wheel of wheelMeshes) {
            // v = r * omega, where omega is the angular velocity in rad/s
            wheel.rotateX(-speed * delta / 0.3); // 0.3 is the wheel radius in the model
        }

        // orientation = tilt to match slope, then yaw about the car's own up axis
        tiltQ.setFromUnitVectors(UP, avgNormal);
        yawQ.setFromAxisAngle(UP, heading);
        targetQ.copy(tiltQ).multiply(yawQ);
        car.quaternion.slerp(targetQ, 1 - Math.pow(0.001, delta)); // smooth

        // put the origin on the ground, then shift so the lowest wheel just touches it
        // (lift can be negative if the model's origin sits above the wheels)
        car.position.y = groundHeight(car.position.x, car.position.z);
        let lift = -Infinity;
        for (const box of getWheelBoxes(car)) {
            box.getCenter(boxCenter);
            lift = Math.max(lift, groundHeight(boxCenter.x, boxCenter.z) - box.min.y);
        }
        if (isFinite(lift)) car.position.y += lift;

        // chase camera: follows yaw only, so it doesn't tilt with the car
        const cameraOffset = new THREE.Vector3(0, 5, -20).applyAxisAngle(UP, heading);
        camera.position.copy(car.position).add(cameraOffset);
        // never let the camera dip below the ground
        camera.position.y = Math.max(camera.position.y, groundHeight(camera.position.x, camera.position.z) + 2);
        camera.lookAt(car.position);
    }
    renderer.render(scene, camera);
});