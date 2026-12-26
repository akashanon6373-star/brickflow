// bs58@4 (the version @solana/web3.js resolves to) ships no bundled types.
declare module "bs58" {
  function encode(buffer: Uint8Array): string;
  function decode(value: string): Uint8Array;
  function decodeUnsafe(value: string): Uint8Array | undefined;
  const bs58: { encode: typeof encode; decode: typeof decode; decodeUnsafe: typeof decodeUnsafe };
  export default bs58;
}
