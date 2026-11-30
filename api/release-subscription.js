import { createReleaseSubscriptionHandler } from "../server/release-subscription.js";

const handle = createReleaseSubscriptionHandler();
export const GET = handle;
export const POST = handle;
