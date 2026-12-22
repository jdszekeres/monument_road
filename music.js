import { Noise } from './noise.js';

const generator = new Noise(Math.random() * 1000);

const generateNoise = (x, y) => {
    // Keep the signal centered around zero for predictable pitch mapping.
    let total = 0;
    let frequency = 1;
    let amplitude = 1;
    let maxValue = 0;
    for (let i = 0; i < 6; i++) {
        total += generator._perlin(x * frequency, y * frequency) * amplitude;
        maxValue += amplitude;
        amplitude *= 0.5;
        frequency *= 2;
    }
    return total / maxValue;
}

function music(time) {
    const minMidiNote = 57;
    const maxMidiNote = 81;
    const noiseValue = Math.min(1, Math.max(-1, generateNoise(time * 0.03, time * 0.013 + 41.3) * 2.5));
    const midiNote = Math.round(minMidiNote + ((noiseValue + 1) / 2) * (maxMidiNote - minMidiNote));
    return 440 * Math.pow(2, (midiNote - 69) / 12);
}

export { music };

