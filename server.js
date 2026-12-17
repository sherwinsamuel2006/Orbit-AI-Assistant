const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");

const PORT = Number(process.env.PORT || 8765);
const HOST = process.env.HOST || "127.0.0.1";
const MODEL = process.env.OPENAI_MODEL || "gpt-4o-mini";

const MAX_BODY_BYTES = 64 * 1024;
const MAX_MESSAGES = 20;
const MAX_MESSAGE_LENGTH = 8000;

const SYSTEM_MESSAGE = [
  "You are Orbit, a warm, thoughtful, conversational AI assistant.",
  "Reply naturally and directly.",
  "You can answer general questions, explain concepts, write code, debug programs and help with learning.",
  "Ask follow-up questions when useful.",
  "Be friendly, intelligent and conversational.",
  "Be honest about uncertainty.",
  "The app can look up live gold spot prices and convert them to USD, INR, EUR or GBP.",
  "You do not have web browsing, social media access or access to the user's files or accounts.",
  "Never claim to perform actions you cannot perform.",
  "Local images are previewed in the browser and are not sent to you.",
  "Follow safety constraints and do not assist harmful activities.",
].join(" ");

const STATIC_FILES = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/index.html": ["index.html", "text/html; charset=utf-8"],
  "/styles.css": ["styles.css", "text/css; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
};

function sendJson(response, status, value) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });

  response.end(JSON.stringify(value));
}

async function readJsonBody(request) {
  const chunks = [];
  let bytes = 0;

  for await (const chunk of request) {
    bytes += chunk.length;

    if (bytes > MAX_BODY_BYTES) {
      const error = new Error("Conversation is too large.");
      error.status = 413;
      throw error;
    }

    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    const error = new Error("Invalid JSON request.");
    error.status = 400;
    throw error;
  }
}

function validateMessages(value) {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.length > MAX_MESSAGES
  ) {
    throw new Error("Invalid conversation messages.");
  }

  const messages = value.map((message) => {
    if (
      !message ||
      !["user", "assistant"].includes(message.role) ||
      typeof message.content !== "string" ||
      message.content.trim().length === 0 ||
      message.content.length > MAX_MESSAGE_LENGTH
    ) {
      throw new Error("Invalid message format.");
    }

    return {
      role: message.role,
      content: message.content,
    };
  });

  if (messages[messages.length - 1].role !== "user") {
    throw new Error("Latest message must be from the user.");
  }

  return messages;
}

async function handleChat(request, response) {
  const apiKey = process.env.OPENAI_API_KEY;

  if (!apiKey) {
    sendJson(response, 503, {
      error: "OpenAI API key is missing. Configure OPENAI_API_KEY.",
    });
    return;
  }

  let messages;

  try {
    const body = await readJsonBody(request);
    messages = validateMessages(body.messages);
  } catch (error) {
    sendJson(response, error.status || 400, {
      error: error.message,
    });
    return;
  }

  console.log("Sending request to OpenAI...");
  console.log("Selected model:", MODEL);

  let providerResponse;

  try {
    providerResponse = await fetch(
      "https://api.openai.com/v1/chat/completions",
      {
        method: "POST",

        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },

        body: JSON.stringify({
          model: MODEL,

          messages: [
            {
              role: "system",
              content: SYSTEM_MESSAGE,
            },
            ...messages,
          ],

          temperature: 0.7,
        }),

        signal: AbortSignal.timeout(45000),
      },
    );
  } catch (error) {
    console.error("\n========== OPENAI CONNECTION ERROR ==========");
    console.error("Error:", error.message);
    console.error("Cause:", error.cause);
    console.error("Error code:", error.cause?.code);
    console.error("==============================================\n");

    sendJson(response, 502, {
      error: "Could not connect to OpenAI.",
      details: error.message,
    });

    return;
  }

  let result;

  try {
    result = await providerResponse.json();
  } catch (error) {
    console.error("OPENAI RESPONSE ERROR:", error.message);

    sendJson(response, 502, {
      error: "OpenAI returned an unreadable response.",
    });

    return;
  }

  if (!providerResponse.ok) {
    console.error("\n========== OPENAI API ERROR ==========");
    console.error("HTTP Status:", providerResponse.status);
    console.error("Response:", JSON.stringify(result.error || result));
    console.error("======================================\n");

    let errorMessage;

    if (providerResponse.status === 401 || providerResponse.status === 403) {
      errorMessage = "OpenAI rejected the API key. Check your key.";
    } else if (providerResponse.status === 429) {
      errorMessage =
        "API quota or rate limit reached. Check billing and usage.";
    } else {
      errorMessage = `OpenAI API error: HTTP ${providerResponse.status}`;
    }

    sendJson(response, 502, {
      error: errorMessage,
    });

    return;
  }

  const reply = result.choices?.[0]?.message?.content;

  if (typeof reply !== "string" || !reply.trim()) {
    console.error("OpenAI returned an empty response.");

    sendJson(response, 502, {
      error: "OpenAI returned no text.",
    });

    return;
  }

  console.log("OpenAI response received successfully!");

  sendJson(response, 200, {
    reply: reply.trim(),
  });
}

function createServer() {
  return http.createServer(async (request, response) => {
    const pathname = new URL(request.url, "http://localhost").pathname;

    if (request.method === "POST" && pathname === "/api/chat") {
      await handleChat(request, response);
      return;
    }

    const file = STATIC_FILES[pathname];

    if ((request.method === "GET" || request.method === "HEAD") && file) {
      try {
        const content = await fs.readFile(path.join(__dirname, file[0]));

        response.writeHead(200, {
          "Content-Type": file[1],
          "Cache-Control": "no-cache",
          "X-Content-Type-Options": "nosniff",
          "Referrer-Policy": "strict-origin-when-cross-origin",
        });

        response.end(request.method === "HEAD" ? undefined : content);
      } catch (error) {
        console.error("FILE ERROR:", error.message);

        sendJson(response, 500, {
          error: "Could not read application file.",
        });
      }

      return;
    }

    sendJson(response, 404, {
      error: "Not found.",
    });
  });
}

if (require.main === module) {
  if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
    throw new Error("Invalid PORT.");
  }

  createServer().listen(PORT, HOST, () => {
    console.log("\n================================");
    console.log("       ORBIT AI ASSISTANT");
    console.log("================================");

    console.log(`Server: http://${HOST}:${PORT}`);
    console.log(`Model: ${MODEL}`);

    console.log(
      process.env.OPENAI_API_KEY ? "API Key: Detected" : "API Key: Missing",
    );

    console.log("================================\n");
  });
}

module.exports = { createServer };
