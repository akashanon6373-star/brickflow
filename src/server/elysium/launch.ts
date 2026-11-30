import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import {
  TransactionNotFoundError,
  TransactionReceiptNotFoundError,
  encodeFunctionData,
  formatEther,
  getAddress,
  isAddress,
  isHash,
  parseEventLogs,
  stringToHex,
  toHex,
  zeroAddress,
  zeroHash,
  type Hash,
} from "viem";
import { fail } from "../http";
import { memoryNonceStore, type NonceStore } from "../solana/intent";
import { getElysiumClient, MONTRA_CHAIN_ID, requireElysiumConfig } from "./config";
import {
  factoryAbi,
  montraFactoryKey,
  MONTRA_REGISTRY,
  NATIVE_HYPE,
  registryAbi,
} from "./montra";

export const ELYSIUM_INTENT_TTL_MS = 15 * 60_000;

interface MontraConfig {
  moduleSetId: bigint;
  quote: `0x${string}`;
  totalFeePips: number;
  enabled: boolean;
  exists: boolean;
}

async function getFactory() {
  const config = requireElysiumConfig();
  const client = getElysiumClient(config);
  const chainId = await client.getChainId();
  if (chainId !== MONTRA_CHAIN_ID) {
    fail(503, `The Montra RPC reports chain ID ${chainId}, not ${MONTRA_CHAIN_ID}.`);
  }
  const factory = await client.readContract({
    address: MONTRA_REGISTRY,
    abi: registryAbi,
    functionName: "get",
    args: [stringToHex(montraFactoryKey, { size: 32 })],
  });
  if (factory === zeroAddress) fail(503, "The Montra registry has not published its launch factory.");
  return { client, config, factory };
}

async function getLaunchConfig(factory: `0x${string}`, configId: number): Promise<MontraConfig> {
  const client = getElysiumClient();
  const row = await client.readContract({
    address: factory,
    abi: factoryAbi,
    functionName: "getConfig",
    args: [BigInt(configId)],
  });
  return {
    moduleSetId: row.moduleSetId,
    quote: row.quote,
    totalFeePips: Number(row.totalFeePips),
    enabled: row.enabled,
    exists: row.exists,
  };
}

export async function getMontraLaunchOptions() {
  const { client, factory } = await getFactory();
  const [count, launchFee, launchesEnabled] = await Promise.all([
    client.readContract({ address: factory, abi: factoryAbi, functionName: "configCount" }),
    client.readContract({ address: factory, abi: factoryAbi, functionName: "launchFee" }),
    client.readContract({ address: factory, abi: factoryAbi, functionName: "launchEnabled" }),
  ]);
  if (count > 100n) fail(502, "The Montra launch menu returned an unexpected number of rows.");

  const rows = await Promise.all(
    Array.from({ length: Number(count) }, async (_, id) => {
      const row = await getLaunchConfig(factory, id);
      return row.enabled && row.exists && row.quote.toLowerCase() === NATIVE_HYPE
        ? { id, feePercent: row.totalFeePips / 10_000, quote: "HYPE" }
        : null;
    }),
  );
  return {
    chainId: MONTRA_CHAIN_ID,
    launchEnabled: launchesEnabled,
    launchFeeHype: formatEther(launchFee),
    configs: rows.filter((row): row is NonNullable<typeof row> => row !== null),
  };
}

interface ElysiumLaunchInput {
  owner: unknown;
  name: unknown;
  symbol: unknown;
  description: unknown;
  logo: unknown;
  metadataURI: unknown;
  website: unknown;
  twitter: unknown;
  telegram: unknown;
  configId: unknown;
  supply: unknown;
}

interface ElysiumIntentPayload {
  v: 1;
  hash: string;
  owner: `0x${string}`;
  factory: `0x${string}`;
  value: string;
  chainId: number;
  tokenName: string;
  tokenSymbol: string;
  configId: number;
  supply: string;
  nonce: string;
  exp: number;
}

function hashRequest(to: `0x${string}`, data: `0x${string}`, value: bigint, chainId: number) {
  return createHash("sha256")
    .update(JSON.stringify({ to: to.toLowerCase(), data, value: value.toString(), chainId }))
    .digest("hex");
}

function seal(
  payload: Omit<ElysiumIntentPayload, "v" | "nonce" | "exp">,
  secret: string,
) {
  const encoded = Buffer.from(
    JSON.stringify({
      v: 1,
      ...payload,
      nonce: randomBytes(16).toString("hex"),
      exp: Date.now() + ELYSIUM_INTENT_TTL_MS,
    }),
  ).toString("base64url");
  const mac = createHmac("sha256", secret).update(encoded).digest().toString("base64url");
  return `${encoded}.${mac}`;
}

export function openElysiumIntent(token: string, secret: string): ElysiumIntentPayload | null {
  const [encoded, mac, extra] = token.split(".");
  if (!encoded || !mac || extra !== undefined) return null;
  const expected = createHmac("sha256", secret).update(encoded).digest();
  const given = Buffer.from(mac, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString()) as ElysiumIntentPayload;
    return payload.v === 1 ? payload : null;
  } catch {
    return null;
  }
}

function requireText(value: unknown, field: string, maxLength: number): string {
  if (typeof value !== "string" || value.trim().length < 1 || value.trim().length > maxLength) {
    fail(400, `"${field}" must be 1 to ${maxLength} characters.`);
  }
  return value.trim();
}

function requireOptionalText(value: unknown, field: string, maxLength: number): string {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value !== "string" || value.length > maxLength) fail(400, `"${field}" is too long.`);
  return value.trim();
}

function requireMetadataUri(value: unknown, field: string): string {
  const uri = requireText(value, field, 500);
  if (!/^(https:\/\/|ipfs:\/\/)\S+$/.test(uri)) {
    fail(400, `"${field}" must be a public https:// or ipfs:// URI.`);
  }
  return uri;
}

export async function prepareElysiumLaunch(input: ElysiumLaunchInput) {
  const { client, config, factory } = await getFactory();
  if (typeof input.owner !== "string" || !isAddress(input.owner)) fail(400, '"owner" must be a valid EVM address.');
  const owner = getAddress(input.owner);
  const name = requireText(input.name, "name", 32);
  const symbol = requireText(input.symbol, "symbol", 10).toUpperCase();
  if (!/^[A-Z0-9]{1,10}$/.test(symbol)) fail(400, "The symbol must be 1 to 10 letters or numbers.");
  const description = requireOptionalText(input.description, "description", 500);
  const logo = requireMetadataUri(input.logo, "logo");
  const metadataURI = requireMetadataUri(input.metadataURI, "metadataURI");
  const website = requireOptionalText(input.website, "website", 200);
  const twitter = requireOptionalText(input.twitter, "twitter", 100);
  const telegram = requireOptionalText(input.telegram, "telegram", 100);

  if (typeof input.configId !== "number" || !Number.isSafeInteger(input.configId) || input.configId < 0) {
    fail(400, '"configId" must be a valid Montra launch row.');
  }
  if (typeof input.supply !== "string" || !/^[1-9]\d{0,15}$/.test(input.supply)) {
    fail(400, '"supply" must be a whole-token amount from 1 billion to 1 quadrillion.');
  }
  const wholeSupply = BigInt(input.supply);
  if (wholeSupply < 1_000_000_000n || wholeSupply > 1_000_000_000_000_000n) {
    fail(400, '"supply" must be from 1 billion to 1 quadrillion tokens.');
  }

  const [launchesEnabled, launchFee, row] = await Promise.all([
    client.readContract({ address: factory, abi: factoryAbi, functionName: "launchEnabled" }),
    client.readContract({ address: factory, abi: factoryAbi, functionName: "launchFee" }),
    getLaunchConfig(factory, input.configId),
  ]);
  if (!launchesEnabled) fail(503, "Montra has temporarily paused launches.");
  if (!row.enabled || !row.exists) fail(400, "That Montra launch row is no longer available.");
  if (row.quote.toLowerCase() !== NATIVE_HYPE) fail(400, "Only HYPE-quoted Montra launch rows are supported.");

  const supply = wholeSupply * 10n ** 18n;
  const params = {
    name,
    symbol,
    metadataURI,
    profile: {
      logo,
      description,
      socials: { telegram, twitter, discord: "", website, extra: "" },
    },
    configId: BigInt(input.configId),
    supply,
    salt: toHex(randomBytes(32)),
    feeRecipients: [],
    feeShares: [],
    firstBuyAmount: 0n,
    firstBuyMinOut: 0n,
    permit: { deadline: 0n, v: 0, r: zeroHash, s: zeroHash },
  };
  const data = encodeFunctionData({
    abi: factoryAbi,
    functionName: "launch",
    args: [params],
  });
  const value = launchFee;
  let gas: bigint;
  let gasPrice: bigint;
  let balance: bigint;
  try {
    [gas, gasPrice, balance] = await Promise.all([
      client.estimateGas({ account: owner, to: factory, data, value }),
      client.getGasPrice(),
      client.getBalance({ address: owner }),
    ]);
  } catch (cause) {
    fail(502, `The Montra RPC could not estimate the launch: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
  const estimatedWei = value + gas * gasPrice;
  const estimatedNative = Number(formatEther(estimatedWei));
  if (estimatedNative > config.maxDeployNative) {
    fail(400, `The launch cost exceeds the configured cap of ${config.maxDeployNative} HYPE.`);
  }
  if (balance < estimatedWei) {
    fail(400, `The wallet needs about ${estimatedNative} HYPE for this launch but has insufficient funds.`);
  }

  const intent = seal(
    {
      hash: hashRequest(factory, data, value, config.chainId!),
      owner,
      factory,
      value: value.toString(),
      chainId: config.chainId!,
      tokenName: name,
      tokenSymbol: symbol,
      configId: input.configId,
      supply: supply.toString(),
    },
    config.intentSecret!,
  );
  return {
    transaction: { to: factory, from: owner, data, value: toHex(value), chainId: config.chainId },
    intent,
    expiresInSeconds: ELYSIUM_INTENT_TTL_MS / 1000,
    estimatedNativeCost: String(estimatedNative),
    review: {
      platform: "Montra",
      network: "Elysium",
      chainId: config.chainId!,
      owner,
      name,
      symbol,
      supply: input.supply,
      decimals: 18,
      pair: "HYPE",
      feeTier: `${row.totalFeePips / 10_000}%`,
      firstBuy: "None",
      launchFeeHype: formatEther(value),
    },
    warnings: [
      "Montra creates the token and its Uniswap v4 pool, and locks the full supply as liquidity in one transaction.",
      "The token has 18 decimals and its supply cannot be increased after launch.",
      "Elysium transactions are irreversible. Check the name, metadata, HYPE fee tier and wallet before signing.",
      "This is not legal, tax or investment advice.",
    ],
  };
}

const localElysiumNonces = memoryNonceStore();

export async function verifyElysiumLaunch(
  txHash: string,
  token: string,
  options: { secret: string; chainId: number; nonces?: NonceStore; now?: number } = {
    secret: requireElysiumConfig().intentSecret!,
    chainId: requireElysiumConfig().chainId!,
  },
) {
  if (!isHash(txHash)) fail(400, '"txHash" is not a valid EVM transaction hash.');
  const payload = openElysiumIntent(token, options.secret);
  if (!payload) fail(400, "This launch was not prepared by this server.");
  const now = options.now ?? Date.now();
  if (payload.chainId !== options.chainId) fail(400, "This launch was prepared for a different Elysium network.");
  if (payload.exp < now) fail(400, "The review expired. Prepare the launch again.");

  const { client, factory } = await getFactory();
  if (factory.toLowerCase() !== payload.factory.toLowerCase()) {
    fail(400, "The Montra launch factory changed after this transaction was prepared.");
  }
  let transaction;
  try {
    transaction = await client.getTransaction({ hash: txHash as Hash });
  } catch (cause) {
    if (cause instanceof TransactionNotFoundError) return { verified: false, state: "pending" as const };
    fail(502, `The Montra RPC could not read the transaction: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
  if (transaction.from.toLowerCase() !== payload.owner.toLowerCase()) fail(400, "The transaction sender is not the reviewed wallet.");
  if (transaction.to?.toLowerCase() !== payload.factory.toLowerCase()) fail(400, "The transaction does not call Montra's launch factory.");
  if (transaction.chainId !== payload.chainId) fail(400, "The transaction is on a different Elysium network.");
  if (transaction.value.toString() !== payload.value) fail(400, "The transaction does not use the reviewed HYPE value.");
  if (hashRequest(payload.factory, transaction.input, transaction.value, payload.chainId) !== payload.hash) {
    fail(400, "The launch transaction is not the one that was reviewed.");
  }

  let receipt;
  try {
    receipt = await client.getTransactionReceipt({ hash: txHash as Hash });
  } catch (cause) {
    if (cause instanceof TransactionReceiptNotFoundError) return { verified: false, state: "pending" as const };
    fail(502, `The Montra RPC could not read the launch receipt: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
  if (receipt.status !== "success") fail(400, "The Montra launch transaction failed.");
  const launched = parseEventLogs({
    abi: factoryAbi,
    eventName: "TokenLaunched",
    logs: receipt.logs,
    strict: false,
  }).find((event) =>
    event.address.toLowerCase() === payload.factory.toLowerCase()
      && event.args.creator?.toLowerCase() === payload.owner.toLowerCase()
      && event.args.configId === BigInt(payload.configId)
      && event.args.supply === BigInt(payload.supply)
      && event.args.quote?.toLowerCase() === NATIVE_HYPE,
  );
  if (!launched || !launched.args.token || launched.args.token === zeroAddress || !launched.args.poolId) {
    fail(400, "The transaction receipt does not contain the reviewed Montra token launch.");
  }
  if (!(await (options.nonces ?? localElysiumNonces).use(payload.nonce, payload.exp))) {
    fail(409, "This launch was already verified.");
  }
  return {
    verified: true,
    state: "confirmed" as const,
    contractAddress: launched.args.token,
    poolId: launched.args.poolId,
    transactionHash: txHash,
    launchUrl: `https://montramarkets.xyz/token/${launched.args.token.toLowerCase()}`,
  };
}
