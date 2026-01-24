const STORAGE_KEYS = {
  users: "pm4m_users",
  meetings: "pm4m_meetings",
  session: "pm4m_session",
};

const sessionActions = document.getElementById("session-actions");
const authPanel = document.getElementById("auth-panel");
const meetingPanel = document.getElementById("meeting-panel");
const meetingView = document.getElementById("meeting-view");
const meetingList = document.getElementById("meeting-list");
const toast = document.getElementById("toast");
const availabilityGrid = document.getElementById("availability-grid");
const participantsList = document.getElementById("participants-list");
const calendarList = document.getElementById("calendar-list");
const calendarStatus = document.getElementById("calendar-status");

const meetingTitle = document.getElementById("meeting-title");
const meetingDescription = document.getElementById("meeting-description");
const meetingCode = document.getElementById("meeting-code");
const meetingWeek = document.getElementById("meeting-week");

const state = {
  users: loadStorage(STORAGE_KEYS.users, []),
  meetings: loadStorage(STORAGE_KEYS.meetings, []),
  session: loadStorage(STORAGE_KEYS.session, null),
  activeMeeting: null,
};

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const SLOT_MINUTES = 30;
let isDragging = false;
let dragValue = true;

function loadStorage(key, fallback) {
  const raw = localStorage.getItem(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch (error) {
    console.warn(`Failed to parse ${key}`, error);
    return fallback;
  }
}

function saveStorage(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function persist() {
  saveStorage(STORAGE_KEYS.users, state.users);
  saveStorage(STORAGE_KEYS.meetings, state.meetings);
  saveStorage(STORAGE_KEYS.session, state.session);
}

function showToast(message) {
  toast.textContent = message;
  toast.hidden = false;
  setTimeout(() => {
    toast.hidden = true;
  }, 3000);
}

function getCurrentUser() {
  if (!state.session) return null;
  if (state.session.userId) {
    return state.users.find((user) => user.id === state.session.userId) || null;
  }
  return null;
}

function getSessionIdentity() {
  if (!state.session) return null;
  if (state.session.userId) {
    const user = getCurrentUser();
    return user ? { key: `user:${user.id}`, name: user.name, isGuest: false } : null;
  }
  if (state.session.guestId) {
    return {
      key: `guest:${state.session.guestId}`,
      name: state.session.guestName,
      isGuest: true,
    };
  }
  return null;
}

function ensureSessionIdentity() {
  if (!state.session) {
    showToast("Please sign in or continue as guest first.");
    return null;
  }
  const identity = getSessionIdentity();
  if (!identity) {
    showToast("Session expired. Please sign in again.");
    return null;
  }
  return identity;
}

function renderSession() {
  sessionActions.innerHTML = "";
  if (state.session?.userId) {
    const user = getCurrentUser();
    const label = document.createElement("span");
    label.textContent = `Signed in as ${user?.name ?? ""}`;
    sessionActions.appendChild(label);
    const logout = document.createElement("button");
    logout.textContent = "Sign out";
    logout.className = "secondary";
    logout.addEventListener("click", () => {
      state.session = null;
      persist();
      renderSession();
      renderMeetingList();
      showToast("Signed out.");
    });
    sessionActions.appendChild(logout);
  } else if (state.session?.guestId) {
    const label = document.createElement("span");
    label.textContent = `Guest: ${state.session.guestName}`;
    sessionActions.appendChild(label);
    const logout = document.createElement("button");
    logout.textContent = "End guest session";
    logout.className = "secondary";
    logout.addEventListener("click", () => {
      state.session = null;
      persist();
      renderSession();
      renderMeetingList();
      showToast("Guest session ended.");
    });
    sessionActions.appendChild(logout);
  } else {
    const hint = document.createElement("span");
    hint.textContent = "Not signed in";
    sessionActions.appendChild(hint);
  }
}

function renderMeetingList() {
  meetingList.innerHTML = "";
  if (!state.meetings.length) {
    const empty = document.createElement("li");
    empty.textContent = "No meetings yet.";
    meetingList.appendChild(empty);
    return;
  }
  state.meetings.forEach((meeting) => {
    const item = document.createElement("li");
    const link = document.createElement("button");
    link.textContent = `${meeting.title} (${meeting.code})`;
    link.className = "secondary";
    link.addEventListener("click", () => openMeeting(meeting.code));
    item.appendChild(link);
    meetingList.appendChild(item);
  });
}

function toMonday(date) {
  const day = date.getDay();
  const diff = (day + 6) % 7;
  const monday = new Date(date);
  monday.setDate(date.getDate() - diff);
  monday.setHours(0, 0, 0, 0);
  return monday;
}

function formatDate(date) {
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function parseTimeToMinutes(value) {
  if (!value) return 0;
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function minutesToLabel(totalMinutes) {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const date = new Date();
  date.setHours(hours, minutes, 0, 0);
  return date.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

function createMeeting(data, identity) {
  const weekDate = data.week ? new Date(`${data.week}T00:00:00`) : new Date();
  const startMinutes = parseTimeToMinutes(data.startTime || "08:00");
  const endMinutes = parseTimeToMinutes(data.endTime || "20:00");
  const meeting = {
    id: crypto.randomUUID(),
    code: Math.random().toString(36).slice(2, 8).toUpperCase(),
    title: data.title,
    description: data.description || "",
    weekStart: toMonday(weekDate).toISOString(),
    startMinutes,
    endMinutes,
    createdBy: identity.key,
    availability: {},
  };
  state.meetings.unshift(meeting);
  persist();
  return meeting;
}

function openMeeting(code) {
  const meeting = state.meetings.find((item) => item.code === code.trim().toUpperCase());
  if (!meeting) {
    showToast("Meeting not found.");
    return;
  }
  const identity = ensureSessionIdentity();
  if (!identity) return;

  state.activeMeeting = meeting;
  meetingView.hidden = false;
  meetingPanel.hidden = true;
  authPanel.hidden = true;

  ensureParticipant(identity, meeting);
  renderMeetingView(meeting, identity);
}

function ensureParticipant(identity, meeting) {
  if (!meeting.availability[identity.key]) {
    meeting.availability[identity.key] = {
      name: identity.name,
      isGuest: identity.isGuest,
      responses: {},
      busySlots: {},
      calendarUrls: [],
    };
    persist();
  }
}

function renderMeetingView(meeting, identity) {
  meetingTitle.textContent = meeting.title;
  meetingDescription.textContent = meeting.description;
  meetingCode.textContent = `Code: ${meeting.code}`;
  meetingWeek.textContent = `Week of ${new Date(meeting.weekStart).toLocaleDateString()}`;

  renderCalendarList(meeting, identity);
  renderParticipants(meeting);
  renderGrid(meeting, identity);
}

function renderParticipants(meeting) {
  participantsList.innerHTML = "";
  const entries = Object.values(meeting.availability);
  if (!entries.length) {
    const item = document.createElement("li");
    item.textContent = "No participants yet.";
    participantsList.appendChild(item);
    return;
  }
  entries.forEach((participant) => {
    const item = document.createElement("li");
    item.textContent = `${participant.name}${participant.isGuest ? " (guest)" : ""}`;
    participantsList.appendChild(item);
  });
}

function renderCalendarList(meeting, identity) {
  calendarList.innerHTML = "";
  const participant = meeting.availability[identity.key];
  participant.calendarUrls.forEach((url, index) => {
    const row = document.createElement("div");
    row.className = "calendar-item";
    const link = document.createElement("span");
    link.textContent = url;
    const remove = document.createElement("button");
    remove.textContent = "Remove";
    remove.className = "secondary";
    remove.addEventListener("click", () => {
      participant.calendarUrls.splice(index, 1);
      participant.busySlots = {};
      persist();
      renderCalendarList(meeting, identity);
      renderGrid(meeting, identity);
      showToast("Calendar removed. Busy times cleared.");
    });
    row.appendChild(link);
    row.appendChild(remove);
    calendarList.appendChild(row);
  });
  if (!participant.calendarUrls.length) {
    calendarList.innerHTML = "<span class=\"hint\">No calendars connected.</span>";
  }
}

function renderGrid(meeting, identity) {
  availabilityGrid.innerHTML = "";
  const startMinutes = meeting.startMinutes;
  const endMinutes = meeting.endMinutes;
  const slots = Math.ceil((endMinutes - startMinutes) / SLOT_MINUTES);
  const weekStart = new Date(meeting.weekStart);

  availabilityGrid.appendChild(document.createElement("div"));
  DAYS.forEach((day, index) => {
    const header = document.createElement("div");
    header.className = "grid-header";
    const date = new Date(weekStart);
    date.setDate(weekStart.getDate() + index);
    header.textContent = `${day} ${formatDate(date)}`;
    availabilityGrid.appendChild(header);
  });

  const participant = meeting.availability[identity.key];
  const participants = Object.values(meeting.availability);

  for (let slotIndex = 0; slotIndex < slots; slotIndex += 1) {
    const timeLabel = document.createElement("div");
    timeLabel.className = "time-label";
    timeLabel.textContent = minutesToLabel(startMinutes + slotIndex * SLOT_MINUTES);
    availabilityGrid.appendChild(timeLabel);

    for (let dayIndex = 0; dayIndex < DAYS.length; dayIndex += 1) {
      const cell = document.createElement("div");
      cell.className = "grid-cell";
      const slotKey = `${dayIndex}-${slotIndex}`;
      const count = participants.reduce((total, entry) => {
        return total + (entry.responses[slotKey] ? 1 : 0);
      }, 0);

      if (participant.responses[slotKey]) {
        cell.classList.add("available");
      } else if (participant.busySlots[slotKey]) {
        cell.classList.add("busy");
        const reason = document.createElement("span");
        reason.className = "reason";
        reason.textContent = participant.busySlots[slotKey];
        cell.appendChild(reason);
      } else {
        cell.classList.add("unavailable");
      }

      const countLabel = document.createElement("span");
      countLabel.className = "count";
      countLabel.textContent = `${count}/${participants.length}`;
      cell.appendChild(countLabel);

      const toggle = (value) => {
        participant.responses[slotKey] = value;
        persist();
        renderGrid(meeting, identity);
      };

      cell.addEventListener("mousedown", (event) => {
        event.preventDefault();
        isDragging = true;
        dragValue = !participant.responses[slotKey];
        toggle(dragValue);
      });

      cell.addEventListener("mouseenter", () => {
        if (isDragging) {
          toggle(dragValue);
        }
      });

      availabilityGrid.appendChild(cell);
    }
  }
}

function parseICalDate(value) {
  if (!value) return null;
  const cleaned = value.replace("Z", "");
  if (cleaned.length === 8) {
    const year = Number(cleaned.slice(0, 4));
    const month = Number(cleaned.slice(4, 6)) - 1;
    const day = Number(cleaned.slice(6, 8));
    return new Date(year, month, day);
  }
  if (cleaned.length >= 15) {
    const year = Number(cleaned.slice(0, 4));
    const month = Number(cleaned.slice(4, 6)) - 1;
    const day = Number(cleaned.slice(6, 8));
    const hour = Number(cleaned.slice(9, 11));
    const minute = Number(cleaned.slice(11, 13));
    const second = Number(cleaned.slice(13, 15));
    const date = new Date(year, month, day, hour, minute, second);
    return value.endsWith("Z") ? new Date(date.getTime()) : date;
  }
  return null;
}

function unfoldLines(text) {
  const lines = text.split(/\r?\n/);
  const unfolded = [];
  lines.forEach((line) => {
    if (line.startsWith(" ") && unfolded.length) {
      unfolded[unfolded.length - 1] += line.slice(1);
    } else {
      unfolded.push(line);
    }
  });
  return unfolded;
}

function parseICalEvents(text) {
  const lines = unfoldLines(text);
  const events = [];
  let current = null;
  lines.forEach((line) => {
    if (line.startsWith("BEGIN:VEVENT")) {
      current = { summary: "Busy" };
    } else if (line.startsWith("END:VEVENT") && current) {
      if (current.start && current.end) {
        events.push(current);
      }
      current = null;
    } else if (current) {
      if (line.startsWith("DTSTART")) {
        const value = line.split(":").slice(1).join(":");
        current.start = parseICalDate(value);
      }
      if (line.startsWith("DTEND")) {
        const value = line.split(":").slice(1).join(":");
        current.end = parseICalDate(value);
      }
      if (line.startsWith("SUMMARY")) {
        current.summary = line.split(":").slice(1).join(":") || "Busy";
      }
    }
  });
  return events;
}

function markBusySlots(meeting, identity, events) {
  const participant = meeting.availability[identity.key];
  const weekStart = new Date(meeting.weekStart);
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekStart.getDate() + 7);
  const startMinutes = meeting.startMinutes;
  const endMinutes = meeting.endMinutes;

  events.forEach((event) => {
    if (!event.start || !event.end) return;
    if (event.end <= weekStart || event.start >= weekEnd) return;

    for (let dayIndex = 0; dayIndex < DAYS.length; dayIndex += 1) {
      const dayDate = new Date(weekStart);
      dayDate.setDate(weekStart.getDate() + dayIndex);
      const dayStart = new Date(dayDate);
      dayStart.setHours(0, 0, 0, 0);
      const dayEnd = new Date(dayDate);
      dayEnd.setHours(23, 59, 59, 999);

      if (event.end < dayStart || event.start > dayEnd) {
        continue;
      }

      const eventStartMinutes =
        event.start.getHours() * 60 + event.start.getMinutes();
      const eventEndMinutes = event.end.getHours() * 60 + event.end.getMinutes();

      const slotStart = Math.max(startMinutes, eventStartMinutes);
      const slotEnd = Math.min(endMinutes, eventEndMinutes);
      if (slotEnd <= slotStart) {
        continue;
      }

      const slotIndexStart = Math.floor((slotStart - startMinutes) / SLOT_MINUTES);
      const slotIndexEnd = Math.ceil((slotEnd - startMinutes) / SLOT_MINUTES);
      for (let slotIndex = slotIndexStart; slotIndex < slotIndexEnd; slotIndex += 1) {
        const slotKey = `${dayIndex}-${slotIndex}`;
        if (!participant.responses[slotKey]) {
          participant.busySlots[slotKey] = event.summary || "Busy";
        }
      }
    }
  });
}

async function importCalendar(url, meeting, identity) {
  calendarStatus.textContent = "Fetching calendar…";
  try {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Request failed (${response.status})`);
    }
    const text = await response.text();
    const events = parseICalEvents(text);
    markBusySlots(meeting, identity, events);
    persist();
    calendarStatus.textContent = `Imported ${events.length} events.`;
    renderGrid(meeting, identity);
  } catch (error) {
    calendarStatus.textContent = "";
    showToast("Unable to fetch calendar. Check the link or CORS settings.");
  }
}

function initForms() {
  document.getElementById("signup-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const formData = new FormData(event.target);
    const name = formData.get("name").trim();
    const email = formData.get("email").trim().toLowerCase();
    const password = formData.get("password");
    if (state.users.some((user) => user.email === email)) {
      showToast("An account with that email already exists.");
      return;
    }
    const user = { id: crypto.randomUUID(), name, email, password };
    state.users.push(user);
    state.session = { userId: user.id };
    persist();
    renderSession();
    renderMeetingList();
    event.target.reset();
    showToast("Account created.");
  });

  document.getElementById("login-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const formData = new FormData(event.target);
    const email = formData.get("email").trim().toLowerCase();
    const password = formData.get("password");
    const user = state.users.find((entry) => entry.email === email);
    if (!user || user.password !== password) {
      showToast("Incorrect email or password.");
      return;
    }
    state.session = { userId: user.id };
    persist();
    renderSession();
    renderMeetingList();
    event.target.reset();
    showToast("Welcome back.");
  });

  document.getElementById("guest-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const formData = new FormData(event.target);
    const name = formData.get("name").trim();
    state.session = {
      guestId: crypto.randomUUID(),
      guestName: name,
    };
    persist();
    renderSession();
    renderMeetingList();
    event.target.reset();
    showToast("Guest session started.");
  });

  document.getElementById("meeting-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const identity = ensureSessionIdentity();
    if (!identity) return;
    const formData = new FormData(event.target);
    const meeting = createMeeting(
      {
        title: formData.get("title").trim(),
        description: formData.get("description").trim(),
        week: formData.get("week"),
        startTime: formData.get("startTime"),
        endTime: formData.get("endTime"),
      },
      identity
    );
    renderMeetingList();
    event.target.reset();
    showToast("Meeting created.");
    openMeeting(meeting.code);
  });

  document.getElementById("join-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const formData = new FormData(event.target);
    openMeeting(formData.get("code"));
    event.target.reset();
  });

  document.getElementById("close-meeting").addEventListener("click", () => {
    meetingView.hidden = true;
    meetingPanel.hidden = false;
    authPanel.hidden = false;
    state.activeMeeting = null;
  });

  document.getElementById("calendar-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!state.activeMeeting) return;
    const identity = ensureSessionIdentity();
    if (!identity) return;
    const formData = new FormData(event.target);
    const url = formData.get("url").trim();
    const participant = state.activeMeeting.availability[identity.key];
    if (participant.calendarUrls.includes(url)) {
      showToast("Calendar already added.");
      return;
    }
    participant.calendarUrls.push(url);
    persist();
    renderCalendarList(state.activeMeeting, identity);
    await importCalendar(url, state.activeMeeting, identity);
    event.target.reset();
  });
}

function init() {
  renderSession();
  renderMeetingList();
  initForms();
  document.addEventListener("mouseup", () => {
    isDragging = false;
  });
  const weekInput = document.querySelector(\"#meeting-form input[name='week']\");
  if (weekInput) {
    const todayMonday = toMonday(new Date());
    weekInput.value = todayMonday.toISOString().slice(0, 10);
  }
}

init();
