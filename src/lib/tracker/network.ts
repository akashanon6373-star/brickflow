/**
 * Wallet relationship graph with the discovery limits from the spec:
 *
 *   - at most 50 automatically discovered wallets
 *   - at most 2 automatic relationship hops
 *   - a wallet is never labelled "developer" from a single transfer alone
 *
 * The graph is built from evidence edges only. Each edge carries the
 * relationship type and the transaction signatures that back it. Manual
 * wallets (added by the user) are always allowed regardless of the caps.
 */
import type {
  NetworkGraph,
  NetworkNode,
  RelationshipType,
  WalletRelationship,
} from "./types";

const MAX_DISCOVERED_WALLETS = 50;
const MAX_HOPS = 2;
/** A wallet needs transfers in >= 2 distinct relationships (or explicit
 * verification) before it is treated as a developer, not just a payee. */
const MIN_EVIDENCE_FOR_DEVELOPER = 2;

export interface DiscoveredEdge {
  source: string;
  target: string;
  type: RelationshipType;
  evidenceSignatures: string[];
  discoveredAtMs: number;
}

export function emptyGraph(): NetworkGraph {
  return { nodes: [], edges: [] };
}

/**
 * Fold a batch of evidence edges into the graph, honouring the discovery caps.
 * Pure: returns a new graph. Wallets beyond the cap are dropped and reported,
 * so a caller can surface "N more discovered but not tracked".
 */
export function addEdges(
  graph: NetworkGraph,
  newEdges: DiscoveredEdge[],
  maxDiscovered: number = MAX_DISCOVERED_WALLETS,
): { graph: NetworkGraph; dropped: number } {
  const nodes = new Map(graph.nodes.map((n) => [n.wallet, n]));
  const edges = [...graph.edges];

  const known = (w: string): boolean => nodes.has(w);
  let untracked = new Set(
    [...nodes.values()].filter((n) => n.role !== "manual").map((n) => n.wallet),
  );
  const droppedCounters = { count: 0 };

  const ensureNode = (w: string, role?: NetworkNode["role"]): boolean => {
    if (known(w)) return true;
    // Respect the discovered cap (manual nodes never count against it).
    if (!role || role !== "manual") {
      if (untracked.size >= maxDiscovered) {
        droppedCounters.count += 1;
        return false;
      }
      untracked = new Set([...untracked, w]);
    }
    const node: NetworkNode = {
      wallet: w,
      role: role ?? "unknown",
      label: null,
      excluded: false,
    };
    nodes.set(w, node);
    return true;
  };

  for (const e of newEdges) {
    if (!ensureNode(e.source) || !ensureNode(e.target)) continue;
    // Idempotent: an edge with the same source/target/type is kept once.
    const exists = edges.some(
      (x) => x.source === e.source && x.target === e.target && x.type === e.type,
    );
    if (exists) continue;
    edges.push(toRelationship(e));
  }

  // A single transfer is not enough to label a developer. upgradeRoles mutates
  // the node map in place; the returned map is the same object.
  upgradeRoles(nodes, edges);
  return {
    graph: { nodes: [...nodes.values()], edges },
    dropped: droppedCounters.count,
  };
}

/**
 * A hop-limited traversal from a set of seed wallets, following only the
 * relationship types allowed to expand. Funding and repeated-transfer edges
 * may expand (bounded), but fee-configuration edges only anchor a node — they
 * never recursively pull in every wallet that has ever been paid.
 */
const EXPANDING_TYPES: ReadonlySet<RelationshipType> = new Set([
  "funding",
  "repeated-transfer",
  "fee-distribution",
]);

export function expandFromSeeds(
  graph: NetworkGraph,
  seeds: string[],
  hops: number = MAX_HOPS,
): string[] {
  const bySource = new Map<string, WalletRelationship[]>();
  const byTarget = new Map<string, WalletRelationship[]>();
  for (const e of graph.edges) {
    push(bySource, e.source, e);
    push(byTarget, e.target, e);
  }
  const seen = new Set<string>(seeds);
  let frontier = seeds;
  for (let depth = 0; depth < hops; depth += 1) {
    const next: string[] = [];
    for (const w of frontier) {
      for (const e of [...(bySource.get(w) ?? []), ...(byTarget.get(w) ?? [])]) {
        if (!EXPANDING_TYPES.has(e.type)) continue;
        const other = e.source === w ? e.target : e.source;
        if (seen.has(other)) continue;
        seen.add(other);
        next.push(other);
      }
    }
    frontier = next;
  }
  return [...seen];
}

function upgradeRoles(nodes: Map<string, NetworkNode>, edges: WalletRelationship[]): Map<string, NetworkNode> {
  const evidencePer = new Map<string, Set<RelationshipType>>();
  for (const e of edges) {
    for (const w of [e.source, e.target]) {
      const set = evidencePer.get(w) ?? new Set<RelationshipType>();
      set.add(e.type);
      evidencePer.set(w, set);
    }
  }
  for (const [wallet, node] of nodes) {
    if (node.role === "manual" || node.role === "creator") continue;
    const kinds = evidencePer.get(wallet);
    const strong = kinds &&
      [...kinds].some((t) => t === "fee-configuration" || t === "funding") &&
      kinds.size >= MIN_EVIDENCE_FOR_DEVELOPER;
    if (strong) {
      node.role = node.role === "unknown" ? "connected-developer" : node.role;
    }
  }
  return nodes;
}

function toRelationship(e: DiscoveredEdge): WalletRelationship {
  return {
    source: e.source,
    target: e.target,
    type: e.type,
    evidenceSignatures: e.evidenceSignatures,
    confidence: "derived",
    discoveredAtMs: e.discoveredAtMs,
    verifiedByUser: false,
  };
}

function push<T>(m: Map<string, T[]>, key: string, val: T): void {
  const arr = m.get(key);
  if (arr) arr.push(val);
  else m.set(key, [val]);
}

export { MAX_DISCOVERED_WALLETS, MAX_HOPS };
