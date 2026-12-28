const seaport = "0x0000000000000068F116a894984e2DB1123eB395";
const registry = "0x3a20809942eF07AFF0650e5431Ce1211C66557F6";
const nameExpires = "0xd6e4fa8660a73bfb121a98fb6b52dfb29eb0defd76b60065b8cf07902baf28c167d24daf";
const contact = { text: "Contact me", href: "mailto:contact@kualta.dev?subject=s.box" };

const buyButton = document.getElementById("buy");
const walletList = document.getElementById("wallets");
const status = document.getElementById("status");
const price = Number(document.getElementById("eth").value);

function say(text, { link, error = false } = {}) {
  status.className = error ? "error" : "";
  status.textContent = text;
  if (!link) return;
  const anchor = document.createElement("a");
  anchor.href = link.href;
  anchor.textContent = link.text;
  status.append(" ", anchor);
}

async function showUsdPrice() {
  if (document.hidden) return;
  const response = await fetch("https://api.coinbase.com/v2/prices/ETH-USD/spot");
  const { data } = await response.json();
  const usd = (price * Number(data.amount)).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });
  document.getElementById("usd").textContent = `≈ ${usd} at the live rate`;
}

async function showPaidThrough() {
  const response = await fetch("https://ethereum-rpc.publicnode.com", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "eth_call",
      params: [{ to: registry, data: nameExpires }, "latest"],
    }),
  });
  const { result } = await response.json();
  const date = new Date(Number(result) * 1000).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" });
  document.getElementById("paid-through").textContent = `s.box is paid through ${date}.`;
}

const wallets = new Map();

function findWallets() {
  window.addEventListener("eip6963:announceProvider", ({ detail }) => wallets.set(detail.info.uuid, detail));
  window.dispatchEvent(new Event("eip6963:requestAnnounce"));
}

function offerChoices(choices) {
  walletList.replaceChildren(...choices.map(choiceButton));
  walletList.hidden = choices.length === 0;
}

function choiceButton({ label, icon, choose }) {
  const button = document.createElement("button");
  button.type = "button";
  if (icon?.startsWith("data:image/")) {
    const image = document.createElement("img");
    image.src = icon;
    image.alt = "";
    button.append(image);
  }
  button.append(label);
  button.addEventListener("click", choose);
  return button;
}

function start() {
  const found = [...wallets.values()];
  if (found.length > 1) {
    offerChoices(
      found.map(({ info, provider }) => ({ label: info.name, icon: info.icon, choose: () => buyWith(provider) })),
    );
    say("Choose a wallet.");
    return;
  }
  const provider = found[0]?.provider ?? window.ethereum;
  if (provider) {
    buyWith(provider);
    return;
  }
  if (matchMedia("(pointer: coarse)").matches) {
    const { host, origin } = window.location;
    const metaMask = `https://link.metamask.io/dapp/${host}`;
    const coinbase = `https://go.cb-w.com/dapp?cb_url=${encodeURIComponent(origin)}`;
    offerChoices([
      { label: "Open in MetaMask", choose: () => window.location.assign(metaMask) },
      { label: "Open in Coinbase Wallet", choose: () => window.location.assign(coinbase) },
    ]);
    say("Open this page in your wallet app to buy.");
    return;
  }
  say("No wallet found in this browser. Install one, or buy on OpenSea with a wallet on your phone.");
}

async function buyWith(provider) {
  offerChoices([]);
  buyButton.disabled = true;
  try {
    await purchase((method, params = []) => provider.request({ method, params }));
  } catch (error) {
    if (error?.code === 4001) say("Cancelled. You haven’t paid anything.");
    else say("Your wallet couldn’t finish this. Check it for a pending request, then try again.", { error: true });
  } finally {
    buyButton.disabled = false;
  }
}

async function purchase(request) {
  say("Connect your wallet to continue.");
  const [buyer] = await request("eth_requestAccounts");
  if (Number(await request("eth_chainId")) !== 1) {
    say("Switch your wallet to Ethereum to continue.");
    await request("wallet_switchEthereumChain", [{ chainId: "0x1" }]);
  }

  const { data, value } = window.saleOrder;
  const transaction = { from: buyer, to: seaport, value, data };
  const balance = BigInt(await request("eth_getBalance", [buyer, "latest"]));
  if (balance <= BigInt(value)) {
    const held = (Number(balance) / 1e18).toLocaleString("en-US", { maximumFractionDigits: 3 });
    say(`This wallet has ${held} ETH. You need ${price} ETH and a little more for the network fee.`, { error: true });
    return;
  }
  if (!(await wouldSucceed(request, transaction))) {
    say("s.box can’t be bought here right now. You haven’t paid anything.", { link: contact, error: true });
    return;
  }

  say(`Confirm the ${price} ETH payment in your wallet.`);
  const hash = await request("eth_sendTransaction", [transaction]);
  const link = { text: "View transaction", href: `https://etherscan.io/tx/${hash}` };
  say("Payment sent. Waiting for Ethereum to confirm it.", { link });

  if (await confirmed(request, hash)) {
    document.querySelector("header p").textContent = "This one-letter domain is yours.";
    document.querySelector(".price").hidden = true;
    document.querySelector(".actions").hidden = true;
    say("Connect this wallet to set up your website and email.", {
      link: { text: "Go to my.box", href: "https://my.box" },
    });
  } else {
    say("The purchase didn’t go through. You paid only the network fee.", { link, error: true });
  }
}

async function wouldSucceed(request, transaction) {
  try {
    await request("eth_call", [transaction, "latest"]);
    return true;
  } catch {
    return false;
  }
}

async function confirmed(request, hash) {
  for (;;) {
    // A wallet that fails to answer one check must not look like a failed purchase.
    const receipt = await request("eth_getTransactionReceipt", [hash]).catch(() => null);
    if (receipt) return Number(receipt.status) === 1;
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
}

findWallets();
buyButton.addEventListener("click", start);
showUsdPrice().catch(() => {});
setInterval(() => showUsdPrice().catch(() => {}), 60_000);
showPaidThrough().catch(() => {});
