// X smart tags can arrive as chain:address in the text. Older posts retained
// only that text. These exact, case-sensitive IDs and tickers came from X's
// entities.smarttags, not from the subject of the post.
const archived = new Map([
  ["algorand:native", "ALGO"],
  ["aster-2:native", "ASTER"],
  ["bitcoin:native", "BTC"],
  ["bittensor:native", "TAO"],
  ["blockstack:native", "STX"],
  ["cardano:native", "ADA"],
  ["cosmos:native", "ATOM"],
  ["elrond-erd-2:native", "EGLD"],
  ["ethereum:native", "ETH"],
  ["flow:native", "FLOW"],
  ["hyperliquid:native", "HYPE"],
  ["pearl-2:native", "PEARL"],
  ["pi-network:native", "PI"],
  ["sui:native", "SUI"],
  ["the-open-network:native", "GRAM"],
  ["vechain:native", "VET"],
  ["base:0x5be75e3b0aff5d1a042a5363ae36acb1d6d755ea", "AXIS"],
  ["base:0x5f980dcfc4c0fa3911554cf5ab288ed0eb13dba3", "GITLAWB"],
  ["ethereum:0x0e63b9c287e32a05e6b9ab8ee8df88a2760225a9", "PIEVERSE"],
  ["ethereum:0x163f8c2467924be0ae7b5347228cabf260318753", "WLD"],
  ["ethereum:0x3a050fd9cc79d0d9f22eb0da381dcd6f1e238f95", "VAR"],
  ["ethereum:0x3a63de3572c69a1307ff08394f3ee7702c16d25d", "btw"],
  ["ethereum:0x57e114b691db790c35207b2e685d4a43181e6061", "ENA"],
  ["ethereum:0xc20059e0317de91738d13af027dfc4a50781b066", "SPK"],
  ["ethereum:0xcf91b70017eabde82c9671e30e5502d312ea6eb2", "puppies"],
  ["ethereum:0xdac17f958d2ee523a2206206994597c13d831ec7", "USDT"],
  ["robinhood:0x07ebb29a38fbcb41563817e5e19f2cec619c90d2", "BUN"],
  ["robinhood:0x4b7d1e5ec6889e63e70d39561edf925095dbed88", "TOOLS"],
  ["solana:3Kt2xyY4G6Gus2eNGddCoSUZGB9VDwqJqaMrDBzXpump", "ORB"],
  ["solana:5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2", "TROLL"],
  ["solana:5s5GwwaLh8Xq6s3SQYPDyhLH8eL6AN6zkiLQx8zepump", "AGE"],
  ["solana:739dnZEG4yaBWFsY8L8ZwrfhGG6dhtCSercW8Umspump", "CLAW"],
  ["solana:8ZHE4ow1a2jjxuoMfyExuNamQNALv5ekZhsBn5nMDf5e", "MORI"],
  ["solana:8i7udLAg9kusq4KTa6K3t4Z6V4fRV5Hgj3bcRhLyr5JV", "ALLOX"],
  ["solana:AWGCDT2gd8JadbYbYyZy1iKxfWokPNgrEQoU24zUpump", "Clude"],
  ["solana:Aybt5BWuW6kMNt7Jk1UmSgLzpEKev5pEnh82TA5rpump", "JUMP"],
  ["solana:BCDNp5tH2eZr1GEQfagoVZiGTgrvqXdsiTnSFsd6pump", "bulk"],
  ["solana:CXXpHyiwAzuwwxD9aGJCA3L6gjjJ4wMXoGYYjczKpump", "FLOPPY"],
  ["solana:EN2nnxrg8uUi6x2sJkzNPd2eT6rB9rdSoQNNaENA4RZA", "SQUIRE"],
  ["solana:HwCG1Jr6RbAVsKX1qTaH6JtFYGeE6zaLd13W44YGpump", "FLOP"],
  ["solana:JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", "JUP"],
  ["solana:So11111111111111111111111111111111111111112", "SOL"],
]);

// Leave bare addresses, DIDs and links intact. Never infer a ticker from the
// chain or from a partial match (in particular, FLOP and FLOPPY are distinct).
const token =
  /https?:\/\/\S+|(?<![\w$/:])\$?([a-z][a-z0-9-]{1,19}:(?:native|0x[a-fA-F0-9]{40}|[1-9A-HJ-NP-Za-km-z]{32,44}))(?!\w)/gu;

export function formatCashtags(text, smarttags) {
  if (!text.includes(":")) return text;
  const tickers = new Map();
  if (Array.isArray(smarttags)) {
    for (const entry of smarttags) {
      const tag = entry?.tag;
      const ticker = tag?.info?.info?.ticker;
      if (typeof ticker !== "string" || !/^\$?[\p{L}\p{N}_.-]{1,32}$/u.test(ticker)) continue;
      if (!tag.rest_id || (entry.text && entry.text !== tag.rest_id)) continue;
      tickers.set(tag.rest_id, ticker.replace(/^\$/, ""));
    }
  }
  return text.replace(token, (raw, id) => {
    const ticker = tickers.get(id) ?? archived.get(id);
    return ticker ? "$" + ticker : raw;
  });
}

export function postPreview(text) {
  // Complete the word crossing the SQL preview boundary, without pulling in
  // a later, possibly truncated tag when earlier substitutions shorten the text.
  const [snippet] = text.match(/^.{0,500}[\w:-]*/su);
  const formatted = formatCashtags(snippet);
  const [preview] = formatted.match(/^.{0,500}/su);
  // A partial ticker could refer to an entirely different token.
  return /^[\p{L}\p{N}_]/u.test(formatted.slice(preview.length))
    ? preview.replace(/\s*\$[\p{L}\p{N}_.-]*$/u, "")
    : preview;
}
