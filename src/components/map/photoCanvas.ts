/**
 * Aerial photos on one canvas as large as the map.
 *
 * As image elements they vanished on real phones while zooming: the browser
 * has to paint each layer anew at each size, and shows nothing when it is late
 * or out of memory. Here all that has loaded is drawn in each frame.
 */
import * as L from "leaflet";

import {
    between,
    type Place,
    placesIn,
    sharpZoom,
    type Size,
    type View,
} from "./photoPlaces";

const PHOTOS =
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?blankTile=false";
/**
 * What is loaded: by how many zooms coarser, and how many screens past each
 * edge. Coarse ones first, they are few and show at once.
 */
const LEVELS = [
    { coarser: 6, past: 1 },
    { coarser: 4, past: 1 },
    { coarser: 2, past: 0.5 },
    { coarser: 0, past: 0.25 },
];
const COARSEST = 4;
/** Where there is no photo yet: dark, as most photos are. */
const NOTHING = "#1b2430";
/** Photos kept, each a quarter of a megabyte. */
const KEPT = 280;
/** A new zoom waits until it is all there, at most this long. */
const PATIENCE = 1500;
const FADE = 200;
/** While fingers zoom, new photos are asked for this often. */
const PAUSE = 120;
/** A photo which failed is tried again after this. */
const AGAIN = 20_000;
/** The zoom in leaflet.css, which moves pins and lines. */
const LIKE_PINS = {
    duration: 250,
    easing: "cubic-bezier(0, 0, 0.25, 1)",
    fill: "both",
} as const;

interface Photo extends Place {
    img?: HTMLImageElement;
    picture?: ImageBitmap | HTMLImageElement;
    /** When it came, or failed. */
    at: number;
    failed?: boolean;
    used: number;
}

const keyOf = ({ z, x, y }: Place) => `${z}/${x}/${y}`;

export class PhotoCanvas extends L.Layer {
    declare _map: L.Map;
    private canvas = document.createElement("canvas");
    private pen = this.canvas.getContext("2d", { alpha: false })!;
    private photos = new Map<string, Photo>();
    private size: Size = { x: 0, y: 0 };
    private sharp = window.devicePixelRatio > 1;
    /** A zoom which runs, in step with that of pins and lines. */
    private zooming: { from: View; to: View; clock: Animation } | null = null;
    private view: View | null = null;
    /** The zoom of the photos on top, and the one which takes over. */
    private shown: number | null = null;
    private next: { z: number; since: number } | null = null;
    private fade: { from: number; to: number; start: number } | null = null;
    private frame = 0;
    private loadTimer?: ReturnType<typeof setTimeout>;
    private patienceTimer?: ReturnType<typeof setTimeout>;

    constructor(options: L.LayerOptions) {
        super(options);
        // The plain layer of Leaflet keeps none
        L.Util.setOptions(this, options);
    }

    onAdd(map: L.Map) {
        const { canvas } = this;
        canvas.className = "jl-photos";
        canvas.style.cssText =
            "position:absolute;left:0;top:0;pointer-events:none";
        map.getContainer().prepend(canvas);
        map.getContainer().style.backgroundColor = NOTHING;
        canvas.addEventListener("contextrestored", this.draw);
        window.addEventListener("online", this.load);
        document.addEventListener("visibilitychange", this.draw);
        this.measure();
        return this;
    }

    onRemove(map: L.Map) {
        cancelAnimationFrame(this.frame);
        clearTimeout(this.loadTimer);
        clearTimeout(this.patienceTimer);
        this.loadTimer = undefined;
        window.removeEventListener("online", this.load);
        document.removeEventListener("visibilitychange", this.draw);
        this.canvas.remove();
        map.getContainer().style.backgroundColor = "";
        for (const photo of [...this.photos.values()]) this.drop(photo);
        return this;
    }

    getEvents() {
        return {
            move: this.moved,
            zoom: this.moved,
            viewreset: this.moved,
            zoomanim: this.zoomStarts,
            moveend: this.settled,
            zoomend: this.settled,
            resize: this.measure,
        } as L.LeafletEventHandlerFnMap as Record<
            string,
            L.LeafletEventHandlerFn
        >;
    }

    private measure = () => {
        this.size = this._map.getSize();
        const dots = Math.min(window.devicePixelRatio || 1, 2);
        this.canvas.width = Math.round(this.size.x * dots);
        this.canvas.height = Math.round(this.size.y * dots);
        this.canvas.style.width = `${this.size.x}px`;
        this.canvas.style.height = `${this.size.y}px`;
        this.settled();
    };

    private viewAt(center?: L.LatLng, zoom = this._map.getZoom()): View {
        // @ts-expect-error Not part of Leaflet's types
        const { x, y } = this._map._getTopLeftPoint(center, zoom) as L.Point;
        return { world: 256 * 2 ** zoom, x, y };
    }

    private moved = () => {
        // @ts-expect-error Not part of Leaflet's types
        if (this._map._animatingZoom) return;
        this.zooming?.clock.cancel();
        this.zooming = null;
        this.view = this.viewAt();
        // At once, as pins and lines move in this very frame
        this.draw();
        this.loadTimer ??= setTimeout(this.load, PAUSE);
    };

    private zoomStarts = ({ center, zoom }: L.ZoomAnimEvent) => {
        this.zooming = {
            from: this.view ?? this.viewAt(),
            to: this.viewAt(center, zoom),
            // Moves nothing: tells how far the browser is with the pins
            clock: this.canvas.animate(null, LIKE_PINS),
        };
        this.load();
        this.again();
    };

    private settled = () => {
        this.moved();
        this.load();
    };

    /** Where the map is, or is on its way to. */
    private get aim() {
        return this.zooming?.to ?? this.view;
    }

    private load = () => {
        clearTimeout(this.loadTimer);
        this.loadTimer = undefined;
        const view = this.aim;
        if (!view || !this._map) return;
        const now = performance.now();
        const top = sharpZoom(view, this.sharp);
        const wanted = new Map<string, Place>();
        const want = (place: Place) => {
            const key = keyOf(place);
            if (wanted.has(key)) return;
            wanted.set(key, place);
            // None so fine here: the next coarser one instead
            if (this.photos.get(key)?.failed && place.z > top - COARSEST)
                want({
                    z: place.z - 1,
                    x: place.x >> 1,
                    y: place.y >> 1,
                });
        };
        for (const { coarser, past } of LEVELS) {
            if (top < coarser) continue;
            placesIn(view, this.size, top - coarser, past).forEach(want);
        }
        for (const [key, photo] of this.photos)
            if (!wanted.has(key) && !photo.picture && !photo.failed)
                this.drop(photo);
        for (const [key, place] of wanted) {
            const photo = this.photos.get(key);
            if (photo) photo.used = now;
            if (!photo || (photo.failed && now - photo.at > AGAIN))
                this.fetch(place, top, now);
        }
        this.tidy();
        this.again();
    };

    private fetch(place: Place, top: number, now: number) {
        const img = new Image();
        const photo: Photo = { ...place, img, at: now, used: now };
        const key = keyOf(place);
        const here = () => this.photos.get(key) === photo;
        this.photos.set(key, photo);
        // So that the map can still be saved as a picture
        img.crossOrigin = "anonymous";
        img.onload = async () => {
            // Ready to draw, without a stop in the middle of a zoom
            const picture = await createImageBitmap(img).catch(() => img);
            if (!here()) {
                if (picture !== img) (picture as ImageBitmap).close();
                return;
            }
            photo.picture = picture;
            photo.img = undefined;
            photo.at = performance.now();
            this.fire("tileload");
            this.again();
        };
        img.onerror = () => {
            if (!here()) return;
            if (!navigator.onLine) {
                // Asked for again once there is a signal
                this.photos.delete(key);
                return;
            }
            photo.failed = true;
            photo.img = undefined;
            photo.at = performance.now();
            if (place.z <= Math.max(2, top - COARSEST)) this.fire("tileerror");
            this.loadTimer ??= setTimeout(this.load, PAUSE);
        };
        img.src = L.Util.template(PHOTOS, place);
    }

    private drop(photo: Photo) {
        if (photo.img) {
            photo.img.onload = photo.img.onerror = null;
            photo.img.src = "";
        }
        if (photo.picture && "close" in photo.picture) photo.picture.close();
        this.photos.delete(keyOf(photo));
    }

    private tidy() {
        const over = this.photos.size - KEPT;
        if (over <= 0) return;
        [...this.photos.values()]
            .sort((a, b) => a.used - b.used)
            .slice(0, over)
            .forEach((photo) => this.drop(photo));
    }

    private again() {
        if (!this.frame) this.frame = requestAnimationFrame(this.inFrame);
    }

    private inFrame = () => {
        this.frame = 0;
        this.draw();
    };

    /** Whether all of a zoom is there, or known not to exist. */
    private complete(z: number, view: View) {
        return placesIn(view, this.size, z).every((place) => {
            const photo = this.photos.get(keyOf(place));
            return photo?.picture || photo?.failed;
        });
    }

    /** One zoom takes over from another as a whole, not photo by photo. */
    private takeTurns(now: number) {
        const view = this.aim!;
        const z = sharpZoom(view, this.sharp);
        if (this.fade && now - this.fade.start >= FADE) this.fade = null;
        this.shown ??= z;
        if (z === this.shown) {
            this.next = null;
            return;
        }
        if (this.next?.z !== z) {
            this.next = { z, since: now };
            clearTimeout(this.patienceTimer);
            this.patienceTimer = setTimeout(() => this.again(), PATIENCE);
        }
        if (this.fade) return;
        if (now - this.next.since < PATIENCE && !this.complete(z, view)) return;
        this.fade = { from: this.shown, to: z, start: now };
        this.shown = z;
        this.next = null;
    }

    private draw = () => {
        if (!this._map || !this.view) return;
        const now = performance.now();
        const { zooming } = this;
        if (zooming) {
            const { progress } = zooming.clock.effect!.getComputedTiming();
            this.view = between(zooming.from, zooming.to, progress ?? 1);
        }
        this.takeTurns(now);
        const { view, pen, canvas, fade, size } = this;
        const shown = this.shown!;
        const part = fade ? Math.min(1, (now - fade.start) / FADE) : 1;
        const finest = fade ? Math.max(fade.from, fade.to) : shown;
        const dots = canvas.width / size.x;
        let moving = !!fade || (zooming?.clock.playState ?? "") === "running";

        pen.globalAlpha = 1;
        pen.fillStyle = NOTHING;
        pen.fillRect(0, 0, canvas.width, canvas.height);
        const drawn = [...this.photos.values()]
            .filter(({ picture, z }) => picture && z <= finest)
            .sort((a, b) => a.z - b.z);
        for (const photo of drawn) {
            const tile = view.world / 2 ** photo.z;
            // On whole dots, or thin lines show between them
            const left = Math.round((photo.x * tile - view.x) * dots);
            const top = Math.round((photo.y * tile - view.y) * dots);
            const right = Math.round(((photo.x + 1) * tile - view.x) * dots);
            const bottom = Math.round(((photo.y + 1) * tile - view.y) * dots);
            if (
                right <= 0 ||
                bottom <= 0 ||
                left >= canvas.width ||
                top >= canvas.height ||
                right <= left ||
                bottom <= top
            )
                continue;
            photo.used = now;
            let alpha = Math.min(1, (now - photo.at) / FADE);
            if (alpha < 1) moving = true;
            // The finer ones of the two come, or go
            if (fade && photo.z > Math.min(fade.from, fade.to))
                alpha *= fade.to > fade.from ? part : 1 - part;
            pen.globalAlpha = alpha;
            pen.drawImage(
                photo.picture!,
                left,
                top,
                right - left,
                bottom - top,
            );
        }
        if (moving) this.again();
    };
}
