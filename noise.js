class Noise {
    seed = 0;

    _random = this._sfc32(this.seed, this.seed, this.seed, this.seed);

    permutations = Array.from({length: 512}, () => Math.floor(this._random() * 256));


    constructor (seed) {
        this.seed = seed;
    }

    getSeed() {
        return this.seed;
    }

    setSeed(seed) {
        this.seed = seed;
    }

    noise(x, y) {
        // Mimicing the geography of the American southwest, the noise function generates valleys, buttes, and mesas.
        let ridged = Math.abs(Math.min(Math.pow(this._ridgedMultifractal(x, y) * 2, 16), 10));
        let added = 0;
        for (let i = 0; i < 3; i++) {
            added += (this._warpedPerlin(x * (i + 1), y * (i + 1)) * (0.5 / (i + 1)) + 0.5);
        }
        if (Math.abs(x) < 1) {
            ridged = 0;
            added *= Math.abs(x)+0.01;
        }
        return ridged > 1 ? ridged : 0 +  1.5 * (added);
    }

    onRidge(x,y) {
        return  Math.min(Math.pow(this._ridgedMultifractal(x, y) * 2, 16), 10) > 1;
    }

    _fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); }
    _lerp(a, b, t) { return a + t * (b - a); }
    _sfc32(a, b, c, d) {
        return function() {
        a |= 0; b |= 0; c |= 0; d |= 0; 
        var t = (a + b | 0) + d | 0;
        d = d + 1 | 0;
        a = b ^ b >>> 9;
        b = c + (c << 3) | 0;
        c = c << 21 | c >>> 11;
        c = c + t | 0;
        return (t >>> 0) / 4294967296;
        }
    }

    _warpedPerlin(x, y) {
        const warpFactor = 0.5; // Adjust this factor to control the amount of warping
        const warpX = this._perlin(x * 0.1, y * 0.1) * warpFactor;
        const warpY = this._perlin(x * 0.1 + 100, y * 0.1 + 100) * warpFactor;
        return this._perlin(x + warpX, y + warpY);
    }
    
    _perlin(x,y) {
        const X = Math.floor(x) & 255, Y = Math.floor(y) & 255;
        x -= Math.floor(x); y -= Math.floor(y);
        const u = this._fade(x), v = this._fade(y);
        const A = this.permutations[X] + Y, B = this.permutations[X + 1] + Y;
        const grad = (h, dx, dy) => ((h & 1) ? -dx : dx) + ((h & 2) ? -dy : dy);
        return this._lerp(
            this._lerp(grad(this.permutations[A], x, y),     grad(this.permutations[B], x-1, y),   u),
            this._lerp(grad(this.permutations[A+1], x, y-1), grad(this.permutations[B+1], x-1, y-1), u),
            v
        );
    }


    // From https://amanpriyanshu.github.io/The-Mountains-of-Madness/
    _ridgeFunction(noiseValue, offset) {
        // Core ridged transformation: r = offset - |noise|
        const ridged = offset - Math.abs(noiseValue);
        const sharpened = ridged * ridged;
        
        // Invert to create upward-pointing ridges instead of downward valleys
        return Math.max(0, 1.0 - sharpened);
    }

    _ridgedMultifractal(x, y) {
        let result = 0;
        let baseScale = 2.0; // Base scale for the noise function
        let frequency = 1 / baseScale;
        let amplitude = 1;
        let weight = 1; // Multifractal weighting
        let octaves = 6;
        let offset = 1.4; // Ridge offset to control ridge sharpness
        let lacunarity = 2.0; // Frequency multiplier for each octave
        let gain = 0.5; // Amplitude multiplier for each octave
        
        for (let i = 0; i < octaves; i++) {
            // Sample noise at current octave
            const noiseValue = this._perlin(x * frequency, y * frequency);
            
            // Apply ridged transformation
            let ridgedValue = this._ridgeFunction(noiseValue, offset);
            
            // Apply multifractal weighting (previous octave influences current)
            ridgedValue *= weight;
            
            // Add to result with amplitude scaling
            result += ridgedValue * amplitude;
            
            // Multifractal spectral weight accumulation
            weight = Math.min(1.0, Math.max(0.0, ridgedValue * 1.5));
            // Clamp weight to prevent runaway amplification in later octaves
            weight = Math.pow(weight, 0.8);
            
            // Scale frequency and amplitude for next octave
            frequency *= lacunarity;
            amplitude *= gain;
        }
        
        return result;
    }

    color(x, y, z) {
        let color = { r: 0, g: 0, b: 0 };
        // Determine the base color based on the z value
        if (Math.abs(z) < 0.1) color = { r: 0, g: 0, b: 0 }; //Asphalt road
        if (z < 1.5) color = { r: 190 / 255, g: 121 / 255, b: 69 / 255 }; //Brown dirt
        else color = { r: 148 / 255, g: 65 / 255, b: 52 / 255 }; //monument valley red rock
        // vary color slightly based on x and y to avoid uniformity
        const variation = (this._perlin(x * 0.1, y * 0.1) + 1) / 2 * 0.5;
        color.r = Math.min(1, Math.max(0, color.r + variation));
        color.g = Math.min(1, Math.max(0, color.g + variation));
        color.b = Math.min(1, Math.max(0, color.b + variation));
        return color;
    }
}

