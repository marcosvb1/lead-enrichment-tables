# Lead Enrichment Tables

Tables of companies and people that your team fills in by import, then completes column by column from data sources and AI research. Runs on your own Cloudflare account behind your EveryApp Gateway.

Inspired by https://clay.com

Built with [oss.new](https://oss.new) for [EveryApp](https://github.com/every-app/every-app).

## Features

- Create company or people tables, import CSVs, edit cells inline, and sort, filter and page through rows.
- Add enrichment columns that try data sources in order and keep the first valid answer and where it came from.
- Add AI columns that answer a prompt per row, optionally with web research, and formula columns.
- Let columns run on their own when rows are added or inputs change, with conditions, and see every run's counts per source.
- Download a table or the current view as CSV, and copy any cell.

Left out: accounts and sign-in, which your Gateway handles; a built-in people and company database; credits and billing; signals and webhooks; email sequences and CRM sync; workflows and agents; scheduled runs; templates.

## Setup

```sh
pnpm install
pnpm dev                                  # local, at http://127.0.0.1:3001
pnpm test                                 # unit tests
node /path/to/runtime/try-release.mjs     # acceptance checks in checks/, against a packed release
pnpm everyapp install <repository url>    # onto your Gateway
```

The app needs no secrets or settings of its own. Optional, each set on the Gateway:

- A default AI model (`everyapp provider add openrouter`, or any provider): runs AI columns.
- `context` (Context.dev API key): company descriptions, industries, phones and LinkedIn pages by domain.
- `exa` (Exa API key): web search for enrichment and AI web research.
- `serper` (Serper API key): Google results for enrichment and AI web research.

A source without a key shows as not set up and is skipped.

## Limitations

- Calls to Context.dev, Exa, Serper and AI providers were tested only against local fakes; real deployment was not part of local acceptance.
- Each table loads all its rows into the page; imports take up to 5,000 rows at a time.
- Enrichment reads public search results and company profiles, so work emails and phones are found only when they are published.
