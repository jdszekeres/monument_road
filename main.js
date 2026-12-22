import * as THREE from 'three';

import { loadCarModel, isWheelMesh } from './car.js';
import { loadShrubbery, getVariants } from './shrubbery.js';
import { Noise } from './noise.js';
import { drawSpeedometer, drawMiniMap, marchingSquares } from './hud.js';
import { xScale, yScale, zScale } from './config.js';
import { music } from './music.js';


const searchParams = new URLSearchParams(window.location.search);
const seed=searchParams.get('seed') ? Number(searchParams.get('seed')) : Math.floor(Math.random() * 10000);
const shrubSeed=searchParams.get('shrubSeed') ? Number(searchParams.get('shrubSeed')) : Math.floor(Math.random() * 10000);

searchParams.set('seed', seed);
searchParams.set('shrubSeed', shrubSeed);
if (window.location.search !== '?' + searchParams.toString()) {
    location.search = searchParams.toString(); // update the URL so the user can bookmark it
}

window.width = window.innerWidth;
window.height = window.innerHeight;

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


const scene = new THREE.Scene();
scene.background = new THREE.Color(0x7EC0EE);
scene.fog = new THREE.Fog(0x7EC0EE, 1400, 2600); // hides the edge of the loaded terrain, which can be 2560 away

const camera = new THREE.PerspectiveCamera(45, window.width / window.height, 1, 20000);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); // 3x displays are very costly
renderer.setSize(window.width, window.height);
document.body.appendChild(renderer.domElement);

const noise = new Noise(seed);

const shrubbery = new Noise(shrubSeed); // separate seed for shrubbery placement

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
const VIEW = 2;                                 // chunks kept loaded in each direction around the car
const chunks = new Map();                       // "cx,cz" -> Group holding that chunk's terrain and shrubs

// height of a terrain vertex; every chunk samples the same world-space grid, so their edges line up
function terrainY(x, z) {
    return zScale(noise.noise(xScale(x), yScale(z)));
}

const bump = new THREE.TextureLoader().load('public/bump.jpg');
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
const shrubDensity = 0.0005; // shrubs per world unit^2
const numShrubs = Math.floor(area * shrubDensity); // per chunk

function buildChunk(cx, cz) {
    const ox = cx * chunkSize, oz = cz * chunkSize; // chunk centre in world space

    const geometry = new THREE.PlaneGeometry(chunkSize, chunkSize, segs - 1, segs - 1);
    geometry.rotateX(-Math.PI / 2);                 // lay it flat (XZ plane)

    const pos = geometry.attributes.position;
    const normal = geometry.attributes.normal;
    const colors = []; // Color the terrain based on height

    // sample each height once, with a one-vertex border so edge normals can see past the chunk
    const stride = segs + 2;
    const heights = new Float32Array(stride * stride);
    for (let r = 0; r < stride; r++) {
        for (let c = 0; c < stride; c++) {
            heights[r * stride + c] = terrainY(ox - half + (c - 1) * cell, oz - half + (r - 1) * cell);
        }
    }

    for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i) + ox, z = pos.getZ(i) + oz; // world position
        const h = (Math.floor(i / segs) + 1) * stride + (i % segs) + 1; // this vertex in heights
        const y = heights[h];
        pos.setY(i, y);
        // normals from the height function instead of computeVertexNormals(),
        // so the lighting doesn't show a seam where two chunks meet
        normal.setXYZ(i, heights[h - 1] - heights[h + 1], 2 * cell, heights[h - stride] - heights[h + stride]);
        const color = noise.color(xScale(x), yScale(z), y); // noise-space x/z, world height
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
        if (noise.onRoad(xScale(x)) || noise.onRidge(xScale(x), yScale(z))) continue; // keep the road and cliffs clear
        const variant = Math.floor(shrubbery._random() * getVariants());
        placementsByVariant[variant].push({
            x, y: groundHeight(x, z), z,
            yaw: shrubbery._random() * Math.PI * 2,
            scale: shrubbery._random() * 0.5 + 0.75,
        });
    }
    const shrubs = new THREE.Group();
    chunk.add(shrubs);
    placementsByVariant.forEach((list, variant) => loadShrubbery(shrubs, variant, list, half));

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
        const dist = Math.max(Math.abs(cx - ccx), Math.abs(cz - ccz)); // in chunks
        chunk.children[1].visible = dist <= 1; // shrubs further out are a few pixels but millions of triangles
        if (dist > VIEW + 1) {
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
loadCarModel(scene, 'public/zarooq+sand+racer.glb', new THREE.Vector3(0, carStartY, 0), new THREE.Euler(0, 0, 0), new THREE.Vector3(1, 1, 1));


let keyPress = {};

const normKey = (e) => (e.key.length === 1 ? e.key.toLowerCase() : e.key);
window.addEventListener('keydown', (e) => { keyPress[normKey(e)] = true; });
window.addEventListener('keyup',   (e) => { keyPress[normKey(e)] = false; });
// clear everything if the window loses focus, so keys can't stick on alt-tab
window.addEventListener('blur', () => { for (const k in keyPress) keyPress[k] = false; });

const ACCEL = 40;      // units/s^2
const TURN_RATE = 1; // rad/s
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
hudCanvas.width = window.width;
hudCanvas.height = window.height;
hudCanvas.style = 'position: absolute; top: 0; left: 0; pointer-events: none; z-index: 1000;';
const hudCtx = hudCanvas.getContext('2d');

let distanceTraveled = 0;


document.body.appendChild(hudCanvas);

let t = 0;
const audioCtx = new AudioContext();
const volumeControl = audioCtx.createGain();
volumeControl.gain.setValueAtTime(0.1, audioCtx.currentTime);
volumeControl.connect(audioCtx.destination);
const noteSamples = [
    [57, new URL('./public/Cherry NAF CG Samples/CG_BHAm_57_A.wav', import.meta.url)],
    [60, new URL('./public/Cherry NAF CG Samples/CG_BHAm_60_C.wav', import.meta.url)],
    [62, new URL('./public/Cherry NAF CG Samples/CG_BHAm_62_D.wav', import.meta.url)],
    [64, new URL('./public/Cherry NAF CG Samples/CG_BHAm_64_E.wav', import.meta.url)],
    [67, new URL('./public/Cherry NAF CG Samples/CG_BHAm_67_G.wav', import.meta.url)],
    [69, new URL('./public/Cherry NAF CG Samples/CG_BHAm_69_a.wav', import.meta.url)],
    [72, new URL('./public/Cherry NAF CG Samples/CG_SPAm_72_C.wav', import.meta.url)],
    [74, new URL('./public/Cherry NAF CG Samples/CG_SPAm_74_D.wav', import.meta.url)],
    [76, new URL('./public/Cherry NAF CG Samples/CG_SPAm_76_E.wav', import.meta.url)],
    [79, new URL('./public/Cherry NAF CG Samples/CG_SPAm_79_G.wav', import.meta.url)],
    [81, new URL('./public/Cherry NAF CG Samples/CG_SPAm_81_a.wav', import.meta.url)],
];
let loadedSamples = null;
let requestedMidi = null;
let activeVoice = null;

const samplesReady = Promise.all(noteSamples.map(async ([midi, url]) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Failed to load audio sample ${url.pathname}: ${response.status}`);
    const buffer = await audioCtx.decodeAudioData(await response.arrayBuffer());
    return { midi, buffer };
}));
samplesReady.then((samples) => {
    loadedSamples = samples;
    if (audioCtx.state === 'running' && requestedMidi !== null) playSample(requestedMidi);
}).catch((error) => console.error('Unable to load audio samples:', error));

function playSample(midi) {
    if (!loadedSamples || audioCtx.state !== 'running' || activeVoice?.midi === midi) return;

    const sample = loadedSamples.reduce((closest, candidate) =>
        Math.abs(candidate.midi - midi) < Math.abs(closest.midi - midi) ? candidate : closest
    );
    const now = audioCtx.currentTime;
    const source = audioCtx.createBufferSource();
    const gain = audioCtx.createGain();
    const voice = { midi, source, gain };

    source.buffer = sample.buffer;
    source.playbackRate.setValueAtTime(2 ** ((midi - sample.midi) / 12), now);
    source.connect(gain);
    gain.connect(volumeControl);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.4, now + 0.015);
    source.onended = () => {
        source.disconnect();
        gain.disconnect();
        if (activeVoice === voice) activeVoice = null;
    };

    if (activeVoice) {
        activeVoice.gain.gain.cancelScheduledValues(now);
        activeVoice.gain.gain.setValueAtTime(activeVoice.gain.gain.value, now);
        activeVoice.gain.gain.linearRampToValueAtTime(0, now + 0.03);
        activeVoice.source.stop(now + 0.03);
    }

    activeVoice = voice;
    source.start(now);
}

function playNoteForFrequency(frequency) {
    const midi = Math.round(69 + 12 * Math.log2(frequency / 440));
    if (midi === requestedMidi) return;
    requestedMidi = midi;
    playSample(midi);
}

renderer.setAnimationLoop((timestamp) => {
    timer.update(timestamp);
    const delta = timer.getDelta();

    playNoteForFrequency(music(t));
    t += delta;


    if (!car) car = scene.getObjectByName('Car');
    if (car) {
        // find the wheels once
        if (wheelMeshes === null) {
            wheelMeshes = [];
            car.traverse((c) => { if (isWheelMesh(c)) wheelMeshes.push(c); });
        }

        // throttle / brake
        if (keyPress['w'] || keyPress['ArrowUp']) speed += ACCEL * delta;
        if (keyPress['s'] || keyPress['ArrowDown']) speed -= ACCEL * delta;

        if (keyPress['Shift']) {
            speed *= Math.pow(FRICTION, (delta/1.6));
        } else {
            speed *= Math.pow(FRICTION, delta);
        }

        distanceTraveled += Math.abs(speed * delta);


        // steering: scales with speed but is capped, so it works at low speed
        // and doesn't spin the car at high speed (reverses when backing up)
        const steer = TURN_RATE * THREE.MathUtils.clamp(speed / 10, -1, 1);
        if (keyPress['a'] || keyPress['ArrowLeft']) heading += steer * delta;
        if (keyPress['d'] || keyPress['ArrowRight']) heading -= steer * delta;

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

        //decelrate car based on slope
        // Gravity accelerates the car downhill along its heading.
        speed += 9.81 * avgNormal.y * (avgNormal.x * forward.x + avgNormal.z * forward.z) * delta;

        // chase camera: follows yaw only, so it doesn't tilt with the car
        cameraOffset.set(0, 5, -(Math.max(20, Math.sqrt(Math.abs(speed)) * 5))).applyAxisAngle(UP, heading);
        camera.position.copy(car.position).add(cameraOffset);
        // never let the camera dip below the ground
        camera.position.y = Math.max(camera.position.y, groundHeight(camera.position.x, camera.position.z) + 2);
        camera.lookAt(car.position);

        hudCtx.clearRect(0, 0, hudCanvas.width, hudCanvas.height);

        drawSpeedometer(hudCanvas, hudCtx, speed);

        // Distance is [km/hr] * [s], so divide by 3600 to get km

        drawMiniMap(hudCanvas, hudCtx, car.position, heading, noise, distanceTraveled / 3600);
    }
    renderer.render(scene, camera);

    

});

document.addEventListener('resize', () => {
    window.width = window.innerWidth;
    window.height = window.innerHeight;

    camera.aspect = window.width / window.height;
    camera.updateProjectionMatrix();
    renderer.setSize(window.width, window.height);

});





(() => {
    // Hide the start screen when the page loads
    const startScreen = document.getElementById('start');
    const minimapBg = document.getElementById('minimap_bg');
    
    const ctx = minimapBg.getContext('2d');
    const width = window.innerWidth;
    const height = window.innerHeight;
    minimapBg.style.width = `${width}px`;
    minimapBg.style.height = `${height}px`;

    const grid = [];
    

    for (let i = -width / 2; i < width / 2; i ++) {
        const row = [];
        for (let j = -height / 2; j < height / 2; j ++) {
            const x = xScale((i + 1000) * 10);
            const y = yScale(j * 10);
            const h = zScale(noise.noise(x, y));
            const color = noise.color(x, y, h);
            ctx.fillStyle = `rgb(${Math.floor(color.r * 255)}, ${Math.floor(color.g * 255)}, ${Math.floor(color.b * 255)})`;
            ctx.fillRect(i + width / 2, j + height / 2, 1, 1);
            row.push(h);
        }
        grid.push(row);
    }

    const lines = marchingSquares(grid, Array.from({ length: 25 }, (_, i) => 300 + i * 50));
    const indexToX = (i) => (i - width / 2);
    const indexToY = (j) => (j - height / 2);
    for (const line of lines) {
        ctx.beginPath();
        ctx.moveTo(indexToX(line[0][0]) + width / 2, indexToY(line[0][1]) + height / 2);
        for (let i = 1; i < line.length; i++) {
            ctx.lineTo(indexToX(line[i][0]) + width / 2, indexToY(line[i][1]) + height / 2);
        }
        ctx.strokeStyle = 'black';
        ctx.lineWidth = 1;
        ctx.stroke();
    }

    
    const hideStartScreen = (e) => {
        audioCtx.resume().then(() => {
            if (requestedMidi !== null) playSample(requestedMidi);
        }).catch((error) => console.error('Unable to start audio:', error));
        startScreen.style.display = 'none';
        minimapBg.style.display = 'none';
    }
    document.getElementById('start_button').addEventListener('click', hideStartScreen);

})();