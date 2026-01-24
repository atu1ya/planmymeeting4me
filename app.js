const storage = {
  get(key, fallback) {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    try {
      return JSON.parse(raw);
    } catch (error) {
      console.warn("Failed to parse storage", key, error);
      return fallback;
    }
  },
  set(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  },
};

const state = {
  currentMeetingId: null,
  busyCache: {},
};

const authStatus = document.getElementById("authStatus");
const authPanel = document.getElementById("authPanel");
const accountPanel = document.getElementById("accountPanel");
const meetingPanel = document.getElementById("meetingPanel");
const meetingForm = document.getElementById("meetingForm");
const meetingList = document.getElementById("meetingList");
const meetingTitle = document.getElementById("meetingTitle");
const meetingDescription = document.getElementById("meetingDescription");
const meetingMeta = document.getElementById("meetingMeta");
const detailPanel = document.getElementById("detailPanel");
const availabilityGrid = document.getElementById("availabilityGrid");
const availabilitySummary = document.getElementById("availabilitySummary");
const busyDetails = document.getElementById("busyDetails");

const USERS_KEY = "pmm_users";
const MEETINGS_KEY = "pmm_meetings";
const SESSION_KEY = "pmm_session";

const uuid = () => crypto.randomUUID();

const loadUsers = () => storage.get(USERS_KEY, []);
const saveUsers = (users) => storage.set(USERS_KEY, users);
const loadMeetings = () => storage.get(MEETINGS_KEY, []);
const saveMeetings = (meetings) => storage.set(MEETINGS_KEY, meetings);

const loadSession = () => storage.get(SESSION_KEY, { userId: null, guestName: null });
const saveSession = (session) => storage.set(SESSION_KEY, session);

const formatDate = (date) => date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
const formatTime = (date) =>
  date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

const parseDateInput = (value) => {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
};

const parseTimeInput = (value) => {
  const [hours, minutes] = value.split(":").map(Number);
  return { hours, minutes };
};

const buildSlots = (meeting) => {
  const slots = [];
  const startDate = parseDateInput(meeting.startDate);
  const endDate = parseDateInput(meeting.endDate);
  const { hours: startHours, minutes: startMinutes } = parseTimeInput(meeting.startTime);
  const { hours: endHours, minutes: endMinutes } = parseTimeInput(meeting.endTime);

  const current = new Date(startDate);
  while (current <= endDate) {
    const day = new Date(current);
    const dayStart = new Date(day);
    dayStart.setHours(startHours, startMinutes, 0, 0);
    const dayEnd = new Date(day);
    dayEnd.setHours(endHours, endMinutes, 0, 0);

    for (let time = new Date(dayStart); time < dayEnd; ) {
      slots.push({
        id: time.toISOString(),
        dateLabel: formatDate(day),
        timeLabel: formatTime(time),
        startsAt: time.toISOString(),
      });
      time = new Date(time.getTime() + meeting.slotMinutes * 60000);
    }

    current.setDate(current.getDate() + 1);
  }
  return slots;
};

const getIdentity = () => {
  const session = loadSession();
  if (session.userId) {
    const user = loadUsers().find((item) => item.id === session.userId);
    if (user) {
      return { id: user.id, name: user.name, type: "user", email: user.email };
    }
  }
  if (session.guestName) {
    return { id: `guest:${session.guestName}`, name: session.guestName, type: "guest" };
  }
  return { id: null, name: null, type: "none" };
};

const renderAuthStatus = () => {
  const identity = getIdentity();
  if (identity.type === "user") {
    authStatus.textContent = `Signed in as ${identity.name}`;
  } else if (identity.type === "guest") {
    authStatus.textContent = `Guest: ${identity.name}`;
  } else {
    authStatus.textContent = "Not signed in";
  }

  authPanel.classList.toggle("hidden", identity.type !== "none");
  accountPanel.classList.toggle("hidden", identity.type !== "user");
};

const renderCalendarList = () => {
  const identity = getIdentity();
  const container = document.getElementById("calendarList");
  if (identity.type !== "user") {
    container.innerHTML = "";
    return;
  }
  const users = loadUsers();
  const user = users.find((item) => item.id === identity.id);
  container.innerHTML = "";
  if (!user || user.calendars.length === 0) {
    container.innerHTML = "<p class=\"muted\">No calendars added yet.</p>";
    return;
  }
  user.calendars.forEach((cal) => {
    const item = document.createElement("div");
    item.className = "card";
    item.innerHTML = `
      <strong>${cal.label}</strong>
      <p class="muted">${cal.url}</p>
      <button data-id="${cal.id}" class="secondary">Remove</button>
    `;
    item.querySelector("button").addEventListener("click", () => {
      user.calendars = user.calendars.filter((entry) => entry.id !== cal.id);
      saveUsers(users);
      renderCalendarList();
    });
    container.appendChild(item);
  });
};

const renderMeetingList = () => {
  const meetings = loadMeetings();
  meetingList.innerHTML = "";
  if (meetings.length === 0) {
    meetingList.innerHTML = "<p class=\"muted\">No meetings yet. Create one!</p>";
    return;
  }
  meetings.forEach((meeting) => {
    const card = document.createElement("div");
    card.className = "card";
    card.innerHTML = `
      <h3>${meeting.title}</h3>
      <p class="muted">${meeting.description || "No description"}</p>
      <p>${meeting.startDate} → ${meeting.endDate}</p>
      <button data-id="${meeting.id}">Open</button>
    `;
    card.querySelector("button").addEventListener("click", () => openMeeting(meeting.id));
    meetingList.appendChild(card);
  });
};

const fetchCalendarEvents = async (cal) => {
  const response = await fetch(cal.url);
  if (!response.ok) {
    throw new Error(`Failed to load ${cal.url}`);
  }
  const ics = await response.text();
  return parseICS(ics).map((event) => ({ ...event, calendarLabel: cal.label }));
};

const parseICS = (raw) => {
  const lines = raw.split(/\r?\n/);
  const events = [];
  let current = null;

  const addEvent = () => {
    if (current && current.start && current.end) {
      events.push(current);
    }
    current = null;
  };

  const parseLine = (line) => {
    const [key, value] = line.split(":");
    if (!key || value === undefined) return;
    if (key.startsWith("BEGIN:VEVENT")) {
      current = {};
    } else if (key.startsWith("END:VEVENT")) {
      addEvent();
    } else if (current) {
      if (key.startsWith("DTSTART")) {
        current.start = parseICalDate(value.trim());
      }
      if (key.startsWith("DTEND")) {
        current.end = parseICalDate(value.trim());
      }
      if (key.startsWith("SUMMARY")) {
        current.summary = value.trim();
      }
    }
  };

  lines.forEach((line) => parseLine(line));
  addEvent();
  return events;
};

const parseICalDate = (value) => {
  if (value.includes("T")) {
    const year = Number(value.slice(0, 4));
    const month = Number(value.slice(4, 6)) - 1;
    const day = Number(value.slice(6, 8));
    const hours = Number(value.slice(9, 11));
    const minutes = Number(value.slice(11, 13));
    const seconds = Number(value.slice(13, 15));
    if (value.endsWith("Z")) {
      return new Date(Date.UTC(year, month, day, hours, minutes, seconds));
    }
    return new Date(year, month, day, hours, minutes, seconds);
  }
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(4, 6)) - 1;
  const day = Number(value.slice(6, 8));
  return new Date(year, month, day);
};

const buildBusyMap = async (meeting, identity) => {
  if (identity.type !== "user") return { map: {}, details: [] };
  const users = loadUsers();
  const user = users.find((item) => item.id === identity.id);
  if (!user || user.calendars.length === 0) return { map: {}, details: [] };

  const eventsBySlot = new Map();
  const details = [];
  const meetingSlots = meeting.slots.map((slot) => new Date(slot.startsAt));

  const events = [];
  for (const cal of user.calendars) {
    try {
      const calEvents = await fetchCalendarEvents(cal);
      events.push(...calEvents);
    } catch (error) {
      console.warn(error);
    }
  }

  events.forEach((event) => {
    meetingSlots.forEach((slot) => {
      if (slot >= event.start && slot < event.end) {
        const id = slot.toISOString();
        const label = `${formatDate(slot)} ${formatTime(slot)} — ${event.summary || "Busy"} (${event.calendarLabel})`;
        eventsBySlot.set(id, label);
        details.push(label);
      }
    });
  });

  return { map: Object.fromEntries(eventsBySlot), details };
};

const buildSummary = (meeting) => {
  const counts = {};
  Object.values(meeting.responses || {}).forEach((response) => {
    Object.entries(response.availability || {}).forEach(([slotId, selected]) => {
      if (selected) {
        counts[slotId] = (counts[slotId] || 0) + 1;
      }
    });
  });
  return counts;
};

const renderMeetingDetail = async () => {
  const meetings = loadMeetings();
  const meeting = meetings.find((item) => item.id === state.currentMeetingId);
  if (!meeting) return;
  const identity = getIdentity();

  meetingTitle.textContent = meeting.title;
  meetingDescription.textContent = meeting.description || "";
  meetingMeta.innerHTML = `
    <span><strong>Dates:</strong> ${meeting.startDate} → ${meeting.endDate}</span>
    <span><strong>Time window:</strong> ${meeting.startTime} → ${meeting.endTime}</span>
    <span><strong>Slot size:</strong> ${meeting.slotMinutes} minutes</span>
  `;

  const { map: busyMap, details } = await buildBusyMap(meeting, identity);
  state.busyCache = busyMap;

  busyDetails.innerHTML = "";
  if (details.length === 0) {
    busyDetails.innerHTML = "<p class=\"muted\">No busy blocks found for you.</p>";
  } else {
    details.slice(0, 8).forEach((detail) => {
      const item = document.createElement("p");
      item.textContent = detail;
      busyDetails.appendChild(item);
    });
    if (details.length > 8) {
      const more = document.createElement("p");
      more.className = "muted";
      more.textContent = `+${details.length - 8} more busy slots`;
      busyDetails.appendChild(more);
    }
  }

  const counts = buildSummary(meeting);

  availabilityGrid.innerHTML = "";
  const table = document.createElement("div");
  table.className = "grid-table";

  const uniqueDates = [...new Set(meeting.slots.map((slot) => slot.dateLabel))];
  const uniqueTimes = [...new Set(meeting.slots.map((slot) => slot.timeLabel))];

  const headerRow = document.createElement("div");
  headerRow.className = "grid-row";
  headerRow.innerHTML = `
    <div class="grid-header">Time</div>
    ${uniqueDates.map((date) => `<div class="grid-header">${date}</div>`).join("")}
  `;
  table.appendChild(headerRow);

  const responseKey = identity.id || `guest:${identity.name || "anonymous"}`;
  const response = meeting.responses?.[responseKey] || { availability: {} };

  uniqueTimes.forEach((timeLabel) => {
    const row = document.createElement("div");
    row.className = "grid-row";
    row.innerHTML = `<div class="grid-cell">${timeLabel}</div>`;

    uniqueDates.forEach((dateLabel) => {
      const slot = meeting.slots.find(
        (slotItem) => slotItem.dateLabel === dateLabel && slotItem.timeLabel === timeLabel
      );
      const cell = document.createElement("div");
      cell.className = "grid-cell";
      if (!slot) {
        cell.textContent = "-";
        row.appendChild(cell);
        return;
      }

      const isSelected = Boolean(response.availability?.[slot.id]);
      const isBusy = Boolean(busyMap[slot.id]);
      const count = counts[slot.id] || 0;

      if (isSelected) {
        cell.classList.add("selected");
      } else if (isBusy) {
        cell.classList.add("busy");
      } else if (count > 0) {
        cell.classList.add("available");
      }
      cell.textContent = count > 0 ? count : "";
      cell.title = isBusy ? busyMap[slot.id] : "";

      cell.addEventListener("click", () => {
        if (!meeting.responses) meeting.responses = {};
        if (!meeting.responses[responseKey]) {
          meeting.responses[responseKey] = { name: identity.name || "Guest", availability: {} };
        }
        const current = meeting.responses[responseKey].availability[slot.id];
        meeting.responses[responseKey].availability[slot.id] = !current;
        saveMeetings(meetings);
        renderMeetingDetail();
      });
      row.appendChild(cell);
    });
    table.appendChild(row);
  });

  availabilityGrid.appendChild(table);

  availabilitySummary.innerHTML = "";
  const participants = Object.values(meeting.responses || {});
  const summary = document.createElement("p");
  summary.textContent = `${participants.length} participant(s) responded.`;
  availabilitySummary.appendChild(summary);

  const topSlots = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);
  if (topSlots.length === 0) {
    availabilitySummary.appendChild(Object.assign(document.createElement("p"), { textContent: "No availability yet." }));
  } else {
    topSlots.forEach(([slotId, count]) => {
      const slot = meeting.slots.find((entry) => entry.id === slotId);
      if (!slot) return;
      const item = document.createElement("p");
      item.textContent = `${slot.dateLabel} ${slot.timeLabel}: ${count} available`;
      availabilitySummary.appendChild(item);
    });
  }
};

const openMeeting = (meetingId) => {
  state.currentMeetingId = meetingId;
  meetingPanel.classList.add("hidden");
  detailPanel.classList.remove("hidden");
  renderMeetingDetail();
};

const closeMeeting = () => {
  detailPanel.classList.add("hidden");
  meetingPanel.classList.remove("hidden");
  state.currentMeetingId = null;
};

const initAuth = () => {
  document.getElementById("loginForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const form = event.target;
    const email = form.email.value.trim();
    const password = form.password.value;
    const user = loadUsers().find((item) => item.email === email && item.password === password);
    if (!user) {
      alert("Invalid credentials");
      return;
    }
    saveSession({ userId: user.id, guestName: null });
    form.reset();
    renderAuthStatus();
    renderCalendarList();
  });

  document.getElementById("signupForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const form = event.target;
    const name = form.name.value.trim();
    const email = form.email.value.trim();
    const password = form.password.value;
    const users = loadUsers();
    if (users.some((item) => item.email === email)) {
      alert("Email already registered");
      return;
    }
    const user = { id: uuid(), name, email, password, calendars: [] };
    users.push(user);
    saveUsers(users);
    saveSession({ userId: user.id, guestName: null });
    form.reset();
    renderAuthStatus();
    renderCalendarList();
  });

  document.getElementById("guestForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const form = event.target;
    const name = form.name.value.trim();
    saveSession({ userId: null, guestName: name });
    form.reset();
    renderAuthStatus();
  });

  document.getElementById("logoutButton").addEventListener("click", () => {
    saveSession({ userId: null, guestName: null });
    renderAuthStatus();
    renderCalendarList();
  });
};

const initCalendarForm = () => {
  document.getElementById("calendarForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const identity = getIdentity();
    if (identity.type !== "user") {
      alert("Please sign in to add calendars.");
      return;
    }
    const form = event.target;
    const label = form.label.value.trim();
    const url = form.url.value.trim();
    const users = loadUsers();
    const user = users.find((item) => item.id === identity.id);
    if (!user) return;
    user.calendars.push({ id: uuid(), label, url });
    saveUsers(users);
    form.reset();
    renderCalendarList();
  });
};

const initMeetingForm = () => {
  document.getElementById("newMeetingButton").addEventListener("click", () => {
    meetingForm.classList.remove("hidden");
  });
  document.getElementById("cancelMeetingButton").addEventListener("click", () => {
    meetingForm.reset();
    meetingForm.classList.add("hidden");
  });

  meetingForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const form = event.target;
    const meeting = {
      id: uuid(),
      title: form.title.value.trim(),
      description: form.description.value.trim(),
      startDate: form.startDate.value,
      endDate: form.endDate.value,
      startTime: form.startTime.value,
      endTime: form.endTime.value,
      slotMinutes: Number(form.slotMinutes.value),
      responses: {},
    };
    meeting.slots = buildSlots(meeting);

    const meetings = loadMeetings();
    meetings.unshift(meeting);
    saveMeetings(meetings);

    form.reset();
    meetingForm.classList.add("hidden");
    renderMeetingList();
  });
};

const initDetailActions = () => {
  document.getElementById("backButton").addEventListener("click", closeMeeting);
  document.getElementById("saveAvailabilityButton").addEventListener("click", () => {
    alert("Availability saved!");
  });
};

const init = () => {
  renderAuthStatus();
  renderCalendarList();
  renderMeetingList();
  initAuth();
  initCalendarForm();
  initMeetingForm();
  initDetailActions();
};

init();
