// Signs the sale order for the price in index.html and writes it to order.js.
// Run `node sell/server.mjs`, then open the printed address in the browser that has the seller's wallet.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";

const rpc = process.env.RPC_URL ?? "https://ethereum-rpc.publicnode.com";
const seller = process.env.SELLER ?? "0x23DB7c7aad021840283E101626903a48C71967cC";
const port = 4173;
const days = 365;

const registry = "0x3a20809942eF07AFF0650e5431Ce1211C66557F6";
const tokenId = "43717510895699200427377027422182047618079207517683553472347958620766327688623";
const seaport = "0x0000000000000068F116a894984e2DB1123eB395";
// OpenSea's conduit: approving it once covers both this order and an OpenSea listing.
const conduit = "0x1E0049783F008A0085193E00003D00cd54003c71";
const conduitKey = "0x0000007b02230091a7ed01230072f7006a004d60a8d4e71d599b8104250f0000";
const zeroAddress = `0x${"0".repeat(40)}`;
const zeroHash = `0x${"0".repeat(64)}`;

const root = new URL("../", import.meta.url);
const [, eth] = readFileSync(new URL("index.html", root), "utf8").match(/<data id="eth" value="([\d.]+)"/);
const wei = cast("to-wei", eth);
const now = Math.floor(Date.now() / 1000);
// Backdated because the latest block is always a little behind the clock, and Seaport rejects orders from the future.
const startTime = now - 3600;
const endTime = now + days * 86400;

const order = {
  offerer: seller,
  zone: zeroAddress,
  offer: [{ itemType: 2, token: registry, identifierOrCriteria: tokenId, startAmount: "1", endAmount: "1" }],
  consideration: [
    { itemType: 0, token: zeroAddress, identifierOrCriteria: "0", startAmount: wei, endAmount: wei, recipient: seller },
  ],
  orderType: 0,
  startTime: String(startTime),
  endTime: String(endTime),
  zoneHash: zeroHash,
  salt: BigInt(`0x${randomBytes(32).toString("hex")}`).toString(),
  conduitKey,
  counter: cast("call", seaport, "getCounter(address)(uint256)", seller, "--rpc-url", rpc).split(" ")[0],
};

const typedData = {
  domain: { name: "Seaport", version: "1.6", chainId: 1, verifyingContract: seaport },
  primaryType: "OrderComponents",
  types: {
    EIP712Domain: fields("string name,string version,uint256 chainId,address verifyingContract"),
    OrderComponents: fields(
      "address offerer,address zone,OfferItem[] offer,ConsiderationItem[] consideration,uint8 orderType,uint256 startTime,uint256 endTime,bytes32 zoneHash,uint256 salt,bytes32 conduitKey,uint256 counter",
    ),
    OfferItem: fields(
      "uint8 itemType,address token,uint256 identifierOrCriteria,uint256 startAmount,uint256 endAmount",
    ),
    ConsiderationItem: fields(
      "uint8 itemType,address token,uint256 identifierOrCriteria,uint256 startAmount,uint256 endAmount,address recipient",
    ),
  },
  message: order,
};

function cast(...args) {
  return execFileSync("cast", args, { encoding: "utf8" }).trim();
}

function fields(list) {
  return list.split(",").map((field) => {
    const [type, name] = field.split(" ");
    return { name, type };
  });
}

function purchaseData(signature) {
  const fulfillBasicOrder =
    "fulfillBasicOrder((address,uint256,uint256,address,address,address,uint256,uint256,uint8,uint256,uint256,bytes32,uint256,bytes32,bytes32,uint256,(uint256,address)[],bytes))";
  const parameters = [
    zeroAddress, 0, wei, seller, zeroAddress, registry, tokenId, 1, 0, startTime, endTime, zeroHash, order.salt,
    conduitKey, zeroHash, 0, "[]", signature,
  ];
  return cast("calldata", fulfillBasicOrder, `(${parameters.join(",")})`);
}

/** Runs the purchase against the live chain from an account that is given the money only for this call. */
async function simulatePurchase(transaction) {
  const buyer = "0x000000000000000000000000000000000000dEaD";
  const response = await fetch(rpc, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "eth_call",
      params: [{ from: buyer, to: seaport, ...transaction }, "latest", { [buyer]: { balance: "0xffffffffffffffffffff" } }],
    }),
  });
  const { error } = await response.json();
  if (error) throw new Error(`The signed order can't be bought: ${error.message}`);
}

async function saveOrder(signature) {
  if (!/^0x[0-9a-f]{128,130}$/i.test(signature)) throw new Error("That isn't a wallet signature.");
  const transaction = { value: `0x${BigInt(wei).toString(16)}`, data: purchaseData(signature) };
  await simulatePurchase(transaction);
  const saleOrder = { eth, expires: endTime, ...transaction };
  writeFileSync(
    new URL("order.js", root),
    `// Written by sell/server.mjs once the seller has signed. null hides the on-site purchase.\nwindow.saleOrder = ${JSON.stringify(saleOrder, null, 2)};\n`,
  );
}

async function readBody(request) {
  let body = "";
  for await (const chunk of request) body += chunk;
  return body;
}

const server = createServer(async (request, response) => {
  const json = (code, body) => response.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(body));
  if (request.url === "/") {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(readFileSync(new URL("index.html", import.meta.url)));
  } else if (request.url === "/order") {
    json(200, { typedData, seller, registry, conduit, eth, endTime });
  } else if (request.url === "/signature" && request.method === "POST") {
    try {
      await saveOrder(await readBody(request));
      json(200, { saved: true });
      console.log("Signed. order.js is ready to publish.");
      server.close();
      server.closeAllConnections();
    } catch (error) {
      json(400, { message: error.message });
    }
  } else {
    json(404, {});
  }
});

server.listen(port, "127.0.0.1", () => console.log(`Open http://localhost:${port} to sign the ${eth} ETH sale of s.box.`));
