// Readable names for the exchange codes Yahoo's search returns (GET /api/suggestions → { exchange }).
// Unknown codes are shown as they come.
const NAMES: Record<string, string> = {
  NMS: "Nasdaq", NGM: "Nasdaq", NCM: "Nasdaq", NAS: "Nasdaq", NIM: "Nasdaq",
  NYQ: "NYSE", NYS: "NYSE", PCX: "NYSE Arca", ASE: "NYSE American", BTS: "Cboe", CXI: "Cboe", WCB: "Cboe",
  NSI: "NSE", NSE: "NSE", BSE: "BSE", BOM: "BSE",
  CME: "CME", CMX: "COMEX", NYM: "NYMEX", CBT: "CBOT", CCY: "Currency", CCC: "Crypto",
  TOR: "TSX", LSE: "LSE", GER: "XETRA", FRA: "Frankfurt", PAR: "Euronext Paris", AMS: "Euronext Amsterdam",
  HKG: "HKEX", JPX: "Tokyo", TYO: "Tokyo", SHH: "Shanghai", SHZ: "Shenzhen", ASX: "ASX", SNP: "S&P", DJI: "Dow Jones",
};

export const exchangeName = (code: string | null | undefined) => (code ? NAMES[code.toUpperCase()] ?? code : null);

/** "^NSEI" is an index: there is nothing to buy, so the page doesn't offer to add it to the portfolio. */
export const isIndex = (symbol: string) => symbol.startsWith("^");
