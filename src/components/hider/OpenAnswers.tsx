/** Questions which wait for this hider's answer, in their own color. */
import { useStore } from "@nanostores/react";

import { Disc } from "@/components/cards/Disc";
import { useOpenAnswers } from "@/components/game/AnswerTimer";
import { Camera, CircleHelp, Hourglass, Timer } from "@/components/icons";
import { questionIcon, SubjectTile } from "@/components/SubjectTile";
import { NeedsYou, Sign, SIGN_BUTTON } from "@/components/tabs/parts";
import { colorblindMode, questionColours } from "@/lib/appearance";
import { questions } from "@/lib/context";
import { questionStyle } from "@/lib/questionStyle";

import { actionClass, primaryClass } from "./styles";

export const OpenAnswers = () => {
    const open = useOpenAnswers();
    const list = useStore(questions);
    const colorblind = useStore(colorblindMode);
    useStore(questionColours);
    return open.map(({ ask, number, held, late, waits, end, open: show }) => {
        const state = held
            ? `answer sent, seen in ${end}`
            : late || waits
              ? end
              : `${end} left`;
        const question = list.find((q) => q.key === ask.key);
        if (!question || held) {
            return (
                <NeedsYou
                    key={ask.key}
                    icon={
                        held
                            ? Hourglass
                            : ask.type === "photo"
                              ? Camera
                              : CircleHelp
                    }
                    quiet={held}
                    title={ask.label}
                    text={`Question ${number || ""}, ${state}`}
                    action={
                        <button
                            type="button"
                            className={held ? actionClass : primaryClass}
                            onClick={show}
                        >
                            {held ? "See it" : "Answer"}
                        </button>
                    }
                />
            );
        }
        const { fill, ink } = questionStyle(question, colorblind);
        return (
            <Sign
                key={ask.key}
                bandStyle={{ backgroundColor: fill, color: ink }}
                disc={
                    <span className="flex shrink-0 items-center gap-1 pl-1">
                        <Disc
                            number={number}
                            kind={question.id}
                            of={question}
                        />
                        <SubjectTile
                            kind={question.id}
                            of={question}
                            icon={questionIcon(question)}
                            onBand
                            className="size-[34px]"
                        />
                    </span>
                }
                title={ask.label}
                subIcon={Timer}
                sub={
                    <span role="timer" className={late ? "font-semibold" : ""}>
                        {state}
                    </span>
                }
                action={
                    <button
                        type="button"
                        className={`${SIGN_BUTTON} px-4 text-[15px]`}
                        onClick={show}
                    >
                        Answer
                    </button>
                }
            />
        );
    });
};
