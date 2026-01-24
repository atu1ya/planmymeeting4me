const state = {
  user: null,
  guestName: null,
  meetings: [],
  currentMeeting: null,
  selectedSlots: new Set(),
  busySlots: [],
  calendarUrls: []
};

const elements = {
  authSection: document.getElementById("authSection"),
  dashboardSection: document.getElementById("dashboardSection"),
  meetingSection: document.getElementById("meetingSection"),
  signupForm: document.getElementById("signupForm"),
  loginForm: document.getElementById("loginForm"),
  guestForm: document.getElementById("guestForm"),
  authMessage: document.getElementById("authMessage"),
  userInfo: document.getElementById("userInfo"),
  logoutButton: document.getElementById("logoutButton"),
  createMeetingForm: document.getElementById("createMeetingForm"),
  createMeetingMessage: document.getElementById("createMeetingMessage"),
  meetingList: document.getElementById("meetingList"),
  joinMeetingId: document.getElementById("joinMeetingId"),
  joinMeetingButton: document.getElementById("joinMeetingButton"),
  calendarForm: document.getElementById("calendarForm"),
  calendarList: document.getElementById("calendarList"),
  calendarMessage: document.getElementById("calendarMessage"),
  meetingTitle: document.getElementById("meetingTitle"),
  meetingDescription: document.getElementById("meetingDescription"),
  meetingMeta: document.getElementById("meetingMeta"),
  availabilityGrid: document.getElementById("availabilityGrid"),
  summaryGrid: document.getElementById("summaryGrid"),
  participantList: document.getElementById("participantList"),
  meetingMessage: document.getElementById("meetingMessage"),
  clearAvailability: document.getElementById("clearAvailability"),
  importCalendar: document.getElementById("importCalendar"),
  saveAvailability: document.getElementById("saveAvailability"),
  backButton: document.getElementById("backButton"),
  shareButton: document.getElementById("shareButton")
};

function showMessage(target, message, isError = false) {
  target.textContent = message;
  target.style.color = isError ? "#c0392b" : "#1c4a80";
}

async function apiFetch(url, options = {}) {
  const headers = options.headers || {};
  if (state.guestName) {
    headers["x-guest-name"] = state.guestName;
  }
  const response = await fetch(url, { ...options, headers });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || "Something went wrong");
  }
  return data;
}

function setUser(user) {
  state.user = user;
  if (user) {
    state.guestName = null;
    localStorage.removeItem("guestName");
  }
  renderAuth();
}

function setGuest(name) {
  state.guestName = name;
  localStorage.setItem("guestName", name);
  renderAuth();
}

async function init() {
  state.guestName = localStorage.getItem("guestName");
  try {
    const { user } = await apiFetch("/api/me");
    state.user = user;
  } catch (error) {
    state.user = null;
  }
  await loadMeetings();
  renderAuth();
  const params = new URLSearchParams(window.location.search);
  const meetingId = params.get("meeting");
  if (meetingId) {
    openMeeting(meetingId);
  }
}

async function loadMeetings() {
  try {
    const { meetings } = await apiFetch("/api/meetings");
    state.meetings = meetings;
  } catch (error) {
    state.meetings = [];
  }
  renderMeetingList();
}

async function loadProfile() {
  if (!state.user) return;
  try {
    const { user } = await apiFetch("/api/profile");
    state.calendarUrls = user.calendarUrls || [];
  } catch (error) {
    state.calendarUrls = [];
  }
  renderCalendarList();
}

function renderAuth() {
  const isAuthed = !!state.user || !!state.guestName;
  elements.authSection.hidden = isAuthed;
  elements.dashboardSection.hidden = !isAuthed;
  elements.meetingSection.hidden = !state.currentMeeting;

  if (state.user) {
    elements.userInfo.textContent = `Signed in as ${state.user.name}`;
    elements.calendarForm.hidden = false;
  } else if (state.guestName) {
    elements.userInfo.textContent = `Guest: ${state.guestName}`;
    elements.calendarForm.hidden = true;
  } else {
    elements.userInfo.textContent = "";
  }

  if (isAuthed) {
    loadProfile();
  }
}

function renderMeetingList() {
  elements.meetingList.innerHTML = "";
  if (!state.meetings.length) {
    const empty = document.createElement("li");
    empty.textContent = "No meetings yet. Create one!";
    elements.meetingList.appendChild(empty);
    return;
  }
  state.meetings.forEach((meeting) => {
    const item = document.createElement("li");
    item.innerHTML = `
      <strong>${meeting.title}</strong>
      <div class="muted">${meeting.startDate} → ${meeting.endDate}</div>
      <button data-meeting="${meeting.id}">Open</button>
    `;
    item.querySelector("button").addEventListener("click", () => {
      openMeeting(meeting.id);
    });
    elements.meetingList.appendChild(item);
  });
}

function renderCalendarList() {
  elements.calendarList.innerHTML = "";
  if (!state.calendarUrls.length) {
    const empty = document.createElement("li");
    empty.textContent = "No calendars added yet.";
    elements.calendarList.appendChild(empty);
    return;
  }
  state.calendarUrls.forEach((url) => {
    const item = document.createElement("li");
    item.textContent = url;
    elements.calendarList.appendChild(item);
  });
}

function generateSlots(meeting) {
  const slots = [];
  const startDate = new Date(meeting.startDate);
  const endDate = new Date(meeting.endDate);
  for (
    let date = new Date(startDate);
    date <= endDate;
    date.setDate(date.getDate() + 1)
  ) {
    const dateString = date.toISOString().split("T")[0];
    const [startHour, startMinute] = meeting.timeStart.split(":").map(Number);
    const [endHour, endMinute] = meeting.timeEnd.split(":").map(Number);
    const dayStart = new Date(dateString);
    dayStart.setHours(startHour, startMinute, 0, 0);
    const dayEnd = new Date(dateString);
    dayEnd.setHours(endHour, endMinute, 0, 0);
    for (
      let current = new Date(dayStart);
      current <= dayEnd;
      current = new Date(current.getTime() + meeting.slotMinutes * 60000)
    ) {
      slots.push({
        id: current.toISOString(),
        label: current.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        date: dateString
      });
    }
  }
  return slots;
}

function buildGrid(container, meeting, slots, mode) {
  const dates = [...new Set(slots.map((slot) => slot.date))];
  const times = [...new Set(slots.map((slot) => slot.label))];
  const table = document.createElement("table");
  const headerRow = document.createElement("tr");
  headerRow.innerHTML = `<th>Time</th>${dates
    .map((date) => `<th>${date}</th>`)
    .join("")}`;
  table.appendChild(headerRow);

  times.forEach((timeLabel) => {
    const row = document.createElement("tr");
    const timeCell = document.createElement("th");
    timeCell.textContent = timeLabel;
    row.appendChild(timeCell);
    dates.forEach((date) => {
      const slot = slots.find((item) => item.date === date && item.label === timeLabel);
      const cell = document.createElement("td");
      if (slot) {
        cell.dataset.slotId = slot.id;
      }
      if (mode === "availability" && slot) {
        const isSelected = state.selectedSlots.has(slot.id);
        const busyInfo = state.busySlots.find((busy) => busy.slotId === slot.id);
        if (isSelected) {
          cell.classList.add("available");
        }
        if (busyInfo) {
          cell.classList.add("busy");
          cell.title = busyInfo.summary;
        }
        cell.addEventListener("click", () => {
          toggleSlot(slot.id);
        });
      }
      row.appendChild(cell);
    });
    table.appendChild(row);
  });

  container.innerHTML = "";
  container.appendChild(table);
}

function renderMeeting(meetingData) {
  const { meeting, availability, viewerAvailability } = meetingData;
  state.currentMeeting = meeting;
  state.selectedSlots = new Set(viewerAvailability?.slots || []);
  state.busySlots = viewerAvailability?.busySlots || [];

  elements.meetingTitle.textContent = meeting.title;
  elements.meetingDescription.textContent = meeting.description || "";
  elements.meetingMeta.textContent = `${meeting.startDate} → ${meeting.endDate} · ${meeting.timeStart} - ${meeting.timeEnd}`;

  const slots = generateSlots(meeting);
  buildGrid(elements.availabilityGrid, meeting, slots, "availability");
  buildSummaryGrid(meeting, slots, availability);
  renderParticipants(availability);

  elements.dashboardSection.hidden = true;
  elements.meetingSection.hidden = false;
  elements.authSection.hidden = true;
}

function buildSummaryGrid(meeting, slots, availability) {
  const totals = new Map();
  availability.forEach((person) => {
    person.slots.forEach((slotId) => {
      totals.set(slotId, (totals.get(slotId) || 0) + 1);
    });
  });
  const dates = [...new Set(slots.map((slot) => slot.date))];
  const times = [...new Set(slots.map((slot) => slot.label))];
  const table = document.createElement("table");
  const headerRow = document.createElement("tr");
  headerRow.innerHTML = `<th>Time</th>${dates
    .map((date) => `<th>${date}</th>`)
    .join("")}`;
  table.appendChild(headerRow);

  times.forEach((timeLabel) => {
    const row = document.createElement("tr");
    const timeCell = document.createElement("th");
    timeCell.textContent = timeLabel;
    row.appendChild(timeCell);
    dates.forEach((date) => {
      const slot = slots.find((item) => item.date === date && item.label === timeLabel);
      const cell = document.createElement("td");
      if (slot) {
        const count = totals.get(slot.id) || 0;
        if (count > 0) {
          cell.textContent = count;
          cell.classList.add(`heat-${Math.min(count, 4)}`);
        }
      }
      row.appendChild(cell);
    });
    table.appendChild(row);
  });

  elements.summaryGrid.innerHTML = "";
  elements.summaryGrid.appendChild(table);
}

function renderParticipants(availability) {
  if (!availability.length) {
    elements.participantList.textContent = "No availability submitted yet.";
    return;
  }
  elements.participantList.innerHTML = `Participants: ${availability
    .map((person) => person.name)
    .join(", ")}`;
}

function toggleSlot(slotId) {
  if (state.selectedSlots.has(slotId)) {
    state.selectedSlots.delete(slotId);
  } else {
    state.selectedSlots.add(slotId);
  }
  renderMeeting({
    meeting: state.currentMeeting,
    availability: state.currentMeetingAvailability || [],
    viewerAvailability: {
      slots: Array.from(state.selectedSlots),
      busySlots: state.busySlots
    }
  });
}

async function openMeeting(id) {
  try {
    const meetingData = await apiFetch(`/api/meetings/${id}`);
    state.currentMeetingAvailability = meetingData.availability;
    renderMeeting(meetingData);
    history.replaceState({}, "", `/?meeting=${id}`);
  } catch (error) {
    showMessage(elements.createMeetingMessage, error.message, true);
  }
}

function slotIdsFromBusyEvents(busyEvents, slots) {
  const busySlots = [];
  busyEvents.forEach((event) => {
    const eventStart = new Date(event.start).getTime();
    const eventEnd = new Date(event.end).getTime();
    slots.forEach((slot) => {
      const slotTime = new Date(slot.id).getTime();
      if (slotTime >= eventStart && slotTime <= eventEnd) {
        if (!busySlots.some((busy) => busy.slotId === slot.id)) {
          busySlots.push({ slotId: slot.id, summary: event.summary });
        }
      }
    });
  });
  return busySlots;
}

async function saveAvailability() {
  if (!state.currentMeeting) return;
  const payload = {
    name: state.guestName,
    slots: Array.from(state.selectedSlots),
    busySlots: state.busySlots
  };
  try {
    await apiFetch(`/api/meetings/${state.currentMeeting.id}/availability`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    showMessage(elements.meetingMessage, "Availability saved!");
    await openMeeting(state.currentMeeting.id);
  } catch (error) {
    showMessage(elements.meetingMessage, error.message, true);
  }
}

async function importCalendarBusy() {
  if (!state.user) {
    showMessage(elements.meetingMessage, "Log in to import calendars.", true);
    return;
  }
  if (!state.calendarUrls.length) {
    showMessage(elements.meetingMessage, "Add a calendar URL first.", true);
    return;
  }
  const url = state.calendarUrls[0];
  const meeting = state.currentMeeting;
  try {
    const { busy } = await apiFetch("/api/calendar/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url,
        start: meeting.startDate,
        end: meeting.endDate
      })
    });
    const slots = generateSlots(meeting);
    state.busySlots = slotIdsFromBusyEvents(busy, slots);
    renderMeeting({
      meeting,
      availability: state.currentMeetingAvailability || [],
      viewerAvailability: {
        slots: Array.from(state.selectedSlots),
        busySlots: state.busySlots
      }
    });
    showMessage(elements.meetingMessage, "Busy slots overlaid from calendar.");
  } catch (error) {
    showMessage(elements.meetingMessage, error.message, true);
  }
}

function resetToDashboard() {
  state.currentMeeting = null;
  elements.meetingSection.hidden = true;
  elements.dashboardSection.hidden = false;
  elements.authSection.hidden = !!state.user || !!state.guestName;
  history.replaceState({}, "", "/");
}

elements.signupForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(event.target);
  try {
    const { user } = await apiFetch("/api/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.fromEntries(formData))
    });
    setUser(user);
    showMessage(elements.authMessage, "Welcome! You are signed in.");
  } catch (error) {
    showMessage(elements.authMessage, error.message, true);
  }
});

elements.loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(event.target);
  try {
    const { user } = await apiFetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.fromEntries(formData))
    });
    setUser(user);
    showMessage(elements.authMessage, "Welcome back!");
  } catch (error) {
    showMessage(elements.authMessage, error.message, true);
  }
});

elements.guestForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const formData = new FormData(event.target);
  const name = formData.get("name");
  setGuest(name);
  showMessage(elements.authMessage, `Hi ${name}! You're in as a guest.`);
});

elements.logoutButton.addEventListener("click", async () => {
  try {
    await apiFetch("/api/logout", { method: "POST" });
  } catch (error) {
    showMessage(elements.authMessage, error.message, true);
  }
  state.user = null;
  state.guestName = null;
  localStorage.removeItem("guestName");
  renderAuth();
  resetToDashboard();
});

elements.createMeetingForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(event.target);
  try {
    const { meeting } = await apiFetch("/api/meetings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.fromEntries(formData))
    });
    showMessage(elements.createMeetingMessage, "Meeting created!");
    await loadMeetings();
    openMeeting(meeting.id);
  } catch (error) {
    showMessage(elements.createMeetingMessage, error.message, true);
  }
});

elements.joinMeetingButton.addEventListener("click", () => {
  const id = elements.joinMeetingId.value.trim();
  if (id) {
    openMeeting(id);
  }
});

elements.calendarForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(event.target);
  const url = formData.get("url");
  try {
    const { urls } = await apiFetch("/api/calendar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url })
    });
    state.calendarUrls = urls;
    renderCalendarList();
    showMessage(elements.calendarMessage, "Calendar added.");
    event.target.reset();
  } catch (error) {
    showMessage(elements.calendarMessage, error.message, true);
  }
});

elements.clearAvailability.addEventListener("click", () => {
  state.selectedSlots = new Set();
  renderMeeting({
    meeting: state.currentMeeting,
    availability: state.currentMeetingAvailability || [],
    viewerAvailability: {
      slots: [],
      busySlots: state.busySlots
    }
  });
});

elements.importCalendar.addEventListener("click", importCalendarBusy);

elements.saveAvailability.addEventListener("click", saveAvailability);

elements.backButton.addEventListener("click", () => {
  resetToDashboard();
});

elements.shareButton.addEventListener("click", () => {
  if (!state.currentMeeting) return;
  const link = `${window.location.origin}/?meeting=${state.currentMeeting.id}`;
  navigator.clipboard.writeText(link);
  showMessage(elements.meetingMessage, "Share link copied to clipboard.");
});

init();
