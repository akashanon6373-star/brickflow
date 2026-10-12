import type { Effect, Receipt, Services, Value, Workspace } from "@/engine/types";

/** Per event brick: what the scheduler last saw, so triggers fire once per crossing or interval. */
export interface TriggerState {
  lastFiredAt?: number;
  lastVolume?: number;
}

export interface Deployment {
  id: string;
  userId: string;
  name: string;
  /** A snapshot of the program taken at "Deploy 24/7"; later edits do not change it until it is updated. */
  workspace: Workspace;
  version: number;
  status: "active" | "paused";
  webhookSecret: string;
  transferLimitSol: number;
  previewLimitUsd: number;
  state: Record<string, TriggerState>;
}

export type TransferProposal = Extract<Effect, { kind: "transfer-proposal" }>;

export interface CloudStore {
  listActiveDeployments(): Promise<Deployment[]>;
  getDeployment(id: string): Promise<Deployment | null>;
  saveState(id: string, state: Record<string, TriggerState>): Promise<void>;
  saveRun(deployment: Deployment, receipt: Receipt): Promise<void>;
  /** Proposals wait here until a person reviews and signs them in their own wallet. */
  createApproval(deployment: Deployment, runId: string, proposal: TransferProposal): Promise<void>;
  memory(deployment: Deployment): Services["memory"];
}

/** In-memory store for tests and local experiments. */
export function memoryCloudStore(deployments: Deployment[] = []) {
  const runs: { deploymentId: string; receipt: Receipt }[] = [];
  const approvals: { deploymentId: string; runId: string; proposal: TransferProposal; status: "pending" }[] = [];
  const memories = new Map<string, Value>();
  const store: CloudStore = {
    async listActiveDeployments() {
      return deployments.filter((d) => d.status === "active");
    },
    async getDeployment(id) {
      return deployments.find((d) => d.id === id) ?? null;
    },
    async saveState(id, state) {
      const deployment = deployments.find((d) => d.id === id);
      if (deployment) deployment.state = state;
    },
    async saveRun(deployment, receipt) {
      runs.push({ deploymentId: deployment.id, receipt });
    },
    async createApproval(deployment, runId, proposal) {
      approvals.push({ deploymentId: deployment.id, runId, proposal, status: "pending" });
    },
    memory(deployment) {
      const key = (agent: string, name: string) => `${deployment.id}:${agent}:${name}`;
      return {
        async get(agent, name) {
          return memories.get(key(agent, name)) ?? null;
        },
        async set(agent, name, value) {
          memories.set(key(agent, name), value);
        },
      };
    },
  };
  return { store, deployments, runs, approvals, memories };
}
