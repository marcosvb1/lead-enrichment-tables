import { defineEveryApp } from "@every-app/sdk";

export default defineEveryApp({
  id: "lead-enrichment-tables",
  name: "Lead Enrichment Tables",
  description:
    "Tables of companies and people that fill in missing details from data sources and AI research.",
  icon: "/icon.svg",
  resources: {
    d1: ["DB"],
    // One message per cell being enriched or researched.
    queues: [{ name: "CELL_RUNS", consumer: { maxBatchSize: 10, maxBatchTimeout: 1, maxRetries: 3 } }],
  },
  ai: {
    chat: { why: "AI columns answer each row's prompt with the workspace's default model." },
  },
  capabilities: {
    context: {
      access: "read",
      why: "Company descriptions, industries, phone numbers and LinkedIn pages looked up by domain.",
    },
    exa: {
      access: "read",
      why: "Web search for enrichment columns and for AI columns that research the web.",
    },
    serper: {
      access: "read",
      why: "Google search results for enrichment columns and AI web research.",
    },
  },
  features: {
    "company-data": {
      name: "Context.dev",
      why: "A data source for company enrichment columns.",
      steps: ["Create an API key at https://context.dev"],
      capabilities: ["context"],
    },
    "web-search": {
      name: "Exa",
      why: "A data source for enrichment columns and AI web research.",
      steps: ["Create an API key at https://dashboard.exa.ai/api-keys"],
      capabilities: ["exa"],
    },
    "google-search": {
      name: "Serper",
      why: "A data source for enrichment columns and AI web research.",
      steps: ["Create an API key at https://serper.dev/api-key"],
      capabilities: ["serper"],
    },
  },
});
