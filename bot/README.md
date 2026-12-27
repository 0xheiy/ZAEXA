# Zaexa bot tools

Connect your own trading bot to Zaexa on **Base** and **Robinhood Chain**. The tools

- get the real price for your exact amount from every exchange Zaexa uses, with order splitting,
- **prove that the token can be sold back** before they buy it,
- send the swap from **your own wallet**, through the same contract the website uses.

Everything runs on your computer. Zaexa never sees your key and never holds your funds, and there is no account or API key. Solana is not covered here.

> Automated trading can lose money, quickly and without asking. This is a tool, not advice. Try it with small amounts first.

## Start

Node.js 20 or newer.

```bash
git clone --depth 1 https://github.com/0xheiy/ZAEXA.git
cd ZAEXA/bot
npm ci
node cli.mjs quote USDC WETH 20
```

Nothing below sends a transaction until you add `--live`.

```bash
node cli.mjs quote USDC WETH 20          # price for exactly 20 USDC
node cli.mjs check 0xTokenAddress        # can it be sold back?
node cli.mjs swap  USDC WETH 20          # shows the swap, sends nothing
node cli.mjs run   rules.example.json    # follows the rules, sends nothing
```

Tokens are a known symbol (`ETH`, `USDC`, `cbBTC`, …) or a contract address. An unknown symbol is refused instead of guessed: fake tokens copy real names. Use `--chain robinhood` for Robinhood Chain.

## Give the bot a wallet

Create a **new wallet** for the bot and put only what it may spend in it, plus a little ETH for gas. Never use your main wallet.

The key is read from the environment, or from a file that you name there. It is never accepted on the command line, printed or saved.

```bash
read -rs ZAEXA_BOT_KEY && export ZAEXA_BOT_KEY   # paste the key, press Enter; nothing is shown
node cli.mjs balance
node cli.mjs swap USDC WETH 5 --live
```

For a bot that starts by itself, set `ZAEXA_BOT_KEY_FILE=/path/to/file` and make that file readable only by you (`chmod 600`).

## Rules

Copy `rules.example.json` to `my-rules.json` and edit it.

```json
{
  "chain": "base",
  "maxTradesPerDay": 5,
  "maxSpendPerDay": { "USDC": "60" },
  "rules": [
    { "name": "buy the dip", "pair": "WETH/USDC", "side": "buy", "amount": "20", "priceBelow": "1450", "cooldownMinutes": 720 },
    { "name": "take profit", "pair": "WETH/USDC", "side": "sell", "amount": "0.01", "priceAbove": "1750", "cooldownMinutes": 720 }
  ]
}
```

```bash
node cli.mjs run my-rules.json           # watch it without trading
node cli.mjs run my-rules.json --live    # trade
```

A pair reads `WETH/USDC`: the price is how many USDC one WETH costs, for your amount, with fees and price impact included.

| In a rule | Meaning |
|---|---|
| `side`, `amount` | `buy` spends `amount` of the second token; `sell` sells `amount` of the first |
| `priceBelow`, `priceAbove` | trade only at this price or lower / higher |
| `everyHours` | trade on a schedule instead of, or together with, a price |
| `cooldownMinutes` | rest after a trade (default 60) |
| `maxTimes` | stop for good after this many trades |

| For the whole file | Default | Meaning |
|---|---|---|
| `checkEverySeconds` | 60 | how often prices are checked |
| `slippagePct` | 1 | the least you accept: the quote minus this much |
| `exit` | `require` | `require` buys only when the exit is proven, `warn` also accepts an estimate, `off` skips the check |
| `maxExitLossPct` | 10 | refuse a buy when buying and selling back would cost more than this |
| `maxTradesPerDay` | 10 | in any 24 hours |
| `maxSpendPerDay` | none | per token, in any 24 hours |
| `keepEth` | 0.002 | ETH that is always left for gas |

A misspelled setting stops the bot before it starts. In live mode the trades already made are kept in `my-rules.state.json`, so a restart does not repeat them, and a second copy of the same rules is refused.

## Use it from your own bot

In Node.js:

```js
import { createZaexa } from "./zaexa.mjs";

const zx = await createZaexa({ chain: "base", rpc: process.env.ZAEXA_RPC, privateKey: process.env.ZAEXA_BOT_KEY });
const quote = await zx.quote({ tokenIn: "USDC", tokenOut: "0xTokenAddress", amountIn: "20", slippagePct: 1 });
const exit = await zx.exitCheck({ tokenOut: "0xTokenAddress", tokenIn: "USDC", amountIn: "20" });
const result = await zx.swap(quote);     // checks the exit again, then sends
```

`exit.state` is `verified`, `blocked`, `noexit`, `estimated`, `unknown` or `skipped` (for ETH and the main stablecoin). `result.status` is `done`, `reverted` or `unknown`.

In any other language, call the same commands with `--json`:

```python
import json, subprocess
q = json.loads(subprocess.run(["node", "cli.mjs", "quote", "USDC", "WETH", "20", "--json"], capture_output=True, text=True).stdout)
print(q["buy"]["amount"])
```

Exit codes: 0 done, 1 not done, 2 wrong settings, 3 sent but the result is unknown.

## Good to know

- **`unknown` is not `failed`.** The transaction was sent and its result could not be read. Look at the link before you do anything; trying again may trade twice. The rule bot stops by itself in this case.
- **Use your own RPC** for a bot that runs all day: `--rpc https://…` or `ZAEXA_RPC`. The public ones are slow and limit you. The address is never printed, because it often contains a key.
- Each approval is for the exact amount of that one swap, never unlimited.
- An exit check is true for that moment. A token's owner can change it a minute later.
- Prices come straight from the chain. Uniswap v4 pools are looked up on zaexa.com (Base) or GeckoTerminal, so only the token address is sent there.
- Zaexa's own fee is 0% today. The contract can never charge more than 1%, and the price shown always includes it.
- Selling is never blocked by the exit check, only buying.

## Tests

```bash
npm test                                   # rules, and the same exchanges as the website
ANVIL=anvil SOLC=solc node e2e/run.mjs     # real swaps on a local chain (needs anvil and solc 0.8.33)
```
