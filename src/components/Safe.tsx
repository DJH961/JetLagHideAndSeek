import { Component, type ReactNode } from "react";

/**
 * Keeps a fault in one part of the app from blanking all of it, which would
 * end a game. `name` says what is missing; without it nothing is shown.
 */
export class Safe extends Component<
    { children: ReactNode; name?: string },
    { failed: boolean }
> {
    state = { failed: false };

    static getDerivedStateFromError() {
        return { failed: true };
    }

    componentDidCatch(error: unknown) {
        console.error(error);
    }

    render() {
        if (!this.state.failed) return this.props.children;
        if (!this.props.name) return null;
        return (
            <div
                role="alert"
                className="flex flex-col gap-2 bg-background p-4 text-[15px] text-foreground"
            >
                <p>
                    Something went wrong in {this.props.name}. Your game is
                    saved.
                </p>
                <div className="flex gap-2">
                    <button
                        type="button"
                        className="min-h-11 rounded-md border border-input px-4 font-semibold"
                        onClick={() => this.setState({ failed: false })}
                    >
                        Try again
                    </button>
                    <button
                        type="button"
                        className="min-h-11 rounded-md border border-input px-4 font-semibold"
                        onClick={() => location.reload()}
                    >
                        Reload
                    </button>
                </div>
            </div>
        );
    }
}
