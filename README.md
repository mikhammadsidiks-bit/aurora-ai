# AURORA AI

Telegram AI receptionist for a beauty salon. Uses Groq's OpenAI-compatible API.

## Features
- Answers customer questions in Russian with an AI model.
- Collects booking requests: service, customer name, preferred date/time.
- Sends each confirmed request to the salon owner in Telegram.
- Includes a health endpoint for hosting.

## Run locally
1. Install Node.js 20 or newer.
2. Run `npm install`.
3. Copy `.env.example` to `.env` and fill in the values.
4. Run `npm start`.

Never commit `.env`, Telegram bot tokens, or API keys.

## Deploy on Render
1. Create a new Web Service from this repository.
2. Add `TELEGRAM_BOT_TOKEN` and `GROQ_API_KEY` in Environment.
3. Deploy. The health endpoint is `/health`.

## Important limitations
- Groq free-tier access has rate and usage limits and may change.
- Render's free service may sleep and is not guaranteed to run continuously.
- Booking requests are stored in a local JSON file. This is suitable only for a prototype; local files may be lost on redeploy/restart. Use a persistent database before real commercial use.
- The bot only submits a request; it does not verify calendar availability or confirm appointments.
- Before accepting real customer data, add appropriate consent, retention, access controls, and review applicable privacy/data-protection requirements, including Russian personal-data law where relevant.
