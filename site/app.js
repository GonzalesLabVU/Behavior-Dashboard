/* === Imports === */

import * as pdfjsLib from "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.4.168/pdf.min.mjs";
pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.4.168/pdf.worker.min.mjs";


/* === Globals === */

const POLL_MS = 8000;

const IS_LOCALHOST = ["127.0.0.1", "localhost"].includes(window.location.hostname);
const IS_PRODUCTION = !IS_LOCALHOST;
let deployedVersion = null;

const DEV_CLIENT_ID = "DEVELOPMENT";
const BEH_CLIENT_ID = "BEHAVIOR";
const IMG_CLIENT_ID = "IMAGING";

const NOTIFICATIONS_COOKIE = "notifications_last_seen_at";
const DELETE_SVG = `
    <svg viewBox="0 0 20 20" class="notification-row-btn" aria-hidden="true">
        <path d="M1 0h2v1H1zM17 0h2v1H17zM0 1h4v1H0zM16 1h4v1H16zM0 2h5v1H0zM15 2h5v1H15zM1 3h5v1H1zM14 3h5v1H14zM2 4h5v1H2zM13 4h5v1H13zM3 5h5v1H3zM12 5h5v1H12zM4 6h5v1H4zM11 6h5v1H11zM5 7h10v1H5zM6 8h8v1H6zM7 9h6v1H7zM7 10h6v1H7zM6 11h8v1H6zM5 12h10v1H5zM4 13h5v1H4zM11 13h5v1H11zM3 14h5v1H3zM12 14h5v1H12zM2 15h5v1H2zM13 15h5v1H13zM1 16h5v1H1zM14 16h5v1H14zM0 17h5v1H0zM15 17h5v1H15zM0 18h4v1H0zM16 18h4v1H16zM1 19h2v1H1zM17 19h2v1H17z" fill="#64748B"></path>
    </svg>
`;

const COHORT_MAX_ANIMALS = 16;
const COHORT_MAX_ID_LENGTH = 5;
const COHORT_ID_PATTERN = /^[A-Z]+[0-9]*$/;
const COHORT_RESERVED_IDS = new Set(["DEV", "UNKNOWN"]);
const COHORT_INVALID_CHARS = "! \" # $ % & ' ( ) * + , - . / : ; < = > ? @ [ \\ ] ^ _ ` { | } ~";
const COHORT_LOGIN_EMAIL = "gonzaleslabbehaviortraining@gmail.com";
const GOOGLE_GSI_URL = "https://accounts.google.com/gsi/client";

const app = document.querySelector(".app");

const sidebar = document.querySelector(".sidebar");
const overlay = document.querySelector(".overlay");
const modal = document.querySelector(".modal");

const menuButton = document.querySelector(".menu");
const homeButton = document.querySelector(".home");
const analysisButton = document.querySelector(".analysis");
const toolsButton = document.querySelector(".tools");

const navButtons = [homeButton, analysisButton, toolsButton];
const highlightAnimationClasses = ["reveal", "reveal-reverse"]

const homePanels = document.querySelector(".home-panels");
const analysisPanels = document.querySelector(".analysis-panels");
const toolsPanels = document.querySelector(".tools-panels");

const notificationsButton = document.querySelector("#notifications-btn");
const notificationsPanel = document.querySelector("#notifications-panel");
const lastClientStates = new Map();
const notifications = [];
let notificationsHover = false;
let notificationsTimeout = null;
let lastKnownNotifications = [];
let knownNotificationEntries = null;
let dummyNotifications = [];

const devClientIndicator = document.querySelector("#dev-status__indicator");
const behClientIndicator = document.querySelector("#beh-status__indicator");
const imgClientIndicator = document.querySelector("#img-status__indicator");

const devClientStatus = document.querySelector("#dev-status");
const behClientStatus = document.querySelector("#beh-status");
const imgClientStatus = document.querySelector("#img-status");

const clientStatusElements = new Map([
    [DEV_CLIENT_ID, devClientStatus],
    [BEH_CLIENT_ID, behClientStatus],
    [IMG_CLIENT_ID, imgClientStatus]
]);

const clientStatusTooltip = document.querySelector("#client-status-tooltip");
const clientStatusTooltipAnimal = document.querySelector("#client-status-tooltip__animal");
const clientStatusTooltipPhase = document.querySelector("#client-status-tooltip__phase");
const clientStatusTooltipStatus = document.querySelector("#client-status-tooltip__status");
const clientStatusTooltipElapsed = document.querySelector("#client-status-tooltip__elapsed");
const clientStatusTooltipPerformance = document.querySelector("#client-status-tooltip__performance");

const clientStatusData = new Map();
let clientStatusTooltipClientId = null;
let clientStatusTooltipHover = false;
let clientStatusTooltipPinned = false;
let clientStatusTooltipTimeout = null;

const calendarPanel = document.querySelector("#calendar-panel");
const calendar = document.querySelector("#calendar-page");
const nextPageButton = document.querySelector("#next-btn");
const prevPageButton = document.querySelector("#prev-btn");
const fullscreenButton = document.querySelector("#fullscreen-btn");
const uploadButton = document.querySelector("#upload-btn");
const calendarFileInput = document.querySelector("#calendar-file");

const CALENDAR_FALLBACK_URL = "./assets/calendar/calendar.pdf";
const CALENDAR_MAX_UPLOAD_BYTES = 3 * 1024 * 1024;
const CALENDAR_ALLOWED_EXTENSIONS = [".pdf", ".docx"];
const CALENDAR_CHECK_MS = 1800000;

let calendarDoc = null;
let calendarVersion = null;
let calendarPageIndex = 0;
let calendarRenderToken = 0;
let loadingModalOpen = false;

const historyTableBody = document.querySelector("#history-table-body");
let lastKnownSessions = [];
let dummySessionRows = [];

const historyRefreshButton = document.querySelector("#history-refresh");
let historySyncActive = false;
let lastSessionsSignature = null;

const jsonDownload = document.querySelector("#json-download");
const jsonUpload = document.querySelector("#json-upload");
const workbookInput = document.querySelector("#workbook-url");
const workbookLabel = document.querySelector(".workbook-url__label");

const backupFiles = document.querySelector("#backup-files");
const backupFilesStatus = document.querySelector(".backup-files__status");
const backupControls = document.querySelector(".backup-controls");
const backupWorkbook = document.querySelector("#backup-workbook");
const backupUploadButton = document.querySelector("#backup-upload");
const workbookLinksContainer = document.querySelector("#workbook-links");
let workbookLinks = [];

const overwriteModal = document.querySelector("#overwrite-modal");
const overwriteList = document.querySelector("#overwrite-list");
const overwriteConfirmButton = document.querySelector("#overwrite-confirm");
const overwriteCancelButton = document.querySelector("#overwrite-cancel");
const modalLabel = document.querySelector(".modal__label");

const BACKUP_MAX_REQUEST_BYTES = 4 * 1024 * 1024;
const BACKUP_RETRY_LIMIT = 4;

let overwriteModalOpen = false;
let overwriteResolver = null;
let backupUploadActive = false;

const summaryModal = document.querySelector("#summary-modal");
const summaryList = document.querySelector("#summary-list");
const summaryOkButton = document.querySelector("#summary-ok");
const summaryTip = document.querySelector("#summary-tip");

let summaryModalOpen = false;
let summaryResolver = null;

const cohortModal = document.querySelector("#cohort-modal");
const cohortModalNumber = document.querySelector("#cohort-modal__number");
const cohortTip = document.querySelector("#cohort-tip");
const cohortAddButton = document.querySelector("#cohort-add");
const cohortAnimals = document.querySelector("#cohort-animals");
const cohortCreateButton = document.querySelector("#cohort-finish");
const cohortCancelButton = document.querySelector("#cohort-cancel");
const cohortModalTitle = document.querySelector("#cohort-modal__title");
const cohortSelect = document.querySelector("#cohort-select");
const cohortEditButton = document.querySelector("#cohort-edit");

const loginModal = document.querySelector("#login-modal");
const loginOkButton = document.querySelector("#login-ok");

let cohortList = [];
let cohortNextNumber = 1;
let cohortDraft = [""];
let cohortIssues = [];
let cohortHoverIndex = -1;
let cohortPointer = { x: 0, y: 0 };
let cohortTipSize = { width: 0, height: 0 };
let cohortAccessToken = "";
let cohortTokenClient = null;
let cohortLoginResolver = null;
let cohortLoginActive = false;
let cohortSubmitActive = false;
let cohortModalOpen = false;
let loginModalOpen = false;
let gsiScriptRequested = false;
let cohortModalMode = "add";
let cohortEditName = "";
let cohortEditOriginal = [];

const animalCollator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

const focus = document.querySelector(".focus");


/* === Functions === */

function getCookie(name) {
    return document.cookie
        .split("; ")
        .find(row => row.startsWith(`${name}=`))
        ?.split("=")[1] ?? "";
}

function setCookie(name, value, maxAgeSeconds=2592000) {
    document.cookie = [
        `${name}=${encodeURIComponent(value)}`,
        `Max-Age=${maxAgeSeconds}`,
        "Path=/",
        "SameSite=Lax",
        IS_PRODUCTION ? "Secure" : ""
    ].filter(Boolean).join("; ");
}

function hideSidebar() {
    if (sidebar.classList.contains("sidebar--open")) {
        sidebar.classList.remove("sidebar--open");
        app.focus()
        playHighlightAnimation("close");
    }
}

function getActiveButton() {
    return navButtons.find(btn => btn.classList.contains("active")) || null;
}

function playHighlightAnimation(direction) {
    const activeButton = getActiveButton();
    if (!activeButton) return;

    activeButton.classList.remove(...highlightAnimationClasses);

    void activeButton.offsetWidth;

    activeButton.classList.add(direction === "open" ? "reveal" : "reveal-reverse");

    activeButton.addEventListener("animationend", () => {
        activeButton.classList.remove(...highlightAnimationClasses);
    }, {
        once: true
    });
}

function setActive(button, panel, label) {
    // reset button states
    [homeButton, analysisButton, toolsButton].forEach(btn => {
        btn.classList.remove("active");
    });

    // reset panel states
    [homePanels, analysisPanels, toolsPanels].forEach(p => {
        if (p) p.classList.remove("active");
    });

    [jsonDownload, jsonUpload].forEach(p => {
        if (p) p.classList.remove("selected");
    });

    // reset asset states
    [workbookInput].forEach(rsc => {
        if (rsc) rsc.classList.remove("active");
    });

    // reset upload tool
    backupControls.classList.remove("active");
    resetBackupSelection();

    // activate selected button and panel
    if (button) button.classList.add("active");
    if (panel) panel.classList.add("active");

    // update focus text
    focus.textContent = label;
}

function toggleSelected(element) {
    if (!element) return;

    const items = [jsonDownload, jsonUpload];
    const wasSelected = element.classList.contains("selected");

    items.forEach(e => {
        if (e) e.classList.remove("selected");
    });

    if (!wasSelected) {
        element.classList.add("selected");

        if (element === jsonDownload) {
            focus.textContent = "Tools > Download";
        }
        else if (element === jsonUpload) {
            focus.textContent = "Tools > Upload";
        }
    }
    else {
        focus.textContent = "Tools";
    }

    // jsonDownload
    const downloadSelected = jsonDownload.classList.contains("selected");
    workbookInput.classList.toggle("active", downloadSelected);

    if (!downloadSelected) {
        workbookInput.value = "";
        workbookLabel.classList.remove("visible");
    }

    // jsonUpload
    const uploadSelected = jsonUpload.classList.contains("selected");
    backupControls.classList.toggle("active", uploadSelected);

    if (!uploadSelected) {
        resetBackupSelection();
    }
}

function getClientIndicator(clientId) {
    if (clientId === DEV_CLIENT_ID) return devClientIndicator;
    if (clientId === BEH_CLIENT_ID) return behClientIndicator;
    if (clientId === IMG_CLIENT_ID) return imgClientIndicator;
    return null;
}

function setClientIndicator(clientIndicator, clientState) {
    if (!clientIndicator) return;

    const indicatorColor = clientState === "running"
        ? "var(--color-indicator-running)"
        : clientState === "finished"
        ? "var(--color-indicator-finished)"
        : "var(--color-indicator-idle)";

    clientIndicator.style.background = indicatorColor;
}

function getClientState(entries, clientId) {
    const clientStateEntry = entries.find(
        entry => entry.key === `client:${clientId}:state`
    );

    const currentState = typeof clientStateEntry?.value === "string"
        ? clientStateEntry.value
        : "idle";

    lastClientStates.set(clientId, currentState);
    return currentState;
}

function getEntryValue(entries, key) {
    const entry = entries.find(item => item.key === key);

    if (entry?.value === undefined || entry?.value === null) {
        return "";
    }

    return String(entry.value);
}

function getClientSessionValue(entries, clientId, field) {
    return getEntryValue(entries, `client:${clientId}:session:${field}`);
}

function getEmptyClientStatusData() {
    return {
        state: "idle",
        animal: "",
        phase: "",
        startUtc: "",
        stopUtc: "",
        performance: ""
    };
}

function setClientStatusData(entries, clientId, currentState, previousState) {
    const existing = clientStatusData.get(clientId) ?? getEmptyClientStatusData();

    const redisAnimal = getClientSessionValue(entries, clientId, "animal");
    const redisPhase = getClientSessionValue(entries, clientId, "phase");
    const redisStartUtc = getClientSessionValue(entries, clientId, "start_utc");
    const redisStopUtc = getClientSessionValue(entries, clientId, "stop_utc");
    const redisPerformance = getClientSessionValue(entries, clientId, "performance");

    if (currentState === "running") {
        clientStatusData.set(clientId, {
            state: "running",
            animal: redisAnimal || existing.animal,
            phase: redisPhase || existing.phase,
            startUtc: redisStartUtc || existing.startUtc,
            stopUtc: "",
            performance: redisPerformance || existing.performance
        });

        return;
    }

    if (currentState === "finished") {
        clientStatusData.set(clientId, {
            state: "finished",
            animal: redisAnimal || existing.animal,
            phase: redisPhase || existing.phase,
            startUtc: redisStartUtc || existing.startUtc,
            stopUtc: redisStopUtc || existing.stopUtc || new Date().toISOString(),
            performance: redisPerformance || existing.performance
        });

        return;
    }

    if (currentState === "idle" && previousState === "finished") {
        clientStatusData.set(clientId, getEmptyClientStatusData());

        return;
    }

    if (!clientStatusData.has(clientId)) {
        clientStatusData.set(clientId, getEmptyClientStatusData());
    }
    else {
        clientStatusData.set(clientId, {
            ...existing,
            state: existing.state === "finished" ? "finished" : currentState
        });
    }
}

function getClientStatusLabel(clientState) {
    if (clientState === "running") return "Active";
    if (clientState === "finished") return "Finished";
    if (clientState === "error") return "Error";

    return "Idle";
}

function formatSessionElapsed(startUtc, stopUtc, clientState) {
    if (!["running", "finished", "error"].includes(clientState)) {
        return "——";
    }

    const startMs = Date.parse(startUtc);
    if (!Number.isFinite(startMs)) {
        return "——";
    }

    const stopMs = Date.parse(stopUtc);
    const endMs = clientState === "finished" && Number.isFinite(stopMs)
        ? stopMs
        : Date.now();

    const totalSeconds = Math.max(0, Math.floor((endMs - startMs) / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;

    return `${minutes}m ${seconds}s`;
}

function renderClientStatusTooltip() {
    if (!clientStatusTooltip || !clientStatusTooltipClientId) return;

    const data = clientStatusData.get(clientStatusTooltipClientId) ?? {
        state: "idle",
        animal: "",
        phase: "",
        startUtc: "",
        stopUtc: "",
        performance: ""
    };

    clientStatusTooltipAnimal.textContent = data.animal || "——";
    clientStatusTooltipPhase.textContent = data.phase || "——";
    clientStatusTooltipStatus.textContent = getClientStatusLabel(data.state);
    clientStatusTooltipPerformance.textContent = data.performance || "——";
    clientStatusTooltipElapsed.textContent = formatSessionElapsed(
        data.startUtc,
        data.stopUtc,
        data.state
    );

    const visible = clientStatusTooltipHover || clientStatusTooltipPinned;

    clientStatusTooltip.classList.toggle("active", visible);
    clientStatusTooltip.setAttribute("aria-hidden", String(!visible));
}

function positionClientStatusTooltip() {
    if (!clientStatusTooltip || !clientStatusTooltipClientId) return;

    const sourceElement = clientStatusElements.get(clientStatusTooltipClientId);
    if (!sourceElement) return;

    const rect = sourceElement.getBoundingClientRect();
    const left = Math.round(rect.right + 10);
    const top = Math.round(rect.top + (rect.height / 2));

    clientStatusTooltip.style.left = `${left}px`;
    clientStatusTooltip.style.top = `${top}px`;
}

function toggleClientStatusTooltip(clientId) {
    if (!clientStatusTooltip) return;

    if (clientStatusTooltipPinned && clientStatusTooltipClientId === clientId) {
        clientStatusTooltipPinned = false;
        clientStatusTooltipHover = false;
        clientStatusTooltipClientId = null;

        clientStatusTooltip.classList.remove("active");
        clientStatusTooltip.setAttribute("aria-hidden", "true");

        return;
    }

    if (clientStatusTooltipTimeout) {
        clearTimeout(clientStatusTooltipTimeout);
        clientStatusTooltipTimeout = null;
    }

    clientStatusTooltipPinned = true;
    clientStatusTooltipHover = false;
    clientStatusTooltipClientId = clientId;

    renderClientStatusTooltip();
    positionClientStatusTooltip();
}

function showClientStatusTooltip(clientId) {
    if (!clientStatusTooltip) return;

    if (clientStatusTooltipTimeout) {
        clearTimeout(clientStatusTooltipTimeout);
        clientStatusTooltipTimeout = null;
    }

    clientStatusTooltipClientId = clientId;
    clientStatusTooltipHover = true;

    renderClientStatusTooltip();
    positionClientStatusTooltip();
}

function hideClientStatusTooltip() {
    if (!clientStatusTooltip) return;

    clientStatusTooltipTimeout = setTimeout(() => {
        const sourceHovered = [...clientStatusElements.values()].some(element => {
            return element?.matches(":hover");
        });
        const tooltipHovered = clientStatusTooltip.matches(":hover");

        if (!sourceHovered && !tooltipHovered && !clientStatusTooltipPinned) {
            clientStatusTooltipHover = false;
            clientStatusTooltipClientId = null;

            clientStatusTooltip.classList.remove("active");
            clientStatusTooltip.setAttribute("aria-hidden", "true");
        }
        else {
            clientStatusTooltipHover = sourceHovered || tooltipHovered;
            renderClientStatusTooltip();
        }
    }, 120);
}

function updateCalendarNav() {
    const pageCount = calendarDoc?.numPages ?? 0;

    prevPageButton?.classList.toggle("enabled", calendarPageIndex > 0);
    nextPageButton?.classList.toggle("enabled", calendarPageIndex < pageCount - 1);
}

function isCalendarFullscreen() {
    return calendar?.classList.contains("fullscreen") ?? false;
}

function syncAppState() {
    const modalOpen = loadingModalOpen || overwriteModalOpen || summaryModalOpen || cohortModalOpen || loginModalOpen;
    const overlayVisible = modalOpen || isCalendarFullscreen();

    overlay.classList.toggle("active", !overlayVisible);
    modal.classList.toggle("active", loadingModalOpen);
    overwriteModal.classList.toggle("active", overwriteModalOpen);
    summaryModal.classList.toggle("active", summaryModalOpen);
    cohortModal.classList.toggle("active", cohortModalOpen);
    loginModal.classList.toggle("active", loginModalOpen);

    for (const child of app.children) {
        if (child.matches(".modal, .overlay, .confirm-modal, .summary-tip")) continue;
        child.classList.toggle("blur", modalOpen);
    }
}

function canReload() {
    return !loadingModalOpen
        && !overwriteModalOpen
        && !summaryModalOpen
        && !cohortModalOpen
        && !loginModalOpen
        && !cohortLoginActive
        && !cohortSubmitActive
        && !backupUploadActive
        && !isCalendarFullscreen()
        && !workbookInput.value.trim()
        && backupFiles.files.length === 0;
}

function setCalendarFullscreen(open) {
    if (!calendar || !calendarPanel) return;

    calendarPanel.classList.toggle("fullscreen", open);
    calendar.classList.toggle("fullscreen", open);
    syncAppState();
    renderCalendar(calendarPageIndex);

    if (open) {
        app.focus();
    }
}

function goToNextCalendarPage() {
    if (!calendarDoc || calendarPageIndex >= calendarDoc.numPages - 1) return;

    calendarPageIndex += 1;
    renderCalendar(calendarPageIndex);
}

function goToPrevCalendarPage() {
    if (!calendarDoc || calendarPageIndex <= 0) return;

    calendarPageIndex -= 1;
    renderCalendar(calendarPageIndex);
}

function showNotificationsPanel() {
    if (notificationsTimeout) {
        clearTimeout(notificationsTimeout);
        notificationsTimeout = null;
    }

    notificationsHover = true;
    markNotificationsSeen();
    renderNotifications();

    pollDashboardData();
}

function hideNotificationsPanel() {
    notificationsTimeout = setTimeout(() => {
        const buttonHovered = notificationsButton.matches(":hover");
        const panelHovered = notificationsPanel.matches(":hover");

        if (!buttonHovered && !panelHovered) {
            notificationsHover = false;
            renderNotifications();
        }
    }, 120);
}

function getNotificationTimestamp(notification) {
    const text = notification.entry ?? notification.message ?? "";
    const match = text.match(/^\[([^\]]+)\]/);
    const ms = match ? Date.parse(match[1]) : NaN;

    return Number.isFinite(ms) ? ms : 0;
}

function getNewestNotificationTimestamp() {
    return notifications.reduce((max, notification) => {
        return Math.max(max, getNotificationTimestamp(notification));
    }, 0);
}

function getLastSeenNotificationTimestamp() {
    const value = decodeURIComponent(getCookie(NOTIFICATIONS_COOKIE));
    const ms = Number(value);

    return Number.isFinite(ms) ? ms : 0;
}

function hasUnreadNotifications() {
    return getNewestNotificationTimestamp() > getLastSeenNotificationTimestamp();
}

function markNotificationsSeen() {
    const newest = getNewestNotificationTimestamp();

    if (newest > 0) {
        setCookie(NOTIFICATIONS_COOKIE, String(newest));
    }
}

function formatNotificationMessage(message) {
    const lower = message.toLowerCase();

    let colorClass = null;

    if (lower.includes("imaging")) {
        colorClass = "notification-imaging";
    }
    else if (lower.includes("behavior")) {
        colorClass = "notification-behavior";
    }
    else if (lower.includes("development")) {
        colorClass = "notification-development";
    }

    if (!colorClass) return message;

    return message.replace(
        /(imaging|behavior|development)/i,
        `<span class="${colorClass}">$1</span>`
    );
}

function historyPlatformClass(platform) {
    const value = String(platform || "").toLowerCase();

    if (value === "imaging") return "history-platform-imaging";
    if (value === "behavior") return "history-platform-behavior";
    if (value === "development") return "history-platform-development";

    return null;
}

function renderNotifications() {
    if (!notificationsPanel || !notificationsButton) return;

    notificationsPanel.innerHTML = "";

    const hasNotifications = notifications.length > 0;
    const hasUnread = hasNotifications && hasUnreadNotifications();

    notificationsButton.classList.toggle("active", hasUnread);
    notificationsButton.classList.toggle("enabled", hasNotifications);
    notificationsButton.classList.toggle("has-notifications", hasNotifications);
    notificationsButton.setAttribute("aria-disabled", String(!hasNotifications));

    if (!hasNotifications) {
        notificationsHover = false;
        notificationsPanel.classList.remove("active");

        return;
    }

    notifications
        .map((notification, index) => ({ notification, index }))
        .forEach(({ notification, index }) => {
            const row = document.createElement("div");
            const body = document.createElement("div");
            const button = document.createElement("button");

            row.className = "notification-row";
            body.className = "notification-row__body";

            const fullText = notification.entry ?? notification.message;
            const match = fullText.match(/^(\[[^\]]+\])\s*(.*)$/);

            if (match) {
                const [, timestamp, message] = match;

                body.innerHTML = `
                    <div class="notification-timestamp">
                        ${timestamp}
                    </div>
                    <div class="notification-message">
                        ${formatNotificationMessage(message)}
                    </div>
                `;
            }
            else {
                body.textContent = fullText;
            }

            button.type = "button";
            button.className = "notification-delete-btn";
            button.innerHTML = DELETE_SVG;
            button.disabled = !notificationsHover;
            button.setAttribute("aria-label", "Delete notification");

            button.addEventListener("click", (event) => {
                event.preventDefault();
                event.stopPropagation();

                deleteNotification(index);
            });

            row.appendChild(body);
            row.appendChild(button);
            
            notificationsPanel.appendChild(row);
        });

    notificationsPanel.classList.toggle("active", notificationsHover);
}

function playChime() {
    const audio = new Audio("./assets/audio/chime.mp3");
    audio.play().catch(() => {});
}

function renderHistoryTable(sessions) {
    if (!historyTableBody) return;

    historyTableBody.innerHTML = "";

    sessions.forEach((session, rowIndex) => {
        const row = document.createElement("tr");

        [session.date, session.time, session.platform, session.animal, session.phase, session.performance]
            .forEach((value, colIndex) => {
                const cell = document.createElement("td");
                cell.textContent = value || "";
                
                if (colIndex === 2) {
                    const platformClass = historyPlatformClass(value);
                    if (platformClass) cell.classList.add(platformClass);
                }

                if (colIndex === 5) {
                    const deleteButton = document.createElement("button");
                    deleteButton.type = "button";
                    deleteButton.className = "history-row-delete";
                    deleteButton.innerHTML = DELETE_SVG;
                    deleteButton.setAttribute("aria-label", "Delete session");

                    deleteButton.addEventListener("click", (event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        deleteSession(rowIndex);
                    });

                    cell.appendChild(deleteButton);
                }

                row.appendChild(cell);
            });

        historyTableBody.appendChild(row);

        const nextSession = sessions[rowIndex + 1];
        const isDateBoundary = nextSession !== undefined && nextSession.date !== session.date;

        if (isDateBoundary) {
            const divider = document.createElement("div");
            divider.className = "history-date-divider";
            historyTableBody.appendChild(divider);
        }
    });
}

function addDummySessionRow(overrides = {}) {
    const dummyDate = new Date().toLocaleDateString("en-US", {
        month: "numeric",
        day: "numeric",
        year: "2-digit"
    });
    const dummyTime = new Date().toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
        hour12: true
    });

    const dummyRow = {
        date: dummyDate,
        time: dummyTime,
        platform: "Development",
        animal: "XX",
        phase: "0",
        performance: "100.0 %",
        ...overrides
    };

    dummySessionRows.push(dummyRow);
    renderHistoryTable([...lastKnownSessions, ...dummySessionRows]);

    return dummyRow;
}

function sendDummyNotification(overrides = {}) {
    const when = overrides.timestamp ?? new Date();
    const time = when.toLocaleString("en-US", {
        timeZone: "America/Chicago",
        hour12: true
    });

    const message = overrides.message ?? "Started training for Animal XX, Phase N on development rig";
    const entry = `[${time}] ${message}`;

    dummyNotifications.unshift({ entry });
    renderNotificationsList();

    return { entry };
}

function applyClientStatus(entries) {
    const clientIds = [DEV_CLIENT_ID, BEH_CLIENT_ID, IMG_CLIENT_ID];

    clientIds.forEach(clientId => {
        const previousState = lastClientStates.get(clientId) ?? "idle";
        const currentState = getClientState(entries, clientId);

        setClientIndicator(getClientIndicator(clientId), currentState);
        setClientStatusData(entries, clientId, currentState, previousState);
    });

    if (clientStatusTooltipHover || clientStatusTooltipPinned) {
        renderClientStatusTooltip();
        positionClientStatusTooltip();
    }
}

function applyClientStatusFailure() {
    const clientIds = [DEV_CLIENT_ID, BEH_CLIENT_ID, IMG_CLIENT_ID];

    clientIds.forEach(clientId => {
        const previousState = lastClientStates.get(clientId) ?? "idle";

        setClientIndicator(getClientIndicator(clientId), "idle");
        setClientStatusData([], clientId, "idle", previousState);

        lastClientStates.set(clientId, "idle");
    });

    if (clientStatusTooltipHover || clientStatusTooltipPinned) {
        renderClientStatusTooltip();
        positionClientStatusTooltip();
    }
}

function applySessionsLog(sessions) {
    lastKnownSessions = sessions;

    const signature = JSON.stringify([sessions, dummySessionRows]);

    if (signature === lastSessionsSignature) return;

    lastSessionsSignature = signature;
    renderHistoryTable([...sessions, ...dummySessionRows]);
}

function applyNotificationsLog(fetched) {
    const currentEntries = new Set(fetched.map(item => item.entry));

    if (knownNotificationEntries !== null) {
        const shouldChime = fetched.some(item => {
            if (knownNotificationEntries.has(item.entry)) return false;

            return !item.entry.toLowerCase().includes("development");
        });

        if (shouldChime) {
            playChime();
        }
    }

    knownNotificationEntries = currentEntries;

    lastKnownNotifications = fetched;
    renderNotificationsList();
}

function renderNotificationsList() {
    notifications.length = 0;

    [...dummyNotifications, ...lastKnownNotifications].forEach(item => {
        notifications.push({ entry: item.entry, wasRead: false });
    });

    renderNotifications();
}

function populateBackupWorkbooks() {
    const previous = backupWorkbook.value;

    Array.from(backupWorkbook.options).forEach(option => {
        if (option.value !== "") option.remove();
    });

    workbookLinks.forEach(link => {
        const fullName = link.textContent.replace(/\s+/g, " ").trim();
        const option = document.createElement("option");

        option.value = link.getAttribute("href");
        option.textContent = fullName.replace(/\s*\(.*\)\s*$/, "");
        option.title = fullName;

        backupWorkbook.appendChild(option);
    });

    if (previous) backupWorkbook.value = previous;

    updateBackupUploadState();
}

function renderBackupFiles() {
    const files = Array.from(backupFiles.files);

    backupFilesStatus.classList.toggle("has-files", files.length > 0);

    if (files.length === 0) {
        backupFilesStatus.textContent = "No files selected";
        return;
    }

    backupFilesStatus.replaceChildren(...files.map(file => {
        const row = document.createElement("span");

        row.className = "backup-files__name";
        row.textContent = file.name;
        row.title = file.name;

        return row;
    }));
}

function updateBackupUploadState() {
    const ready = backupFiles.files.length > 0 && backupWorkbook.value !== "";

    backupUploadButton.disabled = !ready;
}

function resetBackupSelection() {
    backupFiles.value = "";
    backupWorkbook.selectedIndex = 0;
    jsonUpload.classList.remove("ready");

    renderBackupFiles();
    updateBackupUploadState();
}

function setLoading(open) {
    if (loadingModalOpen !== open) toggleAppState();
}

function setLoadingText(text) {
    if (modalLabel) modalLabel.textContent = text;
}

function askOverwriteSessions(items) {
    return new Promise(resolve => {
        overwriteList.replaceChildren(...items.map((item, index) => {
            const row = document.createElement("label");
            const box = document.createElement("input");
            const text = document.createElement("span");

            row.className = "confirm-modal__row";
            box.type = "checkbox";
            box.dataset.index = String(index);
            text.textContent = `Animal ${item.key.animal} | Phase ${item.key.phase} | ${item.key.date}`;

            row.append(box, text);
            return row;
        }));

        overwriteResolver = resolve;
        overwriteModalOpen = true;
        syncAppState();

        overwriteCancelButton.focus();
    });
}

function closeOverwriteModal(approved) {
    const resolve = overwriteResolver;

    overwriteResolver = null;
    overwriteModalOpen = false;
    syncAppState();

    if (resolve) resolve(approved);
}

function keyFromSession(data) {
    const meta = data && typeof data === "object" ? data.meta : null;

    if (!meta || typeof meta !== "object") return null;

    const date = String(meta.date ?? "").trim();
    const animal = String(meta.animal ?? "").trim();
    const phase = String(meta.phase ?? "").trim();

    return date && animal && phase ? { date, animal, phase } : null;
}

function parseSessionDate(text) {
    const us = /^(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})$/.exec(text);
    if (us) return Date.UTC(Number(us[3]), Number(us[1]) - 1, Number(us[2]));

    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (iso) return Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));

    return null;
}

function compareSummaryRows(a, b) {
    if (a.time !== b.time) {
        if (a.time === null) return 1;
        if (b.time === null) return -1;

        return b.time - a.time;
    }

    return b.sortText.localeCompare(a.sortText, undefined, { numeric: true, sensitivity: "base" })
        || b.file.localeCompare(a.file, undefined, { numeric: true, sensitivity: "base" });
}

function buildSummaryRow(outcome) {
    const row = document.createElement("div");
    const icon = document.createElement("span");
    const text = document.createElement("span");
    const succeeded = outcome.status === "uploaded";

    row.className = succeeded ? "summary-row" : "summary-row summary-row--failed";
    icon.className = "summary-row__icon";
    text.className = "summary-row__text";

    icon.textContent = succeeded ? "\u2705" : "\u274C";
    text.textContent = outcome.label;

    if (!succeeded) {
        const reason = outcome.detail || "Upload failed";

        row.dataset.reason = reason.charAt(0).toUpperCase() + reason.slice(1);
    }

    row.append(icon, text);
    return row;
}

function positionSummaryTip(x, y) {
    const gap = 12;
    const left = Math.min(x + gap, window.innerWidth - summaryTip.offsetWidth - 8);
    const below = y + gap + summaryTip.offsetHeight <= window.innerHeight;

    summaryTip.style.left = `${Math.max(8, left)}px`;
    summaryTip.style.top = `${Math.max(8, below ? y + gap : y - gap - summaryTip.offsetHeight)}px`;
}

function showSummaryTip(text, x, y) {
    summaryTip.textContent = text;
    summaryTip.classList.add("active");
    positionSummaryTip(x, y);
}

function hideSummaryTip() {
    summaryTip.classList.remove("active");
}

function showUploadSummary(outcomes) {
    return new Promise(resolve => {
        const rows = outcomes.map(outcome => {
            const key = outcome.key;

            return {
                ...outcome,
                label: key ? `[${key.date}] Animal ${key.animal} | Phase ${key.phase}` : outcome.file,
                time: key ? parseSessionDate(key.date) : null,
                sortText: key ? `Animal ${key.animal} | Phase ${key.phase}` : outcome.file
            };
        });

        rows.sort(compareSummaryRows);
        summaryList.replaceChildren(...rows.map(buildSummaryRow));
        summaryList.scrollTop = 0;

        summaryResolver = resolve;
        summaryModalOpen = true;
        syncAppState();

        summaryOkButton.focus();
    });
}

function closeSummaryModal() {
    const resolve = summaryResolver;

    summaryResolver = null;
    summaryModalOpen = false;

    hideSummaryTip();
    syncAppState();

    if (resolve) resolve();
}

/* === Cohorts === */

function cohortKnownAnimals(excludeName="") {
    return new Set(
        cohortList
            .filter(cohort => cohort.name !== excludeName)
            .flatMap(cohort => cohort.animals.map(animal => animal.toUpperCase()))
    );
}

function sortAnimals(animals) {
    return [...animals].sort((a, b) => animalCollator.compare(a, b));
}

function sameAnimalSet(a, b) {
    if (a.length !== b.length) return false;

    const left = sortAnimals(a);
    const right = sortAnimals(b);

    return left.every((id, index) => id === right[index]);
}

function populateCohortSelect(selectedName="") {
    cohortSelect.replaceChildren(new Option("-- Select Cohort --", ""));

    cohortList.forEach(cohort => {
        cohortSelect.add(new Option(`Cohort ${cohort.number}`, cohort.name));
    });

    cohortSelect.value = cohortList.some(cohort => cohort.name === selectedName) ? selectedName : "";
}

function applyCohortSelection(name) {
    const cohort = cohortList.find(item => item.name === name);

    cohortEditName = cohort ? cohort.name : "";
    cohortEditOriginal = cohort ? sortAnimals(cohort.animals) : [];
    cohortDraft = [...cohortEditOriginal];

    renderCohortRows();
}

function renderCohortLinks() {
    workbookLinksContainer.replaceChildren();

    cohortList.forEach(cohort => {
        const link = document.createElement("a");

        link.href = cohort.url;
        link.target = "_blank";
        link.textContent = cohort.label;

        workbookLinksContainer.appendChild(link);
    });

    const newRow = document.createElement("button");
    const newRowText = document.createElement("em");

    newRow.type = "button";
    newRow.className = "new-cohort-row";
    newRowText.textContent = "+ New Cohort";
    newRow.appendChild(newRowText);
    newRow.addEventListener("click", startNewCohort);

    workbookLinksContainer.appendChild(newRow);

    workbookLinks = Array.from(workbookLinksContainer.querySelectorAll("a"));
}

function prepareCohortLogin(clientId) {
    if (cohortTokenClient || !clientId) return;

    const init = () => {
        if (cohortTokenClient || !window.google?.accounts?.oauth2) return;

        cohortTokenClient = window.google.accounts.oauth2.initTokenClient({
            client_id: clientId,
            scope: "https://www.googleapis.com/auth/userinfo.email",
            hint: COHORT_LOGIN_EMAIL,
            callback: (response) => finishCohortLogin(response?.access_token ?? null),
            error_callback: () => finishCohortLogin(null)
        });
    };

    if (window.google?.accounts?.oauth2) {
        init();
        return;
    }

    if (gsiScriptRequested) return;
    gsiScriptRequested = true;

    const script = document.createElement("script");

    script.src = GOOGLE_GSI_URL;
    script.async = true;
    script.onload = init;

    document.head.appendChild(script);
}

function requestCohortLogin() {
    return new Promise(resolve => {
        if (!cohortTokenClient) {
            resolve(null);
            return;
        }

        cohortLoginResolver = resolve;
        cohortTokenClient.requestAccessToken({ prompt: "select_account" });
    });
}

function finishCohortLogin(token) {
    const resolve = cohortLoginResolver;

    cohortLoginResolver = null;

    if (resolve) resolve(token);
}

function showLoginModal() {
    loginModalOpen = true;
    syncAppState();

    loginOkButton.focus();
}

function closeLoginModal() {
    loginModalOpen = false;
    syncAppState();
}

function openCohortModal(mode="add") {
    const editing = mode === "edit";

    cohortModalMode = mode;
    cohortEditName = "";
    cohortEditOriginal = [];

    cohortModalTitle.textContent = editing ? "Edit Workbook" : "New Workbook";
    cohortModalNumber.hidden = editing;
    cohortSelect.hidden = !editing;

    if (editing) {
        populateCohortSelect();
        cohortDraft = [];
    }
    else {
        cohortModalNumber.textContent = `Cohort ${cohortNextNumber}`;
        cohortDraft = [""];
    }

    renderCohortRows(editing ? null : 0);

    cohortModalOpen = true;
    syncAppState();

    (editing ? cohortSelect : cohortAnimals.querySelector(".cohort-cell__input"))?.focus();
}

function closeCohortModal() {
    hideCohortTip();

    cohortModalOpen = false;
    syncAppState();
}

function trapTabFocus(e, container) {
    const focusable = Array.from(container.querySelectorAll("button, input, select"))
        .filter(el => !el.disabled && el.tabIndex >= 0);

    if (focusable.length === 0) {
        e.preventDefault();
        return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;

    if (!container.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
    }
    else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
    }
    else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
    }
}

function hideCohortTip() {
    cohortHoverIndex = -1;
    cohortTip.classList.remove("active");
}

function positionCohortTip(x, y) {
    const left = Math.max(8, Math.min(x, window.innerWidth - cohortTipSize.width - 8));
    const top = Math.max(8, y - cohortTipSize.height);

    cohortTip.style.transform = `translate(${left}px, ${top}px)`;
}

function updateCohortTip() {
    const message = cohortHoverIndex >= 0 ? (cohortIssues[cohortHoverIndex]?.message || "") : "";

    if (!message) {
        cohortTip.classList.remove("active");
        return;
    }

    if (!cohortTip.classList.contains("active") || cohortTip.textContent !== message) {
        cohortTip.textContent = message;
        cohortTip.classList.add("active");

        cohortTipSize = { width: cohortTip.offsetWidth, height: cohortTip.offsetHeight };
    }

    positionCohortTip(cohortPointer.x, cohortPointer.y);
}

function evaluateCohortDraft() {
    const known = cohortKnownAnimals(cohortModalMode === "edit" ? cohortEditName : "");
    const ids = cohortDraft.map(value => value.trim().toUpperCase());
    const counts = new Map();

    ids.forEach(id => {
        if (id) counts.set(id, (counts.get(id) || 0) + 1);
    });

    return ids.map(id => {
        if (!id) {
            return { id, valid: true, message: "" };
        }

        if (id.length > COHORT_MAX_ID_LENGTH || !COHORT_ID_PATTERN.test(id)) {
            if (/[^A-Z0-9]/.test(id)) {
                return { id, valid: false, message: `Animal IDs cannot contain: ${COHORT_INVALID_CHARS}` };
            }

            return { id, valid: false, message: "Animal IDs must start with a letter, followed by optional numbers (e.g. Z99)" };
        }

        if (COHORT_RESERVED_IDS.has(id)) {
            return { id, valid: false, message: `'${id}' is a reserved ID and cannot be used` };
        }

        if (known.has(id)) {
            return { id, valid: false, message: `"${id}" already belongs to ${cohortModalMode === "edit" ? "another" : "a previous"} cohort` };
        }

        if (counts.get(id) > 1) {
            return { id, valid: false, message: `'${id}' is entered more than once` };
        }

        return { id, valid: true, message: "" };
    });
}

function updateCohortCreateState() {
    cohortIssues = evaluateCohortDraft();

    const inputs = cohortAnimals.querySelectorAll(".cohort-cell__input");

    cohortIssues.forEach((issue, index) => {
        inputs[index]?.classList.toggle("invalid", !issue.valid);
    });

    const ids = cohortIssues.filter(issue => issue.id).map(issue => issue.id);
    const hasId = ids.length > 0;
    const allValid = cohortIssues.every(issue => issue.valid);

    const editing = cohortModalMode === "edit";
    const noCohort = editing && !cohortEditName;
    const unchanged = editing && sameAnimalSet(ids, cohortEditOriginal);

    cohortAddButton.disabled = cohortSubmitActive || noCohort || cohortDraft.length >= COHORT_MAX_ANIMALS;
    cohortCreateButton.disabled = cohortSubmitActive || noCohort || !hasId || !allValid || unchanged;

    updateCohortTip();
}

function renderCohortRows(focusIndex=null) {
    hideCohortTip();
    cohortAnimals.replaceChildren();

    cohortDraft.forEach((value, index) => {
        const cell = document.createElement("div");
        const label = document.createElement("span");
        const field = document.createElement("div");
        const input = document.createElement("input");

        cell.className = "cohort-cell";
        label.className = "cohort-cell__label";
        label.textContent = "Animal ID:";
        field.className = "cohort-cell__field";

        input.type = "text";
        input.className = "cohort-cell__input";
        input.value = value;
        input.maxLength = COHORT_MAX_ID_LENGTH;
        input.autocomplete = "off";
        input.spellcheck = false;
        input.setAttribute("aria-label", "Animal ID");

        input.addEventListener("input", () => {
            const raw = input.value;
            const cleaned = raw.replace(/\s+/g, "").toUpperCase();

            if (cleaned !== raw) {
                const caret = raw.slice(0, input.selectionStart ?? raw.length).replace(/\s+/g, "").length;

                input.value = cleaned;
                input.setSelectionRange(caret, caret);
            }

            cohortDraft[index] = cleaned;
            updateCohortCreateState();
        });

        field.addEventListener("mouseenter", (e) => {
            cohortHoverIndex = index;
            cohortPointer = { x: e.clientX, y: e.clientY };

            updateCohortTip();
        });

        field.addEventListener("mousemove", (e) => {
            cohortPointer = { x: e.clientX, y: e.clientY };

            if (cohortTip.classList.contains("active")) positionCohortTip(e.clientX, e.clientY);
        });

        field.addEventListener("mouseleave", () => {
            hideCohortTip();
        });

        field.appendChild(input);

        if (cohortDraft.length > 1) {
            const remove = document.createElement("button");

            remove.type = "button";
            remove.className = "cohort-cell__delete";
            remove.tabIndex = -1;
            remove.innerHTML = DELETE_SVG;
            remove.setAttribute("aria-label", "Remove animal");

            remove.addEventListener("mousedown", (e) => e.preventDefault());
            remove.addEventListener("click", () => {
                cohortDraft.splice(index, 1);
                renderCohortRows();
            });

            field.appendChild(remove);
        }

        cell.append(label, field);
        cohortAnimals.appendChild(cell);
    });

    updateCohortCreateState();

    if (focusIndex !== null) {
        cohortAnimals.querySelectorAll(".cohort-cell__input")[focusIndex]?.focus();
    }
}

function startNewCohort() {
    return beginCohortFlow("add");
}

function startEditCohort() {
    return beginCohortFlow("edit");
}

async function loadCohorts() {
    try {
        const resp = await fetch("/api/cohorts-read", { cache: "no-store" });
        const data = await resp.json().catch(() => ({}));

        if (!resp.ok || !data.ok) {
            throw new Error(data.error || "Could not load cohorts");
        }

        cohortList = data.cohorts;
        cohortNextNumber = data.nextNumber;

        renderCohortLinks();
        populateBackupWorkbooks();
        prepareCohortLogin(data.googleClientId);

        return true;
    }
    catch (exc) {
        console.error("cohorts_read: request failed", exc);

        if (cohortList.length === 0) {
            workbookLinksContainer.textContent = "Could not load cohorts";
        }

        return false;
    }
}

async function verifyCohortLogin(token) {
    if (!token) return false;

    try {
        const resp = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
            headers: { Authorization: `Bearer ${token}` }
        });
        const info = await resp.json().catch(() => ({}));

        return resp.ok && String(info.email || "").toLowerCase() === COHORT_LOGIN_EMAIL;
    }
    catch (exc) {
        console.error("cohort_login: verification failed", exc);

        return false;
    }
}

async function beginCohortFlow(mode) {
    if (cohortLoginActive || cohortModalOpen || loginModalOpen || loadingModalOpen) return;

    cohortLoginActive = true;

    try {
        const token = await requestCohortLogin();

        if (!(await verifyCohortLogin(token))) {
            showLoginModal();
            return;
        }

        cohortAccessToken = token;

        if (!(await loadCohorts())) {
            alert("Could not load the current cohorts. Please try again.");
            return;
        }

        openCohortModal(mode);
    }
    finally {
        cohortLoginActive = false;
    }
}

async function submitCohort() {
    if (cohortSubmitActive) return;

    updateCohortCreateState();

    if (cohortCreateButton.disabled) return;

    const animals = cohortIssues.filter(issue => issue.id).map(issue => issue.id);

    cohortSubmitActive = true;
    updateCohortCreateState();

    hideCohortTip();

    cohortModalOpen = false;
    setLoadingText(cohortModalMode === "edit" ? "Updating cohort . . ." : "Creating cohort . . .");
    setLoading(true);

    try {
        const editing = cohortModalMode === "edit";

        const resp = await fetch(editing ? "/api/cohort-edit" : "/api/cohort-create", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(editing
                ? { accessToken: cohortAccessToken, cohort: cohortEditName, expected: cohortEditOriginal, animals }
                : { accessToken: cohortAccessToken, animals })
        });
        const data = await resp.json().catch(() => ({}));

        if (!resp.ok || !data.ok) {
            const error = new Error(data.error || "Cohort creation failed");

            error.status = resp.status;
            throw error;
        }

        cohortList = [...cohortList.filter(cohort => cohort.number !== data.cohort.number), data.cohort]
            .sort((a, b) => a.number - b.number);
        if (!editing) cohortNextNumber = data.cohort.number + 1;

        renderCohortLinks();
        populateBackupWorkbooks();
    }
    catch (exc) {
        console.error("cohort_create: request failed", exc);

        if (exc.status === 401) {
            cohortAccessToken = "";
            loginModalOpen = true;
        }
        else {
            cohortModalOpen = true;

            await loadCohorts();

            if (cohortModalMode === "edit") {
                const current = cohortList.find(cohort => cohort.name === cohortEditName);

                if (current) {
                    cohortEditOriginal = sortAnimals(current.animals);
                }
                else {
                    cohortEditName = "";
                    cohortEditOriginal = [];
                    cohortDraft = [];
                }

                populateCohortSelect(cohortEditName);
            }
            else {
                cohortModalNumber.textContent = `Cohort ${cohortNextNumber}`;
            }

            renderCohortRows();

            alert(exc.message);
        }
    }
    finally {
        cohortSubmitActive = false;
        updateCohortCreateState();

        setLoading(false);
        setLoadingText("Please wait . . .");
    }
}

/* === Async Functions === */

async function pollDashboardData() {
    try {
        const { entries, sessions, notifications: fetchedNotifications } = await readPollData();

        applyClientStatus(entries);
        applySessionsLog(sessions);
        applyNotificationsLog(fetchedNotifications);
    }
    catch (exc) {
        console.error("poll_read: request failed", exc);

        applyClientStatusFailure();
        renderNotifications();
    }
}

async function readPollData() {
    if (IS_LOCALHOST) return { entries: [], sessions: [], notifications: [] };

    const resp = await fetch("/api/poll-read", { cache: "no-store" });
    const data = await resp.json().catch(() => ({}));

    if (!resp.ok || !data.ok) {
        throw new Error(data.error || "Poll read failed");
    }

    return {
        entries: data.entries,
        sessions: data.sessions,
        notifications: data.notifications
    };
}

async function readDashboard(pattern="*") {
    if (IS_LOCALHOST) return [];

    const params = new URLSearchParams({ pattern });

    const resp = await fetch(`/api/dashboard-read?${params.toString()}`, {
        cache: "no-store"
    });

    const data = await resp.json().catch(() => ({}));

    if (!resp.ok || !data.ok) {
        throw new Error(data.error || "Dashboard read failed");
    }

    return data.entries;
}

async function deleteSession(index) {
    try {
        const resp = await fetch("/api/sessions-delete", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ index })
        });

        const data = await resp.json().catch(() => ({}));

        if (!resp.ok || !data.ok) {
            throw new Error(data.error || "Session delete failed");
        }

        await pollDashboardData();
    }
    catch (exc) {
        console.error("session_delete: request failed", exc);
    }
}

async function syncSessionHistory() {
    if (historySyncActive || IS_LOCALHOST) return;

    const latestCohortLink = workbookLinks[workbookLinks.length - 1];
    const workbookUrl = latestCohortLink?.getAttribute("href");

    if (!workbookUrl) return;

    historySyncActive = true;
    historyRefreshButton.disabled = true;
    historyRefreshButton.classList.add("syncing");

    try {
        const resp = await fetch("/api/sessions-sync", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ workbookUrl })
        });

        const data = await resp.json().catch(() => ({}));

        if (!resp.ok || !data.ok) {
            throw new Error(data.error || "Session sync failed");
        }

        historyRefreshButton.title = data.added
            ? `Added ${data.added} session(s) from the latest cohort`
            : "Session history is up to date";

        await pollDashboardData();
    }
    catch (exc) {
        console.error("session_sync: request failed", exc);

        historyRefreshButton.title = `Sync failed: ${exc.message}`;
        alert(exc.message);
    }
    finally {
        historyRefreshButton.disabled = false;
        historyRefreshButton.classList.remove("syncing");
        historySyncActive = false;
    }
}

async function showDashboard() {
    try {
        const entries = await readDashboard("*");

        console.log("=== DASHBOARD ENTRIES ===");
        entries.forEach(entry => {
            console.log(`${entry.key}:`, entry.value, entry.timestamp || "");
        });
    }
    catch (exc) {
        console.error("Dashboard read failed:", exc);
    }
}

async function deleteNotification(index) {
    if (!notificationsHover) return;
    if (index < 0 || index >= notifications.length) return;

    try {
        const resp = await fetch("/api/notifications-delete", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ index })
        });

        const data = await resp.json().catch(() => ({}));

        if (!resp.ok || !data.ok) {
            throw new Error(data.error || "Notification delete failed");
        }

        await pollDashboardData();
    }
    catch (exc) {
        console.error("notification_delete: request failed", exc);
    }
}

async function pdfCrop(page, crop=[0, 0, 0, 0]) {
    const baseViewport = page.getViewport({ scale: 1 });
    const originalWidth = baseViewport.width;
    const originalHeight = baseViewport.height;

    const [topRaw, leftRaw, bottomRaw, rightRaw] = Array.isArray(crop)
        ? crop
        : [0, 0, 0, 0];

    const top = Math.max(0, Math.min(1, Number(topRaw) || 0));
    const left = Math.max(0, Math.min(1, Number(leftRaw) || 0));
    const bottom = Math.max(0, Math.min(1, Number(bottomRaw) || 0));
    const right = Math.max(0, Math.min(1, Number(rightRaw) || 0));

    // Prevent invalid crop boxes such as top + bottom >= 1 or left + right >= 1
    const verticalTotal = top + bottom;
    const horizontalTotal = left + right;

    const safeTop = verticalTotal >= 1 ? top / verticalTotal * 0.999 : top;
    const safeBottom = verticalTotal >= 1 ? bottom / verticalTotal * 0.999 : bottom;
    const safeLeft = horizontalTotal >= 1 ? left / horizontalTotal * 0.999 : left;
    const safeRight = horizontalTotal >= 1 ? right / horizontalTotal * 0.999 : right;

    const cropTopPx = originalHeight * safeTop;
    const cropLeftPx = originalWidth * safeLeft;
    const cropBottomPx = originalHeight * safeBottom;
    const cropRightPx = originalWidth * safeRight;

    const croppedWidth = Math.max(1, originalWidth - cropLeftPx - cropRightPx);
    const croppedHeight = Math.max(1, originalHeight - cropTopPx - cropBottomPx);

    return {
        page,
        originalWidth,
        originalHeight,
        croppedWidth,
        croppedHeight,
        cropTopPx,
        cropLeftPx,
        cropBottomPx,
        cropRightPx
    };
}

async function renderCalendar(index) {
    if (!calendar || !calendarDoc) return;

    const renderToken = ++calendarRenderToken;

    try {
        calendar.textContent = "Loading . . .";

        const pdfPage = await calendarDoc.getPage(index + 1);
        const crop = [0.02, 0.025, 0.02, 0.025];

        const {
            page,
            croppedWidth,
            croppedHeight,
            cropTopPx,
            cropLeftPx
        } = await pdfCrop(pdfPage, crop);

        const calendarStyle = window.getComputedStyle(calendar);
        const horizontalPadding =
            (parseFloat(calendarStyle.paddingLeft) || 0) +
            (parseFloat(calendarStyle.paddingRight) || 0);
        const verticalPadding =
            (parseFloat(calendarStyle.paddingTop) || 0) +
            (parseFloat(calendarStyle.paddingBottom) || 0);
        const panelWidth = Math.max(1, (calendar.clientWidth || 600) - horizontalPadding);
        const panelHeight = Math.max(1, (calendar.clientHeight || 464) - verticalPadding);

        const viewportScale = Math.min(
            panelWidth / croppedWidth,
            panelHeight / croppedHeight
        );

        const fullViewport = page.getViewport({ scale: viewportScale });
        const renderScale = (window.devicePixelRatio || 1) *
            (isCalendarFullscreen() ? 3 : 2);

        const cssWidth = croppedWidth * viewportScale;
        const cssHeight = croppedHeight * viewportScale;

        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");

        canvas.width = Math.floor(cssWidth * renderScale);
        canvas.height = Math.floor(cssHeight * renderScale);
        canvas.style.width = `${cssWidth}px`;
        canvas.style.height = `${cssHeight}px`;

        ctx.setTransform(renderScale, 0, 0, renderScale, 0, 0);

        if (renderToken !== calendarRenderToken) return;

        calendar.innerHTML = "";
        calendar.appendChild(canvas);

        await page.render({
            canvasContext: ctx,
            viewport: fullViewport,
            transform: [
                1,
                0,
                0,
                1,
                -cropLeftPx * viewportScale,
                -cropTopPx * viewportScale
            ]
        }).promise;

        if (renderToken !== calendarRenderToken) return;

        updateCalendarNav();
    }
    catch (exc) {
        if (renderToken !== calendarRenderToken) return;

        console.error("Calendar render failed:", exc);
        calendar.textContent = "Failed to load calendar";
    }
}

async function fetchCalendarVersion() {
    try {
        const resp = await fetch("/api/calendar-read", { cache: "no-store" });
        const data = await resp.json().catch(() => ({}));

        if (!resp.ok || !data.ok) return null;

        return Number(data.version) || 0;
    }
    catch (exc) {
        console.error("calendar_read: request failed", exc);
        return null;
    }
}

async function showCalendarVersion(version) {
    const url = version > 0
        ? `/api/calendar-read?file=1&v=${version}`
        : CALENDAR_FALLBACK_URL;

    const doc = await pdfjsLib.getDocument(url).promise;
    const previousDoc = calendarDoc;

    calendarDoc = doc;
    calendarVersion = version;
    calendarPageIndex = 0;

    await renderCalendar(calendarPageIndex);

    previousDoc?.destroy();
}

async function initCalendar() {
    calendar.textContent = "Loading . . .";

    try {
        // If the API is unreachable, fall back to the bundled calendar.pdf (version 0)
        const version = await fetchCalendarVersion();
        await showCalendarVersion(version ?? 0);
    }
    catch (exc) {
        console.error("Calendar load failed:", exc);
        calendar.textContent = "Failed to load calendar";
    }
}

async function checkForNewCalendar() {
    if (loadingModalOpen || calendarVersion === null) return;

    const version = await fetchCalendarVersion();

    if (version === null || version === calendarVersion) return;

    try {
        await showCalendarVersion(version);
    }
    catch (exc) {
        console.error("Calendar refresh failed:", exc);
    }
}

function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();

        reader.onload = () => {
            const result = String(reader.result);
            resolve(result.slice(result.indexOf(",") + 1));
        };
        reader.onerror = () => reject(new Error("Could not read the selected file"));

        reader.readAsDataURL(file);
    });
}

async function uploadCalendar(file) {
    if (loadingModalOpen) return;

    const dot = file.name.lastIndexOf(".");
    const extension = dot >= 0 ? file.name.slice(dot).toLowerCase() : "";

    if (!CALENDAR_ALLOWED_EXTENSIONS.includes(extension)) {
        alert("Unsupported file type. Please choose a .pdf or .docx file.\n\nThe calendar was not changed.");
        return;
    }

    if (file.size === 0) {
        alert("The selected file is empty.\n\nThe calendar was not changed.");
        return;
    }

    if (file.size > CALENDAR_MAX_UPLOAD_BYTES) {
        const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
        const limitMb = (CALENDAR_MAX_UPLOAD_BYTES / (1024 * 1024)).toFixed(0);

        alert(`"${file.name}" is ${sizeMb} MB, which is over the ${limitMb} MB upload limit.\n\nThe calendar was not changed.`);
        return;
    }

    if (!confirm(`Replace the training schedule for everyone with "${file.name}"?`)) return;

    try {
        toggleAppState();

        const data = await readFileAsBase64(file);
        const resp = await fetch("/api/calendar-upload", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ filename: file.name, data })
        });
        const result = await resp.json().catch(() => ({}));

        if (!resp.ok || !result.ok) {
            throw new Error(
                result.error
                || (resp.status === 413
                    ? "The file is too large to upload"
                    : "Calendar upload failed")
            );
        }

        try {
            await showCalendarVersion(result.version);
        }
        catch (exc) {
            console.error("Calendar display failed after upload:", exc);
            alert("The new calendar was uploaded, but could not be displayed. Try reloading the page.");
        }
    }
    catch (exc) {
        console.error(exc);
        alert(`${exc.message}\n\nThe calendar was not changed.`);
    }
    finally {
        toggleAppState();
    }
}

async function toggleAppState() {
    loadingModalOpen = !loadingModalOpen;
    syncAppState();
}

async function checkForNewDeployment() {
    if (IS_LOCALHOST) return;

    try {
        const resp = await fetch("/api/version", { cache: "no-store" });
        const data = await resp.json().catch(() => ({}));

        if (!resp.ok || !data.ok || !data.version) return;

        if (deployedVersion === null) {
            deployedVersion = data.version;
            return;
        }

        if (data.version !== deployedVersion && canReload()) {
            window.location.reload();
        }
    }
    catch (exc) {
        console.error("version_check: request failed", exc);
    }
}

async function downloadSessions() {
    const workbookUrl = workbookInput.value.trim();

    if (!workbookUrl) {
        alert("Enter a workbook URL first.");
        return;
    }

    try {
        toggleAppState();

        const resp = await fetch("/api/download_json", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ workbookUrl })
        });

        if (!resp.ok) {
            const err = await resp.json().catch(() => ({}));
            throw new Error(err.error || "Download failed");
        }

        const blob = await resp.blob();
        const url = window.URL.createObjectURL(blob);

        const link = document.createElement("a");
        link.href = url;
        link.download = "sessions.zip";
        document.body.appendChild(link);
        link.click();
        link.remove();

        window.URL.revokeObjectURL(url);
    } catch (err) {
        console.error(err);
        alert(err.message);
    } finally {
        toggleAppState();
    }
}

async function readBackupSession(file) {
    let data;

    try {
        data = JSON.parse(await file.text());
    }
    catch {
        throw new Error("not valid JSON");
    }

    if (!data || typeof data !== "object" || Array.isArray(data)) {
        throw new Error("unexpected JSON structure");
    }

    delete data.raw;

    return data;
}

async function postBackupSession(payload) {
    const body = JSON.stringify(payload);

    if (new Blob([body]).size > BACKUP_MAX_REQUEST_BYTES) {
        throw new Error("too large to upload (over 4 MB, excluding raw data)");
    }

    for (let attempt = 1; ; attempt++) {
        const resp = await fetch("/api/upload_raw", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body
        });
        const data = await resp.json().catch(() => ({}));

        if (resp.status === 429 && attempt < BACKUP_RETRY_LIMIT) {
            await new Promise(resolve => setTimeout(resolve, 5000 * attempt));
            continue;
        }

        if (!resp.ok) {
            throw new Error(data.error
                || (resp.status === 413 ? "too large to upload" : `request failed (HTTP ${resp.status})`));
        }

        return data;
    }
}

async function uploadBackupFiles() {
    const files = Array.from(backupFiles.files);
    const workbookUrl = backupWorkbook.value;

    if (backupUploadActive || loadingModalOpen || !files.length || !workbookUrl) return;

    backupUploadActive = true;

    const outcomes = [];
    const pending = [];
    const seen = new Map();

    try {
        setLoading(true);

        for (const [i, file] of files.entries()) {
            setLoadingText(`Checking ${i + 1} of ${files.length} files . . .`);

            let key = null;

            try {
                const session = await readBackupSession(file);

                key = keyFromSession(session);

                const result = await postBackupSession({ action: "check", workbookUrl, session });
                const id = `${result.key.animal}|${result.key.phase}|${result.key.date}`;

                key = result.key;

                if (seen.has(id)) {
                    outcomes.push({ file: file.name, key, status: "skipped", detail: `same session as ${seen.get(id)}` });
                    continue;
                }

                seen.set(id, file.name);
                pending.push({ file, key: result.key, exists: result.exists, overwrite: false });
            }
            catch (err) {
                outcomes.push({ file: file.name, key, status: "error", detail: err.message });
            }
        }

        const conflicts = pending.filter(item => item.exists);

        if (conflicts.length) {
            setLoading(false);
            setLoadingText("Please wait . . .");

            const approved = await askOverwriteSessions(conflicts);

            if (approved === null) return;

            setLoading(true);
            conflicts.forEach((item, index) => {
                item.overwrite = approved.has(index);
            });
        }

        for (const [i, item] of pending.entries()) {
            if (item.exists && !item.overwrite) {
                outcomes.push({ file: item.file.name, key: item.key, status: "skipped", detail: "existing session not overwritten" });
                continue;
            }

            setLoadingText(`Uploading ${i + 1} of ${pending.length} files . . .`);

            try {
                const session = await readBackupSession(item.file);
                const result = await postBackupSession({
                    action: "upload",
                    workbookUrl,
                    overwrite: item.overwrite,
                    session
                });

                outcomes.push(result.status === "uploaded"
                    ? { file: item.file.name, key: item.key, status: "uploaded", detail: "" }
                    : { file: item.file.name, key: item.key, status: "skipped", detail: "session already exists (not overwritten)" });
            }
            catch (err) {
                outcomes.push({ file: item.file.name, key: item.key, status: "error", detail: err.message });
            }
        }

        setLoading(false);
        setLoadingText("Please wait . . .");

        await showUploadSummary(outcomes);
        resetBackupSelection();
    }
    catch (err) {
        console.error(err);
        alert(err.message);
    }
    finally {
        setLoading(false);
        setLoadingText("Please wait . . .");
        backupUploadActive = false;
    }
}

/* === Event Callbacks === */

window.addEventListener("resize", () => {
    renderCalendar(calendarPageIndex);

    if (clientStatusTooltipHover || clientStatusTooltipPinned) {
        positionClientStatusTooltip();
    }
});

window.addEventListener("keydown", (e) => {
    if (summaryModalOpen && (e.key === "Escape" || e.key === "Enter")) {
        e.preventDefault();
        closeSummaryModal();
        return;
    }

    if (loginModalOpen && (e.key === "Escape" || e.key === "Enter")) {
        e.preventDefault();
        closeLoginModal();
        return;
    }

    if (loginModalOpen && e.key === "Tab") {
        trapTabFocus(e, loginModal);
        return;
    }

    if (cohortModalOpen) {
        if ((e.key === "Enter" || e.key === " ") && e.target !== cohortSelect) {
            e.preventDefault();
            return;
        }

        if (e.key === "Escape") {
            e.preventDefault();
            closeCohortModal();
            return;
        }

        if (e.key === "Tab") {
            trapTabFocus(e, cohortModal);
            return;
        }
    }

    if (e.key === "Escape") {
        if (overwriteModalOpen) {
            e.preventDefault();
            closeOverwriteModal(null);
            return;
        }

        if (isCalendarFullscreen()) {
            e.preventDefault();
            setCalendarFullscreen(false);
            return;
        }

        hideSidebar();
    }

    if (
        isCalendarFullscreen()
        && !loadingModalOpen
        && !overwriteModalOpen
        && !summaryModalOpen
        && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey
        && (e.key === "ArrowRight" || e.key === "ArrowLeft")
    ) {
        e.preventDefault();

        if (e.key === "ArrowRight") {
            goToNextCalendarPage();
        }
        else if (e.key === "ArrowLeft") {
            goToPrevCalendarPage();
        }

        return;
    }

    if (e.key === "Enter") {
        showDashboard();
    }
});

window.addEventListener("keyup", (e) => {
    if (cohortModalOpen && (e.key === "Enter" || e.key === " ") && e.target !== cohortSelect) e.preventDefault();
});

document.addEventListener("click", (event) => {
    if (!clientStatusTooltipPinned) return;

    const clickedStatusElement = [...clientStatusElements.values()].some(element => {
        return element?.contains(event.target);
    });

    const clickedTooltip = clientStatusTooltip?.contains(event.target);

    if (!clickedStatusElement && !clickedTooltip) {
        clientStatusTooltipPinned = false;
        clientStatusTooltipHover = false;
        clientStatusTooltipClientId = null

        clientStatusTooltip.classList.remove("active");
        clientStatusTooltip.setAttribute("aria-hidden", "true");
    }
});

document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
        pollDashboardData();
        checkForNewDeployment();
        checkForNewCalendar();
    }
});

menuButton.addEventListener("click", () => {
    const willOpen = !sidebar.classList.contains("sidebar--open");

    sidebar.classList.toggle("sidebar--open");

    playHighlightAnimation(willOpen ? "open" : "close");
});

notificationsButton.addEventListener("mouseenter", showNotificationsPanel);
notificationsButton.addEventListener("mouseleave", hideNotificationsPanel);

notificationsPanel.addEventListener("mouseenter", showNotificationsPanel);
notificationsPanel.addEventListener("mouseleave", hideNotificationsPanel);

homeButton.addEventListener("click", (e) => {
    const sidebarOpen = sidebar.classList.contains("sidebar--open");
    const iconClicked = !!e.target.closest(".home__icon");

    if (!sidebarOpen && !iconClicked) return;

    hideSidebar();
    setActive(homeButton, homePanels, "Home");
});

clientStatusElements.forEach((element, clientId) => {
    if (!element) return;

    element.addEventListener("mouseenter", () => {
        if (!clientStatusTooltipPinned) {
            showClientStatusTooltip(clientId);
        }
    });

    element.addEventListener("mouseleave", () => {
        if (!clientStatusTooltipPinned) {
            hideClientStatusTooltip();
        }
    });

    element.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();

        toggleClientStatusTooltip(clientId);
    });
});

clientStatusTooltip?.addEventListener("mouseenter", () => {
    if (clientStatusTooltipClientId) {
        showClientStatusTooltip(clientStatusTooltipClientId);
    }
});
clientStatusTooltip?.addEventListener("mouseleave", () => {
    hideClientStatusTooltip();
})

nextPageButton.addEventListener("click", goToNextCalendarPage);
prevPageButton.addEventListener("click", goToPrevCalendarPage);

fullscreenButton?.addEventListener("click", () => {
    setCalendarFullscreen(true);
});

overlay.addEventListener("click", () => {
    if (!isCalendarFullscreen()) return;
    if (loadingModalOpen || overwriteModalOpen || summaryModalOpen) return;

    setCalendarFullscreen(false);
})

uploadButton?.addEventListener("click", () => {
    if (loadingModalOpen) return;

    calendarFileInput?.click();
});

calendarFileInput?.addEventListener("change", () => {
    const file = calendarFileInput.files[0];

    // Reset so selecting the same file again still fires "change"
    calendarFileInput.value = "";

    if (file) {
        uploadCalendar(file);
    }
});

analysisButton.addEventListener("click", (e) => {
    const sidebarOpen = sidebar.classList.contains("sidebar--open");
    const iconClicked = !!e.target.closest(".analysis__icon");

    if (!sidebarOpen && !iconClicked) return;

    hideSidebar();
    setActive(analysisButton, analysisPanels, "Analysis");
});

toolsButton.addEventListener("click", (e) => {
    const sidebarOpen = sidebar.classList.contains("sidebar--open");
    const iconClicked = !!e.target.closest(".tools__icon");

    if (!sidebarOpen && !iconClicked) return;

    hideSidebar();
    setActive(toolsButton, toolsPanels, "Tools");
});

jsonDownload.addEventListener("click", async (e) => {
    if (e.target.closest("input")) return;
    toggleSelected(jsonDownload);
});

workbookInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
        downloadSessions();
    }
});

workbookInput.addEventListener("input", (e) => {
    if (e.target.value.length > 0) {
        workbookLabel.classList.add("visible");
    }
    else {
        workbookLabel.classList.remove("visible");
    }
});

jsonUpload.addEventListener("click", async (e) => {
    if (e.target.closest(".backup-controls, button, select, label, input")) return;
    toggleSelected(jsonUpload);
});

backupFiles.addEventListener("change", (e) => {
    jsonUpload.classList.toggle("ready", backupFiles.files.length > 0);

    renderBackupFiles();
    updateBackupUploadState();
});

backupWorkbook.addEventListener("change", updateBackupUploadState);

backupUploadButton.addEventListener("click", () => {
    uploadBackupFiles();
});

overwriteConfirmButton.addEventListener("click", () => {
    const checked = overwriteList.querySelectorAll("input[type=checkbox]:checked");

    closeOverwriteModal(new Set(Array.from(checked, box => Number(box.dataset.index))));
});

overwriteCancelButton.addEventListener("click", () => {
    closeOverwriteModal(null);
});

summaryOkButton.addEventListener("click", closeSummaryModal);

cohortCreateButton.addEventListener("click", submitCohort);
cohortCancelButton.addEventListener("click", closeCohortModal);
cohortEditButton.addEventListener("click", startEditCohort);
cohortSelect.addEventListener("change", () => applyCohortSelection(cohortSelect.value));

cohortAddButton.addEventListener("click", () => {
    if (cohortDraft.length >= COHORT_MAX_ANIMALS) return;

    cohortDraft.push("");
    renderCohortRows(cohortDraft.length - 1);
});

loginOkButton.addEventListener("click", closeLoginModal);

summaryList.addEventListener("mouseover", (e) => {
    const row = e.target.closest(".summary-row--failed");

    if (row) showSummaryTip(row.dataset.reason, e.clientX, e.clientY);
});

summaryList.addEventListener("mousemove", (e) => {
    if (summaryTip.classList.contains("active")) positionSummaryTip(e.clientX, e.clientY);
});

summaryList.addEventListener("mouseout", (e) => {
    const row = e.target.closest(".summary-row--failed");

    if (row && !row.contains(e.relatedTarget)) hideSummaryTip();
});

historyRefreshButton.addEventListener("click", syncSessionHistory);

/* === Startup === */

window.addDummySessionRow = addDummySessionRow;
window.sendDummyNotification = sendDummyNotification;

loadCohorts();

setInterval(pollDashboardData, POLL_MS);
pollDashboardData();

setInterval(checkForNewDeployment, POLL_MS);
checkForNewDeployment();

initCalendar();
setInterval(checkForNewCalendar, CALENDAR_CHECK_MS);
