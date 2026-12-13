// Standalone Base Mainnet x402 v2 Client for https://usesignals.xyz
// Hard-pins official Circle Base Mainnet USDC (0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913)
// and per-endpoint USDC ceilings ($0.25 trade signals / $0.05 single-ticker shield checks),
// honoring $0.00 free stand-aside days and 10x fee-trap veto short-circuits automatically.
import { randomBytes } from 'node:crypto';
import { Wallet, getAddress, hexlify } from 'ethers';

export const DEFAULT_SIGNALS_ORIGIN = 'https://usesignals.xyz';
export const BASE_MAINNET_CAIP2 = 'eip155:8453';
export const BASE_SEPOLIA_CAIP2 = 'eip155:84532';
export const PINNED_BASE_MAINNET_USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
export const PINNED_BASE_SEPOLIA_USDC = '0x036CbD53842c5426634e7929541eC2318f3dCF7e';
export const PINNED_SIGNALS_BASE_PAY_TO = '0xa4719D1114dC5329DBD32673081cE50A8AAa5221';

export const DEFAULT_MAX_HIGH_CONVICTION_UNITS = 250_000n; // $0.25 USDC (6 decimals)
export const DEFAULT_MAX_CRYPTO_CASCADE_UNITS = 250_000n; // $0.25 USDC (6 decimals)
export const DEFAULT_MAX_STOCK_SIGNAL_UNITS = 50_000n; // $0.05 USDC (6 decimals)

export const EIP3009_TRANSFER_WITH_AUTHORIZATION_TYPES = Object.freeze({
  TransferWithAuthorization: [
    { name: 'from', type: 'address' },
    { name: 'to', type: 'address' },
    { name: 'value', type: 'uint256' },
    { name: 'validAfter', type: 'uint256' },
    { name: 'validBefore', type: 'uint256' },
    { name: 'nonce', type: 'bytes32' },
  ],
});

function decodeBase64Json(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    return JSON.parse(Buffer.from(raw, 'base64').toString('utf8'));
  } catch {
    return null;
  }
}

function encodeBase64Json(obj) {
  return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64');
}

export function parseEvPreviewHeaders(headers) {
  const get = name => (typeof headers?.get === 'function' ? headers.get(name) : headers?.[name.toLowerCase()] ?? null);
  const toNum = v => (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
  return {
    validatedCount: toNum(get('x-signals-validated-count')),
    developingCount: toNum(get('x-signals-developing-count')),
    inFlightCount: toNum(get('x-signals-in-flight-count')),
    topTier: get('x-signals-top-tier') ?? null,
    top1mOcoPosPct: toNum(get('x-signals-top-1m-oco-pos-pct')),
    top5dClosePosPct: toNum(get('x-signals-top-5d-close-pos-pct')),
    snapshotSha256: get('x-signals-snapshot-sha256') ?? null,
  };
}

export function normalizeEip712Signer(signerOrPrivateKey) {
  if (!signerOrPrivateKey) return null;
  if (typeof signerOrPrivateKey === 'string') {
    const w = new Wallet(signerOrPrivateKey.trim());
    return {
      getAddress: async () => w.address,
      signTypedData: (domain, types, value) => w.signTypedData(domain, types, value),
    };
  }
  if (typeof signerOrPrivateKey.signTypedData === 'function') {
    return {
      getAddress: async () => (
        typeof signerOrPrivateKey.getAddress === 'function'
          ? signerOrPrivateKey.getAddress()
          : signerOrPrivateKey.address
      ),
      signTypedData: (domain, types, value) => signerOrPrivateKey.signTypedData(domain, types, value),
    };
  }
  throw new TypeError('Expected an ethers Wallet, private key hex string, or { getAddress(), signTypedData() } adapter.');
}

export async function buildBaseX402PaymentHeader({
  signer,
  paymentRequired,
  maxAmountUnits,
  allowTestnet = false,
  expectedPayTo = null,
  nowMs = Date.now(),
}) {
  if (!signer) {
    throw new Error('A Base EVM signer is required to settle HTTP 402 x402 challenges.');
  }
  const accepts = Array.isArray(paymentRequired?.accepts) ? paymentRequired.accepts : [];
  const allowedNets = allowTestnet
    ? new Set([BASE_MAINNET_CAIP2, BASE_SEPOLIA_CAIP2])
    : new Set([BASE_MAINNET_CAIP2]);
  const accept = accepts.find(a => a?.scheme === 'exact' && allowedNets.has(String(a?.network ?? '')));
  if (!accept) {
    throw new Error(`No supported Base x402 exact accept entry found (allowed: ${[...allowedNets].join(', ')}).`);
  }

  const isSepolia = accept.network === BASE_SEPOLIA_CAIP2;
  const expectedAsset = isSepolia ? PINNED_BASE_SEPOLIA_USDC : PINNED_BASE_MAINNET_USDC;
  const expectedChainId = isSepolia ? 84532 : 8453;

  if (!accept.asset || getAddress(accept.asset) !== getAddress(expectedAsset)) {
    throw new Error(`Refusing unpinned USDC contract ${String(accept.asset)} on ${accept.network}.`);
  }
  if (!accept.payTo || !/^0x[a-fA-F0-9]{40}$/.test(String(accept.payTo))) {
    throw new Error('Invalid payTo address in x402 PAYMENT-REQUIRED challenge.');
  }
  if (!isSepolia && expectedPayTo && getAddress(accept.payTo) !== getAddress(expectedPayTo)) {
    throw new Error(`Refusing unpinned Base Mainnet x402 payTo address ${String(accept.payTo)}.`);
  }
  if (typeof accept.amount !== 'string' || !/^[1-9][0-9]*$/.test(accept.amount)) {
    throw new Error(`Invalid x402 base unit amount: ${String(accept.amount)}`);
  }
  const amountUnits = BigInt(accept.amount);
  const capUnits = BigInt(maxAmountUnits);
  if (amountUnits > capUnits) {
    throw new Error(`Challenge amount (${amountUnits} units) exceeds client safety cap (${capUnits} units).`);
  }

  const expectedDomainName = isSepolia ? 'USDC' : 'USD Coin';
  const domainName = accept.extra?.name ?? expectedDomainName;
  const domainVersion = accept.extra?.version ?? '2';
  if (domainName !== expectedDomainName || domainVersion !== '2') {
    throw new Error(`Unexpected EIP-712 token domain (${domainName} v${domainVersion}); expected Circle ${expectedDomainName} v2.`);
  }

  const from = getAddress(await signer.getAddress());
  const to = getAddress(accept.payTo);
  const nowSec = Math.floor(nowMs / 1000);
  const timeoutSec = Math.max(60, Math.min(900, Number(accept.maxTimeoutSeconds) || 300));
  const authorization = {
    from,
    to,
    value: String(amountUnits),
    validAfter: String(Math.max(0, nowSec - 30)),
    validBefore: String(nowSec + timeoutSec),
    nonce: hexlify(randomBytes(32)),
  };

  const domain = {
    name: expectedDomainName,
    version: '2',
    chainId: expectedChainId,
    verifyingContract: getAddress(expectedAsset),
  };

  const signature = await signer.signTypedData(
    domain,
    EIP3009_TRANSFER_WITH_AUTHORIZATION_TYPES,
    authorization,
  );

  const envelope = {
    x402Version: 2,
    ...(paymentRequired?.resource ? { resource: paymentRequired.resource } : {}),
    accepted: accept,
    payload: {
      signature,
      authorization,
    },
  };

  return {
    headerValue: encodeBase64Json(envelope),
    envelope,
    amountUnits,
    amountUsdc: (Number(amountUnits) / 1e6).toFixed(2),
    payTo: to,
    network: accept.network,
  };
}

export function createSignalsX402Client({
  baseUrl = process.env.SIGNALS_API_URL || DEFAULT_SIGNALS_ORIGIN,
  signer = process.env.SIGNALS_X402_PRIVATE_KEY || null,
  maxHighConvictionUnits = DEFAULT_MAX_HIGH_CONVICTION_UNITS,
  maxCryptoCascadeUnits = DEFAULT_MAX_CRYPTO_CASCADE_UNITS,
  maxStockSignalUnits = DEFAULT_MAX_STOCK_SIGNAL_UNITS,
  allowTestnet = false,
  expectedPayTo = undefined,
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
} = {}) {
  const origin = String(baseUrl || DEFAULT_SIGNALS_ORIGIN).replace(/\/+$/, '');
  const resolvedExpectedPayTo = expectedPayTo !== undefined
    ? expectedPayTo
    : (/^https:\/\/(?:[a-z0-9-]+\.)?usesignals\.xyz$/i.test(origin) ? PINNED_SIGNALS_BASE_PAY_TO : null);
  const resolvedSigner = normalizeEip712Signer(signer);

  async function discover() {
    const [wellKnownRes, v1Res] = await Promise.all([
      fetchImpl(`${origin}/.well-known/x402`, { headers: { accept: 'application/json' } }),
      fetchImpl(`${origin}/api/x402/v1/discovery`, { headers: { accept: 'application/json' } }),
    ]);
    if (!wellKnownRes.ok) {
      throw new Error(`/.well-known/x402 discovery failed with HTTP ${wellKnownRes.status}`);
    }
    if (!v1Res.ok) {
      throw new Error(`/api/x402/v1/discovery failed with HTTP ${v1Res.status}`);
    }
    return {
      wellKnown: await wellKnownRes.json(),
      discovery: await v1Res.json(),
    };
  }

  async function previewHighConvictionEv({ includeLeads = false } = {}) {
    const qs = includeLeads ? '?include_leads=1' : '';
    const res = await fetchImpl(`${origin}/api/x402/v1/high-conviction${qs}`, {
      headers: { accept: 'application/json' },
    });
    const ev = parseEvPreviewHeaders(res.headers);
    const body = await res.json().catch(() => ({}));
    if (res.status === 200) {
      return {
        status: 200,
        paymentRequired: false,
        freeStandAside: true,
        chargedUsdc: '0.00',
        ev,
        data: body,
      };
    }
    if (res.status === 402) {
      const paymentRequired = decodeBase64Json(res.headers.get('payment-required')) ?? body?.payment ?? null;
      return {
        status: 402,
        paymentRequired: true,
        freeStandAside: false,
        priceUsdc: '0.25',
        ev,
        challenge: paymentRequired,
      };
    }
    throw new Error(body?.error || `Unexpected HTTP ${res.status} from /api/x402/v1/high-conviction`);
  }

  async function requestX402Resource(pathWithQuery, { maxAmountUnits, autoPay = true } = {}) {
    const url = `${origin}${pathWithQuery}`;
    const firstRes = await fetchImpl(url, { headers: { accept: 'application/json' } });
    const ev = parseEvPreviewHeaders(firstRes.headers);
    const firstBody = await firstRes.json().catch(() => ({}));

    if (firstRes.status === 200) {
      return {
        settled: false,
        chargedUsdc: '0.00',
        shortCircuit: true,
        ev,
        receiptToken: firstRes.headers.get('x-signals-receipt-token') ?? null,
        settlement: null,
        data: firstBody,
      };
    }

    if (firstRes.status !== 402) {
      throw new Error(firstBody?.error || `Signals API returned HTTP ${firstRes.status}`);
    }

    const paymentRequired = decodeBase64Json(firstRes.headers.get('payment-required')) ?? firstBody?.payment ?? null;
    if (!autoPay || !resolvedSigner) {
      return {
        settled: false,
        paymentRequired: true,
        chargedUsdc: '0.00',
        ev,
        challenge: paymentRequired,
        data: firstBody,
      };
    }

    const built = await buildBaseX402PaymentHeader({
      signer: resolvedSigner,
      paymentRequired,
      maxAmountUnits,
      allowTestnet,
      expectedPayTo: resolvedExpectedPayTo,
      nowMs: now(),
    });

    const paidRes = await fetchImpl(url, {
      headers: {
        accept: 'application/json',
        'PAYMENT-SIGNATURE': built.headerValue,
      },
    });
    const paidBody = await paidRes.json().catch(() => ({}));
    if (!paidRes.ok) {
      throw new Error(paidBody?.error || paidBody?.message || `x402 settlement failed with HTTP ${paidRes.status}`);
    }

    const settlement = decodeBase64Json(paidRes.headers.get('payment-response'));
    return {
      settled: true,
      chargedUsdc: built.amountUsdc,
      shortCircuit: false,
      network: built.network,
      payTo: built.payTo,
      ev: parseEvPreviewHeaders(paidRes.headers),
      receiptToken: paidRes.headers.get('x-signals-receipt-token') ?? null,
      settlement,
      basescanUrl: settlement?.transaction && built.network === BASE_MAINNET_CAIP2
        ? `https://basescan.org/tx/${settlement.transaction}`
        : null,
      data: paidBody,
    };
  }

  async function getHighConviction({ includeLeads = false, autoPay = true } = {}) {
    const qs = includeLeads ? '?include_leads=1' : '';
    return requestX402Resource(`/api/x402/v1/high-conviction${qs}`, {
      maxAmountUnits: maxHighConvictionUnits,
      autoPay,
    });
  }

  async function getCryptoCascade({ autoPay = true } = {}) {
    return requestX402Resource('/api/x402/v1/crypto-cascade', {
      maxAmountUnits: maxCryptoCascadeUnits,
      autoPay,
    });
  }

  async function getStockSignal(ticker, { autoPay = true } = {}) {
    const clean = String(ticker ?? '').trim().replace(/^xyz:/i, '').toUpperCase();
    if (!/^[A-Z][A-Z0-9.]{0,14}$/.test(clean)) {
      throw new Error('Provide a valid stock or BTC/ETH perp ticker symbol (e.g. NVDA, TSLA, BTC, ETH).');
    }
    return requestX402Resource(`/api/x402/v1/stock-signal?ticker=${encodeURIComponent(clean)}`, {
      maxAmountUnits: maxStockSignalUnits,
      autoPay,
    });
  }

  return Object.freeze({
    origin,
    hasSigner: Boolean(resolvedSigner),
    discover,
    previewHighConvictionEv,
    getHighConviction,
    getCryptoCascade,
    getStockSignal,
  });
}
