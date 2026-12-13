# `@usesignals/x402-client` — Base Mainnet x402 Client, MCP Server & Coinbase AgentKit Adapter

Open-source client, Model Context Protocol (MCP) server, and Coinbase AgentKit wallet adapter for **[signals. (`https://usesignals.xyz`)](https://usesignals.xyz)** — live 24/7 stock-perp directional signals and L2 execution-shield telemetry settled per call over **Base Mainnet Circle USDC (`eip155:8453`)** using gasless **EIP-3009 `TransferWithAuthorization` (`x402 v2`)**.

Zero API keys, zero subscriptions, and **0 ETH gas required** on the agent wallet (the x402 facilitator relays the EIP-3009 USDC authorization on Base Mainnet).

---

## Endpoints & Pricing (`https://usesignals.xyz`)

| Endpoint | Price (Base USDC) | Free (`$0.00`) Short-Circuit |
| --- | --- | --- |
| `GET /.well-known/x402` | **$0.00** | IETF & Coinbase x402 Bazaar v2 capability manifest |
| `GET /api/x402/v1/discovery` | **$0.00** | Machine-readable endpoint schemas & EV header directory |
| `GET /api/x402/v1/high-conviction` | **$0.25** (`250000`) | Returns **$0.00** automatically on Stand-Aside days (0 active setups) |
| `GET /api/x402/v1/crypto-cascade` | **$0.25** (`250000`) | Returns **$0.00** automatically when 0 BTC / ETH Cascade setups trigger |
| `GET /api/x402/v1/stock-signal?ticker=NVDA` | **$0.05** (`50000`) | Returns **$0.00** automatically on 10x standard-fee-trap vetoes |

### Built-In Client Custody Guardrails
- **Pinned Circle Base Mainnet USDC**: Refuses any challenge whose `asset` is not `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` (`USD Coin` v2, `chainId: 8453`).
- **Hard Per-Call Caps**: Enforces `<= $0.25` (`250000` units) on `/high-conviction` and `<= $0.05` (`50000` units) on `/stock-signal` before signing.
- **Zero-Cost EV Pre-Check**: Agents can inspect `X-Signals-Validated-Count`, `X-Signals-Developing-Count`, `X-Signals-Top-Tier`, and `X-Signals-Top-1m-Oco-Pos-Pct` headers at `$0.00` before signing payment.

---

## 1. Quick Start (Node.js >= 20)

```bash
npm install
SIGNALS_X402_PRIVATE_KEY=0xYourAgentBaseWalletKey npm run demo
```

```js
import { createSignalsX402Client } from '@usesignals/x402-client';

const signals = createSignalsX402Client({
  signer: process.env.SIGNALS_X402_PRIVATE_KEY, // needs >= $0.30 Base USDC, 0 ETH needed
});

// 1. $0.00 EV header pre-check
const ev = await signals.previewHighConvictionEv({ includeLeads: true });

// 2. Settle $0.25 Base Mainnet USDC ($0.00 on stand-aside days)
if (!ev.freeStandAside && (ev.ev.validatedCount > 0 || ev.ev.developingCount > 0)) {
  const res = await signals.getHighConviction({ includeLeads: true });
  console.log(res.data.active_setups, res.basescanUrl);
}

// 3. Single-ticker L2 Execution Shield & telemetry ($0.05 USDC; $0.00 on fee-trap vetoes)
const nvda = await signals.getStockSignal('NVDA');
console.log(nvda.data.gate_state, nvda.basescanUrl);
```

---

## 2. Claude Desktop / Cursor MCP Server

Add to `claude_desktop_config.json` or `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "signals-x402": {
      "command": "node",
      "args": ["/absolute/path/to/signals-x402-client/src/mcp-server.mjs"],
      "env": {
        "SIGNALS_API_URL": "https://usesignals.xyz",
        "SIGNALS_X402_PRIVATE_KEY": "0xYourDedicatedAgentPocketKey"
      }
    }
  }
}
```

Exposed MCP tools:
- `signals_discover` (`$0.00`)
- `signals_preview_ev` (`$0.00`)
- `signals_get_high_conviction` (`$0.25` Base USDC / `$0.00` stand-aside)
- `signals_get_crypto_cascade` (`$0.25` Base USDC / `$0.00` stand-aside)
- `signals_get_stock_signal` (`$0.05` Base USDC / `$0.00` fee-trap veto)

---

## 3. Coinbase AgentKit Integration

```js
import { createSignalsAgentKitActions } from '@usesignals/x402-client/agentkit';

// Pass any Coinbase AgentKit EvmWalletProvider on Base Mainnet:
const actions = createSignalsAgentKitActions({ walletProvider });
```

## License

MIT
