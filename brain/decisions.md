# Engineering Decisions — BrickFlow

## Agents are named, not typed values
- Decision: agent bricks refer to an agent by its `name` field; there is no "agent" value type.
- Reason: keeps the type system to four value types and makes specs easy for the AI Builder.
- Trade-off: a misspelled agent name is a run-time brick error, not a validation error.

## `propose_transfer` destination may be a placeholder
- Decision: `to` is a Solana address or a single placeholder such as `{wallet}`, resolved and re-checked at run time.
- Reason: lets a template pay the triggering wallet without shipping a hard-coded address.

## AI Builder asks for JSON text, not schema-constrained output
- Decision: the model replies with a JSON spec; `specToWorkspace` is the only gate, with one repair round.
- Reason: the spec is recursive, and the registry validator is stricter than a JSON schema anyway.

## The mint keypair is generated on the server
- Decision: `prepareLaunch` creates a fresh mint keypair, partially signs, and discards it.
- Reason: the mint account must sign its own creation. It holds no authority: every authority is the user's wallet or nobody.
- Trade-off: wallets that rewrite transactions before signing will fail the byte-identical check. Test each wallet on devnet.

## Cloud volume triggers need a baseline
- Decision: the first volume reading after a deploy never fires; only a later below→above crossing does.
- Reason: avoids firing immediately on a token whose volume is already above the threshold.

## Replay protection store
- Decision: nonces go to Supabase (`used_nonces`) when the service key is set, otherwise an in-memory map.
- Reason: in-memory is only single-use within one server instance.
