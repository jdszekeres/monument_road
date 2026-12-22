import { xScale, yScale, zScale } from './config.js';

function drawSpeedometer(hudCanvas, hudCtx, speed) {
    //draw HUD

    speed = speed * 0.6213712; //convert kph to mph for the speedometer
    const maxSpeed = 65; // mph, for the speedometer scale

    const centerX = hudCanvas.width / 2 + 100 + 25;
    const centerY = hudCanvas.height - 100 - 50;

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
    const text = `${Math.abs(speed.toFixed(0))} mph`;
    const textWidth = hudCtx.measureText(text).width;
    hudCtx.fillText(text, centerX - textWidth / 2, centerY + 40);


    const n = 65 / 5;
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
}



function marchingSquares(grid, levels) {
    const rows = grid.length;
    const cols = grid[0].length;
    const segments = [];

    for (let i = 0; i < rows - 1; i++) {
        for (let j = 0; j < cols - 1; j++) {
            const tl = grid[i][j];
            const tr = grid[i][j + 1];
            const bl = grid[i + 1][j];
            const br = grid[i + 1][j + 1];
            if (isNaN(tl) || isNaN(tr) || isNaN(bl) || isNaN(br)) continue;

            const lo = Math.min(tl, tr, bl, br);
            const hi = Math.max(tl, tr, bl, br);

            for (const level of levels) {
                // Skip levels that don't cross this cell (all corners above or all below).
                if (level <= lo || level > hi) continue;

                // Point where the level crosses the edge from corner a to corner b.
                const cross = (ia, ja, va, ib, jb, vb) => {
                    const t = (level - va) / (vb - va);
                    return [ia + (ib - ia) * t, ja + (jb - ja) * t];
                };
                const top    = () => cross(i,     j,     tl, i,     j + 1, tr);
                const right  = () => cross(i,     j + 1, tr, i + 1, j + 1, br);
                const bottom = () => cross(i + 1, j,     bl, i + 1, j + 1, br);
                const left   = () => cross(i,     j,     tl, i + 1, j,     bl);

                const caseIndex = ((tl >= level) << 3) | ((tr >= level) << 2) |
                                  ((br >= level) << 1) | (bl >= level);

                switch (caseIndex) {
                    case 1: case 14: segments.push([left(), bottom()]); break;
                    case 2: case 13: segments.push([bottom(), right()]); break;
                    case 3: case 12: segments.push([left(), right()]); break;
                    case 4: case 11: segments.push([top(), right()]); break;
                    case 6: case 9:  segments.push([top(), bottom()]); break;
                    case 7: case 8:  segments.push([left(), top()]); break;
                    case 5: case 10: {
                        // Saddle: two separate segments. Use the cell's average to
                        // decide which pair of corners is connected.
                        const centerAbove = (tl + tr + bl + br) / 4 >= level;
                        if ((caseIndex === 5) === centerAbove) {
                            segments.push([left(), top()], [bottom(), right()]);
                        } else {
                            segments.push([top(), right()], [left(), bottom()]);
                        }
                        break;
                    }
                }
            }
        }
    }
    return segments;
}


function drawMiniMap(hudCanvas, hudCtx, carPos, heading, noise, distance) {
    const centerX = hudCanvas.width / 2 - 100 - 25;
    const centerY = hudCanvas.height - 100 - 50;

    // Draw the mini map
    hudCtx.beginPath();
    hudCtx.arc(centerX, centerY, 100, 0, 2 * Math.PI, false);
    hudCtx.fillStyle = 'rgba(255, 255, 255, 0.0)';
    hudCtx.fill();
    hudCtx.lineWidth = 5;
    hudCtx.strokeStyle = '#000000';
    hudCtx.stroke();


    const mapScale = 25; // Scale down the world coordinates for the mini map
    const step = 2;

    const marchingGrid = [];

    for (let px = -100; px < 100; px += step) {
        const row = [];
        for (let py = -100; py < 100; py += step) {
            if (px * px + py * py > 100 * 100) {
                row.push(NaN);
                continue;
            };
            // screen right = world -x and screen up = world +z, matching the chase camera at heading 0
            const x = xScale(carPos.x - px * mapScale);
            const y = yScale(carPos.z - py * mapScale);
            const z = zScale(noise.noise(x, y));
            const color = noise.color(
                x,
                y,
                z
            );
            hudCtx.fillStyle = `rgba(${Math.floor(color.r * 255)}, ${Math.floor(color.g * 255)}, ${Math.floor(color.b * 255)}, 1)`;
            hudCtx.fillRect(centerX + px, centerY + py, step, step);
            row.push(z);

        }
        marchingGrid.push(row);
    }

    const levels = Array.from({ length: 50 }, (_, i) => 300 + i * 25);
    const contours = marchingSquares(marchingGrid, levels);

    // Grid index -> canvas pixel. Row i came from px, column j from py, and each
    // sample was filled as a step x step square starting at (centerX + px, centerY + py).
    const toCanvasX = i => centerX - 100 + i * step + step / 2;
    const toCanvasY = j => centerY - 100 + j * step + step / 2;

    hudCtx.strokeStyle = 'rgba(0, 0, 0, 0.5)';
    hudCtx.lineWidth = 1;
    hudCtx.beginPath();                      // one path for every segment, one stroke
    for (const [[i1, j1], [i2, j2]] of contours) {
        hudCtx.moveTo(toCanvasX(i1), toCanvasY(j1));
        hudCtx.lineTo(toCanvasX(i2), toCanvasY(j2));
    }
    hudCtx.stroke();


    // the road (world x = 0) is narrower than a map sample, so draw it as a line
    const roadX = carPos.x / mapScale;
    if (Math.abs(roadX) < 100) {
        const roadHalfLength = Math.sqrt(100 * 100 - roadX * roadX);
        hudCtx.fillStyle = '#3c3a3a';
        hudCtx.fillRect(centerX + roadX - 1, centerY - roadHalfLength, 2, roadHalfLength * 2);
    }

    //draw the car as a triangle in the center of the mini map
    const carSize = 15;
    const carAngle = -(heading + Math.PI / 2);
    hudCtx.beginPath();
    hudCtx.moveTo(centerX + carSize * Math.cos(carAngle), centerY + carSize * Math.sin(carAngle));
    hudCtx.lineTo(centerX + carSize * 0.3 * Math.cos(carAngle + (2 * Math.PI) / 3), centerY + carSize * 0.3 * Math.sin(carAngle + (2 * Math.PI) / 3));
    hudCtx.lineTo(centerX + carSize * 0.3 * Math.cos(carAngle - (2 * Math.PI) / 3), centerY + carSize * 0.3 * Math.sin(carAngle - (2 * Math.PI) / 3));
    hudCtx.closePath();
    hudCtx.fillStyle = '#FF0000';
    hudCtx.fill();
    


    hudCtx.font = '20px Arial';
    hudCtx.fillStyle = '#000000';

    const text = `${(distance * 0.621371).toFixed(2)} miles`;
    const textWidth = hudCtx.measureText(text).width;
    hudCtx.fillText(text, centerX - textWidth / 2, centerY + 30);

    const feet = zScale(noise.noise(xScale(carPos.x), yScale(carPos.z))) + 5564; // add 5564 feet to account for the elevation of Monument Valley
    const heightText = `${feet.toFixed(0)} ft • ${((((-heading * 180) / Math.PI) % 360 + 360) % 360).toFixed(0)}°`;
    const heightTextWidth = hudCtx.measureText(heightText).width;
    hudCtx.fillText(heightText, centerX - heightTextWidth / 2, centerY + 50);
}
export { drawSpeedometer, drawMiniMap, marchingSquares };