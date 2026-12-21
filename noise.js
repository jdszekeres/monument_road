class Noise {
    seed = 0;
    permutations = [];

    // All horizontal sizes are in noise units: 1 = 1000 world units (see config.js)
    roadHalfWidth = 0.012;
    valleyHalfWidth = 0.5;  // terrain is level at the road and reaches full relief this far out
    butteScale = 0.9;       // size and spacing of the buttes (bigger = larger, further apart)
    butteThreshold = .5;  // higher = fewer, smaller buttes

    _random = () => 0;

    constructor(seed = 0) {
        this.setSeed(seed);
    }

    getSeed() {
        return this.seed;
    }

    setSeed(seed) {
        // Build the permutation table here, after the seed is known. Class field
        // initialisers run before the constructor body, so building it there
        // always used seed 0, and setSeed() never changed the terrain.
        this.seed = seed;
        this._random = this._sfc32(0x9E3779B9, 0x243F6A88, 0xB7E15162, seed | 0);
        for (let i = 0; i < 15; i++) this._random(); // sfc32 needs a few calls to mix its state

        // A real permutation of 0..255 (shuffled), repeated once so lookups up to 511 work.
        const p = Array.from({ length: 256 }, (_, i) => i);
        for (let i = 255; i > 0; i--) {
            const j = Math.floor(this._random() * (i + 1));
            [p[i], p[j]] = [p[j], p[i]];
        }
        this.permutations = p.concat(p);
    }

    noise(x, y) {
        // Mimicking the geography of the American southwest: rolling desert floor and
        const BASE_LEVEL = 4.5;
        const BASE_RELIEF = 0.6;
        const OCTAVES = 6;              // finest is ~30 world units; the mesh (10 per cell) can't show smaller

        let base = 0, amp = BASE_RELIEF, freq = 1;
        for (let i = 0; i < OCTAVES; i++) {
            // Offset each octave so their lattices don't all line up at the origin.
            base += this._perlin(x * freq + i * 31.7, y * freq + i * 17.3) * amp;
            amp *= 0.45;
            freq *= 2;
        }

        // Blend down to the road, which only rises and falls gently along its length.
        const road = this._perlin(0.5, y * 0.4) * 0.3;
        const valleyT = this._smoothstep(this.roadHalfWidth, this.valleyHalfWidth, Math.abs(x));
        const ground = this._lerp(road, base, valleyT);

        // Blend up to a level cap instead of adding height, so the tops stay flat.
        const cap = 2.8 + this._perlin(x * 0.35 + 50.3, y * 0.35 + 80.9) * 1.2;
        return BASE_LEVEL + this._lerp(ground, cap, this._butte(x, y));
    }

    // How much of a butte is at (x, y): 0 = desert floor, 1 = flat top. noise() and
    // onRidge() both use this, so they always agree on where the buttes are.
    _butte(x, y) {
        const SCREE = 0.13, CLIFF = 0.05;   // widths of the two slopes, in noise value
        const SCREE_HEIGHT = 0.3;           // fraction of the height below the cliff

        const u = x / this.butteScale, v = y / this.butteScale;
        const n = this._perlin(u + 13.7, v + 41.3)
            + this._perlin(u * 3 + 7.1, v * 3 + 3.9) * 0.2     // ragged outline
            + this._perlin(u * 9 + 5.3, v * 9 + 9.7) * 0.06;   // gullies in the walls

        // Shrink buttes away near the road instead of slicing them off in a straight wall.
        const clearing = 1 - this._smoothstep(0.1, this.valleyHalfWidth, Math.abs(x));
        const e = n - this.butteThreshold - clearing;
        return SCREE_HEIGHT * this._smoothstep(0, SCREE, e)
            + (1 - SCREE_HEIGHT) * this._smoothstep(SCREE, SCREE + CLIFF, e);
    }

    onRidge(x, y) {
        return this._butte(x, y) > 0.1;
    }

    onRoad(x, y) {
        // Generate a network of roads based on when perlin noise is below a threshold.
        const xWarp = this._perlin(x * 0.5 + 100.3, 0) * 0.5 + this._perlin(x * 1.7 + 50.7, 0) * 0.3;
        const yWarp = this._perlin(y * 0.3 + 200.1, 0) * 0.5 + this._perlin(y * 1.3 + 150.7, 0) * 0.3;
        const val = this._perlin(xWarp * 0.5 + 100.3, yWarp * 0.5 + 100.3) * 0.5 + this._perlin(xWarp * 1.7 + 50.7, yWarp * 1.7 + 50.7) * 0.3;
        return Math.abs(val) < this.roadHalfWidth || (Math.abs(val) < this.valleyHalfWidth && Math.abs(x) < 0.1);
    }

    _smoothstep(edge0, edge1, v) {
        const t = Math.min(Math.max((v - edge0) / (edge1 - edge0), 0), 1);
        return t * t * (3 - 2 * t);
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


    color(x, y, z) {
        let color;
        if (this.onRoad(x, y)) color = { r: 30 / 255, g: 29 / 255, b: 28 / 255 }; //Asphalt road
        else if (!this.onRidge(x, y)) color = { r: 200 / 255, g: 125 / 255, b: 75 / 255 }; //Brown dirt
        else {
            color = { r: 175 / 255, g: 78 / 255, b: 52 / 255 }; //monument valley red rock
            const strata = 1 + 0.15 * Math.sin(z * 0.12) + 0.08 * Math.sin(z * 0.31); // level rock layers
            color.r *= strata;
            color.g *= strata;
            color.b *= strata;
        }
        // vary brightness slightly based on x and y to avoid uniformity
        const variation = 1 + this._perlin(x * 3, y * 3) * 0.15 + this._perlin(x * 17, y * 17) * 0.1;
        color.r = Math.min(1, color.r * variation);
        color.g = Math.min(1, color.g * variation);
        color.b = Math.min(1, color.b * variation);
        return color;
    }
}


export { Noise };