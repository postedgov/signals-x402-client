#!/usr/bin/env node
// Model Context Protocol (MCP) stdio server for https://usesignals.xyz (Base Mainnet x402 v2).
// Works out of the box in Claude Desktop, Cursor, Windsurf, and custom MCP hosts.
//
// Environment variables:
//   SIGNALS_X402_PRIVATE_KEY  Optional Base Mainnet wallet key for automatic $0.25 / $0.05 USDC x402 settlement.
//                             When unset, discovery, EV preview headers, stand-aside days, and fee-trap vetoes still run at $0.00.
//   SIGNALS_API_URL           Defaults to https://usesignals.xyz
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createSignalsX402Client } from './client.mjs';

export const MCP_TOOLS = Object.freeze([
  {
    name: 'signals_discover',
    description: 'Discover Signals (usesignals.xyz) Base Mainnet x402 v2 endpoints, USDC pricing ($0.25 trade signals / $0.05 ticker shield checks), and $0.00 stand-aside / veto rules. Always $0.00.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {},
    },
  },
  {
    name: 'signals_preview_ev',
    description: 'Zero-cost ($0.00) pre-flight check on /api/x402/v1/high-conviction. Reads X-Signals-* EV headers (validated setup count, developing count, top tier, historical OOS win rate) so an AI agent can decide whether to spend $0.25 USDC.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        include_leads: {
          type: 'boolean',
          description: 'Include developing intraday / in-flight 5-day calls when 0 close-confirmed setups triggered today.',
        },
      },
    },
  },
  {
    name: 'signals_get_high_conviction',
    description: 'Fetch live multi-domain single-stock perp directional setups from usesignals.xyz. Settles $0.25 Base Mainnet USDC via gasless EIP-3009 x402 v2 when active setups exist ($0.00 on stand-aside days).',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        include_leads: {
          type: 'boolean',
          description: 'Set true to unlock developing intraday setups when 0 close-confirmed setups triggered today.',
        },
      },
    },
  },
  {
    name: 'signals_get_crypto_cascade',
    description: 'Fetch live cross-market structural cascade setups for BTC & ETH perpetuals evaluated 3x daily (00:00 UTC, 09:30 ET, 15:30 ET). Settles $0.25 Base Mainnet USDC via gasless EIP-3009 x402 v2 when active setups exist ($0.00 when standing aside).',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {},
    },
  },
  {
    name: 'signals_get_stock_signal',
    description: 'Check single-ticker stock-perp L2 execution shield, touch/shock range, relative peer tilt, conviction score, and weekend maker telemetry across 91 stock perps. Settles $0.05 Base Mainnet USDC via x402 v2 ($0.00 automatic short-circuit on 10x fee-trap vetoes).',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['ticker'],
      properties: {
        ticker: {
          type: 'string',
          description: 'Stock-perp ticker symbol (e.g. NVDA, TSLA, ASML, GOOGL, MSTR).',
        },
      },
    },
  },
]);

export function createSignalsMcpHandler(client = createSignalsX402Client()) {
  return async function handleJsonRpc(msg) {
    if (!msg || typeof msg !== 'object') return null;
    const { id, method, params } = msg;

    if (method === 'notifications/initialized' || id === undefined) {
      return null;
    }
    if (method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: {
            name: 'signals-x402-mcp',
            version: '1.0.0',
          },
        },
      };
    }
    if (method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }
    if (method === 'tools/list') {
      return {
        jsonrpc: '2.0',
        id,
        result: { tools: MCP_TOOLS },
      };
    }
    if (method === 'tools/call') {
      const name = params?.name;
      const args = params?.arguments ?? {};
      try {
        let out;
        if (name === 'signals_discover') {
          out = await client.discover();
        } else if (name === 'signals_preview_ev') {
          out = await client.previewHighConvictionEv({ includeLeads: Boolean(args.include_leads) });
        } else if (name === 'signals_get_high_conviction') {
          out = await client.getHighConviction({
            includeLeads: Boolean(args.include_leads),
            autoPay: client.hasSigner,
          });
        } else if (name === 'signals_get_crypto_cascade') {
          out = await client.getCryptoCascade({ autoPay: client.hasSigner });
        } else if (name === 'signals_get_stock_signal') {
          out = await client.getStockSignal(args.ticker, { autoPay: client.hasSigner });
        } else {
          return {
            jsonrpc: '2.0',
            id,
            error: { code: -32601, message: `Unknown tool: ${String(name)}` },
          };
        }
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(out, null, 2) }],
          },
        };
      } catch (err) {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: String(err?.message ?? err) }],
          },
        };
      }
    }

    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${String(method)}` },
    };
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const handle = createSignalsMcpHandler();
  const rl = createInterface({ input: process.stdin, terminal: false });
  rl.on('line', async line => {
    const trimmed = line.trim();
    if (!trimmed || !trimmed.startsWith('{')) return;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return;
    }
    const resp = await handle(parsed);
    if (resp) {
      process.stdout.write(`${JSON.stringify(resp)}\n`);
    }
  });
}
