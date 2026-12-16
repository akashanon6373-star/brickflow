// Probe the live Montra contracts: registry, factory, router — see what functions exist.
import { createPublicClient, http, stringToHex, zeroAddress, parseAbi } from "viem";

const RPC = "https://rpc.montramarkets.xyz";
const REG = "0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7";
const FACTORY = "0x38D3ef3A06D18fA3286Fb5dEAfe611be725fcD15";
const ROUTER = "0xc6E9a8E1a99023B67067B8A3605403b8d7B3A157";

const c = createPublicClient({ transport: http(RPC), chain: { id: 99901, rpcUrls: { http: [RPC] } } });

// First 4 bytes of the deployed bytecode = selector of first function; we can read more of the
// dispatch table from the code. Simpler: read the deployed size and try a handful of view calls
// with guessed names to see which one the protocol answers.
async function tryRead(addr, abi, fn, args) {
  try {
    const r = await c.readContract({ address: addr, abi, functionName: fn, args, cache: false });
    console.log(`  ${fn}(${args?.join(",") ?? ""}) =>`, r);
  } catch (e) {
    const kind = e.code ?? e.details ?? e.message?.slice(0, 120);
    console.log(`  ${fn} -> ${kind}`);
  }
}

(async () => {
  console.log("== sizes ==");
  for (const [n, a] of [["registry", REG], ["factory", FACTORY], ["router", ROUTER]]) {
    const bc = await c.getBytecode({ address: a });
    console.log(n, "code bytes:", bc.length / 2);
  }

  console.log("\n== factory views (known from repo) ==");
  const fview = parseAbi([
    "function configCount() view returns (uint256)",
    "function launchFee() view returns (uint256)",
    "function launchEnabled() view returns (bool)",
    "function getConfig(uint256 id) view returns ((uint256 moduleSetId,address quote,uint256 baseSupply,int24 tickSpacing,int24 startTick,uint24 graduationTicks,uint24 lpLineTicks,uint24 totalFeePips,uint24 totalFeeMinPips,uint24 protocolFeePips,uint24 lpFeePips,uint24 earlyBuyFeeStartPips,uint32 earlyBuyFeeWindow,address liquidityPolicy,bool liquiditySealed,uint32 streamDuration,uint16 pushBountyBps,uint128 pushFloor,bool enabled,bool exists))",
    "function token(address) view returns (uint256)",
    "function launched(address) view returns (bytes32)",
  ]);
  await tryRead(FACTORY, fview, "configCount");
  await tryRead(FACTORY, fview, "launchFee");
  await tryRead(FACTORY, fview, "launchEnabled");

  console.log("\n== factory guessed views ==");
  const guessed = parseAbi([
    "function feeRecipient() view returns (address)",
    "function protocolFeePips() view returns (uint256)",
    "function cashbackEnabled() view returns (bool)",
    "function cashbackPips() view returns (uint256)",
    "function taxPips() view returns (uint256)",
    "function owner() view returns (address)",
    "function modules(uint256) view returns (address)",
    "function moduleSetOf(address) view returns (uint256)",
    "function tokenController() view returns (address)",
    "function tokenControllerOf(address) view returns (address)",
    "function claimable(address) view returns (uint256)",
    "function unclaimed(address) view returns (uint256)",
    "function pending(address) view returns (uint256)",
    "function streamDuration() view returns (uint32)",
    "function factory() view returns (address)",
  ]);
  await tryRead(FACTORY, guessed, "owner");
  await tryRead(FACTORY, guessed, "feeRecipient");
  await tryRead(FACTORY, guessed, "tokenController");
  await tryRead(FACTORY, guessed, "moduleSetOf");
  await tryRead(FACTORY, guessed, "cashbackPips");
  await tryRead(FACTORY, guessed, "taxPips");

  console.log("\n== router guessed views ==");
  const routerGuess = parseAbi([
    "function owner() view returns (address)",
    "function factory() view returns (address)",
    "function vault() view returns (address)",
    "function quoteOf(bytes32) view returns (address)",
    "function priceOf(bytes32) view returns (uint256)",
    "function fees(bytes32) view returns (uint256)",
    "function cashbackPool() view returns (address)",
    "function position(bytes32) view returns (uint256)",
  ]);
  for (const fn of ["owner", "factory", "vault", "cashbackPool"]) {
    await tryRead(ROUTER, routerGuess, fn);
  }

  // Dump raw bytecode heads of both to look for selector prefixes of interest
  console.log("\n== bytecode heads (first 256 bytes) ==");
  for (const [n, a] of [["factory", FACTORY], ["router", ROUTER]]) {
    const bc = await c.getBytecode({ address: a });
    const hex = bc.replace(/^0x/, "");
    // selectors = 4-byte chunks starting from the dispatch table; just show a window
    console.log(n, "head:", hex.slice(0, 128), "…");
  }

  console.log("\n== live launch rows ==");
  const count = await c.readContract({ address: FACTORY, abi: parseAbi(["function configCount() view returns (uint256)"]), functionName: "configCount" }).catch(() => null);
  if (count) {
    console.log("configCount =", count);
    const n = Number(count) < 5 ? Number(count) : 5;
    for (let i = 0; i < n; i++) {
      await tryRead(FACTORY, fview, "getConfig", [BigInt(i)]);
    }
  }
})();
