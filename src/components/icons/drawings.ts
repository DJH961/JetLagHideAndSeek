/**
 * The app's own icons, after the rules of the show: solid, one colour, on a
 * view box of 100. Class `c` cuts through to what is behind; `s` draws a line,
 * see `globals.css`.
 */
const pin = (x: number, y: number, r: number, hole = true) =>
    `<path d="M${x} ${y + 2.15 * r}C${x - 0.3 * r} ${y + 1.4 * r} ${x - r} ${y + 0.8 * r} ${x - r} ${y}A${r} ${r} 0 1 1 ${x + r} ${y}C${x + r} ${y + 0.8 * r} ${x + 0.3 * r} ${y + 1.4 * r} ${x} ${y + 2.15 * r}Z"/>${hole ? `<circle class="c" cx="${x}" cy="${y}" r="${r * 0.4}"/>` : ""}`;
const wave = (y: number, x = 18, w = 64) =>
    `<path class="s" d="M${x} ${y}q${w / 8} -9 ${w / 4} 0t${w / 4} 0t${w / 4} 0t${w / 4} 0"/>`;
const fir = (x: number, y: number, h: number) =>
    `<path d="M${x} ${y}l${h * 0.24} ${h * 0.36}h${-h * 0.11}l${h * 0.2} ${h * 0.3}h${-h * 0.25}v${h * 0.2}h${-h * 0.16}v${-h * 0.2}h${-h * 0.25}l${h * 0.2} ${-h * 0.3}h${-h * 0.11}z"/>`;
const train = `<rect x="27" y="17" width="46" height="50" rx="11"/><rect class="c" x="35" y="28" width="30" height="16" rx="3"/><circle class="c" cx="38" cy="56" r="4"/><circle class="c" cx="62" cy="56" r="4"/><path class="s" d="M36 72l-8 12M64 72l8 12M33 78h34"/>`;
const region = `<path class="s" d="M20 32l12 5 8-12 12-6 10 4 14-3-4 14 6 10-12 6-2 12-14 2-4 14-10 4-4-14-10-6 4-12-8-8z"/>`;
const text = (t: string | number, x: number, y: number, size = 30, cls = "") =>
    `<text x="${x}" y="${y}" font-size="${size}" class="t ${cls}">${t}</text>`;
const level = (n: number) =>
    `<g transform="translate(-3 -3)">${region}</g><circle class="c" cx="75" cy="73" r="17"/>${text(n, 75, 84, 32)}`;
const person = (x: number, y: number, k = 1) =>
    `<circle cx="${x}" cy="${y}" r="${12 * k}"/><path d="M${x - 22 * k} ${y + 38 * k}c0-${15 * k} ${8 * k}-${22 * k} ${22 * k}-${22 * k}s${22 * k} ${7 * k} ${22 * k} ${22 * k}z"/>`;
const block = (
    x: number,
    y: number,
    w: number,
    h: number,
    cols: number,
    rows: number,
) => {
    let s = `<rect x="${x}" y="${y}" width="${w}" height="${h}"/>`;
    const cw = w / (cols * 2 + 1),
        rh = h / (rows * 2 + 1);
    for (let i = 0; i < cols; i++)
        for (let j = 0; j < rows; j++)
            s += `<rect class="c" x="${x + cw * (2 * i + 1)}" y="${y + rh * (2 * j + 1)}" width="${cw}" height="${rh}"/>`;
    return s;
};
const thermo = (x: number, y0: number, y1: number, r: number) =>
    `<path class="s" d="M${x - r * 0.6} ${y1 - r}V${y0}a${r * 0.6} ${r * 0.6} 0 0 1 ${r * 1.2} 0V${y1 - r}a${r * 1.15} ${r * 1.15} 0 1 1 ${-r * 1.2} 0z"/><circle cx="${x}" cy="${y1}" r="${r * 0.55}"/><path class="s" d="M${x} ${y1}V${(y0 + y1) / 2 - 4}"/>`;
const cloud = (dx = 0, dy = 0) =>
    `<path d="M${30 + dx} ${64 + dy}a15 15 0 0 1-2-30a21 21 0 0 1 40-4a17 17 0 0 1 4 34z"/>`;

export const SUBJECTS = {
    /* categories */
    matching: `${pin(33, 32, 14)}${pin(67, 32, 14)}<path class="s" d="M38 78h26"/><circle class="s" cx="29" cy="78" r="7"/><circle cx="69" cy="78" r="9.5"/>`,
    measuring: [0, 90, 180, 270]
        .map(
            (a) =>
                `<g transform="rotate(${a} 50 50)"><path d="M50 12l15 17H55v10H45V29H35z"/></g>`,
        )
        .join(""),
    thermometer: thermo(50, 24, 70, 13),
    radar: `<circle cx="50" cy="52" r="7"/><path class="s w" d="M50 52V17M50 17a35 35 0 1 1-33 24M50 34a18 18 0 1 1-17 12"/>`,
    tentacles: `<path d="M40 88C58 74 62 58 54 44C49 35 38 34 34 41C31 47 36 52 41 50C44 58 33 63 25 56C15 47 19 25 38 19C62 12 84 32 84 60C84 72 81 81 77 88Z"/>${[
        [70, 78, 6],
        [73, 63, 6],
        [70, 48, 5.4],
        [61, 36, 4.6],
        [49, 28, 3.8],
        [37, 29, 3],
    ]
        .map(([x, y, r]) => `<circle class="c" cx="${x}" cy="${y}" r="${r}"/>`)
        .join("")}`,
    photo: `<path d="M18 34h15l6-10h22l6 10h15a5 5 0 0 1 5 5v35a5 5 0 0 1-5 5H18a5 5 0 0 1-5-5V39a5 5 0 0 1 5-5z"/><circle class="c" cx="50" cy="55" r="16"/><circle cx="50" cy="55" r="10"/><circle class="c" cx="77" cy="43" r="3"/>`,
    weather: `<path d="M34 12l5 11h-10zM12 24l12 3-7 7zM8 46l10-5v10zM56 21l-5 9-5-6z"/><path class="s" d="M24 48a13 13 0 0 1 20-14"/><path class="s w" d="M36 82a13 13 0 0 1-1-26a19 19 0 0 1 36-4a15 15 0 0 1 3 30z"/>`,

    /* subjects */
    airport: `<path d="M60 38h26l-4 14H64z"/><path d="M66 55h14v22H66zM70 28h6v8h-6z"/><path class="s" d="M16 82h70"/><g transform="rotate(-20 34 40)"><path d="M12 30h6l7 8h24c6 0 9 3 9 5s-3 4-9 4H20c-4 0-6-2-7-6z"/><path d="M30 40h11L30 61h-7z"/></g>`,
    div1: level(1),
    div2: level(2),
    div3: level(3),
    div4: level(4),
    region,
    mountain: `<path d="M8 76L37 28l17 27-13 21z"/><path d="M48 76l19-31 25 31z"/>`,
    landmass: `<path d="M14 84c6-12 20-17 36-17s30 5 36 17z"/><path class="s" d="M52 68c-1-14 1-24 7-34"/><path d="M59 35c-10-10-22-8-27 1 10-3 18-3 27-1zM59 35c-14-1-21 8-20 19 5-9 11-15 20-19zM59 35c-3-13 6-21 17-20-8 5-13 11-17 20zM59 35c11-8 23-4 26 6-9-5-17-7-26-6zM59 35c12 2 17 11 14 22-3-10-8-17-14-22z"/><circle cx="24" cy="46" r="8"/>`,
    line: train,
    stationName: `<g transform="translate(-9 -6) scale(.88)">${train}</g>${text("A", 79, 86, 34)}`,
    length: `<g transform="translate(9 -12) scale(.82)">${train}</g><path class="s w" d="M24 85h52"/><path d="M8 85l20-13v26zM92 85L72 72v26z"/>`,
    street: `<path d="M36 18h28l22 64H14z"/><path class="c" d="M47.500 24h5l1 13h-7zM46 45h8l1 14h-10zM44 67h12l1 15H43z"/>`,
    park: `${fir(38, 14, 70)}${fir(70, 12, 38)}<path class="s n" d="M60 64h26M56 74h34M66 64l-5 18M80 64l5 18"/>`,
    themepark: `<circle class="s" cx="50" cy="44" r="25"/><circle cx="50" cy="44" r="8"/>${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<circle cx="${50 + 25 * Math.sin((a * Math.PI) / 180)}" cy="${44 - 25 * Math.cos((a * Math.PI) / 180)}" r="7"/>`).join("")}<path class="s" d="M50 48L32 86M50 48l18 38M28 86h44"/>`,
    zoo: `<path d="M50 46c13 0 25 14 25 25 0 9-7 12-13 11-5-1-8-3-12-3s-7 2-12 3c-6 1-13-2-13-11 0-11 12-25 25-25z"/><ellipse cx="22" cy="46" rx="8" ry="11" transform="rotate(-22 22 46)"/><ellipse cx="39" cy="28" rx="8.500" ry="12"/><ellipse cx="61" cy="28" rx="8.500" ry="12"/><ellipse cx="78" cy="46" rx="8" ry="11" transform="rotate(22 78 46)"/>`,
    aquarium: `<path class="s w" d="M30 24a32 32 0 1 0 40 0"/><path class="s w" d="M26 21h48"/><path d="M30 56c8-10 22-11 31-1l10-8v18l-10-8c-9 9-23 9-31-1z"/><circle class="c" cx="40" cy="54" r="2.600"/>`,
    golf: `<path class="s" d="M44 70V16"/><path d="M46 14l32 13-32 13z"/><path class="s" d="M44 62c-18 0-30 5-30 12s14 12 34 12 38-5 38-12-14-11-28-12"/><circle cx="66" cy="72" r="5"/>`,
    museum: `<path d="M50 14l36 20v7H14v-7z"/><path d="M22 46h11v26H22zM44.500 46h11v26h-11zM67 46h11v26H67zM14 76h72v9H14z"/>`,
    cinema: `<circle cx="50" cy="50" r="35"/>${[0, 72, 144, 216, 288].map((a) => `<circle class="c" cx="${50 + 21 * Math.sin((a * Math.PI) / 180)}" cy="${50 - 21 * Math.cos((a * Math.PI) / 180)}" r="8"/>`).join("")}<circle class="c" cx="50" cy="50" r="4"/>`,
    hospital: `<path d="M33 16h34v68H33zM12 46h18v38H12zM70 46h18v38H70z"/><path class="c" d="M46 24h8v7h7v8h-7v7h-8v-7h-7v-8h7zM44 68h12v16H44zM17 54h8v7h-8zM17 67h8v7h-8zM75 54h8v7h-8zM75 67h8v7h-8zM39 53h7v8h-7zM54 53h7v8h-7z"/>`,
    library: `<path d="M12 28c14-5 26-4 35 3v50c-9-7-21-8-35-3z"/><path d="M53 31L74 16v48L53 81z"/><path d="M79 27l9 1v50c-12-4-20-4-29 1l20-13z"/>`,
    consulate: `<path d="M12 18h44v32H34L22 62V50H12z"/><path class="k" d="M48 38h42v34H80v13L68 72H48z"/>${text("A", 69, 66, 28, "cut")}<path class="sc" d="M34 24v5M22 30h24M41 30c-2 8-9 13-17 15M28 34c2 5 9 10 17 11"/>`,
    water: `${wave(32)}${wave(51)}${wave(70)}`,
    sealevel: `<g transform="translate(-6 0)">${wave(32, 16, 52)}${wave(51, 16, 52)}${wave(70, 16, 52)}</g><path d="M70 16h18v68H70z"/><path class="c" d="M70 26h9v4h-9zM70 38h6v4h-6zM70 50h9v4h-9zM70 62h6v4h-6zM70 73h9v4h-9z"/>`,
    city: `${block(12, 44, 22, 40, 2, 4)}<path d="M47 12h5l3 16H44z"/>${block(38, 28, 24, 56, 2, 6)}${block(66, 38, 22, 46, 2, 5)}`,
    rail: `<path class="s" d="M12 28h26c22 0 40 14 48 30 2 5-1 8-6 8H12M44 30c0 12 6 16 28 15M12 46h20"/><path class="s" d="M12 80h12M34 80h12M56 80h12M78 80h8"/>`,
    metro: `<path d="M50 12c22 0 34 13 34 34v40H16V46c0-21 12-34 34-34z"/><rect class="c" x="31" y="27" width="38" height="43" rx="9"/><path class="c" d="M36 72l-7 14h9l4-14zM64 72l7 14h-9l-4-14z"/><rect x="38" y="36" width="24" height="13" rx="2"/><circle cx="41" cy="60" r="3.500"/><circle cx="59" cy="60" r="3.500"/>`,
    lat: `<circle class="s w" cx="50" cy="50" r="34"/><path class="s" d="M20 38h60M20 62h60"/>`,
    lng: `<circle class="s w" cx="50" cy="50" r="34"/><path class="s" d="M42 17c-13 18-13 48 0 66M58 17c13 18 13 48 0 66"/>`,
    elevation: `<path d="M18 16h22v68H18z"/><path class="c" d="M28 26h12v4H28zM32 37h8v4h-8zM28 48h12v4H28zM32 59h8v4h-8zM28 70h12v4H28z"/><path class="s w" d="M66 26v48"/><path d="M66 12l15 19H51zM66 88l15-19H51z"/>`,
    ecoregion: `<path d="M20 82C10 42 36 18 84 16c4 46-18 72-52 62-2 4-4 8-5 10z"/><path class="sc" d="M30 74c8-18 20-30 38-42"/>`,
    foreign: `<g transform="translate(-6 8) scale(.9)">${region}</g><g class="halo"><path d="M55 8h6v52h-6zM61 10h29l-8 11 8 11H61z"/></g><path d="M55 8h6v52h-6zM61 10h29l-8 11 8 11H61z"/>`,
    divLetter: `<g transform="translate(-3 -3)">${region}</g><circle class="c" cx="75" cy="73" r="17"/>${text("A", 75, 85, 34)}`,
    coast: `<path d="M12 14h42c-10 12 6 20-4 32s4 22-8 40H12z"/><path class="s" d="M66 24q6 -7 11 0t11 0M62 44q6 -7 12 0t13 0M64 64q6 -7 12 0t12 0M58 82q7 -7 14 0t15 0"/>`,
    sea: `<path d="M46 10v42H20zM52 18c16 8 24 20 27 34H52z"/><path d="M16 57h68l-9 14H25z"/>${wave(84)}`,
    zooAquarium: `<g transform="translate(-6 -8) scale(.68)"><path d="M50 46c13 0 25 14 25 25 0 9-7 12-13 11-5-1-8-3-12-3s-7 2-12 3c-6 1-13-2-13-11 0-11 12-25 25-25z"/><ellipse cx="22" cy="46" rx="8" ry="11" transform="rotate(-22 22 46)"/><ellipse cx="39" cy="28" rx="8.500" ry="12"/><ellipse cx="61" cy="28" rx="8.500" ry="12"/><ellipse cx="78" cy="46" rx="8" ry="11" transform="rotate(22 78 46)"/></g><path d="M38 72c10-15 28-16 39-2l13-11v28L77 76c-11 14-29 11-39-4z"/><circle class="c" cx="51" cy="70" r="3"/>`,
    burger: `<path d="M14 44c0-18 16-28 36-28s36 10 36 28z"/><path class="s w" d="M15 55q9 -8 17.500 0t17.500 0t17.500 0t17.500 0"/><path d="M14 66h72v4c0 9-6 14-14 14H28c-8 0-14-5-14-14z"/><path class="c" d="M34 28h7v5h-7zM50 24h7v5h-7zM62 32h7v5h-7z"/>`,
    shop: `<path d="M18 16h64l8 24H10z"/><path d="M10 40a10 10 0 0 0 20 0 10 10 0 0 0 20 0 10 10 0 0 0 20 0 10 10 0 0 0 20 0z"/><path d="M16 54h68v32H16z"/><path class="c" d="M24 60h28v15H24zM60 60h15v26H60z"/>`,
    customZone: `<path class="s" stroke-dasharray="11 9" d="M20 34L46 16l36 14 4 32-30 22-36-10z"/><path d="M47 38h7v10h10v7H54v10h-7V55H37v-7h10z"/>`,
    customPoint: `${pin(50, 40, 25, false)}<path class="c" d="M50 24l5 11 12 1-9 8 3 12-11-6-11 6 3-12-9-8 12-1z"/>`,
    customPlaces: `${pin(42, 38, 23, false)}<path class="c" d="M38 26h8v8h8v8h-8v8h-8v-8h-8v-8h8z"/>${pin(76, 60, 11)}`,
    station: train,

    /* weather */
    temperature: `<path d="M58 34a18 18 0 0 1 0 36z"/><path d="M80 47l12 5-12 5zM71 27l10-8-2 13zM71 77l10 8-2-13z"/>${thermo(36, 22, 74, 13)}`,
    rain: `${cloud(0, -6)}<path class="s w" d="M36 68l-6 14M52 68l-6 14M68 68l-6 14"/>`,
    humidity: `<path class="s w" d="M50 14c14 20 24 32 24 46a24 24 0 0 1-48 0c0-14 10-26 24-46z"/><path class="s" d="M32 60h36M36 70h28"/>`,
    air: `<circle cx="50" cy="52" r="6"/>${[0, 120, 240].map((a) => `<path transform="rotate(${a} 50 52)" d="M50 43c-16-6-18-28-4-32 14-3 24 12 9 32z"/>`).join("")}`,
    wind: `<path class="s w" d="M14 38h42c14 0 14-20 1-20-7 0-9 5-8 9M14 53h60c14 0 15-19 2-19-6 0-8 4-8 8M14 68h40c12 0 12 17 1 17-6 0-8-4-7-8"/>`,

    /* photos */
    tree: fir(50, 14, 74),
    sky: `<path d="M22 66a13 13 0 0 1-1-26 18 18 0 0 1 34-6 15 15 0 0 1 5 29H46c-2 6-1 12 2 20H36c1-7 1-12-1-17z"/><path class="s" d="M72 18l12 12M84 18L72 30"/>`,
    you: person(50, 34, 1.15),
    street2: `<path d="M36 18h28l22 64H14z"/><path class="c" d="M47.500 24h5l1 13h-7zM46 45h8l1 14h-10zM44 67h12l1 15H43z"/>`,
    roundabout: `<circle cx="50" cy="50" r="10"/>${[0, 120, 240].map((a) => `<g transform="rotate(${a} 50 50)"><path class="s w" d="M50 21a29 29 0 0 1 23 11"/><path d="M80 22l2 23-20-10z"/></g>`).join("")}`,
    field: `<path d="M10 22h80v56H10z"/><path class="sc" d="M50 22v56M10 38h13v24H10M90 38H77v24h13"/><circle class="sc" cx="50" cy="50" r="10"/>`,
    anywhere: `${pin(50, 40, 26, false)}${text("?", 50, 54, 42, "cut")}`,
    tallest: block(32, 12, 36, 74, 3, 7),
    building: `${block(14, 40, 32, 44, 2, 4)}${block(50, 16, 36, 68, 3, 6)}`,
    buildings: `${block(8, 46, 20, 38, 1, 4)}${block(31, 26, 18, 58, 1, 6)}${block(52, 38, 18, 46, 1, 5)}${block(73, 54, 19, 30, 1, 3)}`,
    trace: `<circle cx="22" cy="78" r="10"/><circle cx="78" cy="22" r="10"/><path class="s w" d="M22 78c4-26 24-14 28-28s18-6 28-28"/>`,
    traceLong: `<circle cx="16" cy="84" r="9"/><circle cx="84" cy="16" r="9"/><path class="s w" d="M16 84V58h24v18h26V46H40V26h26v-10h18"/>`,
    fromStation: `<g transform="translate(-20 12) scale(.8)">${train}</g>${block(62, 20, 28, 62, 2, 6)}`,
    fork: `<path d="M26 14h5v20h4V14h5v20h4V14h5v24c0 6-4 9-8 10v38h-7V48c-4-1-8-4-8-10z"/><path d="M62 14c12 0 16 14 14 34h-6v38h-8z"/>`,
    cart: `<path class="s w" d="M12 22h12l10 40h40"/><path d="M28 30h58l-9 26H35z"/><circle cx="40" cy="76" r="7"/><circle cx="69" cy="76" r="7"/>`,
    church: `<path d="M47 10h6v7h7v6h-7v8l17 13v10l16 9v23H58V70a8 8 0 0 0-16 0v16H14V63l16-9V44l17-13v-8h-7v-6h7z"/>`,
};
export const withPin = (inner: string) =>
    `<g transform="translate(-2 -3) scale(.86)">${inner}</g><g class="halo">${pin(80, 68, 11, false)}</g>${pin(80, 68, 11)}`;
export const framed = (inner: string) =>
    `<rect class="s n" x="10" y="19" width="80" height="62"/><g transform="translate(19 19) scale(.62)">${inner}</g>`;

/** Signs of the app itself. */
const heads2 = `<circle cx="35" cy="38" r="17"/><path d="M4 86c0-20 12-29 31-29 9 0 17 2 22 7-6 6-9 13-9 22z"/><circle class="k2" cx="66" cy="42" r="17"/><path class="k2" d="M35 90c0-20 12-29 31-29s31 9 31 29z"/>`;
const person1 = `<circle cx="50" cy="31" r="20"/><path d="M12 90c0-25 14-36 38-36s38 11 38 36z"/>`;
const bigPin = (inner: string) =>
    `<path d="M50 98C44 79 13 66 13 38a37 37 0 0 1 74 0c0 28-31 41-37 60z"/>${inner}`;
const gear = (() => {
    let d = "";
    const n = 8;
    for (let i = 0; i < n; i++) {
        const a = (i * 2 * Math.PI) / n,
            p = (r: number, o: number) =>
                `${(50 + r * Math.sin(a + o)).toFixed(1)} ${(50 - r * Math.cos(a + o)).toFixed(1)}`;
        d += `${i ? "L" : "M"}${p(33, -0.29)}L${p(45, -0.19)}L${p(45, 0.19)}L${p(33, 0.29)}`;
    }
    return `<path d="${d}Z" stroke="#fff" stroke-width="4" stroke-linejoin="round"/><circle class="c" cx="50" cy="50" r="15"/>`;
})();
const slash = `<path class="k3" d="M14 14l72 72"/><path class="s w" d="M14 14l72 72"/>`;
const eye = `<path d="M4 50C16 28 31 18 50 18s34 10 46 32C84 72 69 82 50 82S16 72 4 50z"/><circle class="c" cx="50" cy="50" r="18"/><circle cx="50" cy="50" r="9"/>`;
export const SIGNS = {
    question: `<circle cx="50" cy="50" r="44"/><path class="sc2" d="M36 39c0-9 6-14 14-14s15 5 15 13c0 11-15 12-15 23"/><circle class="c" cx="50" cy="75" r="6"/>`,
    station: SUBJECTS.metro,
    house: `<path d="M50 10L6 48h11v40h22V62h22v26h22V48h11z"/>`,
    pad: `<path d="M30 26h40c14 0 20 10 22 24l4 24c1 9-9 13-15 7L69 69H31L19 81c-6 6-16 2-15-7l4-24c2-14 8-24 22-24z"/><path class="c" d="M28 36h8v8h8v8h-8v8h-8v-8h-8v-8h8z"/><circle class="c" cx="64" cy="53" r="5"/><circle class="c" cx="76" cy="42" r="5"/>`,
    gear,
    book: `<path d="M8 18c15-4 29-2 39 5v63c-10-7-24-9-39-5z"/><path d="M92 18c-15-4-29-2-39 5v63c10-7 24-9 39-5z"/>`,
    timer: `<path d="M38 4h24v11H38z"/><circle cx="50" cy="56" r="37"/><path class="sc2" d="M50 57l14-15"/><path class="s w" d="M80 22l7 7"/>`,
    hourglass: `<path d="M18 6h64v13h-7c0 16-9 24-17 31 8 7 17 15 17 31h7v13H18V81h7c0-16 9-24 17-31-8-7-17-15-17-31h-7z"/><path class="c" d="M38 20h24c-1 9-6 15-12 20-6-5-11-11-12-20z"/>`,
    seeker: heads2,
    hider: bigPin(
        `<path class="sc2" d="M37 30c1-9 6-13 13-13s14 5 14 12c0 10-14 11-14 20"/><circle class="c" cx="50" cy="61" r="5.500"/>`,
    ),
    users: heads2,
    user: person1,
    satellite: `<g transform="rotate(-45 50 50)"><path d="M38 24h24v44H38zM-2 30h30v32H-2zM72 30h30v32H72zM28 42h10v8H28zM62 42h10v8H62zM46 68h8v10h-8z"/><path d="M34 92a16 16 0 0 1 32 0z"/><path class="c" d="M11 30h5v32h-5zM85 30h5v32h-5z"/></g>`,
    target: `<circle class="s w3" cx="50" cy="50" r="30"/><circle cx="50" cy="50" r="12"/><path class="s w3" d="M50 6v16M50 78v16M6 50h16M78 50h16"/>`,
    dot: `<circle class="s w3" cx="50" cy="50" r="38"/><circle cx="50" cy="50" r="17"/>`,
    refresh: `<path class="s w3" d="M17 44a34 34 0 0 1 60-15M83 56a34 34 0 0 1-60 15"/><path d="M90 10v32H58zM10 90V58h32z"/>`,
    undo: `<path class="s w3" d="M30 34h32a22 22 0 0 1 0 46H34"/><path d="M36 8v52L6 34z"/>`,
    pin: bigPin(`<circle class="c" cx="50" cy="38" r="14"/>`),
    pinOff: bigPin(`<circle class="c" cx="50" cy="38" r="14"/>`) + slash,
    lock: `<rect x="16" y="44" width="68" height="48" rx="7"/><path class="s w3" d="M31 44V30a19 19 0 0 1 38 0v14"/><path class="c" d="M45 60h10v18H45z"/>`,
    unlock: `<rect x="16" y="44" width="68" height="48" rx="7"/><path class="s w3" d="M31 44V28a19 19 0 0 1 37-6"/><path class="c" d="M45 60h10v18H45z"/>`,
    eye,
    eyeOff: eye + slash,
    send: `<path d="M95 5L63 95 46 57z"/><path d="M90 3L5 35l35 15z"/>`,
    ban: `<path class="s w4" d="M22 22l56 56"/><circle class="s w4" cx="50" cy="50" r="38"/>`,
    dice: `<rect x="10" y="10" width="80" height="80" rx="14"/>${[
        [30, 30],
        [70, 30],
        [50, 50],
        [30, 70],
        [70, 70],
    ]
        .map(([x, y]) => `<circle class="c" cx="${x}" cy="${y}" r="7.500"/>`)
        .join("")}`,
    flag: `<path d="M16 6h10v90H16z"/><path d="M30 12c18-8 30 8 56 0v44c-26 8-38-8-56 0z"/>`,
    flask: `<path d="M32 6h36v11h-6v22l28 44c4 7 0 13-8 13H18c-8 0-12-6-8-13l28-44V17h-6z"/><path class="c" d="M38 56h24l12 20H26z"/><circle cx="46" cy="67" r="4"/><circle cx="58" cy="70" r="3"/>`,
    wand: `<path d="M6 82l54-54 14 14-54 54z"/><path d="M78 4l5 13 13 5-13 5-5 13-5-13-13-5 13-5zM34 4l3 9 9 3-9 3-3 9-3-9-9-3 9-3zM84 56l3 9 9 3-9 3-3 9-3-9-9-3 9-3z"/>`,
    skull: `<path d="M50 6c28 0 41 18 41 38 0 14-6 22-15 27v18a5 5 0 0 1-5 5H29a5 5 0 0 1-5-5V71C15 66 9 58 9 44 9 24 22 6 50 6z"/><circle class="c" cx="33" cy="46" r="11"/><circle class="c" cx="67" cy="46" r="11"/><path class="c" d="M50 57l7 12H43zM39 78h5v16h-5zM56 78h5v16h-5z"/>`,
    search: `<circle class="s w4" cx="42" cy="42" r="28"/><path class="s w4" d="M63 63l26 26"/>`,
    scan: `<path class="s w3" d="M9 30V9h21M70 9h21v21M91 70v21H70M30 91H9V70"/><circle class="s w3" cx="47" cy="47" r="17"/><path class="s w3" d="M60 60l14 14"/>`,
    list: `<path class="s w3" d="M8 24l9 9 15-17M8 66l9 9 15-17"/><path d="M44 18h50v13H44zM44 60h50v13H44z"/>`,
    trash: `<path d="M36 4h28v9h26v12H10V13h26z"/><path d="M17 31h66l-6 65H23z"/><path class="c" d="M37 42h7v42h-7zM56 42h7v42h-7z"/>`,
    camera: SUBJECTS.photo,
    images: `<path d="M22 6h72v62H22z"/><path d="M6 24h10v50h62v10H6z"/><path class="c" d="M30 58l18-24 12 14 8-9 18 19z"/>`,
    bell: `<path d="M50 6c20 0 30 14 30 32 0 22 6 30 12 38H8c6-8 12-16 12-38C20 20 30 6 50 6z"/><path d="M37 82h26c0 8-6 13-13 13s-13-5-13-13z"/>`,
    sound: `<path d="M6 36h20l26-24v76L26 64H6z"/><path class="s w3" d="M66 34c8 9 8 23 0 32M79 20c16 17 16 43 0 60"/>`,
    phone: `<rect x="24" y="4" width="52" height="92" rx="9"/><path class="c" d="M32 16h36v58H32zM43 81h14v6H43z"/>`,
    alert: `<path d="M50 8a8 8 0 0 1 7 4l39 70c3 6-1 12-7 12H11c-6 0-10-6-7-12l39-70a8 8 0 0 1 7-4z"/><path class="c" d="M44 34h12l-2 30h-8z"/><circle class="c" cx="50" cy="76" r="6.500"/>`,
    ask: `<path d="M50 6c26 0 44 16 44 38S76 82 50 82c-6 0-11-1-16-2L10 94l6-24C9 63 6 54 6 44 6 22 24 6 50 6z"/><path class="sc2" d="M38 35c0-7 5-12 12-12s13 5 13 11c0 10-13 10-13 19"/><circle class="c" cx="50" cy="66" r="5.500"/>`,
    copy: `<path d="M8 8h56v14H36v44H8z"/><path d="M42 28h50v64H42z"/>`,
    trophy: `<path d="M26 6h48v8h18c0 24-8 36-22 40-4 7-9 11-15 12v12h17v14H28V78h17V66c-6-1-11-5-15-12C16 50 8 38 8 14h18z"/><path class="c" d="M17 23h9c0 7 1 13 3 18-7-3-11-9-12-18zM83 23h-9c0 7-1 13-3 18 7-3 11-9 12-18z"/>`,
    scale: `<path d="M45 6h10v10h29v9H55v58h20v11H25V83h20V25H16v-9h29z"/><path d="M4 56l17-30 17 30c-1 9-8 14-17 14S5 65 4 56zM62 56l17-30 17 30c-1 9-8 14-17 14s-16-5-17-14z"/>`,
    sun: `<circle cx="50" cy="50" r="21"/>${[0, 45, 90, 135, 180, 225, 270, 315].map((r) => `<path transform="rotate(${r} 50 50)" d="M45 4h10v17H45z"/>`).join("")}`,
    share: `<path class="s w3" d="M24 50L76 20M24 50l52 30"/><circle cx="24" cy="50" r="17"/><circle cx="76" cy="20" r="16"/><circle cx="76" cy="80" r="16"/>`,
    edit: `<path d="M68 8l24 24-46 46-30 6 6-30z"/><path class="c" d="M60 22l18 18-4 4-18-18z"/><path d="M10 88h80v8H10z"/>`,
    route: `<circle cx="22" cy="80" r="14"/><circle cx="78" cy="20" r="14"/><path class="s w3" d="M36 80h32a15 15 0 0 0 0-30H32a15 15 0 0 1 0-30h30"/>`,
    feet: `<path d="M14 30C14 14 22 6 31 6s14 10 13 22c-1 9-4 14-4 22H20c-1-8-6-12-6-20zM20 57h20c1 11-3 17-10 17s-11-7-10-17zM86 48c0-16-8-24-17-24s-14 10-13 22c1 9 4 14 4 22h20c1-8 6-12 6-20zM80 75H60c-1 11 3 17 10 17s11-7 10-17z"/>`,
    coffee: `<path d="M8 34h64v10h8c10 0 14 6 14 14s-5 15-14 15h-9c-3 10-11 17-22 17H31C16 90 8 80 8 66z"/><path class="c" d="M73 53h6c4 0 6 2 6 5s-2 6-6 6h-6z"/><path class="s w" d="M26 10v14M42 10v14M58 10v14"/>`,
    layers: `<path d="M50 6l46 23-46 23L4 29z"/><path d="M12 45l38 19 38-19 8 5-46 23L4 50z"/><path d="M12 66l38 19 38-19 8 5-46 23L4 71z"/>`,
    map: `<path d="M6 18l24-10v74L6 92zM37 8l26 10v74L37 82zM70 18l24-10v74L70 92z"/>`,
    snow: `<path class="s w3" d="M50 6v88M12 28l76 44M88 28L12 72M36 12l14 12 14-12M36 88l14-12 14 12"/>`,
    note: `<path d="M12 6h76v62L66 94H12z"/><path class="c" d="M26 26h48v8H26zM26 44h48v8H26zM26 62h26v8H26z"/>`,
    play: `<path d="M20 8l66 42-66 42z"/>`,
    pause: `<path d="M18 10h24v80H18zM58 10h24v80H58z"/>`,
    info: `<circle cx="50" cy="50" r="44"/><path class="c" d="M44 44h12v32H44z"/><circle class="c" cx="50" cy="29" r="7"/>`,
    bus: `<rect x="14" y="8" width="72" height="74" rx="10"/><rect class="c" x="23" y="20" width="54" height="28" rx="3"/><circle class="c" cx="30" cy="66" r="6"/><circle class="c" cx="70" cy="66" r="6"/><rect x="20" y="78" width="16" height="16" rx="3"/><rect x="64" y="78" width="16" height="16" rx="3"/>`,
    calendarOff:
        `<path d="M8 16h84v78H8z"/><path d="M24 4h12v20H24zM64 4h12v20H64z"/><path class="c" d="M18 40h64v8H18z"/>` +
        slash,
    cameraOff: SUBJECTS.photo + slash,
    circleAlert: `<circle cx="50" cy="50" r="44"/><path class="c" d="M43 22h14l-2 34H45z"/><circle class="c" cx="50" cy="71" r="7"/>`,
    circleUp: `<circle cx="50" cy="50" r="44"/><path class="c" d="M50 20l25 27H58v31H42V47H25z"/>`,
    circleCheck: `<circle cx="50" cy="50" r="44"/><path class="sc2" d="M29 51l15 16 28-32"/>`,
    circleSlash: `<circle class="s w4" cx="50" cy="50" r="38"/><path class="s w4" d="M35 65l30-30"/>`,
    clipCopy: `<path d="M12 12h20v10h36V12h20v84H12z"/><path d="M38 4h24v13H38z"/><path class="c" d="M28 36h44v9H28zM28 55h44v9H28zM28 74h26v9H28z"/>`,
    clipPaste: `<path d="M12 12h20v10h36V12h20v84H12z"/><path d="M38 4h24v13H38z"/><path class="c" d="M44 34h12v24h15L50 82 29 58h15z"/>`,
    cloudDown: `<path d="M26 58a19 19 0 0 1-1-38 26 26 0 0 1 50-4 21 21 0 0 1 3 42z"/><path class="k" d="M42 42h16v24h16L50 96 26 66h16z"/>`,
    cloudUp: `<path d="M26 58a19 19 0 0 1-1-38 26 26 0 0 1 50-4 21 21 0 0 1 3 42z"/><path class="k" d="M42 96h16V68h16L50 38 26 68h16z"/>`,
    cloudOff:
        `<path d="M26 78a22 22 0 0 1-1-44 29 29 0 0 1 56-3 24 24 0 0 1 0 47z"/>` +
        slash,
    coins: `<ellipse cx="36" cy="24" rx="30" ry="15"/><path d="M6 32c4 9 16 14 30 14s26-5 30-14v14c-4 9-16 14-30 14S6 55 6 46zM6 54c4 9 16 14 30 14v14C20 82 6 76 6 67z"/><circle class="k2" cx="69" cy="69" r="27"/><path class="c" d="M64 54h10v30H64z"/>`,
    crown: `<path d="M4 24l23 20L50 10l23 34 23-20-10 52H14z"/><path d="M14 82h72v11H14z"/>`,
    download: `<path d="M41 4h18v36h19L50 72 22 40h19z"/><path d="M6 66h13v16h62V66h13v29H6z"/>`,
    upload: `<path d="M41 72h18V36h19L50 4 22 36h19z"/><path d="M6 66h13v16h62V66h13v29H6z"/>`,
    eraser: `<path d="M56 10l34 34-40 40H28L10 66z"/><path class="sc2" d="M33 41l28 28"/><path d="M46 84h46v10H36z"/>`,
    external: `<path d="M8 20h36v12H20v48h48V56h12v36H8z"/><path d="M54 6h40v40L79 31 52 58 42 48l27-27z"/>`,
    forward: `<path d="M6 14l42 36L6 86zM50 14l42 36-42 36z"/>`,
    fileUp: `<path d="M16 4h44l26 26v66H16z"/><path class="c" d="M50 36l22 24H57v22H43V60H28z"/>`,
    gift: `<path d="M6 30h38v18H6zM56 30h38v18H56zM12 54h32v40H12zM56 54h32v40H56z"/><path class="s w3" d="M50 28C38 6 20 8 24 20c2 6 14 8 26 8zM50 28C62 6 80 8 76 20c-2 6-14 8-26 8z"/>`,
    compare: `<circle cx="20" cy="20" r="15"/><circle cx="80" cy="80" r="15"/><path class="s w3" d="M20 34v28c0 12 6 18 18 18M80 66V38c0-12-6-18-18-18"/><path d="M36 62v36l22-18zM64 2v36L42 20z"/>`,
    cap: `<path d="M50 12l48 23-48 23L2 35z"/><path d="M20 52l30 14 30-14v22c-8 10-18 14-30 14s-22-4-30-14zM88 42h8v34h-8z"/>`,
    grip: `<circle cx="18" cy="18" r="9"/><circle cx="18" cy="50" r="9"/><circle cx="18" cy="82" r="9"/><circle cx="50" cy="18" r="9"/><circle cx="50" cy="50" r="9"/><circle cx="50" cy="82" r="9"/><circle cx="82" cy="18" r="9"/><circle cx="82" cy="50" r="9"/><circle cx="82" cy="82" r="9"/>`,
    dots: `<circle cx="16" cy="50" r="11"/><circle cx="50" cy="50" r="11"/><circle cx="84" cy="50" r="11"/>`,
    hand: `<path d="M24 52V22a7 7 0 0 1 14 0v22h3V12a7 7 0 0 1 14 0v32h3V16a7 7 0 0 1 14 0v32h3V30a7 7 0 0 1 14 0v36c0 20-13 31-31 31-16 0-24-7-31-19L6 60c-4-8 5-14 11-8z"/>`,
    link: `<g transform="rotate(-45 50 50)"><rect class="s w4" x="-4" y="34" width="52" height="32" rx="16"/><rect class="s w4" x="52" y="34" width="52" height="32" rx="16"/><path d="M30 44h40v12H30z"/></g>`,
    ordered: `<text x="17" y="36" font-size="38" class="t">1</text><text x="17" y="90" font-size="38" class="t">2</text><path d="M38 16h56v14H38zM38 70h56v14H38z"/>`,
    listPlus: `<path d="M6 14h70v13H6zM6 42h46v13H6zM6 70h36v13H6z"/><path d="M68 44h13v18h17v13H81v18H68V75H51V62h17z"/>`,
    targetOff:
        `<circle class="s w3" cx="50" cy="50" r="30"/><circle cx="50" cy="50" r="12"/><path class="s w3" d="M50 6v16M50 78v16M6 50h16M78 50h16"/>` +
        slash,
    leave: `<path d="M6 6h46v12H20v64h32v12H6z"/><path d="M62 24l32 26-32 26V59H34V41h28z"/>`,
    grow: `<path d="M56 6h38v38L80 30 63 47 53 37l17-17zM44 94H6V56l14 14 17-17 10 10-17 17z"/>`,
    shrink: `<path d="M54 46V8l14 14L84 6l10 10-16 16 14 14zM46 54v38L32 78 16 94 6 84l16-16L8 54z"/>`,
    navigate: `<path d="M94 6L60 94 48 52 6 40z"/>`,
    qr: `<path d="M6 6h36v36h-36z"/><path class="c" d="M14 14h20v20h-20z"/><rect x="19" y="19" width="10" height="10"/><path d="M58 6h36v36h-36z"/><path class="c" d="M66 14h20v20h-20z"/><rect x="71" y="19" width="10" height="10"/><path d="M6 58h36v36h-36z"/><path class="c" d="M14 66h20v20h-20z"/><rect x="19" y="71" width="10" height="10"/><path d="M58 58h12v12H58zM82 58h12v12H82zM70 70h12v12H70zM58 82h12v12H58zM82 82h12v12H82z"/>`,
    signal: `<circle cx="50" cy="50" r="12"/><path class="s w3" d="M31 31a27 27 0 0 0 0 38M69 31a27 27 0 0 1 0 38M17 17a47 47 0 0 0 0 66M83 17a47 47 0 0 1 0 66"/>`,
    repeat: `<path class="s w3" d="M16 56V42a14 14 0 0 1 14-14h38M84 44v14a14 14 0 0 1-14 14H32"/><path d="M62 8l28 20-28 20zM38 92L10 72l28-20z"/>`,
    back: `<path class="s w3" d="M24 34a34 34 0 1 1-7 27"/><path d="M8 6v42h42z"/>`,
    save: `<path d="M8 8h66l18 18v66H8z"/><path class="c" d="M26 8h40v26H26zM24 52h52v40H24z"/><path d="M50 12h10v18H50zM32 62h36v7H32zM32 76h36v7H32z"/>`,
    sliders: `<path d="M6 20h88v10H6zM6 45h88v10H6zM6 70h88v10H6z"/><circle class="k2" cx="68" cy="25" r="13"/><circle class="k2" cx="30" cy="50" r="13"/><circle class="k2" cx="62" cy="75" r="13"/>`,
    timerOff:
        `<path d="M38 4h24v11H38z"/><circle cx="50" cy="56" r="37"/>` + slash,
    userOff: `<circle cx="38" cy="31" r="20"/><path d="M2 90c0-25 13-36 36-36 13 0 23 4 29 12L52 81l9 9z"/><path class="s w3" d="M66 66l26 26M92 66L66 92"/>`,
    mask: `<path d="M4 26c16 2 30 2 46 10 16-8 30-8 46-10 2 30-8 52-26 52-10 0-14-10-20-10s-10 10-20 10C12 78 2 56 4 26z"/><path class="c" d="M18 46c10-6 20-3 24 6-9 6-19 4-24-6zM82 46c-10-6-20-3-24 6 9 6 19 4 24-6z"/>`,
    vibrate: `<rect x="30" y="10" width="40" height="80" rx="8"/><path class="c" d="M37 21h26v50H37z"/><path class="s w3" d="M20 26v48M6 36v28M80 26v48M94 36v28"/>`,
    circleX: `<circle cx="50" cy="50" r="44"/><path class="sc2" d="M34 34l32 32M66 34L34 66"/>`,
    zoom: `<circle class="s w4" cx="42" cy="42" r="30"/><path class="s w4" d="M65 65l25 25"/><path d="M37 25h10v12h12v10H47v12H37V47H25V37h12z"/>`,
};
