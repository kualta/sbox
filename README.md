# s.box

The page that sells the s.box domain. Plain static files, deployed by Vercel on every push to `master`.

- The price lives in one place: `<data id="eth">` in `index.html`.
- "Buy with your wallet" fills a Seaport order the seller signed. It shows only while `order.js` holds an order that is current and matches the price.
- To sign a new order (after a price change, or when it expires), run `node sell/server.mjs` with [Foundry](https://getfoundry.sh) installed, open the address it prints, then commit `order.js`.
- Lowering or raising the price doesn't cancel an order already signed. Cancel the old one on Seaport, or anyone who kept it can still buy at the old price.
