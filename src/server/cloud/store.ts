import type { Effect, Receipt, Services, Value, Workspace } from "@/engine/types";
import { randomUUID } from "node:crypto";
import type { PumpTradeCursor } from "./pump-trades";

/** Per event brick: what the scheduler last saw, so triggers fire once per crossing or interval. */
export interface TriggerState {
  lastFiredAt?: number;
  lastVolume?: number;
  lastTradeId?: string;
  pumpCursor?: PumpTradeCursor;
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
export type TradeProposal = Extract<Effect, { kind: "trade-proposal" }>;

export interface TradeApproval {
  id: string;
  userId: string;
  deploymentId: string;
  runId: string;
  blockId: string;
  sourceId: string;
  chain: "solana" | "elysium";
  side: "buy" | "sell";
  token: string;
  amountUsd: number;
  status: "pending" | "confirmed" | "rejected" | "failed";
  transactionHash: string | null;
  createdAt: string;
}

export interface CloudStore {
  listActiveDeployments(): Promise<Deployment[]>;
  getDeployment(id: string): Promise<Deployment | null>;
  saveState(id: string, state: Record<string, TriggerState>): Promise<void>;
  saveRun(deployment: Deployment, receipt: Receipt): Promise<void>;
  /** Proposals wait here until a person reviews and signs them in their own wallet. */
  createApproval(deployment: Deployment, runId: string, proposal: TransferProposal): Promise<void>;
  createTradeApproval(deployment: Deployment, runId: string, proposal: TradeProposal): Promise<void>;
  listTradeApprovals(userId: string): Promise<TradeApproval[]>;
  getTradeApproval(userId: string, id: string): Promise<TradeApproval | null>;
  finishTradeApproval(userId: string, id: string, status: "confirmed" | "rejected" | "failed", transactionHash?: string): Promise<boolean>;
  memory(deployment: Deployment): Services["memory"];
}

/** In-memory store for tests and local experiments. */
export function memoryCloudStore(deployments: Deployment[] = []) {
  const runs: { deploymentId: string; receipt: Receipt }[] = [];
  const approvals: { deploymentId: string; runId: string; proposal: TransferProposal; status: "pending" }[] = [];
  const tradeApprovals: TradeApproval[] = [];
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
    async createTradeApproval(deployment, runId, proposal) {
      if (tradeApprovals.some((approval) => approval.deploymentId === deployment.id && approval.sourceId === proposal.sourceId && approval.blockId === proposal.blockId)) {
        return;
      }
      tradeApprovals.push({
        id: randomUUID(),
        userId: deployment.userId,
        deploymentId: deployment.id,
        runId,
        blockId: proposal.blockId,
        sourceId: proposal.sourceId,
        chain: proposal.chain,
        side: proposal.side,
        token: proposal.token,
        amountUsd: proposal.usd,
        status: "pending",
        transactionHash: null,
        createdAt: new Date().toISOString(),
      });
    },
    async listTradeApprovals(userId) {
      return tradeApprovals.filter((approval) => approval.userId === userId);
    },
    async getTradeApproval(userId, id) {
      return tradeApprovals.find((approval) => approval.userId === userId && approval.id === id) ?? null;
    },
    async finishTradeApproval(userId, id, status, transactionHash) {
      const approval = tradeApprovals.find((item) => item.userId === userId && item.id === id && item.status === "pending");
      if (!approval) return false;
      approval.status = status;
      approval.transactionHash = transactionHash ?? null;
      return true;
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
  return { store, deployments, runs, approvals, tradeApprovals, memories };
}
