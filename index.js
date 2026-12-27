require("dotenv").config();
const express = require("express");

const app = express();
app.use(express.json());
app.use(express.static("public")); 

// ===== BRAND SETTINGS: change these for each client =====
const BRAND = { name: "Velour Scents" };
const BASE_URL = "https://whatsapp-bot-5k26.vercel.app";
const VIDEO_VERSION = "2"; // change this number whenever you replace a video

const PERFUMES = [
  {
    id: "oud",
    name: "Oud Royale",  
    price: 85000,
    size: "100ml",
    notes: "Oud, amber, vanilla",
    desc: "Deep, warm and luxurious. A signature scent for evenings and special occasions.",
    keywords: ["oud", "royale"],
    image: "https://placehold.co/800x800/png?text=Oud+Royale",
    video: "/oud.mp4",
  },
  {
    id: "rose",
    name: "Velvet Rose",
    price: 65000,
    size: "100ml",
    notes: "Rose, peony, musk",
    desc: "Soft, romantic and elegant. A favourite for gifts.",
    keywords: ["rose", "velvet"],
    image: "https://placehold.co/800x800/png?text=Velvet+Rose",
    video: "/rose.mp4",
  },
  {
    id: "amber",
    name: "Amber Nights",
    price: 72000,
    size: "100ml",
    notes: "Amber, tonka bean, cedar",
    desc: "Smooth and mysterious. Made for date nights.",
    keywords: ["amber", "nights"],
    image: "https://placehold.co/800x800/png?text=Amber+Nights",
    video: "/amber.mp4",
  },
  {
    id: "citrus",
    name: "Citrus Bloom",
    price: 48000,
    size: "100ml",
    notes: "Bergamot, neroli, white tea",
    desc: "Fresh and light. Perfect for the day and hot weather.",
    keywords: ["citrus", "bloom"],
    image: "https://placehold.co/800x800/png?text=Citrus+Bloom",
    video: "/citrus.mp4",
  },
];
// =========================================================

const money = (n) => "N" + n.toLocaleString();

function timeGreeting() {
  const hour = Number(
    new Date().toLocaleString("en-US", {
      timeZone: "Africa/Lagos",
      hour: "numeric",
      hour12: false,
    })
  );
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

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

const sendProductCard = (to, p) =>
  send(to, {
    type: "interactive",
    interactive: {
      type: "button",
      header: p.video
        ? { type: "video", video: { link: BASE_URL + p.video + "?v=" + VIDEO_VERSION } }
        : { type: "image", image: { link: p.image } },
      body: {
        text: `*${p.name}*\n${money(p.price)} | ${p.size}\nNotes: ${p.notes}\n\n${p.desc}`,
      },
      footer: { text: BRAND.name },
      action: {
        buttons: [
          { type: "reply", reply: { id: "buy_" + p.id, title: "Buy now" } },
          { type: "reply", reply: { id: "more", title: "See other scents" } },
        ],
      },
    },
  });

async function showProduct(to, p) {
  await sendProductCard(to, p);
}

const sendScentList = (to, intro) =>
  send(to, {
    type: "interactive",
    interactive: {
      type: "list",
      body: { text: intro },
      footer: { text: BRAND.name },
      action: {
        button: "View scents",
        sections: [
          {
            title: "Our perfumes",
            rows: PERFUMES.map((p) => ({
              id: "view_" + p.id,
              title: p.name,
              description: `${money(p.price)} | ${p.size}`,
            })),
          },
        ],
      },
    },
  });

function normalize(t) {
  return t.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}

function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(
        d[i - 1][j] + 1,
        d[i][j - 1] + 1,
        d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
  }
  return d[a.length][b.length];
}

function findPerfumes(text) {
  const words = normalize(text).split(" ");
  return PERFUMES.filter((p) =>
    p.keywords.some((k) =>
      words.some(
        (w) => w === k || (w.length >= 5 && k.length >= 5 && distance(w, k) <= 1)
      )
    )
  );
}

const { Pool } = require("pg");
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  max: 1,
});
pool.on("error", (e) => console.log("DB pool error:", e.message));

async function getSession(phone) {
  try {
    const r = await pool.query("SELECT step, data FROM sessions WHERE phone = $1", [phone]);
    return r.rows[0] || null;
  } catch (e) {
    console.log("DB error:", e.message);
    return null;
  }
}

async function setSession(phone, step, data) {
  try {
    await pool.query(
      "INSERT INTO sessions (phone, step, data, updated_at) VALUES ($1, $2, $3, now()) ON CONFLICT (phone) DO UPDATE SET step = $2, data = $3, updated_at = now()",
      [phone, step, JSON.stringify(data)]
    );
  } catch (e) {
    console.log("DB error:", e.message);
  }
}

async function clearSession(phone) {
  try {
    await pool.query("DELETE FROM sessions WHERE phone = $1", [phone]);
  } catch (e) {
    console.log("DB error:", e.message);
  }
}

const sendQuantityButtons = (to, p) =>
  send(to, {
    type: "interactive",
    interactive: {
      type: "button",
      body: { text: `How many bottles of ${p.name}? Tap a number, or type it.` },
      footer: { text: BRAND.name },
      action: {
        buttons: [
          { type: "reply", reply: { id: "qty_1", title: "1 bottle" } },
          { type: "reply", reply: { id: "qty_2", title: "2 bottles" } },
          { type: "reply", reply: { id: "qty_3", title: "3 bottles" } },
        ],
      },
    },
  });


const DELIVERY = [
  { id: "lagos", name: "Lagos", fee: 3000 },
  { id: "abuja", name: "Abuja", fee: 5000 },
  { id: "ph", name: "Port Harcourt", fee: 5000 },
  { id: "other", name: "Other states", fee: 6500 },
];
const BANK = { bank: "Demo Bank", name: "Velour Scents Ltd", number: "0123456789" };

async function chooseQuantity(from, qty) {
  const s = await getSession(from);
  const p = s && PERFUMES.find((x) => x.id === s.data.perfumeId);
  if (!p) return sendScentList(from, "Let us start again. Pick a perfume below.");
  await setSession(from, "name", { perfumeId: p.id, quantity: qty });
  return sendText(from, `Noted: ${qty} x ${p.name} = ${money(p.price * qty)}.\n\nWhat is your full name?`);
}

const sendAreaList = (to) =>
  send(to, {
    type: "interactive",
    interactive: {
      type: "list",
      body: { text: "Where should we deliver? The delivery fee depends on your area." },
      footer: { text: BRAND.name },
      action: {
        button: "Choose area",
        sections: [
          {
            title: "Delivery areas",
            rows: DELIVERY.map((d) => ({
              id: "area_" + d.id,
              title: d.name,
              description: "Delivery: " + money(d.fee),
            })),
          },
        ],
      },
    },
  });

async function sendSummary(to, d) {
  const p = PERFUMES.find((x) => x.id === d.perfumeId);
  const subtotal = p.price * d.quantity;
  const total = subtotal + d.fee;
  const text =
    `*Order summary*\n\n${d.quantity} x ${p.name}: ${money(subtotal)}\n` +
    `Delivery (${d.areaName}): ${money(d.fee)}\n*Total: ${money(total)}*\n\n` +
    `Name: ${d.name}\nAddress: ${d.address}`;
  return send(to, {
    type: "interactive",
    interactive: {
      type: "button",
      body: { text },
      footer: { text: BRAND.name },
      action: {
        buttons: [
          { type: "reply", reply: { id: "confirm", title: "Confirm order" } },
          { type: "reply", reply: { id: "restart", title: "Start over" } },
          { type: "reply", reply: { id: "cancel_order", title: "Cancel" } },
        ],
      },
    },
  });
}

async function confirmOrder(from) {
  const s = await getSession(from);
  if (!s || s.step !== "confirm") return sendScentList(from, "Let us start again. Pick a perfume below.");
  const d = s.data;
  const p = PERFUMES.find((x) => x.id === d.perfumeId);
  const total = p.price * d.quantity + d.fee;
  let orderId;
  try {
    const r = await pool.query(
      "INSERT INTO orders (phone, name, perfume, quantity, area, address, delivery_fee, total, status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'awaiting_payment') RETURNING id",
      [from, d.name, p.name, d.quantity, d.areaName, d.address, d.fee, total]
    );
    orderId = r.rows[0].id;
  } catch (e) {
    console.log("DB error:", e.message);
    return sendText(from, "Sorry, we could not save your order. Please try again in a moment.");
  }
  await setSession(from, "pay", { orderId, total });
  const ref = "VS" + (1000 + orderId);
  return send(from, {
    type: "interactive",
    interactive: {
      type: "button",
      body: {
        text: `Order ${ref} saved.\n\nPlease pay *${money(total)}* by bank transfer:\n\nBank: ${BANK.bank}\nAccount name: ${BANK.name}\nAccount number: ${BANK.number}\nReference: ${ref}\n\nTap the button after you have paid.`,
      },
      footer: { text: BRAND.name },
      action: { buttons: [{ type: "reply", reply: { id: "paid", title: "I have paid" } }] },
    },
  });
}

async function markPaid(from) {
  const s = await getSession(from);
  if (!s || s.step !== "pay") return sendText(from, "I could not find an order waiting for payment. Type *menu* to start.");
  const id = s.data.orderId;
  let order = null;
  try {
    const r = await pool.query("UPDATE orders SET status = 'payment_claimed' WHERE id = $1 RETURNING *", [id]);
    order = r.rows[0];
  } catch (e) {
    console.log("DB error:", e.message);
  }
  await clearSession(from);
  const ref = "VS" + (1000 + id);
  if (process.env.OWNER_NUMBER && order) {
    await sendText(
      process.env.OWNER_NUMBER,
      `NEW ORDER ${ref}\n${order.perfume} x ${order.quantity}\nTotal: ${money(order.total)}\nName: ${order.name}\nArea: ${order.area}\nAddress: ${order.address}\nPhone: ${order.phone}\n\nCustomer says they have paid. Please confirm in your bank app.`
    );
  }
  return sendText(
    from,
    `Thank you${order ? ", " + order.name : ""}! We have received your payment notice for order ${ref}. We will confirm your payment and update you soon. Type *menu* anytime.`
  );
}

async function checkoutText(from, sess, raw) {
  const d = sess.data;
  if (sess.step === "name") {
    if (raw.length < 2 || raw.length > 60) return sendText(from, "Please send your full name.");
    await setSession(from, "area", { ...d, name: raw });
    return sendAreaList(from);
  }
  if (sess.step === "area") return sendAreaList(from);
  if (sess.step === "address") {
    if (raw.length < 8 || raw.length > 250)
      return sendText(from, "Please send your full delivery address (house number, street and city).");
    const next = { ...d, address: raw };
    await setSession(from, "confirm", next);
    return sendSummary(from, next);
  }
  if (sess.step === "confirm") return sendSummary(from, d);
  if (sess.step === "pay")
    return sendText(from, "Tap *I have paid* above after your transfer, or type *cancel*.");
}

async function handle(message, name) {
  const from = message.from;

  if (message.type === "interactive") {
    const id =
      message.interactive.list_reply?.id ||
      message.interactive.button_reply?.id ||
      "";
    if (id.startsWith("view_")) {
      const p = PERFUMES.find((x) => "view_" + x.id === id);
      if (p) return showProduct(from, p);
    }
        if (id.startsWith("buy_")) {
      const p = PERFUMES.find((x) => "buy_" + x.id === id);
      if (!p) return;
      await setSession(from, "quantity", { perfumeId: p.id });
      return sendQuantityButtons(from, p);
    }
    if (id.startsWith("area_")) {
      const s = await getSession(from);
      const area = DELIVERY.find((x) => "area_" + x.id === id);
      if (!s || !area || !["area", "address"].includes(s.step))
        return sendScentList(from, "Let us start again. Pick a perfume below.");
      await setSession(from, "address", { ...s.data, areaId: area.id, areaName: area.name, fee: area.fee });
      return sendText(from, `Delivery to ${area.name}: ${money(area.fee)}.\n\nSend your full delivery address (house number, street and city).`);
    }
    if (id === "confirm") return confirmOrder(from);
    if (id === "paid") return markPaid(from);
    if (id === "restart") {
      await clearSession(from);
      return sendScentList(from, "No problem. Pick a perfume below.");
    }
    if (id === "cancel_order") {
      await clearSession(from);
      return sendText(from, "Order cancelled. Type *menu* to start again.");
    }
    if (id.startsWith("qty_")) {
      return chooseQuantity(from, Number(id.slice(4)));
    }
    if (id === "more") {
      return sendScentList(from, "Here are our scents. Tap one to see the price.");
    }
    return;
  }

  if (message.type !== "text") {
    return sendText(
      from,
      "Please type the name of the perfume you are asking about, for example: How much is Oud Royale?"
    );
  }

  const text = message.text.body.toLowerCase();
  if (text.trim() === "cancel") {
    await clearSession(from);
    return sendText(from, "Order cancelled. Type *menu* to start again.");
  }
  const sess = await getSession(from);
  if (sess && sess.step === "quantity" && /^\d{1,2}$/.test(text.trim())) {
    const n = Number(text.trim());
    if (n >= 1 && n <= 10) return chooseQuantity(from, n);
  }


  if (/^(menu|hi|hello|hey|start)$/.test(text.trim())) {
    await clearSession(from);
  } else if (sess && ["name", "area", "address", "confirm", "pay"].includes(sess.step)) {
    return checkoutText(from, sess, message.text.body.trim());
  }

  // 1) Price question or scent name
  const found = findPerfumes(text);
  if (found.length > 1) return sendScentList(from, "Which perfume do you mean? Tap one below.");
  if (found.length === 1) return showProduct(from, found[0]);

  // 2) Greeting
  if (/\b(hi|hello|hey|menu|start)\b/.test(text) || /good (morning|afternoon|evening)/.test(text)) {
    const who = name ? ` ${name}` : "";
    return sendScentList(
      from,
      `${timeGreeting()}${who}! Welcome to ${BRAND.name}. Tap below to see our scents and prices, or just type the name of a perfume.`
    );
  }

  // 3) Anything else
  return sendScentList(
    from,
    "Which perfume are you asking about? Tap below, or type its name."
  );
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
