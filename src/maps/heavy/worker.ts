import { jobs } from "./jobs";

self.onmessage = ({ data: { job, args } }: MessageEvent) => {
    try {
        const result = (jobs as any)[job](...args);
        self.postMessage({ result });
    } catch (error) {
        self.postMessage({
            error: error instanceof Error ? error.message : String(error),
        });
    }
};
