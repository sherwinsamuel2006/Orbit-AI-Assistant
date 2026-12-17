# Orbit

Orbit is a small chat app powered by OpenAI's chat completions API. It supports general conversation, live gold spot quotes, and private local image previews.

- **AI conversation:** sends text messages and recent conversation history to OpenAI's `gpt-4o-mini` model by default. Change the model by setting `OPENAI_MODEL` on the server.
- **Current gold spot prices:** fetches the latest XAU quote and, when selected, converts it to USD, INR, EUR, or GBP using live FX data. It reports source timestamps and calculates per-troy-ounce and per-gram estimates. These are spot-price estimates, not local jewellery or retail quotes.
- **Private image preview:** choose a local image (up to 8 MB) to preview in the conversation. The image stays in the browser and is not sent to OpenAI.

Orbit cannot sign in to social accounts, access private posts, browse the web, or take actions in other apps. It answers from the model's training knowledge unless the app provides a live data source. It cannot literally perform arbitrary instructions; integrations for external actions would need to be added individually with appropriate permissions and safeguards.

Chat text and recent conversation turns are sent to OpenAI to generate replies. Orbit does not save conversations on its server; chat history is held in the current browser page and clears when you start a new chat or reload. Review OpenAI's API data policies before sending sensitive information.

## Setup

Requirements: Node.js 20 or newer and an OpenAI API key with API access enabled. API usage may incur charges from OpenAI.

Open PowerShell in the project folder, enter the key at the hidden prompt, and start the app:

```powershell
$secureKey = Read-Host "OpenAI API key" -AsSecureString
$env:OPENAI_API_KEY = (New-Object System.Net.NetworkCredential("", $secureKey)).Password
Remove-Variable secureKey
npm start
```

The prompt hides your input so the key isn't echoed or stored in command history. Keep this terminal open while you use Orbit, then press `Ctrl+C` to stop the server. Open `http://localhost:8765`. The key stays on the server; do not put it in `app.js`, HTML, or a chat message. For a different model, set `OPENAI_MODEL` before `npm start`.

Run the backend tests with:

```powershell
npm test
```

## Data sources

- Gold quote: [Gold-API](https://gold-api.com/)
- Currency conversion: [ExchangeRate-API](https://www.exchangerate-api.com/)
- General chat: [OpenAI API](https://platform.openai.com/docs/api-reference/chat)

The app shows an explicit error instead of presenting stale prices when a live lookup fails. Prices can still differ from retail quotes because of local premiums, taxes, purity, and fees.
