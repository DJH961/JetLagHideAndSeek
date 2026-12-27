/**
 * Lets the browser draw and take input before the work goes on. Unlike a
 * timer this is not slowed down in the background or when used in a row.
 */
export const nextTask = () =>
    new Promise<void>((resolve) => {
        if (
            typeof window === "undefined" ||
            typeof MessageChannel === "undefined"
        ) {
            setTimeout(resolve);
            return;
        }
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = () => {
            port1.close();
            resolve();
        };
        port2.postMessage(null);
    });
