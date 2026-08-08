import "server-only";

import OpenAI from "openai";

export const DEFAULT_OPENAI_RELEASE_MODEL = "gpt-5.6-terra";

let openAIClient: OpenAI | undefined;

function getOpenAIApiKey() {
  const apiKey = process.env.OPENAI_API_KEY?.trim();

  if (!apiKey) {
    throw new Error("OPENAI_API_KEY is not configured");
  }

  return apiKey;
}

export function getOpenAIClient() {
  openAIClient ??= new OpenAI({ apiKey: getOpenAIApiKey() });

  return openAIClient;
}

export function getOpenAIReleaseModel() {
  return process.env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_RELEASE_MODEL;
}
