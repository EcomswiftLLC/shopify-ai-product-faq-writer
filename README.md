# shopify-ai-product-faq-writer

Find the Shopify products that have no product FAQ, have Claude draft questions and answers from the facts already on the product, review them in a CSV, publish only the rows you approved to a metafield, and show them on the product page with an accessible Liquid snippet.

We built this because shoppers keep asking the same questions before they buy, and an AI-written FAQ is where invented promises sneak in: a warranty, a material, a delivery time. Here the questions come only from your product data, doubtful details are flagged by code, and nothing goes live without your "yes".

**Free audit for your own store while you're here:** [audit.ecomswiftllc.com](https://audit.ecomswiftllc.com/?utm_source=github&utm_medium=repo&utm_campaign=shopify-ai-product-faq-writer) checks SEO, speed, CRO and AI visibility in one pass.

## Example

The output below comes from a four-product sample catalog with a mock store and canned model answers. `spfaq audit` is read-only and needs no AI key. The fourth product already has a three-entry FAQ, so it passes:

```
$ spfaq audit
Scanned 4 product(s): 3 need a product FAQ.
  missing     0 entries  Canvas Tote Bag
  missing     0 entries  Linen Market Bag
  missing     0 entries  Mystery Item
```

Draft into a CSV:

```
$ spfaq draft --out faqs.csv
Writing 1/3: Canvas Tote Bag
Writing 2/3: Linen Market Bag
Writing 3/3: Mystery Item
Wrote 3 row(s) to faqs.csv: 1 drafted, 1 to check, 1 need more facts.
Review the file, put "yes" in the approve column, then run: spfaq apply faqs.csv
```

The last two rows are the point of the tool. The sample answer for the linen bag promised "waterproof" and "20 kg", and neither appears anywhere on the product, so the row says:

```
check: numbers not in the product facts: 20; claims not in the product facts: waterproof
```

The third product had nothing to write from, so it got no entries, only a note saying what to add. Approve the first row and preview:

```
$ spfaq apply faqs.csv
  write    row 2  Canvas Tote Bag (3 entries)
Dry run: 1 to write, 0 skipped, 0 invalid. Add --write to apply.
```

[`examples/faqs.sample.csv`](examples/faqs.sample.csv) is the draft file from this run. In the `faqs` column each entry is a `Q:` line and an `A:` line, with a blank line between entries, so you can edit it in any spreadsheet.

If your own audit lists more products than you expected, product pages may be missing other things too. The [free store audit](https://audit.ecomswiftllc.com/?utm_source=github&utm_medium=repo&utm_campaign=shopify-ai-product-faq-writer) looks at the rest of the page.

## Features

- **FAQ audit, no AI needed.** Products with no FAQ, an unreadable one, or fewer than 3 entries (adjustable). Exit code `1` when any are found, so it works as a scheduled or CI check.
- **Facts only.** Claude gets the title, type, vendor, tags, option values and description, and is told to write a question only when those facts settle it.
- **Says when it can't.** A product with too little information gets a note about what is missing instead of filler.
- **Flags doubtful details.** Numbers, materials and promise wording (waterproof, organic, warranty, returns, shipping and so on) that are not in the product facts are marked `check`, and so is a question without a question mark.
- **Keeps your own entries.** If a product already has some entries, they stay first and Claude is told not to repeat them. The new rows add to your list.
- **A human approves every change.** `apply` touches only rows with `yes` in the `approve` column, and is a dry run until you add `--write`.
- **No stale writes.** If the product or its FAQ changed after drafting, the row is skipped.
- **Won't overwrite what it can't read.** A stored value that is not a list of questions and answers is left alone unless you pass `--force`.
- **No injected markup.** Entries are plain text, and the tool rejects HTML. The snippet escapes everything it prints.
- **Keeps the old value.** The CSV holds each product's previous metafield value.
- **Theme snippet included.** [`snippets/product-faq.liquid`](snippets/product-faq.liquid) renders the entries as an accordion on native `<details>` and `<summary>` elements. It works without JavaScript, has keyboard focus styles, and passes `shopify theme check`.

## Installation

```bash
npm install -g github:EcomswiftLLC/shopify-ai-product-faq-writer
spfaq --help
```

Or from a clone:

```bash
git clone https://github.com/EcomswiftLLC/shopify-ai-product-faq-writer.git
cd shopify-ai-product-faq-writer
npm install
node bin/spfaq.js --help
```

Requires Node.js 18+. The only dependency is the official Anthropic SDK (`@anthropic-ai/sdk`), used by `draft`.

### Credentials

You need an Admin API access token for your store, from a custom app with these scopes:

| Scope | Needed for |
| --- | --- |
| `read_products` | `audit`, `draft`, `apply` |
| `write_products` | `setup --write`, `apply --write` |

For `draft`, create an API key in the [Claude Console](https://platform.claude.com/).

```bash
export SHOPIFY_STORE_DOMAIN=my-store.myshopify.com
export SHOPIFY_ADMIN_ACCESS_TOKEN=shpat_xxxxxxxxxxxxxxxxxxxxxxxxxxxx
export ANTHROPIC_API_KEY=sk-ant-xxxxxxxx      # draft only
```

In PowerShell, use `$env:SHOPIFY_STORE_DOMAIN = "my-store.myshopify.com"` and the same form for the other two.

## Usage

```
spfaq setup [--write]
spfaq audit [--query <search>] [--min-faqs <n>] [--json]
spfaq draft --out <faqs.csv> [--query <search>] [--min-faqs <n>] [--limit <n>] [--count <n>]
            [--tone <text>] [--language <name>] [--model <id>] [--no-fallback]
spfaq apply <faqs.csv> [--write] [--force]
```

| Option | Command | What it does |
| --- | --- | --- |
| `--write` | setup, apply | Actually change the store. Without it both commands are a dry run |
| `--query` | audit, draft | Shopify product search, for example `status:active` |
| `--min-faqs` | audit, draft | Below this many entries a FAQ counts as thin, default 3 |
| `--limit` | draft | Stop after this many flagged products |
| `--count` | draft | New entries to ask for per product, default 4 |
| `--tone` | draft | For example `"plain and friendly"` |
| `--language` | draft | Write in this language |
| `--model` | draft | Claude model id, default `claude-opus-5-5` |
| `--no-fallback` | draft | Turn off the server-side refusal fallback |
| `--json` | audit | Machine-readable report |
| `--force` | apply | Write even if the product changed, or its stored FAQ is unreadable |

A FAQ holds at most 10 entries, each question up to 200 characters and each answer up to 800. Start with `spfaq draft --out faqs.csv --limit 10` and read the results before running the whole catalog.

### Show the FAQ on the product page

1. Create the metafield definition once. This is the `custom.faq` product metafield, type JSON:

   ```bash
   spfaq setup --write
   ```

2. Copy [`snippets/product-faq.liquid`](snippets/product-faq.liquid) into your theme's `snippets/` folder.

3. Add a heading to your theme's `locales/en.default.json`, merged into the existing JSON:

   ```json
   { "products": { "faq": { "heading": "Frequently asked questions" } } }
   ```

4. Render it in your product section, for example below the description:

   ```liquid
   {% assign faq_heading = 'products.faq.heading' | t %}
   {% render 'product-faq', product: product, heading: faq_heading %}
   ```

The snippet prints nothing for a product without a FAQ. Add `schema: true` to also print `FAQPage` JSON-LD. It is off by default because Google now shows FAQ rich results only for a small set of government and health sites, so don't expect one for a store. Visible questions still help shoppers, and the markup describes them accurately.

### Cost and privacy

`draft` makes one Claude request per flagged product. `audit`, `setup` and `apply` make none. Check current prices on [Anthropic's pricing page](https://www.anthropic.com/pricing); `--model claude-sonnet-5-5` or `--model claude-haiku-5-5` costs less than the default.

`draft` sends each flagged product's title, type, vendor, tags, option values, description text and any existing FAQ entries to Anthropic. It sends no customer or order data. The CSV contains your store's product text, so treat it accordingly.

### As a library

```js
const Anthropic = require('@anthropic-ai/sdk');
const {
  ShopifyGraphQLClient,
  fetchAllProducts,
  auditProducts,
  draftFaq,
} = require('shopify-ai-product-faq-writer');

async function main() {
  const shopify = new ShopifyGraphQLClient({
    shop: process.env.SHOPIFY_STORE_DOMAIN,
    accessToken: process.env.SHOPIFY_ADMIN_ACCESS_TOKEN,
  });
  const anthropic = new (Anthropic.default || Anthropic)();
  const flagged = auditProducts(await fetchAllProducts(shopify, { query: 'status:active' }));

  for (const { product, stored } of flagged.slice(0, 3)) {
    console.log(product.title, await draftFaq(anthropic, product, stored.items));
  }
}

main();
```

## What it does NOT do

- **Doesn't prove an answer is true.** The checks cover digits and a fixed list of English claim words. A wrong detail written in other words ("two pockets", "shrugs off rain") passes. Read every entry before approving it.
- **Doesn't check claims in other languages.** With `--language`, only the number check is reliable.
- **Doesn't know your policies.** Shipping, returns and warranty answers are written only if the product text states them. Add your store-wide policies to the theme or to entries you write yourself.
- **Doesn't answer from reviews, images, variant prices or other metafields.** Only the facts listed above.
- **Doesn't judge quality or promise rankings, rich results or sales.** The audit counts entries.
- **Doesn't translate or localize stored entries.** The snippet prints what is in the metafield.
- **Doesn't restore old values for you.** The previous metafield value is in the `current_faq_json` column to paste back. Keep an untouched copy of the CSV.
- **Doesn't touch descriptions, SEO titles or collections.**
- **Has not been run against a live store or the live Claude API.** The tests use a mock Shopify client and canned model answers, plus one check of the request the Anthropic SDK builds. The GraphQL operations were validated against the 2026-07 Admin API schema. The snippet passes `shopify theme check` and was rendered with a stand-in Liquid engine, not on a live storefront. Try it on a few products first.

## FAQ

**Doesn't Shopify already write product content?**
Shopify's admin has its own AI writing help for one product at a time. Use it if that fits. This tool is for finding the products with no FAQ across a catalog and reviewing the drafts in one file.

**Why did a product get no entries?**
There was not enough on it to write from. Add the material, size or use to the product (tags or a rough description are enough) and draft again.

**A flag is wrong. What now?**
Flags are warnings, not blocks. If the detail is true, approve the row anyway.

**Can I edit the FAQ in the Shopify admin instead?**
Yes. After `spfaq setup --write` the `custom.faq` metafield appears on every product. The value is JSON, a list of `{ "question": "...", "answer": "..." }` objects.

**Wondering whether your product pages answer what shoppers and search engines need?** The [free store audit](https://audit.ecomswiftllc.com/?utm_source=github&utm_medium=repo&utm_campaign=shopify-ai-product-faq-writer) is a quick way to find out, and [our free Shopify tools](https://www.ecomswiftllc.com/free-tools) cover more of the checklist.

## Related Shopify tools

- [`shopify-ai-product-description-writer`](https://github.com/EcomswiftLLC/shopify-ai-product-description-writer): the same draft, review and apply workflow for product descriptions.
- [`shopify-ai-metafield-filler`](https://github.com/Ecom-Swift-LLC/shopify-ai-metafield-filler): fills empty metafields from what the product text states.
- [`shopify-ai-seo-meta-writer`](https://github.com/Ecom-Swift-LLC/shopify-ai-seo-meta-writer): SEO titles and meta descriptions with the same review step.
- [`shopify-ai-alt-text-writer`](https://github.com/Ecom-Swift-LLC/shopify-ai-alt-text-writer): alt text for product images.
- [`shopify-structured-data-validator`](https://github.com/Ecom-Swift-LLC/shopify-structured-data-validator): checks a page's product JSON-LD against Google's documented requirements.
- [`shopify-product-csv-linter`](https://github.com/EcomswiftLLC/shopify-product-csv-linter): checks product import files before you upload them.

## Contributing

Issues and pull requests are welcome, especially invented details the checks miss.

```bash
npm install
npm test
```

## Roadmap

- Metafields and review text as extra sources of facts.
- A `restore` command that reads `current_faq_json`.
- A theme app block version of the snippet.

## Need help?

This project is maintained by **Ecom Swift LLC**, a Shopify Partner.

- 🛍️ Shopify Partner Directory: https://www.shopify.com/partners/directory/partner/waowy
- ✉️ Email: support@ecomswiftllc.com
- 💬 WhatsApp: https://wa.me/16312511767

## License

MIT © Ecom Swift LLC

---

Want your product pages cleaned up across the whole store? [Get a free store audit](https://audit.ecomswiftllc.com/?utm_source=github&utm_medium=repo&utm_campaign=shopify-ai-product-faq-writer) (SEO, speed, CRO, AI visibility) or browse our other [free Shopify tools](https://www.ecomswiftllc.com/free-tools). We're **Ecom Swift LLC**, a Shopify Partner Agency: [www.ecomswiftllc.com](https://www.ecomswiftllc.com).
