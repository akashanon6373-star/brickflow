import { route } from "@/server/http";
import { integrationStatus } from "@/server/status";

export const GET = route(async () => ({ integrations: integrationStatus() }));
