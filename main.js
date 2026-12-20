import * as THREE from 'three';

import { loadCarModel, isWheelMesh } from './car.js';
import { loadShrubbery, getVariants } from './shrubbery.js';

const width = window.innerWidth;
const height = window.innerHeight;

let wheelMeshes = null; // found once, after the model loads
let wheelBoxes = null;  // reused every frame instead of allocating new Box3s

// World-space boxes of each wheel; falls back to the whole car if none are found.
function getWheelBoxes(car) {
    car.updateMatrixWorld(true);
    if (wheelMeshes.length) {
        if (!wheelBoxes) wheelBoxes = wheelMeshes.map(() => new THREE.Box3());
        for (let i = 0; i < wheelMeshes.length; i++) wheelBoxes[i].setFromObject(wheelMeshes[i]);
        return wheelBoxes;
    }
    if (!wheelBoxes) wheelBoxes = [new THREE.Box3()];
    wheelBoxes[0].setFromObject(car);
    return wheelBoxes;
}

const heightScale = 100; // Scale factor for terrain height

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x7EC0EE);

const camera = new THREE.PerspectiveCamera(45, width / height, 1, 20000);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); // 3x displays are very costly
renderer.setSize(width, height);
document.body.appendChild(renderer.domElement);

const noise = new Noise(Math.random() * 1000);

const shrubbery = new Noise(Math.random() * 1000); // separate seed for shrubbery placement

// Lights
const sun = new THREE.DirectionalLight(0xFCD440, 2.5);
sun.position.set(500, 800, 300);
scene.add(sun);
scene.add(new THREE.AmbientLight(0x7EC0EE, 0.8));

// Terrain: built in chunks (each the size of the old map) that load around the car as it drives
const size = 10, segs = 128;
const chunkSize = size * segs;                  // world units per chunk side
const cell = chunkSize / (segs - 1);            // distance between vertices
const half = chunkSize / 2;
const VIEW = 1;                                 // chunks kept loaded in each direction around the car
const chunks = new Map();                       // "cx,cz" -> Group holding that chunk's terrain and shrubs

// height of a terrain vertex; every chunk samples the same world-space grid, so their edges line up
function terrainY(x, z) {
    return noise.noise(x / 1000, z / 1000) * heightScale;
}

const bump = new THREE.TextureLoader().load('assets/bump.jpg');
bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
bump.repeat.set(256, 256);
bump.anisotropy = renderer.capabilities.getMaxAnisotropy(); // keeps it sharp at grazing angles

const terrainMaterial = new THREE.MeshPhongMaterial({ vertexColors: true, bumpMap: bump, bumpScale: 0.5 }); // shared by all chunks

function groundHeight(x, z) {
    // same triangles as the mesh, but heights come straight from the noise, so it works anywhere
    const gx = (x + half) / cell;
    const gz = (z + half) / cell;
    const ix = Math.floor(gx), iz = Math.floor(gz);
    const u = gx - ix, v = gz - iz;
    const x0 = ix * cell - half, z0 = iz * cell - half;
    const ha = terrainY(x0, z0);
    const hb = terrainY(x0, z0 + cell);
    const hc = terrainY(x0 + cell, z0 + cell);
    const hd = terrainY(x0 + cell, z0);
    return (u + v <= 1)
        ? ha + u * (hd - ha) + v * (hb - ha)
        : hc + (1 - u) * (hb - hc) + (1 - v) * (hd - hc);
}

function terrainNormal(x, z, out) {
    const e = 20; // world units; larger = smoother tilt
    const h = groundHeight(x, z);
    return out.set(
        -(groundHeight(x + e, z) - h) / e,
        1,
        -(groundHeight(x, z + e) - h) / e
    ).normalize();
}

const area = chunkSize ** 2;
const shrubDensity = 0.00005; // shrubs per world unit^2
const numShrubs = Math.floor(area * shrubDensity); // per chunk

function buildChunk(cx, cz) {
    const ox = cx * chunkSize, oz = cz * chunkSize; // chunk centre in world space

    const geometry = new THREE.PlaneGeometry(chunkSize, chunkSize, segs - 1, segs - 1);
    geometry.rotateX(-Math.PI / 2);                 // lay it flat (XZ plane)

    const pos = geometry.attributes.position;
    const normal = geometry.attributes.normal;
    const colors = []; // Color the terrain based on height
    for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i) + ox, z = pos.getZ(i) + oz; // world position
        const y = terrainY(x, z);
        pos.setY(i, y);
        // normals from the height function instead of computeVertexNormals(),
        // so the lighting doesn't show a seam where two chunks meet
        normal.setXYZ(i, terrainY(x - cell, z) - terrainY(x + cell, z), 2 * cell, terrainY(x, z - cell) - terrainY(x, z + cell));
        const color = noise.color(x, y / heightScale, z); // Normalize height to [0, 1]
        colors.push(color.r, color.g, color.b);
    }
    geometry.normalizeNormals();
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));

    const chunk = new THREE.Group();
    const terrain = new THREE.Mesh(geometry, terrainMaterial);
    terrain.position.set(ox, 0, oz);
    chunk.add(terrain);

    // Shrubs: gather every placement, then build them with a handful of instanced draws
    const placementsByVariant = Array.from({ length: getVariants() }, () => []);
    for (let i = 0; i < numShrubs; i++) {
        const x = shrubbery._random() * chunkSize - half + ox;
        const z = shrubbery._random() * chunkSize - half + oz;
        const variant = Math.floor(shrubbery._random() * getVariants());
        placementsByVariant[variant].push({
            x, y: groundHeight(x, z), z,
            yaw: shrubbery._random() * Math.PI * 2,
            scale: shrubbery._random() * 0.5 + 0.75,
        });
    }
    placementsByVariant.forEach((list, variant) => loadShrubbery(chunk, variant, list, half));

    scene.add(chunk);
    return chunk;
}

// Builds missing chunks around (px, pz), at most maxBuilds of them, and removes far-away ones
function updateChunks(px, pz, maxBuilds) {
    const ccx = Math.round(px / chunkSize), ccz = Math.round(pz / chunkSize);
    for (let dz = -VIEW; dz <= VIEW && maxBuilds > 0; dz++) {
        for (let dx = -VIEW; dx <= VIEW && maxBuilds > 0; dx++) {
            const key = `${ccx + dx},${ccz + dz}`;
            if (!chunks.has(key)) {
                chunks.set(key, buildChunk(ccx + dx, ccz + dz));
                maxBuilds--;
            }
        }
    }
    // one ring of slack, so driving back and forth over a border doesn't rebuild chunks
    for (const [key, chunk] of chunks) {
        const [cx, cz] = key.split(',').map(Number);
        if (Math.abs(cx - ccx) > VIEW + 1 || Math.abs(cz - ccz) > VIEW + 1) {
            scene.remove(chunk);
            chunk.children[0].geometry.dispose();
            chunk.traverse((o) => { if (o.isInstancedMesh) o.dispose(); });
            chunks.delete(key);
        }
    }
}

updateChunks(0, 0, Infinity); // build the starting area all at once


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
const TURN_RATE = .1; // rad/s
const FRICTION = 0.5;  // fraction of speed kept after 1 second

let speed = 0;

const UP = new THREE.Vector3(0, 1, 0);

let heading = 0; // yaw, tracked separately from the tilt
const yawQ = new THREE.Quaternion();
const tiltQ = new THREE.Quaternion();
const targetQ = new THREE.Quaternion();
const boxCenter = new THREE.Vector3();
const forward = new THREE.Vector3();
const avgNormal = new THREE.Vector3();
const tmpNormal = new THREE.Vector3();
const cameraOffset = new THREE.Vector3();

const timer = new THREE.Timer();
let car = null; // looked up once; getObjectByName walks the whole scene


const hudCanvas = document.createElement('canvas');
hudCanvas.width = width;
hudCanvas.height = height;
hudCanvas.style = 'position: absolute; top: 0; left: 0; pointer-events: none; z-index: 1000;';
const hudCtx = hudCanvas.getContext('2d');

const centerX = hudCanvas.width / 2;
const centerY = hudCanvas.height - 100 - 50;

const maxSpeed = 100; // km/h, for the speedometer scale

document.body.appendChild(hudCanvas);

renderer.setAnimationLoop((timestamp) => {
    timer.update(timestamp);
    const delta = timer.getDelta();

    if (!car) car = scene.getObjectByName('Car');
    if (car) {
        // find the wheels once
        if (wheelMeshes === null) {
            wheelMeshes = [];
            car.traverse((c) => { if (isWheelMesh(c)) wheelMeshes.push(c); });
        }

        // throttle / brake
        if (keyPress['w'] || keyPress['arrowup']) speed += ACCEL * delta;
        if (keyPress['s'] || keyPress['arrowdown']) speed -= ACCEL * delta;

        if (keyPress['Shift']) {
            speed *= Math.pow(FRICTION, (delta/1.6));
        } else {
            speed *= Math.pow(FRICTION, delta);
        }


        // steering: scales with speed but is capped, so it works at low speed
        // and doesn't spin the car at high speed (reverses when backing up)
        const steer = TURN_RATE * THREE.MathUtils.clamp(speed / 10, -1, 1);
        if (keyPress['a'] || keyPress['arrowleft']) heading += steer * delta;
        if (keyPress['d'] || keyPress['arrowright']) heading -= steer * delta;

        // move horizontally along the heading (yaw only, no tilt)
        forward.set(Math.sin(heading), 0, Math.cos(heading));
        car.position.addScaledVector(forward, speed * delta);

        // load terrain around the car (one new chunk per frame, to avoid stutter)
        updateChunks(car.position.x, car.position.z, 1);

        // average terrain normal under the wheels
        avgNormal.set(0, 0, 0);
        for (const box of getWheelBoxes(car)) {
            box.getCenter(boxCenter);
            avgNormal.add(terrainNormal(boxCenter.x, boxCenter.z, tmpNormal));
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
        cameraOffset.set(0, 5, -20).applyAxisAngle(UP, heading);
        camera.position.copy(car.position).add(cameraOffset);
        // never let the camera dip below the ground
        camera.position.y = Math.max(camera.position.y, groundHeight(camera.position.x, camera.position.z) + 2);
        camera.lookAt(car.position);
    }
    renderer.render(scene, camera);

    //draw HUD
    hudCtx.beginPath();
    hudCtx.arc(centerX, centerY, 100, 0, 2 * Math.PI, false);
    hudCtx.fillStyle = 'rgba(255, 255, 255, 0.1)';
    hudCtx.fill();
    hudCtx.lineWidth = 5;
    hudCtx.strokeStyle = '#000000';
    hudCtx.stroke();

    let needleAngle = (speed / maxSpeed) * Math.PI;

    needleAngle = Math.PI - needleAngle;

    const needleLength = 75;
    const needleX = centerX + needleLength * Math.cos(needleAngle);
    const needleY = centerY - needleLength * Math.sin(needleAngle);

    hudCtx.beginPath();
    hudCtx.moveTo(centerX, centerY);
    hudCtx.lineTo(needleX, needleY);
    hudCtx.lineWidth = 3;
    hudCtx.strokeStyle = '#FF0000';
    hudCtx.stroke();

    hudCtx.font = '20px Arial';
    hudCtx.fillStyle = '#000000';

    // center text below the speedometer
    const text = `${Math.abs(speed.toFixed(0))} km/h`;
    const textWidth = hudCtx.measureText(text).width;
    hudCtx.fillText(`${Math.abs(speed.toFixed(0))} km/h`, centerX - textWidth / 2, centerY + 40);


    const n = 10;
    for (let i = 0; i <= n; i++) {
        const tickAngle = Math.PI - (i / n) * Math.PI;
        const tickLength = 10;
        const tickX1 = centerX + (100 - tickLength) * Math.cos(tickAngle);
        const tickY1 = centerY - (100 - tickLength) * Math.sin(tickAngle);
        const tickX2 = centerX + 100 * Math.cos(tickAngle);
        const tickY2 = centerY - 100 * Math.sin(tickAngle);

        hudCtx.beginPath();
        hudCtx.moveTo(tickX1, tickY1);
        hudCtx.lineTo(tickX2, tickY2);
        hudCtx.lineWidth = 2;
        hudCtx.strokeStyle = '#000000';
        hudCtx.stroke();

        // draw speed labels
        const labelSpeed = (i / n) * maxSpeed;
        const labelText = `${labelSpeed.toFixed(0)}`;
        const labelWidth = hudCtx.measureText(labelText).width;
        const labelX = centerX + (100 + 15) * Math.cos(tickAngle) - labelWidth / 2;
        const labelY = centerY - (100 + 15) * Math.sin(tickAngle) + 5;

        hudCtx.fillText(labelText, labelX, labelY);
    }

});