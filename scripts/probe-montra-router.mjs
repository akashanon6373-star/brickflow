// Dump ALL 4-byte words pushed in the Montra router/factory bytecode and resolve the
// dispatchers against 4byte.directory, to learn the real ABI.
import { createPublicClient, http } from "viem";
import { writeFileSync } from "node:fs";

const RPC = "https://rpc.montramarkets.xyz";
const TARGETS = [
  ["ROUTER", "0xc6E9a8E1a99023B67067B8A3605403b8d7B3A157"],
  ["FACTORY", "0x38D3ef3A06D18fA3286Fb5dEAfe611be725fcD15"],
];

async function resolve(selector) {
  const res = await fetch(
    `https://www.4byte.directory/api/v1/signatures/?hex_signature=${selector}&limit=5`,
  );
  const data = await res.json();
  return (data.results ?? []).map((r) => r.text_signature);
}

/** Extract every PUSH4 word from a hex bytecode string. The hex string is 2 chars per byte,
 *  so the opcode `0x63` is the two characters "63". */
function extractPush4(hexString) {
  const words = new Set();
  const s = hexString.replace(/^0x/, "");
  for (let i = 0; i + 10 <= s.length; i += 2) {
    if (s.slice(i, i + 2) === "63") words.add(s.slice(i + 2, i + 10));
  }
  return [...words].sort();
}

(async () => {
  for (const [name, addr] of TARGETS) {
    const c = createPublicClient({ transport: http(RPC) });
    const bc = await c.getBytecode({ address: addr });
    const words = extractPush4(bc);
    console.log(`\n=== ${name} (${addr}) — ${words.length} distinct PUSH4 words ===`);
    writeFileSync(`scripts/.montra-${name.toLowerCase()}-p4.txt`, words.join("\n"));

    // Only resolve the plausible dispatchers: the leading window where a contract's
    // dispatcher table lives (usually the first few dozen selectors in the code).
    // We resolve every word but skip the obvious data constants (all-zeros and ones that
    // don't resolve to anything at 4byte.directory).
    const results = [];
    for (const sel of words) {
      const sigs = await resolve(`0x${sel}`).catch(() => []);
      if (sigs.length) results.push({ sel, sigs });
    }
    console.log(`Resolved ${results.length} / ${words.length}:`);
    for (const { sel, sigs } of results) console.log(`  0x${sel}  ${sigs.join("  |  ")}`);
  }
})().catch((e) => {
  console.error("probe failed:", e.message);
  process.exit(1);
});
