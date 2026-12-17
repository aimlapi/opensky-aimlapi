const { WhisperGateway } = require("./vercel");
const { validModel, hasCapability } = require("./providers");

const base = "https://api.aimlapi.com/v1";

// The public catalog also lists image, video and speech models. Keep the chat
// models that accept screenshots and can call the desktop tool.
async function aimlapiModels(request = fetch) {
  const response = await request(base + "/models?include=all", {
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
  if (!response.ok) throw Error("AI/ML API model list unavailable.");
  const data = (await response.json())?.data;
  if (!Array.isArray(data)) throw Error("AI/ML API model list unavailable.");
  const ids = new Set(
    data
      .filter(
        (m) =>
          validModel("aimlapi", m?.id) &&
          m.type === "openai/chat-completions" &&
          hasCapability(m.modalities?.input, "image") &&
          hasCapability(m.capabilities, "tools"),
      )
      .map(({ id }) => id),
  );
  return [...ids].sort((a, b) => a.localeCompare(b)).map((id) => ({ id }));
}

class AimlApi extends WhisperGateway {
  static stream = true;
  static label = "AI/ML API";
  static endpoint = base + "/chat/completions";
}

module.exports = { AimlApi, aimlapiModels };
