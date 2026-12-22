import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const variants = [
    "public/shrubbery/peony_GLB.glb", //from https://www.cgtrader.com/items/6171207/download-page
    "public/shrubbery/Tree+1.glb", // https://www.cgtrader.com/items/4485902/download-page
    "public/shrubbery/Rock001_LOD2.glb" // from https://www.cgtrader.com/items/3975005/download-page
];

const CHUNKS = 8; // world is split into CHUNKS x CHUNKS cells so off-screen shrubs get frustum-culled

const loader = new GLTFLoader();
const cache = new Map(); // variant -> Promise<gltf>, so each file is fetched/parsed once

function loadVariant(variant) {
    if (!cache.has(variant)) cache.set(variant, loader.loadAsync(variants[variant]));
    return cache.get(variant);
}

/**
 * Place many shrubs of one variant using instancing.
 * placements: [{ x, y, z, yaw, scale }]  (y = ground height at x,z; scale is a number)
 * half: half the world width, used to bucket shrubs into chunks
 */
async function loadShrubbery(scene, variant, placements, half) {
    const gltf = await loadVariant(variant);
    const root = gltf.scene;

    // Normalise the root so mesh.matrixWorld is relative to the model origin
    root.position.set(0, 0, 0);
    root.rotation.set(0, 0, 0);
    root.scale.set(1, 1, 1);
    root.updateMatrixWorld(true);

    // Same ground adjustment as before: lift by the model's height (scales linearly)
    const box = new THREE.Box3().setFromObject(root);
    const baseLift = 0;

    const parts = [];
    root.traverse((c) => {
        if (c.isMesh) parts.push({ geometry: c.geometry, material: c.material, matrix: c.matrixWorld.clone() });
    });

    // Bucket placements into chunks
    const chunkSize = (half * 2) / CHUNKS;
    const buckets = new Map();
    for (const p of placements) {
        const cx = THREE.MathUtils.clamp(Math.floor((p.x + half) / chunkSize), 0, CHUNKS - 1);
        const cz = THREE.MathUtils.clamp(Math.floor((p.z + half) / chunkSize), 0, CHUNKS - 1);
        const key = cx * CHUNKS + cz;
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(p);
    }

    const instMatrix = new THREE.Matrix4();
    const finalMatrix = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const UP = new THREE.Vector3(0, 1, 0);

    for (const list of buckets.values()) {
        for (const part of parts) {
            const mesh = new THREE.InstancedMesh(part.geometry, part.material, list.length);
            for (let i = 0; i < list.length; i++) {
                const p = list[i];
                pos.set(p.x, p.y + baseLift * p.scale, p.z);
                quat.setFromAxisAngle(UP, p.yaw);
                scl.setScalar(p.scale);
                instMatrix.compose(pos, quat, scl);
                finalMatrix.multiplyMatrices(instMatrix, part.matrix);
                mesh.setMatrixAt(i, finalMatrix);
            }
            mesh.instanceMatrix.needsUpdate = true;
            mesh.computeBoundingSphere(); // lets the chunk be frustum-culled
            mesh.name = 'Shrubbery';
            scene.add(mesh);
        }
    }
}

function getVariants() {
    return variants.length;
}

export { loadShrubbery, getVariants };