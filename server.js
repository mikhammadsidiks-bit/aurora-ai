const express = require("express");
const TelegramBot = require("node-telegram-bot-api");
const OpenAI = require("openai");
const fs = require("fs");
const path = require("path");

const required = ["TELEGRAM_BOT_TOKEN", "GROQ_API_KEY", "OWNER_TELEGRAM_ID"];
for (const key of required) {
  if (!process.env[key]) {
    console.error(`Missing required environment variable: ${key}`);
    process.exit(1);
  }
}

const SALON_NAME = process.env.SALON_NAME || "Наш салон";
const MODEL = process.env.GROQ_MODEL || "llama-3.3-70b-versatile";
const OWNER_ID = String(process.env.OWNER_TELEGRAM_ID);
const DATA_DIR = path.join(__dirname, "data");
const BOOKINGS_FILE = path.join(DATA_DIR, "bookings.json");

fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(BOOKINGS_FILE)) fs.writeFileSync(BOOKINGS_FILE, "[]", "utf8");

const ai = new OpenAI({
  apiKey: process.env.GROQ_API_KEY,
  baseURL: "https://api.groq.com/openai/v1"
});

const bot = new TelegramBot(process.env.TELEGRAM_BOT_TOKEN, { polling: true });
const app = express();
app.get("/", (_req, res) => res.status(200).send("AURORA AI is running"));
app.get("/health", (_req, res) => res.status(200).json({ ok: true, service: "aurora-ai" }));
const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, "0.0.0.0", () => console.log(`Health server listening on ${PORT}`));

const sessions = new Map();
const history = new Map();

function readBookings() {
  try { return JSON.parse(fs.readFileSync(BOOKINGS_FILE, "utf8")); }
  catch { return []; }
}
function saveBooking(booking) {
  const bookings = readBookings();
  bookings.push(booking);
  fs.writeFileSync(BOOKINGS_FILE, JSON.stringify(bookings, null, 2), "utf8");
}

const systemPrompt = `Ты — вежливый онлайн-администратор салона «${SALON_NAME}».
Отвечай на русском языке, коротко и доброжелательно.
Помогай клиентам узнать об услугах и подготовить заявку на запись.
Не выдумывай цены, адрес, график, мастеров и свободные окна: если данных нет, скажи, что уточнишь у администратора.
Ты не подтверждаешь запись самостоятельно — только передаёшь заявку администратору.
Если клиент хочет записаться, попроси услугу, имя и желаемые дату/время. Затем предложи отправить заявку.`;

bot.onText(/^\/start$/, async (msg) => {
  sessions.delete(msg.chat.id);
  await bot.sendMessage(msg.chat.id,
    `Здравствуйте! Я виртуальный администратор «${SALON_NAME}» ✨\n\nМогу ответить на вопросы или принять заявку на запись.\n\nЧтобы оставить заявку, нажмите /book.`);
});

bot.onText(/^\/info$/, async (msg) => {
  await bot.sendMessage(msg.chat.id,
    "Я помогу с вопросами и передам администратору заявку на запись.\nКоманды: /book — записаться, /cancel — отменить заполнение, /start — начать.");
});

bot.onText(/^\/book$/, async (msg) => {
  sessions.set(msg.chat.id, { step: "service", data: {} });
  await bot.sendMessage(msg.chat.id, "На какую услугу хотите записаться?");
});

bot.onText(/^\/cancel$/, async (msg) => {
  sessions.delete(msg.chat.id);
  await bot.sendMessage(msg.chat.id, "Заполнение заявки отменено. Если понадобится помощь — напишите.");
});

bot.on("message", async (msg) => {
  if (!msg.text || msg.text.startsWith("/")) return;
  const chatId = msg.chat.id;
  const session = sessions.get(chatId);

  if (session) {
    if (session.step === "service") {
      session.data.service = msg.text.trim();
      session.step = "name";
      return bot.sendMessage(chatId, "Как вас зовут?");
    }
    if (session.step === "name") {
      session.data.name = msg.text.trim();
      session.step = "datetime";
      return bot.sendMessage(chatId, "На какую дату и время вам удобно?");
    }
    if (session.step === "datetime") {
      session.data.datetime = msg.text.trim();
      session.step = "confirm";
      return bot.sendMessage(chatId,
        `Проверьте заявку:\nУслуга: ${session.data.service}\nИмя: ${session.data.name}\nВремя: ${session.data.datetime}\n\nОтправить администратору? Ответьте «Да» или «Нет».`);
    }
    if (session.step === "confirm") {
      if (/^(да|yes|отправить)$/i.test(msg.text.trim())) {
        const booking = {
          id: Date.now(),
          ...session.data,
          telegramUserId: String(msg.from.id),
          username: msg.from.username || null,
          status: "pending",
          createdAt: new Date().toISOString()
        };
        saveBooking(booking);
        await bot.sendMessage(OWNER_ID,
          `🔔 Новая заявка AURORA AI\nУслуга: ${booking.service}\nИмя: ${booking.name}\nЖелаемое время: ${booking.datetime}\nTelegram ID клиента: ${booking.telegramUserId}`);
        sessions.delete(chatId);
        return bot.sendMessage(chatId, "Заявка отправлена администратору. Это ещё не подтверждение записи — с вами свяжутся для уточнения. Спасибо!");
      }
      sessions.delete(chatId);
      return bot.sendMessage(chatId, "Заявка не отправлена. Чтобы начать заново, используйте /book.");
    }
  }

  try {
    const previous = history.get(chatId) || [];
    const messages = [
      { role: "system", content: systemPrompt },
      ...previous.slice(-10),
      { role: "user", content: msg.text }
    ];
    const completion = await ai.chat.completions.create({
      model: MODEL,
      messages,
      temperature: 0.5,
      max_tokens: 500
    });
    const answer = completion.choices?.[0]?.message?.content?.trim()
      || "Извините, не получилось подготовить ответ. Попробуйте ещё раз.";
    history.set(chatId, [
      ...previous.slice(-10),
      { role: "user", content: msg.text },
      { role: "assistant", content: answer }
    ]);
    await bot.sendMessage(chatId, answer);
  } catch (error) {
    console.error("AI request failed:", error.message);
    await bot.sendMessage(chatId, "Сейчас не получается получить ответ от ИИ. Попробуйте немного позже или оставьте заявку через /book.");
  }
});

bot.on("polling_error", (error) => console.error("Telegram polling error:", error.message));
console.log("AURORA AI bot started");
