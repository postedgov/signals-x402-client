// Coinbase AgentKit / Base Wallet Action Adapter + Runnable Demo for https://usesignals.xyz
//
// Works with:
//   1. Any Coinbase AgentKit `EvmWalletProvider` (wrapping `walletProvider.getAddress()` + `walletProvider.signTypedData(...)`)
//   2. Any standard `ethers.Wallet` / `SIGNALS_X402_PRIVATE_KEY` on Base Mainnet (chainId 8453, 0 ETH gas needed!)
import { fileURLToPath } from 'node:url';
import { createSignalsX402Client } from '../src/client.mjs';

/**
 * Wraps a Coinbase AgentKit `EvmWalletProvider` into the EIP-712 signer interface
 * expected by `createSignalsX402Client` for gasless Base Mainnet USDC EIP-3009 x402 payments.
 */
export function signerFromCoinbaseAgentKit(walletProvider) {
  if (!walletProvider || typeof walletProvider.getAddress !== 'function' || typeof walletProvider.signTypedData !== 'function') {
    throw new TypeError('Expected a Coinbase AgentKit EvmWalletProvider exposing getAddress() and signTypedData().');
  }
  return {
    getAddress: async () => walletProvider.getAddress(),
    signTypedData: async (domain, types, message) => walletProvider.signTypedData({
      domain,
      types: {
        EIP712Domain: [
          { name: 'name', type: 'string' },
          { name: 'version', type: 'string' },
          { name: 'chainId', type: 'uint256' },
          { name: 'verifyingContract', type: 'address' },
        ],
        ...types,
      },
      primaryType: 'TransferWithAuthorization',
      message,
    }),
  };
}

/**
 * Returns declarative action definitions ready to register inside Coinbase AgentKit,
 * LangChain, Vercel AI SDK, or custom Base autonomous agents.
 */
export function createSignalsAgentKitActions(options = {}) {
  const client = options.client ?? createSignalsX402Client({
    ...options,
    signer: options.walletProvider ? signerFromCoinbaseAgentKit(options.walletProvider) : options.signer,
  });

  return [
    {
      name: 'signals_preview_daily_ev',
      description: 'Check free ($0.00) X-Signals-* EV headers on usesignals.xyz before deciding to purchase today\'s $0.25 stock-perp setups.',
      invoke: async ({ includeLeads = false } = {}) => client.previewHighConvictionEv({ includeLeads }),
    },
    {
      name: 'signals_buy_high_conviction_setups',
      description: 'Purchase today\'s active single-stock perp directional setups ($0.25 Base Mainnet USDC via gasless EIP-3009 x402; $0.00 on stand-aside days).',
      invoke: async ({ includeLeads = false } = {}) => client.getHighConviction({ includeLeads }),
    },
    {
      name: 'signals_check_stock_perp_shield',
      description: 'Check L2 execution shield, shock/touch range, and conviction telemetry for one stock perp ($0.05 Base Mainnet USDC; $0.00 on 10x fee-trap vetoes).',
      invoke: async ({ ticker }) => client.getStockSignal(ticker),
    },
  ];
}

async function runDemo() {
  const client = createSignalsX402Client();
  console.log(`[signals-x402] Discovering ${client.origin}/.well-known/x402 ...`);
  const { wellKnown } = await client.discover();
  console.log(`[signals-x402] Server: ${wellKnown.name}`);
  console.log(`[signals-x402] Rail:   ${wellKnown.payment?.network} (${wellKnown.payment?.assetSymbol})`);

  console.log('\n[1/3] Checking $0.00 EV preview headers on /api/x402/v1/high-conviction ...');
  const preview = await client.previewHighConvictionEv({ includeLeads: true });
  console.log('      EV headers:', JSON.stringify(preview.ev));

  console.log('\n[2/3] Demonstrating $0.00 Execution Shield veto short-circuit (MSTR) ...');
  const vetoCheck = await client.getStockSignal('MSTR', { autoPay: false });
  console.log(`      MSTR gate_state=${vetoCheck.data?.gate_state} · charged=$${vetoCheck.chargedUsdc} USDC`);

  if (!client.hasSigner) {
    console.log('\n[3/3] Set SIGNALS_X402_PRIVATE_KEY=0x... (with >= $0.30 Base Mainnet USDC, 0 ETH needed) to execute live $0.25 / $0.05 x402 settlements.');
    return;
  }

  console.log('\n[3/3] Settling live Base Mainnet x402 check for NVDA ($0.05 USDC) ...');
  const nvda = await client.getStockSignal('NVDA');
  console.log(`      Settled=${nvda.settled} · Charged=$${nvda.chargedUsdc} USDC · BaseScan=${nvda.basescanUrl ?? 'n/a'}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  runDemo().catch(err => {
    console.error('[signals-x402] Error:', err.message);
    process.exit(1);
  });
}
