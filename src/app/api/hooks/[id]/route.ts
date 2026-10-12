import { runDeployment } from "@/server/cloud/runner";
import { supabaseCloudStore } from "@/server/cloud/supabase";
import { verifyHookSignature } from "@/server/cloud/hooks";
import { fail, rateLimit, readText, route } from "@/server/http";
import { getSolanaConfig } from "@/server/solana/config";
import { serverServices } from "@/server/status";
import type { FieldValue } from "@/engine/types";

export const maxDuration = 60;

/**
 * Inbound webhook for a deployed agent. The caller signs `${timestamp}.${body}` with the deployment's
 * webhook secret (HMAC-SHA256, hex) and sends it as x-brickflow-signature with x-brickflow-timestamp.
 * Body: {"name": "hook name", "payload": {"key": "value"}}.
 */
export const POST = route(async (request, context: { params: Promise<{ id: string }> }) => {
  rateLimit(request, "hooks", 30);
  const { id } = await context.params;
  const store = supabaseCloudStore();
  if (!store) fail(503, "The cloud runner is not configured.");

  const raw = await readText(request);
  const deployment = /^[0-9a-f-]{36}$/i.test(id) ? await store.getDeployment(id) : null;
  const problem = verifyHookSignature({
    secret: deployment?.webhookSecret,
    signature: request.headers.get("x-brickflow-signature"),
    timestamp: request.headers.get("x-brickflow-timestamp"),
    body: raw,
  });
  // The same answer for an unknown deployment and a bad signature, so ids cannot be probed.
  if (!deployment || problem) fail(401, "Unauthorized.");
  if (deployment.status !== "active") fail(409, "This agent is paused.");

  let body: { name?: unknown; payload?: unknown };
  try {
    body = JSON.parse(raw || "{}");
  } catch {
    fail(400, "The request body must be JSON.");
  }
  if (typeof body.name !== "string" || !body.name) fail(400, '"name" is required.');
  const payload: Record<string, FieldValue> = {};
  if (typeof body.payload === "object" && body.payload !== null) {
    for (const [key, value] of Object.entries(body.payload).slice(0, 50)) {
      if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") payload[key] = value;
    }
  }

  const receipt = await runDeployment(
    store,
    deployment,
    { type: "webhook", name: body.name, payload },
    { services: serverServices(), maxTransferSol: getSolanaConfig().maxTxSol },
  );
  return { runId: receipt.runId, outcome: receipt.outcome };
});
