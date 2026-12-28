/**
 * URL of the deployed Worker in `worker/`; empty means sharing is disabled.
 * Set PUBLIC_SHARE_API_URL to test against a local one.
 */
export const SHARE_API_URL: string =
    import.meta.env.PUBLIC_SHARE_API_URL ??
    "https://jetlag-share.hs-djh.workers.dev";
