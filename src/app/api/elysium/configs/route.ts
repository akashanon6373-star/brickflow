import { route } from "@/server/http";
import { getMontraLaunchOptions } from "@/server/elysium/launch";

export const GET = route(async () => getMontraLaunchOptions());
