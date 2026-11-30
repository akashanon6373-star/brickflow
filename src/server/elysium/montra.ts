import { parseAbi, zeroAddress } from "viem";

export const MONTRA_REGISTRY = "0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7";

export const registryAbi = parseAbi([
  "function get(bytes32 key) view returns (address)",
]);

export const factoryAbi = parseAbi([
  "function configCount() view returns (uint256)",
  "function getConfig(uint256 id) view returns ((uint256 moduleSetId,address quote,uint256 baseSupply,int24 tickSpacing,int24 startTick,uint24 graduationTicks,uint24 lpLineTicks,uint24 totalFeePips,uint24 totalFeeMinPips,uint24 protocolFeePips,uint24 lpFeePips,uint24 earlyBuyFeeStartPips,uint32 earlyBuyFeeWindow,address liquidityPolicy,bool liquiditySealed,uint32 streamDuration,uint16 pushBountyBps,uint128 pushFloor,bool enabled,bool exists) cfg)",
  "function launchFee() view returns (uint256)",
  "function launchEnabled() view returns (bool)",
  "function launch((string name,string symbol,string metadataURI,(string logo,string description,(string telegram,string twitter,string discord,string website,string extra) socials) profile,uint256 configId,uint256 supply,bytes32 salt,address[] feeRecipients,uint16[] feeShares,uint256 firstBuyAmount,uint256 firstBuyMinOut,(uint256 deadline,uint8 v,bytes32 r,bytes32 s) permit) p) payable returns (address token,bytes32 poolId)",
  "event TokenLaunched(address indexed token,address indexed creator,bytes32 indexed poolId,uint256 configId,address quote,bool quoteIsCurrency0,uint256 supply,int24 startTick,address feeRecipient,bool feeLocked,uint256 firstBuyIn,uint256 firstBuyOut)",
]);

export const montraFactoryKey = "factory";
export const NATIVE_HYPE = zeroAddress;
