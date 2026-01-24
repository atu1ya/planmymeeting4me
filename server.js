import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { v4 as uuidv4 } from "uuid";
import ical from "node-ical";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dataFile = path.join(__dirname, "data.json");

const app = express();

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

function ensureDataFile() {
  if (!fs.existsSync(dataFile)) {
    fs.writeFileSync(
      dataFile,
      JSON.stringify({ users: [], meetings: [], availability: [] }, null, 2)
    );
  }
}

function readData() {
  ensureDataFile();
  const raw = fs.readFileSync(dataFile, "utf-8");
  return JSON.parse(raw);
}

function writeData(data) {
  fs.writeFileSync(dataFile, JSON.stringify(data, null, 2));
}

function getSession(req) {
  const cookies = req.headers.cookie || "";
  const parts = cookies.split(";").map((part) => part.trim());
  const sessionCookie = parts.find((part) => part.startsWith("sessionId="));
  return sessionCookie ? sessionCookie.split("=")[1] : null;
}

const sessions = new Map();

function hashPassword(password) {
  const salt = "planmymeeting";
  return Buffer.from(`${salt}:${password}`).toString("base64");
}

function getUserBySession(req, data) {
  const sessionId = getSession(req);
  if (!sessionId) return null;
  const userId = sessions.get(sessionId);
  return data.users.find((user) => user.id === userId) || null;
}

app.post("/api/signup", (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password) {
    return res.status(400).json({ error: "Missing required fields." });
  }
  const data = readData();
  if (data.users.some((user) => user.email === email)) {
    return res.status(409).json({ error: "Email already registered." });
  }
  const user = {
    id: uuidv4(),
    name,
    email,
    passwordHash: hashPassword(password),
    calendarUrls: []
  };
  data.users.push(user);
  writeData(data);
  const sessionId = uuidv4();
  sessions.set(sessionId, user.id);
  res.setHeader("Set-Cookie", `sessionId=${sessionId}; Path=/; SameSite=Lax`);
  return res.json({ user: { id: user.id, name: user.name, email: user.email } });
});

app.post("/api/login", (req, res) => {
  const { email, password } = req.body;
  const data = readData();
  const user = data.users.find((item) => item.email === email);
  if (!user || user.passwordHash !== hashPassword(password)) {
    return res.status(401).json({ error: "Invalid credentials." });
  }
  const sessionId = uuidv4();
  sessions.set(sessionId, user.id);
  res.setHeader("Set-Cookie", `sessionId=${sessionId}; Path=/; SameSite=Lax`);
  return res.json({ user: { id: user.id, name: user.name, email: user.email } });
});

app.post("/api/logout", (req, res) => {
  const sessionId = getSession(req);
  if (sessionId) {
    sessions.delete(sessionId);
  }
  res.setHeader("Set-Cookie", "sessionId=; Path=/; Max-Age=0");
  return res.json({ ok: true });
});

app.get("/api/me", (req, res) => {
  const data = readData();
  const user = getUserBySession(req, data);
  if (!user) {
    return res.json({ user: null });
  }
  return res.json({ user: { id: user.id, name: user.name, email: user.email } });
});

app.get("/api/profile", (req, res) => {
  const data = readData();
  const user = getUserBySession(req, data);
  if (!user) {
    return res.status(401).json({ error: "Login required." });
  }
  return res.json({
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      calendarUrls: user.calendarUrls || []
    }
  });
});

app.post("/api/calendar", (req, res) => {
  const data = readData();
  const user = getUserBySession(req, data);
  if (!user) {
    return res.status(401).json({ error: "Login required." });
  }
  const { url } = req.body;
  if (!url) {
    return res.status(400).json({ error: "Calendar URL required." });
  }
  user.calendarUrls = [...new Set([...(user.calendarUrls || []), url])];
  writeData(data);
  return res.json({ urls: user.calendarUrls });
});

app.post("/api/calendar/preview", async (req, res) => {
  const data = readData();
  const user = getUserBySession(req, data);
  if (!user) {
    return res.status(401).json({ error: "Login required." });
  }
  const { url, start, end } = req.body;
  if (!url || !start || !end) {
    return res.status(400).json({ error: "URL, start, and end are required." });
  }
  try {
    const events = await ical.async.fromURL(url);
    const startDate = new Date(start);
    const endDate = new Date(end);
    const busy = Object.values(events)
      .filter((event) => event.type === "VEVENT")
      .flatMap((event) => {
        const eventStart = new Date(event.start);
        const eventEnd = new Date(event.end);
        if (eventEnd < startDate || eventStart > endDate) return [];
        return [
          {
            start: eventStart.toISOString(),
            end: eventEnd.toISOString(),
            summary: event.summary || "Busy"
          }
        ];
      });
    return res.json({ busy });
  } catch (error) {
    return res.status(400).json({ error: "Unable to read calendar URL." });
  }
});

app.post("/api/meetings", (req, res) => {
  const data = readData();
  const user = getUserBySession(req, data);
  const { title, description, startDate, endDate, timeStart, timeEnd, slotMinutes } =
    req.body;
  if (!title || !startDate || !endDate || !timeStart || !timeEnd) {
    return res.status(400).json({ error: "Missing required fields." });
  }
  const meeting = {
    id: uuidv4(),
    title,
    description: description || "",
    startDate,
    endDate,
    timeStart,
    timeEnd,
    slotMinutes: Number(slotMinutes) || 30,
    createdBy: user ? user.id : null,
    createdAt: new Date().toISOString()
  };
  data.meetings.push(meeting);
  writeData(data);
  return res.json({ meeting });
});

app.get("/api/meetings/:id", (req, res) => {
  const data = readData();
  const meeting = data.meetings.find((item) => item.id === req.params.id);
  if (!meeting) {
    return res.status(404).json({ error: "Meeting not found." });
  }
  const user = getUserBySession(req, data);
  const guestName = req.headers["x-guest-name"];
  const viewerKey = user ? `user:${user.id}` : guestName ? `guest:${guestName}` : null;
  const availability = data.availability
    .filter((item) => item.meetingId === meeting.id)
    .map((item) => ({
      name: item.name,
      slots: item.slots
    }));
  const viewerAvailability = data.availability.find(
    (item) => item.meetingId === meeting.id && item.viewerKey === viewerKey
  );
  return res.json({
    meeting,
    availability,
    viewerAvailability: viewerAvailability
      ? {
          slots: viewerAvailability.slots,
          busySlots: viewerAvailability.busySlots
        }
      : null
  });
});

app.post("/api/meetings/:id/availability", (req, res) => {
  const data = readData();
  const meeting = data.meetings.find((item) => item.id === req.params.id);
  if (!meeting) {
    return res.status(404).json({ error: "Meeting not found." });
  }
  const user = getUserBySession(req, data);
  const guestName = req.body.name || req.headers["x-guest-name"];
  if (!user && !guestName) {
    return res.status(400).json({ error: "Name required for guests." });
  }
  const viewerKey = user ? `user:${user.id}` : `guest:${guestName}`;
  const name = user ? user.name : guestName;
  const { slots, busySlots } = req.body;
  const existing = data.availability.find(
    (item) => item.meetingId === meeting.id && item.viewerKey === viewerKey
  );
  if (existing) {
    existing.slots = slots || [];
    existing.busySlots = busySlots || [];
    existing.name = name;
  } else {
    data.availability.push({
      meetingId: meeting.id,
      viewerKey,
      name,
      slots: slots || [],
      busySlots: busySlots || []
    });
  }
  writeData(data);
  return res.json({ ok: true });
});

app.get("/api/meetings", (req, res) => {
  const data = readData();
  return res.json({ meetings: data.meetings });
});

app.listen(3000, () => {
  console.log("Server running on http://localhost:3000");
});
