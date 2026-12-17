const GOLD_API = "https://api.gold-api.com/price/XAU";
const FX_API = "https://open.er-api.com/v6/latest/USD";
const GRAMS_PER_TROY_OUNCE = 31.1034768;
const MAX_IMAGE_SIZE = 8 * 1024 * 1024;
const CURRENCY_SYMBOLS = { USD: "$", INR: "₹", EUR: "€", GBP: "£" };

const form = document.querySelector("#chat-form");
const input = document.querySelector("#chat-input");
const sendButton = document.querySelector("#send-button");
const messages = document.querySelector("#messages");
const welcome = document.querySelector("#welcome");
const currencySelect = document.querySelector("#currency-select");
const imageInput = document.querySelector("#image-input");

let attachedImage = null;
let cachedGold = null;
let conversationHistory = [];
let isResponding = false;

function scrollToLatest() {
  const conversation = document.querySelector("#conversation");
  conversation.scrollTop = conversation.scrollHeight;
}

function addMessage(role, text, options = {}) {
  welcome.hidden = true;
  messages.classList.add("visible");

  const row = document.createElement("article");
  row.className = `message ${role}`;

  if (role === "assistant") {
    const avatar = document.createElement("div");
    avatar.className = "message-avatar";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = "✳";
    row.append(avatar);
  }

  const content = document.createElement("div");
  content.className = "message-content";
  if (text) {
    const paragraph = document.createElement("p");
    paragraph.textContent = text;
    content.append(paragraph);
  }
  if (options.imageUrl) {
    const image = document.createElement("img");
    image.className = "image-preview";
    image.src = options.imageUrl;
    image.alt = options.imageName || "Your attached image";
    const caption = document.createElement("p");
    caption.className = "image-message";
    caption.textContent = "This image stays in your browser; it has not been uploaded.";
    content.append(image, caption);
  }

  row.append(content);
  messages.append(row);
  scrollToLatest();
  return content;
}

function rememberMessage(role, content) {
  conversationHistory.push({ role, content });
  if (conversationHistory.length > 20) {
    conversationHistory = conversationHistory.slice(-20);
  }
}

function displayAssistantReply(text) {
  rememberMessage("assistant", text);
  return addMessage("assistant", text);
}

function formatPrice(value, currency) {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function readableTime(dateValue) {
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return "time unavailable";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(date) + " UTC";
}

function renderGoldCard(content, gold, fx, currency, karat) {
  const rate = currency === "USD" ? 1 : fx.rates[currency];
  if (typeof rate !== "number") {
    content.append(document.createTextNode(` I couldn't find an exchange rate for ${currency}. Choose USD, INR, EUR, or GBP and try again.`));
    return null;
  }

  const usdPerOunce = gold.price * (karat / 24);
  const perOunce = usdPerOunce * rate;
  const perGram = (usdPerOunce / GRAMS_PER_TROY_OUNCE) * rate;
  const card = document.createElement("section");
  card.className = "price-card";

  const header = document.createElement("div");
  header.className = "price-card-top";
  const title = document.createElement("span");
  title.textContent = `GOLD SPOT · ${karat}K ${karat === 24 ? "EQUIVALENT" : "ESTIMATE"}`;
  const live = document.createElement("span");
  live.className = "price-live";
  live.textContent = "Live market data";
  header.append(title, live);

  const mainPrice = document.createElement("div");
  mainPrice.className = "price-main";
  mainPrice.textContent = formatPrice(perGram, currency);
  const unit = document.createElement("p");
  unit.className = "price-unit";
  unit.textContent = karat === 24 ? "per gram" : `per gram · ${karat}K gold-content estimate`;

  const details = document.createElement("div");
  details.className = "price-sub";
  const ounce = document.createElement("span");
  const ounceLabel = document.createElement("strong");
  ounceLabel.textContent = `${formatPrice(perOunce, currency)} / troy oz`;
  ounce.append(ounceLabel);
  const timestamp = document.createElement("span");
  timestamp.textContent = `Gold updated ${readableTime(gold.updatedAt)}`;
  const fxTimestamp = document.createElement("span");
  fxTimestamp.textContent = currency === "USD" ? "Currency: USD" : `FX updated ${readableTime(fx.time_last_update_utc)}`;
  details.append(ounce, timestamp, fxTimestamp);

  const footnote = document.createElement("div");
  footnote.className = "price-footnote";
  footnote.textContent = `${karat === 24 ? "Spot-price estimate" : `${karat}K gold-content estimate (karat ÷ 24)`} from gold-api.com${currency === "USD" ? "" : " and ExchangeRate-API"}; converted using 31.1035 grams per troy ounce. This is not a local jeweller's quote: premiums, taxes, and fees can change the price you pay.`;

  card.append(header, mainPrice, unit, details, footnote);
  content.append(card);
  return { perGram, perOunce };
}

async function getGoldPrice(currency) {
  const goldResponse = await fetch(GOLD_API, { cache: "no-store" });
  if (!goldResponse.ok) throw new Error(`Gold price service returned ${goldResponse.status}.`);
  const gold = await goldResponse.json();
  if (!Number.isFinite(gold.price) || !gold.updatedAt) {
    throw new Error("The gold price service returned incomplete market data.");
  }

  let fx = { rates: { USD: 1 }, time_last_update_utc: gold.updatedAt };
  if (currency !== "USD") {
    const fxResponse = await fetch(FX_API, { cache: "no-store" });
    if (!fxResponse.ok) throw new Error(`Currency service returned ${fxResponse.status}.`);
    fx = await fxResponse.json();
    if (fx.result !== "success" || !Number.isFinite(fx.rates?.[currency])) {
      throw new Error("The currency service did not return a usable exchange rate.");
    }
  }
  cachedGold = { gold, fx };
  return cachedGold;
}

function isGoldQuestion(text) {
  return /\b(gold|xau|bullion)\b/i.test(text) &&
    /\b(price|cost|worth|rate|value|per\s*(gram|ounce|oz|kilo|kg)|today|current|now|market|spot)\b/i.test(text);
}

function isPriceFollowUp(text) {
  return /\b(in|as|show|convert|what about|price in)\s+(usd|inr|eur|gbp|dollars?|rupees?|euros?|pounds?)\b/i.test(text);
}

function requestedKarat(text) {
  const match = text.match(/\b(9|10|14|18|20|21|22|24)\s*k\b/i);
  return match ? Number(match[1]) : 24;
}

function selectedCurrencyFromText(text) {
  const match = text.match(/\b(USD|INR|EUR|GBP|dollars?|rupees?|euros?|pounds?)\b/i);
  if (!match) return currencySelect.value;
  const normalized = match[1].toLowerCase();
  if (normalized === "usd" || normalized === "dollar" || normalized === "dollars") return "USD";
  if (normalized === "inr" || normalized === "rupee" || normalized === "rupees") return "INR";
  if (normalized === "eur" || normalized === "euro" || normalized === "euros") return "EUR";
  return "GBP";
}

async function respondTo(text) {
  if (isGoldQuestion(text) || (cachedGold && isPriceFollowUp(text))) {
    const currency = selectedCurrencyFromText(text);
    addMessage("assistant", "Here’s the latest available gold spot quote:");
    const cardContent = addMessage("assistant", "");
    cardContent.parentElement.querySelector(".message-avatar").remove();
    cardContent.style.marginLeft = "39px";
    try {
      const { gold, fx } = await getGoldPrice(currency);
      const karat = requestedKarat(text);
      const quote = renderGoldCard(cardContent, gold, fx, currency, karat);
      if (quote) {
        rememberMessage("assistant", `The latest available ${karat}K gold spot estimate is ${formatPrice(quote.perGram, currency)} per gram and ${formatPrice(quote.perOunce, currency)} per troy ounce. The price may differ from local retail quotes.`);
      }
    } catch (error) {
      const errorMessage = `I couldn't retrieve a current, verified gold quote just now. ${error.message} Please try again in a moment.`;
      cardContent.textContent = errorMessage;
      rememberMessage("assistant", errorMessage);
    }
    scrollToLatest();
    return;
  }

  if (/\b(picture|photo|image)\b/i.test(text) && /\b(instagram|facebook|tiktok|social|twitter|x\.com|snapchat|from)\b/i.test(text)) {
    displayAssistantReply("I can’t log in to social media, access private posts, or fetch pictures from an account. If you have permission to use the image, attach it with the + button. I’ll preview it locally—it won’t be uploaded.");
    return;
  }

  const responseContent = addMessage("assistant", "Orbit is thinking…");
  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: conversationHistory }),
    });
    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || `The assistant request failed (${response.status}).`);
    }
    if (typeof result.reply !== "string" || !result.reply.trim()) {
      throw new Error("The AI model returned an empty reply.");
    }
    const reply = result.reply.trim();
    const paragraph = document.createElement("p");
    paragraph.textContent = reply;
    responseContent.replaceChildren(paragraph);
    rememberMessage("assistant", reply);
  } catch (error) {
    const paragraph = document.createElement("p");
    paragraph.textContent = error instanceof TypeError
      ? "I couldn't reach Orbit's backend. In the project folder, run `npm start`, then refresh this page."
      : `I couldn't get a reply from the AI model. ${error.message}`;
    responseContent.replaceChildren(paragraph);
  }
}

async function sendMessage(text = input.value) {
  const message = text.trim();
  if (isResponding || (!message && !attachedImage)) return;
  const image = attachedImage;
  const imageName = image?.name;
  const imageUrl = image ? URL.createObjectURL(image) : null;
  attachedImage = null;
  imageInput.value = "";
  addMessage("user", message, imageUrl ? { imageUrl, imageName } : {});
  if (message) rememberMessage("user", message);
  input.value = "";
  input.placeholder = "Ask anything...";
  input.style.height = "auto";
  sendButton.disabled = true;
  isResponding = true;
  try {
    if (image) {
      displayAssistantReply("I’ve previewed your image, but it stays on your device and isn’t sent to the AI. If you describe it, I can still help.");
    } else {
      await respondTo(message);
    }
  } finally {
    isResponding = false;
    sendButton.disabled = input.value.trim().length === 0;
    input.focus();
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  void sendMessage();
});

input.addEventListener("input", () => {
  input.style.height = "auto";
  input.style.height = `${Math.min(input.scrollHeight, 140)}px`;
  sendButton.disabled = isResponding || (input.value.trim().length === 0 && !attachedImage);
});

input.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    void sendMessage();
  }
});

document.querySelector("#attach-button").addEventListener("click", () => imageInput.click());

imageInput.addEventListener("change", () => {
  const file = imageInput.files?.[0];
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    addMessage("assistant", "That file doesn’t look like an image. Please choose an image file.");
    imageInput.value = "";
    return;
  }
  if (file.size > MAX_IMAGE_SIZE) {
    addMessage("assistant", "That image is larger than 8 MB. Please choose a smaller image.");
    imageInput.value = "";
    return;
  }
  attachedImage = file;
  sendButton.disabled = false;
  input.placeholder = `Image ready: ${file.name}. Add a message or press send.`;
  input.focus();
});

document.querySelectorAll(".suggestion").forEach((button) => {
  button.addEventListener("click", () => {
    input.value = button.dataset.prompt || "";
    sendButton.disabled = false;
    void sendMessage();
  });
});

function resetChat() {
  messages.replaceChildren();
  messages.classList.remove("visible");
  conversationHistory = [];
  cachedGold = null;
  welcome.hidden = false;
  input.value = "";
  input.placeholder = "Ask anything...";
  input.style.height = "auto";
  attachedImage = null;
  imageInput.value = "";
  sendButton.disabled = true;
  input.focus();
}

document.querySelector("#new-chat").addEventListener("click", resetChat);
document.querySelector("#mobile-new-chat").addEventListener("click", resetChat);
document.querySelector("#share-button").addEventListener("click", async () => {
  const shareData = { title: "Orbit assistant", text: "A helpful assistant for live gold prices and image previews.", url: window.location.href };
  if (navigator.share) {
    try {
      await navigator.share(shareData);
    } catch (error) {
      if (error.name !== "AbortError") addMessage("assistant", "I couldn’t open the share dialog. You can copy the page URL from your browser.");
    }
    return;
  }
  try {
    await navigator.clipboard.writeText(window.location.href);
    addMessage("assistant", "Page link copied to your clipboard.");
  } catch {
    addMessage("assistant", "Sharing isn’t available here. You can copy the page URL from your browser.");
  }
});

document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    resetChat();
  }
});
