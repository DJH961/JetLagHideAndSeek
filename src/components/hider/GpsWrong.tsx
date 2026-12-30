/** "My GPS is wrong", wherever a warning goes by GPS. One tap ends them all. */
import { useStore } from "@nanostores/react";

import { Note } from "@/components/share/parts";
import { gpsIsWrong, gpsNoteDue } from "@/lib/hiderController";

import { actionClass } from "./styles";

export const GpsWrong = () => (
    <button type="button" className={actionClass} onClick={gpsIsWrong}>
        My GPS is wrong
    </button>
);

/** In a room the other side finds it in the round notes. */
export const GpsNote = () =>
    useStore(gpsNoteDue) && (
        <Note>
            &ldquo;My GPS is wrong&rdquo; goes into Round notes. The seekers can
            see it.
        </Note>
    );
