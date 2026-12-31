# Zaexa

**A DEX aggregator for Base that shows you the way out before you go in.**

Live contract: [`0x5f3FCcfF3339DAa9eA7D2EBC3f77017D65467132`](https://basescan.org/address/0x5f3fccff3339daa9ea7d2ebc3f77017d65467132#code) — source verified on BaseScan.

Robinhood Chain contract: `0xC261E57cF5739A8a538884405600E4e45dF24802` (SwapExecutor v6), v4 adapter `0x4DF8c399DA86F9c51926ABB6E57abc90Ee678C3B`

The single source of truth for this address is `CHAIN.executor` in `web/index.html`.
The UI suite fails if any document here names a retired deployment as the live one.

**Retired deployments — do not use, do not approve:**

| Address | Why it was replaced |
|---|---|
| `0x6443C06bb117223DC818df54A09A642696D0489c` | retired — no native ETH, a swap needed two signatures |
| `0x9fc4608fA104b032B902650A4D12E0CA51a2F684` | retired — wrong SwapRouter02 selector |
| `0xC261E57cF5739A8a538884405600E4e45dF24802` | retired — took the fee from the output token |
| `0x2fea35aaDae6Cbf9b9481B06164907ccF95DB081` | retired — v1, superseded |
| `0xE980825d4B3911e35Be5804349be26eBBe93BcC6` | retired — v2, superseded by v3 |
| `0xb6AE1C7157f877854C498C44ab5ea3d6742416DC` | retired — v3; the delivered-amount subtraction underflowed for a recipient that moves the payout onward in its own hook |
| `0x76082b0fbd0a29C236dD2ae2B2F47BFD96d7F455` | retired — v4; no branch could reach an Aerodrome Slipstream pool, so a token whose only market is one had no route at all |
| `0x15e511Bf2Ea1a0F50F25E973d57Dce0D01946b6d` | retired — v5; fee always from the input token, and unspent input from a partial fill stayed in the contract |

---

## Why this exists

Every aggregator will tell you the price. None of them will tell you whether you
can sell the token back.

Liquidity scores come from pool-depth math, so they cannot see three things that
only appear when a trade actually executes: a tax that switches on only when you
sell, a blacklist applied after you buy, and a honeypot whose sell path reverts.

**Exit check** runs the full round trip — buy and sell — inside a single
simulated transaction against the live chain. No gas, no transaction sent. The
token really moves through the contract, so a sell-side tax or block shows
itself.

Three states, and the difference between them is the whole point:

| State | Meaning |
|---|---|
| `verified` | The round trip executed. This is proof, not an estimate. |
| `estimated` | Figures from quotes. Your wallet lacked the balance or approval to run the live test. |
| `unknown` | The network did not answer. **We do not know** — which is not the same as "no". |

That last row is a rule the whole codebase follows: *"I don't know" must never
behave like "no."*

## What else is in here

- **Every pool on Base, side by side** — six DEXes quoted at once through
  Multicall3. Empty pools show as `no pool`; an unresponsive RPC shows as
  `unknown`. Two different facts, never merged.
- **Real routing** — direct, two-hop via WETH/USDC, and order splitting across
  the two best paths. A `vs Uniswap direct` figure says plainly how much the
  route beats going straight to Uniswap, or says `same` when it doesn't.
- **Token safety scan** — bytecode, ownership, proxy slot, liquidity, sellability.
  Heuristics on public bytecode, not an audit.
- **Portfolio and money flow** — read from `eth_getLogs` on V3 `Swap` events. No
  third-party data service.
- **Reverse quoting** — type what you want to receive, get the input required.
- **Shareable quote links** — the whole state lives in the URL hash.

## Public API

`GET https://zaexa.com/vd/<address>` returns Zaexa's sellability verdict for a Base token address or Solana mint.
See the [full API guide](https://zaexa.com/api) for examples, answer meanings and limits; the rate limit is **120 requests per minute per IP**.
Please credit [Exit check by Zaexa](https://zaexa.com/t/%3Caddress%3E) when displaying a result, replacing `<address>` with the token address.

## Solana swaps

On Solana a swap goes through [Jupiter](https://developers.jup.ag), not through a contract of ours. Quotes and the unsigned transaction reach your browser through `/sol/quote` and `/sol/swap` on our origin, because Jupiter wants an API key. Your browser then checks the exact bytes against the quote you saw and simulates them before your wallet is asked to sign.

Every swap built on zaexa.com lists one extra read-only address, [`ZaexaDex11111111111111111111111111111111111`](https://solscan.io/account/ZaexaDex11111111111111111111111111111111111). It signs nothing, receives nothing and costs nothing. The address is just our name, and no private key for it can exist. Its page shows the swaps made here, the way the contract's page does on Base. If the mark would make a transaction too long, the swap goes out without it.

## Limit orders

On Base and Robinhood Chain the swap card also has a **Limit** mode. It does not use our contract: you sign an order for [CoW Protocol](https://docs.cow.fi) (EIP-712, no gas), your tokens stay in your wallet, and CoW's solvers fill it if the market allows. A fill is not guaranteed.

- Your browser sends the order straight to `api.cow.fi`. Orders are public there, with your wallet address. Nothing of it reaches a server of ours.
- The approval goes to CoW's Vault Relayer (`0xC92E8bdf79f0507f65a392b0ab4667716BFE0110`), by default for exactly the amount of your open orders.
- A price more than 3% worse than the market cannot be placed, and without a known market price nothing can.

The code is one file, `web/limit.<hash>.js`, loaded on the first click on Limit.

**On Solana** the same mode uses CoW's Solana program (`Moook87DzJ25dELx3LXJ3dnu5a4ERVFwKo1PWWF4p7Y`, no upgrade key). An order there is a small account on the chain, so placing and cancelling are normal transactions.

- One transaction does it all: it sets the SOL aside as wrapped SOL in your own wallet (only when you pay with SOL), approves CoW for exactly the amount of your open orders, and writes the order.
- The order's account holds a deposit of about 0.001 SOL. It returns to your wallet when the order fills, expires or is cancelled. Cancelling also unwraps the SOL and takes the approval back.
- Your browser builds the transaction and tries the exact bytes in a simulation first. If the order, the approval or your balance would end up different from what the page shows, your wallet is never asked.
- A swap that pays or receives SOL closes the wrapped SOL account, and the order then waits. The page says so before the swap and offers to fund the order again. SOL left over from an expired order is listed with an Unwrap button.

That part is `web/sol-limit.<hash>.js`. `web/test/sol-limit-e2e` runs it against CoW's own program on a local Solana node.

## Stop-loss and take-profit

The **Advanced** mode sells a token when its price falls to a stop-loss or rises to a take-profit. Both fit in one signed order for [Orbs Spot](https://github.com/orbs-network/spot) (EIP-712, no gas). Your tokens stay in your wallet, Orbs watches the price and sends the sale, and a sale is not guaranteed.

- Every order carries a signed floor (`output.limit`). The contract cannot sell below it, even if the watched price is wrong.
- An order is refused when Orbs' price and our own quote for the same amount differ by more than 5%, or when Orbs' live contract addresses differ from the ones fixed in our code.
- The approval goes to Orbs' RePermit contract (`0x00002a9C4D9497df5Bd31768eC5d30eEf5405000`), by default for exactly the amount of your open orders. Cancelling is an on-chain call to the same contract.
- Orbs takes orders worth $10 or more. The page says so before you wrap, approve or sign.
- Orbs takes 0.25% of the output. We add nothing.
- Orbs publishes the sender's IP next to every order, so the signed order goes through `/orbs/new` on our origin instead of straight from your browser. It is checked, passed on and not stored.
- A stop-loss cannot help when a pool is emptied or a token blocks sales.

The code is `web/advanced.<hash>.js`, loaded on the first click on Advanced, and `worker/orbs.js`.

## Trading bots

[`bot/`](bot/README.md) connects your own bot to Zaexa on Base and Robinhood Chain: price, exit check and swap from your own wallet, plus a small rule bot. It runs on your computer, and it only shows what it would do until you add `--live`.

## Architecture

**Swap execution on Base and Robinhood Chain has no backend.** Routing, quoting,
simulation and signing all happen in your browser against public RPCs and your
own wallet. There is no
server of ours in the path of a swap, and nothing about your trade is stored.

**Price data, page counts and signed stop orders do go through routes on our own
origin:**

| Route | What it does | What it never does |
|---|---|---|
| `/gt/*` | Cached proxy to the price API, so the rate limit sits on our key instead of your IP. Only four path shapes are allowed; the query string is rebuilt from an allow-list; no header of yours is forwarded; the key never appears in a URL or a response. | Touch a swap, a signature, or a balance |
| `/orbs/new` | Passes a signed stop-loss or take-profit order on to Orbs, so your IP is not published next to it. Only the exact shape of our own order is accepted, and it is rebuilt field by field. | Hold a key, change an order, store or log it |
| `/ev` | Counts page opens and view changes. Records the event name, mobile/desktop, and the country code Cloudflare supplies. | Record a wallet address, an amount, a token, an IP, or any session or visitor id — and it stays silent when Global Privacy Control is set |

They live in `worker/` on Cloudflare Workers, next to the static files.
Events are kept for three months and then expire. If you host this yourself
without a Worker, set `GT_PROXY_ENABLED` and `EV_ENABLED` to `false` in
`web/index.html` and the page runs with no origin of ours involved at all.

**No third-party code, either.** `ethers` is vendored rather than pulled from a
CDN, with no remote fallback. A swap page that loads its crypto library from
someone else's server is one compromised CDN away from rerouting your funds —
and "no backend" means little if three other origins can still ship you code.

```
web/index.html            the whole app
web/ethers.umd.min.<hash>.js  vendored — no third-party script is ever loaded
web/limit.<hash>.js       limit orders (CoW Protocol), loaded on demand
web/sol-limit.<hash>.js   the same on Solana, loaded on demand
web/advanced.<hash>.js    stop-loss and take-profit (Orbs), loaded on demand
web/test/run.py           Playwright suite, builds its harness from index.html
web/test/stub-ethers.js   fake ethers + synthetic AMM, no network
bot/                      tools and a sample bot that trade from your own wallet
contracts/src/            SwapExecutor.sol
contracts/test/           unit, selector, v2/v3/v4 regression, fork against live Base
worker/index.js           the /gt price proxy and the /ev event counter
worker/test.mjs           worker tests, run by run.py before the browser suite
contracts/script/         deploy, fork test, on-chain DEX and token verification
```

### Contract design

- **No arbitrary calldata.** The contract builds every router call itself, which
  closes the classic aggregator theft vector against users who have approved it.
- **Router allow-list**, enforced on chain.
- **Fee taken from the input token**, so a swap into a worthless token cannot
  leave us holding worthless fees.
- **1% hard fee cap** — a `constant`; the owner cannot raise it.
- **Not upgradeable.** No proxy. A bug means a new deployment, not a silent
  rewrite under your feet.
- **Holds nothing between transactions.**

**What the owner key can still do** — this list used to read as a complete
account of the trust model, and without these three it was not:

- `_ensureApproval` grants an allow-listed router an unlimited allowance on a
  token. The bound is real: the contract holds nothing between calls, and a
  router's allowance cannot reach your approval to the executor. But inside a
  single transaction, an allow-listed router that is later compromised can take
  the in-flight amount — your `minAmountOut` is the only backstop, because every
  individual step passes `amountOutMinimum: 0` by design.
- `setRouterAllowed` is a single call from one key, with no timelock. The
  allow-list is exactly as strong as that key.
- `rescue` / `rescueETH` move whatever the contract is holding to the owner.
  From v4 they emit events, so the action is at least observable on chain.

Ownership transfer is two-step (`transferOwnership` then `acceptOwnership`), so
the key cannot be handed to an address that cannot accept it.

## Running it

```bash
# the app — no build step
open web/index.html

# offline UI suite (needs playwright + chromium)
cd web/test && python3 run.py

# contracts
cd contracts
forge install foundry-rs/forge-std   # not vendored in this repo
forge test
./script/fork_test.sh                # fork tests against real Base
./script/verify_dexes.sh             # check every DEX address on chain
./script/verify_slipstream.sh        # check the Aerodrome Slipstream (CL) candidates
./script/compare_slipstream.sh       # how much more would Slipstream pay? (read-only)
TOKEN=0x… ./script/probe_token_pools.sh   # where is one token's liquidity? (read-only)
./script/diagnose_dead_dexes.sh      # dead DEX, or just a stale router address?
```

## Status

Deployed and working on Base. Not audited. Fee is currently 0.

A code review on 18 August 2026 (source reading, no execution) found eight
things worth fixing; all eight are addressed. Two were in this file: it named a
retired contract as the live one, and it denied the existence of the two routes
described under Architecture.

Two of the eight were in the contract, which is not upgradeable, so they needed
a new deployment — the v4 address above. The bug: for a recipient that forwards
the payout onward inside its own hook, the delivered-amount subtraction
underflowed and the swap died with an arithmetic panic instead of a message.
Before shipping the fix, the three tests that cover it were run against v3 and
confirmed to fail there with exactly that panic; a test that passes on the
broken version proves nothing.

A second pass over those fixes found two more things, both introduced or
exposed by the fixes themselves. Enforcing the integrity hash had stopped the
page from running at all when opened directly from disk — the browser blocks the
script before it ever compares the hash, and the page then blamed the user's
connection. Integrity is now applied only over http/https, which is where the
threat it defends against exists. And a recipient that forwards the output
inside the same transaction is still refused, because the minimum is never zero;
what changed is that the page no longer tells that user to raise their slippage
tolerance, which could never have helped.

---

© 2026 — published for transparency, not licensed for reuse. You are welcome to
read, audit, and learn from this code. It is not open source: no license is
granted to copy, modify, or redistribute it.
