import fs from "node:fs";
import path from "node:path";

import { ModelRuntime } from "@earendil-works/pi-coding-agent";

import { config, paths } from "./config.mjs";

let runtimePromise = null;

function writeModelsFile() {
  const file = path.join(paths.agentDir, "models.json");
  const document = {
    providers: {
      citrusweb: {
        name: "PiScholar Web",
        baseUrl: `${config.apiBase}/internal/model/v1`,
        apiKey: config.internalToken,
        api: "openai-completions",
        authHeader: true,
        headers: {
          "User-Agent": "PiScholar-Web-Runtime/1.0",
        },
        models: [
          {
            id: config.model,
            name: "PiScholar Web 问答模型",
            reasoning: true,
            input: ["text", "image"],
            contextWindow: 1000000,
            maxTokens: 8000,
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          },
        ],
      },
    },
  };
  fs.writeFileSync(file, JSON.stringify(document, null, 2), { mode: 0o600 });
}

export async function getModelRuntime() {
  if (!runtimePromise) {
    writeModelsFile();
    runtimePromise = ModelRuntime.create().catch((error) => {
      runtimePromise = null;
      throw error;
    });
  }
  return runtimePromise;
}

export async function getModel() {
  const runtime = await getModelRuntime();
  const model = runtime.getModel("citrusweb", config.model);
  if (!model) {
    throw new Error(`模型 ${config.model} 未在 models.json 中注册`);
  }
  return { runtime, model };
}
