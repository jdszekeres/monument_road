
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';


function isWheelMesh(obj) {
    if (!obj.isMesh) return false;
    const norm = (s) => (s || '').toLowerCase().replace(/[\s_]+/g, ' ');
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const names = [obj.name, obj.userData?.name, ...mats.map((m) => m?.name)];
    return names.some((n) => norm(n).includes('wheel'));
}

function loadCarModel(scene, modelPath, position, rotation, scale) {
    const loader = new GLTFLoader();
    loader.load(modelPath, function (gltf) {
        const car = gltf.scene;
        car.position.copy(position);
        car.rotation.set(rotation.x, rotation.y, rotation.z);
        car.scale.set(scale.x, scale.y, scale.z);
        gltf.scene.updateMatrixWorld(true); // ensure transforms are current
        gltf.scene.updateWorldMatrix(true, true);
        const box = new THREE.Box3().setFromObject(gltf.scene);
        car.position.y += (box.max.y - box.min.y); // Adjust position to sit on the ground
        car.userData.boundingBox = box; // Store bounding box in userData
        car.name = 'Car';
        car.traverse((child) => {
            if (child.isMesh) {
                child.castShadow = true;
                child.receiveShadow = true;
            }
        });
        scene.add(car);
    }, undefined, function (error) {
        console.error('An error happened while loading the car model:', error);
    });
}

function getWheelPositions(car) {
    const wheelPositions = [];
    car.traverse((child) => {
        if (isWheelMesh(child)) {
            const wheelWorldPosition = new THREE.Vector3();
            child.getWorldPosition(wheelWorldPosition);
            wheelPositions.push(wheelWorldPosition);
        }
    });
    return wheelPositions;
}

export { loadCarModel, getWheelPositions, isWheelMesh };