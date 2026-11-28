import { google } from "@ai-sdk/google";

/**
 * Modelo único usado pelos agentes do produto (somente no servidor).
 * A chave é lida de GOOGLE_GENERATIVE_AI_API_KEY (.env.local).
 */
export const model = google(process.env.GEMINI_MODEL || "gemini-flash-latest");
