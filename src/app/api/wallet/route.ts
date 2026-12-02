import { createCoinGeckoClient } from "../../../lib/coingecko/client";
import { readRuntimeConfig } from "../../../lib/config";
import { loadBoard } from "../../../lib/dashboard/load";
import { openLedger, type EvidenceInput, type EvidenceLedger, type EvidenceRecord } from "../../../lib/ledger/ledger";
import { scanWallet } from "../../../lib/wallet/scan";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  let address = "";
  try {
    const body = (await request.json()) as { address?: unknown };
    address = typeof body.address === "string" ? body.address : "";
  } catch {
    return Response.json({ error: "Send a JSON body with an address." }, { status: 400 });
  }

  let config: ReturnType<typeof readRuntimeConfig>;
  try {
    config = readRuntimeConfig();
  } catch (err) {
    const message = err instanceof Error ? err.message : "Configuration error.";
    return Response.json({ error: message }, { status: 500 });
  }

  let ledger: EvidenceLedger;
  let ledgerNote = "";
  try {
    ledger = await openLedger({
      url: config.databaseUrl,
      authToken: config.databaseAuthToken,
    });
  } catch {
    ledger = unsavedLedger();
    ledgerNote = " Evidence was not stored because this server has no writable ledger.";
  }
  try {
    const client = createCoinGeckoClient({
      demoApiKey: config.demoApiKey,
      proApiKey: config.proApiKey,
      minIntervalMs: config.minIntervalMs,
      cacheTtlMs: 0,
      maxRetries: config.maxRetries,
    });
    const board = await loadBoard();
    const result = await scanWallet({
      address,
      rpcUrl: config.solanaRpcUrl,
      maxTokens: config.walletMaxTokens,
      network: config.solanaNetwork,
      ledger,
      client,
      jupiterUrl: config.jupiterPriceUrl,
      knownCalls: board.calls.map((call) => ({
        id: call.id,
        baseTokenAddress: call.baseTokenAddress,
        scannedAt: call.scannedAt,
      })),
    });
    if (ledgerNote) {
      result.coingeckoNote += ledgerNote;
      result.jupiterNote += ledgerNote;
    }
    return Response.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Wallet scan failed.";
    const status = message === "That is not a Solana address." ? 400 : 502;
    return Response.json({ error: message }, { status });
  } finally {
    ledger.close();
  }
}

function unsavedLedger(): EvidenceLedger {
  return {
    async record(input: EvidenceInput) {
      const record: EvidenceRecord = {
        id: "not-stored",
        contentHash: "",
        endpoint: input.endpoint,
        params: input.params,
        fetchedAt: input.fetchedAt,
        httpStatus: input.httpStatus,
        bodyJson: input.bodyJson,
      };
      return { inserted: false, record };
    },
    async getById() {
      return null;
    },
    async count() {
      return 0;
    },
    async saveCall() {
      return { inserted: false };
    },
    async getCall() {
      return null;
    },
    async countCalls() {
      return 0;
    },
    async listCallsAt() {
      return [];
    },
    async latestEvidence() {
      return null;
    },
    close() {},
  };
}
