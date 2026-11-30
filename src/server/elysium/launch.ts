import { createHmac, createHash, randomBytes, timingSafeEqual } from "node:crypto";
import solc from "solc";
import { encodeDeployData, isAddress, getAddress, formatEther, isHash, type Hash } from "viem";
import { fail } from "../http";
import { getElysiumClient, requireElysiumConfig } from "./config";
import { memoryNonceStore, type NonceStore } from "../solana/intent";

export const ELYSIUM_INTENT_TTL_MS = 60_000;

const ERC20_SOURCE = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract BrickFlowERC20 {
    string public name;
    string public symbol;
    uint8 public decimals;
    uint256 public totalSupply;

    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    constructor(string memory tokenName, string memory tokenSymbol, uint8 tokenDecimals, uint256 tokenSupply, address owner) {
        name = tokenName;
        symbol = tokenSymbol;
        decimals = tokenDecimals;
        totalSupply = tokenSupply;
        balanceOf[owner] = tokenSupply;
        emit Transfer(address(0), owner, tokenSupply);
    }

    function transfer(address to, uint256 value) external returns (bool) {
        require(balanceOf[msg.sender] >= value, "balance");
        balanceOf[msg.sender] -= value;
        balanceOf[to] += value;
        emit Transfer(msg.sender, to, value);
        return true;
    }

    function approve(address spender, uint256 value) external returns (bool) {
        allowance[msg.sender][spender] = value;
        emit Approval(msg.sender, spender, value);
        return true;
    }

    function transferFrom(address from, address to, uint256 value) external returns (bool) {
        require(allowance[from][msg.sender] >= value, "allowance");
        require(balanceOf[from] >= value, "balance");
        allowance[from][msg.sender] -= value;
        balanceOf[from] -= value;
        balanceOf[to] += value;
        emit Transfer(from, to, value);
        return true;
    }
}`;

export interface PreparedElysiumLaunch {
  transaction: {
    to: null;
    from: `0x${string}`;
    data: `0x${string}`;
    chainId: number;
  };
  intent: string;
  expiresInSeconds: number;
  review: Record<string, string | number | boolean | null>;
  warnings: string[];
  estimatedNativeCost: string;
}

function compileBytecode(): `0x${string}` {
  const input = {
    language: "Solidity",
    sources: { "BrickFlowERC20.sol": { content: ERC20_SOURCE } },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      outputSelection: { "*": { "*": ["evm.bytecode"] } },
    },
  };
  const output = JSON.parse(solc.compile(JSON.stringify(input)));
  const error = output.errors?.find((item: { severity: string }) => item.severity === "error");
  if (error) fail(500, `Could not compile the Elysium token contract: ${error.formattedMessage}`);
  const bytecode = output.contracts?.["BrickFlowERC20.sol"]?.BrickFlowERC20?.evm?.bytecode?.object;
  if (!bytecode) fail(500, "Could not generate the Elysium token bytecode.");
  return `0x${bytecode}`;
}

function seal(data: `0x${string}`, owner: `0x${string}`, name: string, symbol: string, cluster: number, secret: string) {
  const payload = {
    v: 1,
    hash: createHash("sha256").update(Buffer.from(data.slice(2), "hex")).digest("hex"),
    owner,
    name,
    symbol,
    chainId: cluster,
    nonce: randomBytes(16).toString("hex"),
    exp: Date.now() + ELYSIUM_INTENT_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const mac = createHmac("sha256", secret).update(Buffer.from(encoded)).digest().toString("base64url");
  return `${encoded}.${mac}`;
}

export async function prepareElysiumLaunch(input: {
  owner: unknown;
  name: unknown;
  symbol: unknown;
  decimals: unknown;
  supply: unknown;
}) {
  const config = requireElysiumConfig();
  if (typeof input.owner !== "string" || !isAddress(input.owner)) fail(400, '"owner" must be a valid EVM address.');
  const owner = getAddress(input.owner);
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const symbol = typeof input.symbol === "string" ? input.symbol.trim().toUpperCase() : "";
  if (name.length < 1 || name.length > 64) fail(400, "The name must be 1 to 64 characters.");
  if (!/^[A-Z0-9]{1,12}$/.test(symbol)) fail(400, "The symbol must be 1 to 12 letters or numbers.");
  if (typeof input.decimals !== "number" || !Number.isInteger(input.decimals) || input.decimals < 0 || input.decimals > 18) {
    fail(400, "Decimals must be a whole number from 0 to 18.");
  }
  if (typeof input.supply !== "string" || !/^[1-9]\d{0,75}$/.test(input.supply)) {
    fail(400, "Supply must be a whole number of tokens above zero.");
  }

  const power = 10n ** BigInt(input.decimals);
  const supplyUnits = BigInt(input.supply) * power;
  if (supplyUnits > (1n << 256n) - 1n) fail(400, "That supply is too large for an ERC-20 uint256.");

  const client = getElysiumClient(config);
  const rpcChainId = await client.getChainId();
  if (rpcChainId !== config.chainId) {
    fail(503, `The RPC chain ID is ${rpcChainId}, not configured ELYSIUM_CHAIN_ID=${config.chainId}.`);
  }

  const bytecode = compileBytecode();
  const data = encodeDeployData({
    abi: [
      {
        type: "constructor",
        inputs: [
          { name: "tokenName", type: "string" },
          { name: "tokenSymbol", type: "string" },
          { name: "tokenDecimals", type: "uint8" },
          { name: "tokenSupply", type: "uint256" },
          { name: "owner", type: "address" },
        ],
      },
    ],
    bytecode,
    args: [name, symbol, input.decimals, supplyUnits, owner],
  });

  let gas: bigint;
  let balance: bigint;
  try {
    [gas, balance] = await Promise.all([
      client.estimateGas({ account: owner, data }),
      client.getBalance({ address: owner }),
    ]);
  } catch {
    fail(502, "The Elysium RPC endpoint could not estimate this deployment.");
  }
  const gasPrice = await client.getGasPrice();
  const estimatedWei = gas * gasPrice;
  const estimatedNative = Number(formatEther(estimatedWei));
  if (estimatedNative > config.maxDeployNative) {
    fail(400, `The estimated deployment cost exceeds the server limit of ${config.maxDeployNative} native coins.`);
  }
  if (balance < estimatedWei) {
    fail(400, `The wallet needs about ${estimatedNative} native coins for this deployment but has insufficient funds.`);
  }

  const intent = seal(data, owner, name, symbol, config.chainId!, config.intentSecret!);
  return {
    transaction: { to: null, from: owner, data, chainId: config.chainId },
    intent,
    expiresInSeconds: ELYSIUM_INTENT_TTL_MS / 1000,
    estimatedNativeCost: String(estimatedNative),
    review: {
      network: "Elysium",
      chainId: config.chainId!,
      owner,
      name,
      symbol,
      decimals: input.decimals,
      supply: input.supply,
      fixedSupply: true,
    },
    warnings: [
      "This deploys a fixed-supply ERC-20 contract. The contract has no mint or burn functions.",
      "Deployment is irreversible. Verify the contract name, supply and network before signing.",
      "This is not legal, tax or investment advice.",
    ],
  } satisfies PreparedElysiumLaunch;
}

interface ElysiumIntentPayload {
  v: 1;
  hash: string;
  owner: `0x${string}`;
  name: string;
  symbol: string;
  chainId: number;
  nonce: string;
  exp: number;
}

export function openElysiumIntent(token: string, secret: string): ElysiumIntentPayload | null {
  const [encoded, mac, extra] = token.split(".");
  if (!encoded || !mac || extra !== undefined) return null;
  const expected = createHmac("sha256", secret).update(Buffer.from(encoded)).digest();
  const given = Buffer.from(mac, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString()) as ElysiumIntentPayload;
    return payload.v === 1 ? payload : null;
  } catch {
    return null;
  }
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

  const config = requireElysiumConfig();
  const client = getElysiumClient(config);
  let transaction;
  let receipt;
  try {
    [transaction, receipt] = await Promise.all([
      client.getTransaction({ hash: txHash as Hash }),
      client.getTransactionReceipt({ hash: txHash as Hash }),
    ]);
  } catch {
    fail(404, "The transaction is pending or could not be found. Wait for confirmation and try again.");
  }
  if (!receipt.status || receipt.status !== "success") fail(400, "The deployment transaction failed.");
  if (transaction.from.toLowerCase() !== payload.owner.toLowerCase()) fail(400, "The transaction sender is not the reviewed owner.");
  if (createHash("sha256").update(Buffer.from(transaction.input.slice(2), "hex")).digest("hex") !== payload.hash) {
    fail(400, "The deployment data is not the one that was reviewed.");
  }
  if (!receipt.contractAddress) fail(400, "No contract address was created by this transaction.");
  if (!(await (options.nonces ?? localElysiumNonces).use(payload.nonce, payload.exp))) {
    fail(409, "This launch was already verified.");
  }
  return {
    verified: true,
    contractAddress: receipt.contractAddress,
    transactionHash: txHash,
  };
}
