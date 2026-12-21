import { xScale, yScale, zScale } from './config.js';

function drawSpeedometer(hudCanvas, hudCtx, speed) {
    //draw HUD

    const maxSpeed = 100; // km/h, for the speedometer scale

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
    for (let px = -100; px < 100; px += step) {
        for (let py = -100; py < 100; py += step) {
            if (px * px + py * py > 100 * 100) continue;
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
        }
    }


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

    const text = `${distance.toFixed(2)} km`;
    const textWidth = hudCtx.measureText(text).width;
    hudCtx.fillText(`${distance.toFixed(2)} km`, centerX - textWidth / 2, centerY + 30);

    const heightText = `${zScale(noise.noise(xScale(carPos.x), yScale(carPos.z)) / 3.28).toFixed(0)} m • ${((((-heading * 180) / Math.PI) % 360 + 360) % 360).toFixed(0)}°`;
    const heightTextWidth = hudCtx.measureText(heightText).width;
    hudCtx.fillText(heightText, centerX - heightTextWidth / 2, centerY + 50);
}
export { drawSpeedometer, drawMiniMap };