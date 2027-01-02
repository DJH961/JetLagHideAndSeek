/** Map tiles which change zoom as one picture, without flicker. */
import * as L from "leaflet";

/** The old tiles stay until the new ones are all there, at most this long. */
const PATIENCE = 1500;
const FADE = 200;

/** What Leaflet knows of its tiles; not part of its types. */
export interface Tile {
    el: HTMLElement;
    coords: L.Coords;
    loaded?: number;
}

/** All photos of one zoom. */
interface Level {
    el: HTMLElement;
    state?: "waiting" | "fading" | "shown";
    timer?: ReturnType<typeof setTimeout>;
}

export interface PictureOptions extends L.TileLayerOptions {
    /** Screens loaded past each edge. */
    past?: number;
    /** See-through: the old one goes as the new one comes. */
    swap?: boolean;
}

/** Tiles which change zoom as one picture. */
export class Picture extends L.TileLayer {
    declare options: PictureOptions;
    declare _tileZoom: number | undefined;
    declare _level: Level | undefined;
    declare _levels: Record<string, Level>;

    /**
     * Leaflet fades in each tile by itself, which flickers all over the screen
     * at every zoom. Here a new zoom comes as one picture over the old one.
     */
    _onCreateLevel(level: Level) {
        const first = Object.keys(this._levels).length === 1;
        // @ts-expect-error Not part of Leaflet's types
        if (first || !this._map._fadeAnimated) {
            level.state = "shown";
            return;
        }
        level.state = "waiting";
        level.el.style.opacity = "0";
    }

    _reveal(level: Level) {
        if (!this._map || level !== this._level || level.state !== "waiting")
            return;
        level.state = "fading";
        // Not "transition" alone: Leaflet moves the level with one of its own
        const fade = level.el.animate([{ opacity: 0 }, { opacity: 1 }], FADE);
        level.el.style.opacity = "";
        // By its end, not by the clock: a slow phone is late with both
        if (this.options.swap) {
            for (const old of Object.values(this._levels)) {
                if (old === level || old.state === "waiting") continue;
                old.el.animate([{ opacity: 1 }, { opacity: 0 }], FADE);
                old.el.style.opacity = "0";
                // Gone, should this zoom come back before it is cleared
                old.state = "waiting";
            }
        }
        fade.onfinish = () => {
            level.state = "shown";
            // All at once, also those which came in last
            for (const tile of Object.values(
                this._tiles as Record<string, Tile>,
            ))
                if (tile.loaded) tile.loaded = 1;
            if (this._map) this._updateOpacity();
        };
    }

    _updateOpacity() {
        if (!this._map) return;
        const level = this._level;
        if (!level || level.state === "shown") {
            // @ts-expect-error Not part of Leaflet's types
            super._updateOpacity();
            return;
        }
        for (const { el, loaded } of Object.values(
            this._tiles as Record<string, Tile>,
        ))
            if (loaded) el.style.opacity = "1";
        // @ts-expect-error Not part of Leaflet's types
        if (this._noTilesToLoad()) this._reveal(level);
    }

    _getTiledPixelBounds(center: L.LatLng) {
        // @ts-expect-error Not part of Leaflet's types
        const bounds: L.Bounds = super._getTiledPixelBounds(center);
        return this.options.past ? bounds.pad(this.options.past) : bounds;
    }

    /**
     * After a jump out the few coarse ones stay longer than two zooms. Leaflet
     * calls this again for each part, with the same `maxZoom`.
     */
    _retainChildren(x: number, y: number, z: number, maxZoom: number) {
        const more = this.options.past && z === this._tileZoom ? 3 : 0;
        // @ts-expect-error Not part of Leaflet's types
        super._retainChildren(x, y, z, maxZoom + more);
    }

    _update(center?: L.LatLng) {
        // @ts-expect-error Not part of Leaflet's types
        super._update(center);
        const level = this._level;
        if (level?.state !== "waiting") return;
        // Nothing old to wait behind
        if (
            !Object.values(this._levels).some(
                ({ state, el }) => state !== "waiting" && el.children.length,
            )
        ) {
            level.state = "shown";
            level.el.style.opacity = "";
        }
        clearTimeout(level.timer);
        level.timer = setTimeout(() => this._reveal(level), PATIENCE);
        // Back at a zoom that was left before it was shown: nothing loads
        L.Util.requestAnimFrame(this._updateOpacity, this);
    }
}
