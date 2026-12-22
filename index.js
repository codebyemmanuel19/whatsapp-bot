require("dotenv").config();
const express = require("express");

const app = express();
app.use(express.json());

// ===== BUSINESS SETTINGS: change these for each client =====
const BUSINESS = {
  name: "Demo Store",
  hours: "Mon to Sat: 9am - 6pm\nSunday: Closed",
  address: "12 Market Road, Lagos",
  phone: "+234 000 000 0000",
  products: [
    { id: "p1", name: "Ankara Shirt", price: 12000 },
    { id: "p2", name: "Leather Sandals", price: 8500 },
    { id: "p3", name: "Classic Cap", price: 3500 },
  ],
};
// ============================================================

const sessions = new Map(); // remembers where each customer is in an order
const money = (n) => "N" + n.toLocaleString();

async function send(to, payload) {
  try {
    const res = await fetch(
      `https://graph.facebook.com/v27.0/${process.env.PHONE_NUMBER_ID}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ messaging_product: "whatsapp", to, ...payload }),
      }
    );
    const data = await res.json();
    if (data.error) console.log("Send error:", data.error.message);
  } catch (e) {
    console.log("Send failed:", e.message);
  }
}

const sendText = (to, body) => send(to, { type: "text", text: { body } });

const sendMenu = (to, name) =>
  send(to, {
    type: "interactive",
    interactive: {
      type: "list",
      header: { type: "text", text: BUSINESS.name },
      body: {
        text: `Hello${name ? " " + name : ""}! Welcome to ${BUSINESS.name}. How can we help you today?`,
      },
      footer: { text: "Tap the button below" },
      action: {
        button: "View options",
        sections: [
          {
            title: "Our services",
            rows: [
              { id: "products", title: "Products & prices" },
              { id: "order", title: "Place an order" },
              { id: "hours", title: "Hours & location" },
              { id: "human", title: "Talk to a person" },
            ],
          },
        ],
      },
    },
  });

const sendProductList = (to) =>
  send(to, {
    type: "interactive",
    interactive: {
      type: "list",
      body: { text: "What would you like to order?" },
      action: {
        button: "Choose item",
        sections: [
          {
            title: "Products",
            rows: BUSINESS.products.map((p) => ({
              id: p.id,
              title: p.name,
              description: money(p.price),
            })),
          },
        ],
      },
    },
  });

async function continueOrder(from, s, input) {
  if (s.step === "item") {
    const product = BUSINESS.products.find((p) => p.id === input);
    if (!product) return sendProductList(from);
    s.item = product;
    s.step = "name";
    return sendText(
      from,
      `Great choice: ${product.name} (${money(product.price)}).\n\nWhat is your full name?`
    );
  }
  if (s.step === "name") {
    s.name = input;
    s.step = "address";
    return sendText(from, "Thanks! What is your delivery address?");
  }
  if (s.step === "address") {
    s.address = input;
    sessions.delete(from);
    const summary =
      `New order\nItem: ${s.item.name} (${money(s.item.price)})\n` +
      `Name: ${s.name}\nAddress: ${s.address}\nPhone: ${from}`;
    console.log(summary);
    // Optional: alert the business owner (add OWNER_NUMBER=234... to .env)
    if (process.env.OWNER_NUMBER) sendText(process.env.OWNER_NUMBER, summary);
    return sendText(
      from,
      `Thank you, ${s.name}! Your order is received.\n\n${summary}\n\nWe will contact you shortly to confirm. Type *menu* anytime.`
    );
  }
}

async function handle(message, name) {
  const from = message.from;
  let input = "";

  if (message.type === "text") input = message.text.body.trim();
  else if (message.type === "interactive")
    input =
      message.interactive.list_reply?.id ||
      message.interactive.button_reply?.id ||
      "";
  else
    return sendText(
      from,
      "Sorry, I can only read text messages for now. Type *menu* to see options."
    );

  const lower = input.toLowerCase();

  if (["menu", "hi", "hello", "hey", "start"].includes(lower)) {
    sessions.delete(from);
    return sendMenu(from, name);
  }
  if (lower === "cancel") {
    sessions.delete(from);
    return sendText(from, "Order cancelled. Type *menu* to start again.");
  }

  const session = sessions.get(from);
  if (session) return continueOrder(from, session, input);

  const choice =
    { "1": "products", "2": "order", "3": "hours", "4": "human" }[lower] || lower;

  switch (choice) {
    case "products": {
      const list = BUSINESS.products
        .map((p) => `- ${p.name}: ${money(p.price)}`)
        .join("\n");
      return sendText(
        from,
        `Our products:\n\n${list}\n\nType *order* to buy, or *menu* for more options.`
      );
    }
    case "order":
      sessions.set(from, { step: "item" });
      return sendProductList(from);
    case "hours":
      return sendText(
        from,
        `${BUSINESS.name}\n\nOpening hours:\n${BUSINESS.hours}\n\nAddress: ${BUSINESS.address}`
      );
    case "human":
      return sendText(
        from,
        `A team member will get back to you soon. You can also call ${BUSINESS.phone}.`
      );
    default:
      return sendText(
        from,
        "Sorry, I did not understand that. Type *menu* to see what I can help with."
      );
  }
}

app.get("/", (req, res) => res.send("My WhatsApp bot is running"));

app.get("/webhook", (req, res) => {
  if (req.query["hub.verify_token"] === process.env.VERIFY_TOKEN) {
    return res.send(req.query["hub.challenge"]);
  }
  res.sendStatus(403);
});

app.post("/webhook", async (req, res) => {
  const value = req.body.entry?.[0]?.changes?.[0]?.value;
  const message = value?.messages?.[0];
  if (message) {
    const name = value.contacts?.[0]?.profile?.name;
    console.log("Message from", message.from, ":", message.text?.body || message.type);
    try {
      await handle(message, name);
    } catch (e) {
      console.log("Error:", e.message);
    }
  }
  res.sendStatus(200);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
