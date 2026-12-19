/* ==================== 0. Base & Shared ==================== */
const API_URL = "https://script.google.com/macros/s/AKfycbxg53kAFhdfR41zE7mcDFMP9Bo1VLHdeo-Fm44k9ERkuMYjjtkuf2Pa6d80i_2PUuqtww/exec";

const params = new URLSearchParams(window.location.search);
const currentAction = params.get("action") || "auto";

const themeToggleBtn = document.getElementById("theme-toggle");
const themeIcon = document.getElementById("theme-icon");

const SUN_ICON = `
    <circle cx="12" cy="12" r="5" />
    <path d="M12 1v2" />
    <path d="M12 21v2" />
    <path d="M4.22 4.22l1.42 1.42" />
    <path d="M18.36 18.36l1.42 1.42" />
    <path d="M1 12h2" />
    <path d="M21 12h2" />
    <path d="M4.22 19.78l1.42-1.42" />
    <path d="M18.36 5.64l1.42-1.42" />
`;

const MOON_ICON = `
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
`;

function applyTheme(theme) {
    if (theme === "light") {
        document.documentElement.setAttribute("data-theme", "light");
        themeIcon.innerHTML = MOON_ICON;
    } else {
        document.documentElement.removeAttribute("data-theme");
        themeIcon.innerHTML = SUN_ICON;
    }
}

const savedTheme = localStorage.getItem("theme") || "dark";
applyTheme(savedTheme);

themeToggleBtn.addEventListener("click", () => {
    const isLight = document.documentElement.getAttribute("data-theme") === "light";
    const nextTheme = isLight ? "dark" : "light";
    localStorage.setItem("theme", nextTheme);
    applyTheme(nextTheme);
});

let pendingRegistration = {
    fullName: "",
    email: "",
    role: "",
    adminPin: ""
};

function replayAnimation(element) {
    if (!element) return;
    element.style.animation = "none";
    void element.offsetWidth;
    element.style.animation = "";
}

function showSection(sectionId) {
    if (sectionId !== "result-section") {
        stopCheckoutWatcher();
    }

    const sections = [
        "loading-section",
        "infosbox",
        "otp-section",
        "result-section",
        "close-room-section",
        "room-status-section"
    ];

    for (const id of sections) {
        document.getElementById(id).hidden = true;
    }

    const targetSection = document.getElementById(sectionId);
    targetSection.hidden = false;
    replayAnimation(targetSection.querySelector(".infos"));
}

async function apiRequest(url, options = {}, timeoutMs = 12000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const response = await fetch(url, { ...options, signal: controller.signal });
        return await response.json();
    } finally {
        clearTimeout(timer);
    }
}

async function apiGet(type, extraParams = {}) {
    const query = new URLSearchParams({ type, ...extraParams });
    return apiRequest(`${API_URL}?${query.toString()}`);
}

async function apiPost(payload) {
    return apiRequest(API_URL, {
        method: "POST",
        body: JSON.stringify(payload)
    });
}

/* ==================== 1. Loading / Auto-Scan ==================== */
function getActionWord(action, fallbackWord) {
    if (action === "out") return "Check-Out";
    if (action === "in") return "Check-In";
    return fallbackWord;
}

function updateActionText(action) {
    document.getElementById("loading-action-word").textContent = getActionWord(action, "attendance");
    document.getElementById("otp-action-word").textContent = getActionWord(action, "Continue");
    document.getElementById("result-action-word").textContent = getActionWord(action, "Check-In");
}

function applyAvailableRoles(data) {
    const leaderCard = document.getElementById("role-leader-card");
    const coLeaderCard = document.getElementById("role-coleader-card");
    const leaderInput = leaderCard.querySelector("input");
    const coLeaderInput = coLeaderCard.querySelector("input");
    const memberInput = document.querySelector("#role-member-card input");

    leaderCard.hidden = Boolean(data.leaderTaken);
    coLeaderCard.hidden = Boolean(data.coLeaderTaken);

    if (data.leaderTaken) leaderInput.checked = false;
    if (data.coLeaderTaken) coLeaderInput.checked = false;

    leaderInput.required = !data.leaderTaken;
    memberInput.required = Boolean(data.leaderTaken);
}

async function showRegistrationWithRoles() {
    const rolesPromise = loadAvailableRoles();
    const maxWait = new Promise((resolve) => setTimeout(resolve, 2000));
    await Promise.race([rolesPromise, maxWait]);
    showSection("infosbox");
}

async function loadAvailableRoles() {
    const cached = localStorage.getItem("cached_roles");
    if (cached) {
        try {
            applyAvailableRoles(JSON.parse(cached));
        } catch (e) {}
    }

    try {
        const data = await apiGet("roles");
        if (!data.ok) return;

        localStorage.setItem("cached_roles", JSON.stringify({
            leaderTaken: Boolean(data.leaderTaken),
            coLeaderTaken: Boolean(data.coLeaderTaken)
        }));
        applyAvailableRoles(data);
    } catch (err) {
        console.error("Failed to load available roles:", err);
    }
}

function handleScanResponse(result) {
    if (!result.ok) {
        if (result.needsRegistration) {
            localStorage.removeItem("user_id");
            showSection("infosbox");
            loadAvailableRoles();
            return;
        }
        const title = result.roomClosedBlocked ? "Room is Closed" : "Notice";
        showResultError(
            result.error || "Something went wrong. Please try again.",
            Boolean(result.roomClosedBlocked),
            title
        );
        return;
    }

    if (result.status === "confirm_close") {
        showCloseRoom(result);
    } else {
        showResult(result);
    }
}

async function runScan(action, forceClose = false) {
    const savedUserId = localStorage.getItem("user_id");
    if (!savedUserId) {
        await showRegistrationWithRoles();
        return;
    }

    showSection("loading-section");
    try {
        const result = await apiPost({
            type: "scan",
            userId: savedUserId,
            action: action,
            forceClose: forceClose
        });
        handleScanResponse(result);
    } catch (err) {
        const msg = err.name === "AbortError"
            ? "Request timed out. Please try again."
            : "Network error. Please check your connection and try again.";
        showResultError(msg, true, "Connection Issue");
    }
}

async function startApp() {
    updateActionText(currentAction);

    if (currentAction === "status") {
        await loadRoomStatus();
        return;
    }

    const savedUserId = localStorage.getItem("user_id");

    if (!savedUserId) {
        await showRegistrationWithRoles();
        return;
    }

    await runScan(currentAction);
}

/* ==================== 2. Registration ==================== */
const roleRadios = document.querySelectorAll('input[name="role"]');
const adminPinGroup = document.getElementById("admin-pin-group");
const adminPinInput = document.getElementById("admin-pin");

for (const radio of roleRadios) {
    radio.addEventListener("change", () => {
        const isLeaderRole = radio.value === "Leader" || radio.value === "Co-Leader";
        if (isLeaderRole) {
            adminPinGroup.hidden = false;
            adminPinInput.required = true;
        } else {
            adminPinGroup.hidden = true;
            adminPinInput.required = false;
            adminPinInput.value = "";
        }
    });
}

const registerForm = document.getElementById("register-form");
const errorForm = document.getElementById("form-error");
const registerSubmitBtn = registerForm.querySelector('button[type="submit"]');

registerForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const fullName = document.getElementById("full-name").value.trim();
    const email = document.getElementById("email").value.trim();
    const selectedRadio = document.querySelector('input[name="role"]:checked');
    const role = selectedRadio ? selectedRadio.value : "";
    const adminPin = adminPinInput.value.trim();

    errorForm.hidden = true;
    registerSubmitBtn.disabled = true;
    registerSubmitBtn.textContent = "Sending Code...";

    try {
        const result = await apiPost({
            type: "send_otp",
            fullName: fullName,
            email: email,
            role: role,
            adminPin: adminPin
        });

        if (!result.ok) {
            errorForm.textContent = result.error || "Could not send verification code.";
            errorForm.hidden = false;
            return;
        }

        pendingRegistration = { fullName, email, role, adminPin };
        clearOtpInputs();
        otpError.hidden = true;
        showSection("otp-section");
        startOtpTimer();
        otpDigits[0].focus();
    } catch (err) {
        errorForm.textContent = "Connection error. Please try again.";
        errorForm.hidden = false;
    } finally {
        registerSubmitBtn.disabled = false;
        registerSubmitBtn.textContent = "Send Verification Code";
    }
});

/* ==================== 3. Email OTP ==================== */
const otpDigits = document.querySelectorAll(".otp-digit");

function clearOtpInputs() {
    for (const input of otpDigits) {
        input.value = "";
    }
}

otpDigits.forEach((input, index) => {
    input.addEventListener("input", () => {
        const digits = input.value.replace(/[^0-9]/g, "");

        if (digits.length > 2) {
            digits.slice(0, otpDigits.length).split("").forEach((digit, i) => {
                otpDigits[i].value = digit;
            });
            const nextIndex = Math.min(digits.length, otpDigits.length - 1);
            otpDigits[nextIndex].focus();
            return;
        }

        input.value = digits.length === 2 ? digits.slice(-1) : digits;

        if (input.value && index < otpDigits.length - 1) {
            otpDigits[index + 1].focus();
        }
    });

    input.addEventListener("keydown", (e) => {
        if (e.key === "Backspace" && !input.value && index > 0) {
            otpDigits[index - 1].focus();
        }
    });

    input.addEventListener("paste", (e) => {
        e.preventDefault();
        const pasted = (e.clipboardData || window.clipboardData)
            .getData("text")
            .replace(/[^0-9]/g, "")
            .slice(0, otpDigits.length);

        pasted.split("").forEach((digit, i) => {
            otpDigits[i].value = digit;
        });

        const nextIndex = Math.min(pasted.length, otpDigits.length - 1);
        otpDigits[nextIndex].focus();
    });
});

const otpTimerEl = document.getElementById("otp-timer");
const resendBtn = document.getElementById("resend-otp-btn");
const backToRegisterBtn = document.getElementById("back-to-register-btn");

let otpTimerInterval = null;

function startOtpTimer() {
    clearInterval(otpTimerInterval);
    let timeLeft = 600;
    otpTimerEl.textContent = "10:00";

    otpTimerInterval = setInterval(() => {
        timeLeft = timeLeft - 1;

        const minutes = Math.floor(timeLeft / 60);
        const seconds = timeLeft % 60;
        const minText = String(minutes).padStart(2, "0");
        const secText = String(seconds).padStart(2, "0");
        otpTimerEl.textContent = `${minText}:${secText}`;

        if (timeLeft <= 0) {
            clearInterval(otpTimerInterval);
        }
    }, 1000);
}

resendBtn.addEventListener("click", async () => {
    resendBtn.disabled = true;
    otpError.hidden = true;

    try {
        const result = await apiPost({
            type: "send_otp",
            fullName: pendingRegistration.fullName,
            email: pendingRegistration.email,
            role: pendingRegistration.role,
            adminPin: pendingRegistration.adminPin
        });

        if (!result.ok) {
            otpError.textContent = result.error || "Failed to resend code.";
            otpError.hidden = false;
            return;
        }

        clearOtpInputs();
        startOtpTimer();
        otpDigits[0].focus();
    } catch (err) {
        otpError.textContent = "Connection error while resending code.";
        otpError.hidden = false;
    } finally {
        resendBtn.disabled = false;
    }
});

backToRegisterBtn.addEventListener("click", () => {
    clearInterval(otpTimerInterval);
    showSection("infosbox");
});

const otpForm = document.getElementById("otp-form");
const otpError = document.getElementById("otp-error");
const otpSubmitBtn = otpForm.querySelector('button[type="submit"]');

otpForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    let enteredCode = "";
    for (const input of otpDigits) {
        enteredCode += input.value;
    }

    if (enteredCode.length < 6) {
        otpError.textContent = "Please enter the full 6-digit code.";
        otpError.hidden = false;
        return;
    }

    otpError.hidden = true;
    otpSubmitBtn.disabled = true;
    otpSubmitBtn.textContent = "Verifying...";

    try {
        const result = await apiPost({
            type: "verify_otp",
            email: pendingRegistration.email,
            otp: enteredCode,
            action: currentAction
        });

        if (!result.ok) {
            otpError.textContent = result.error || "Invalid OTP. Please try again.";
            otpError.hidden = false;
            return;
        }

        clearInterval(otpTimerInterval);
        if (result.userId) {
            localStorage.setItem("user_id", result.userId);
        }

        handleScanResponse(result);
    } catch (err) {
        otpError.textContent = "Connection error. Please try again.";
        otpError.hidden = false;
    } finally {
        otpSubmitBtn.disabled = false;
        otpSubmitBtn.innerHTML = `Verify &amp; <span id="otp-action-word">${getActionWord(currentAction, "Continue")}</span>`;
    }
});

/* ==================== 4. Confirmation Result ==================== */
const CHECK_ICON = `<polyline points="20 6 9 17 4 12" />`;
const WARNING_ICON = `
    <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
    <path d="M12 9v4" />
    <path d="M12 17h.01" />
`;

const resultActionBtn = document.getElementById("result-action-btn");
const viewStatusBtn = document.getElementById("view-status-btn");
let resultNextAction = "out";
let checkoutWatchInterval = null;
let watchedUserId = null;
let isCheckingCheckoutStatus = false;

function stopCheckoutWatcher() {
    if (checkoutWatchInterval) {
        clearInterval(checkoutWatchInterval);
        checkoutWatchInterval = null;
    }
    watchedUserId = null;
}

async function checkIfCheckedOut() {
    if (!watchedUserId || isCheckingCheckoutStatus) return;

    const resultSection = document.getElementById("result-section");
    if (resultSection.hidden) {
        stopCheckoutWatcher();
        return;
    }

    isCheckingCheckoutStatus = true;
    try {
        const res = await apiGet("my_status", { userId: watchedUserId });
        if (res.ok && !res.isInside && watchedUserId) {
            stopCheckoutWatcher();
            showResult({
                ok: true,
                action: "out",
                checkedOutByLeader: true,
                user: res.user,
                timestamp: res.lastTime || "",
                responsibleNow: res.lastResponsible || "None (Room Closed)"
            });
        }
    } catch {
    } finally {
        isCheckingCheckoutStatus = false;
    }
}

function startCheckoutWatcher(userId) {
    stopCheckoutWatcher();
    watchedUserId = userId;
    checkoutWatchInterval = setInterval(checkIfCheckedOut, 5000);
}

document.addEventListener("visibilitychange", () => {
    if (!document.hidden && watchedUserId) {
        checkIfCheckedOut();
    }
});

function showResult(data) {
    const statusCircle = document.getElementById("result-status-circle");
    const statusIcon = document.getElementById("result-status-icon");
    const resultTitle = document.getElementById("result-title");
    const resultMessage = document.getElementById("result-message");
    const resultUser = document.getElementById("result-user");
    const resultRole = document.getElementById("result-role");
    const resultTime = document.getElementById("result-time");
    const responsibleInfo = document.getElementById("responsible-info");

    statusCircle.classList.remove("is-warning");
    statusIcon.innerHTML = CHECK_ICON;

    const word = data.action === "out" ? "Check-Out" : "Check-In";
    resultTitle.innerHTML = `<span id="result-action-word">${word}</span> Confirmed`;

    if (data.roomClosed && data.totalClosedCount > 1) {
        resultMessage.textContent = `Club room closed and all ${data.totalClosedCount} people checked out`;
    } else if (data.roomClosed) {
        resultMessage.textContent = "You were the last to leave — club room is now closed";
    } else if (data.checkedOutByLeader) {
        resultMessage.textContent = "You were checked out when the responsible person closed the room";
    } else {
        resultMessage.textContent = data.action === "out"
            ? "Your exit time has been recorded"
            : "Your entry time has been recorded";
    }

    resultUser.textContent = data.user.fullName;
    resultRole.textContent = data.user.role;
    resultTime.textContent = data.timestamp;
    responsibleInfo.textContent = data.responsibleNow;

    const detailsCard = document.querySelector(".details-card");
    detailsCard.hidden = false;

    if (data.action === "in") {
        resultNextAction = "out";
        resultActionBtn.textContent = "Check Out";
        resultActionBtn.hidden = false;
    } else {
        resultActionBtn.hidden = true;
    }

    const isLeaderRole = data.user.role === "Leader" || data.user.role === "Co-Leader";
    viewStatusBtn.hidden = !isLeaderRole;

    showSection("result-section");
    replayAnimation(statusIcon);
    replayAnimation(detailsCard);

    if (data.action === "in") {
        startCheckoutWatcher(data.user.userId);
    } else {
        stopCheckoutWatcher();
    }
}

function showResultError(message, isWarning = false, titleText = "Notice") {
    stopCheckoutWatcher();
    const statusCircle = document.getElementById("result-status-circle");
    const statusIcon = document.getElementById("result-status-icon");

    if (isWarning) {
        statusCircle.classList.add("is-warning");
        statusIcon.innerHTML = WARNING_ICON;
    } else {
        statusCircle.classList.remove("is-warning");
        statusIcon.innerHTML = CHECK_ICON;
    }

    document.getElementById("result-title").textContent = titleText;
    document.getElementById("result-message").textContent = message;
    document.querySelector(".details-card").hidden = true;
    resultActionBtn.hidden = true;
    viewStatusBtn.hidden = true;
    showSection("result-section");
    replayAnimation(statusIcon);
}

resultActionBtn.addEventListener("click", async () => {
    resultActionBtn.disabled = true;
    await runScan(resultNextAction);
    resultActionBtn.disabled = false;
});

viewStatusBtn.addEventListener("click", () => {
    loadRoomStatus();
});

/* ==================== 5. Close Room Confirmation ==================== */
function formatNamesList(names) {
    if (!names || names.length === 0) return "None";
    if (names.length === 1) return names[0];
    const last = names[names.length - 1];
    const rest = names.slice(0, -1).join(", ");
    return `${rest} & ${last}`;
}

function showCloseRoom(data) {
    document.getElementById("close-role").textContent = data.user.role;
    document.getElementById("remaining-count").textContent =
        `${data.remainingCount} ${data.remainingCount === 1 ? "person" : "people"}`;
    document.getElementById("remaining-names").textContent = formatNamesList(data.remainingPeople);
    document.getElementById("confirm-close-count").textContent = data.remainingCount + 1;

    showSection("close-room-section");
}

const confirmCloseBtn = document.getElementById("confirm-close-btn");
const cancelCloseBtn = document.getElementById("cancel-close-btn");

confirmCloseBtn.addEventListener("click", async () => {
    const savedUserId = localStorage.getItem("user_id");
    confirmCloseBtn.disabled = true;
    const originalHTML = confirmCloseBtn.innerHTML;
    confirmCloseBtn.textContent = "Closing Room...";

    try {
        const result = await apiPost({
            type: "scan",
            userId: savedUserId,
            action: "out",
            forceClose: true
        });
        handleScanResponse(result);
    } catch (err) {
        showResultError("Connection error while closing room.");
    } finally {
        confirmCloseBtn.disabled = false;
        confirmCloseBtn.innerHTML = originalHTML;
    }
});

cancelCloseBtn.addEventListener("click", () => {
    loadRoomStatus();
});

/* ==================== 6. Live Club Room Status ==================== */
function getActivityDotClass(role) {
    if (role === "Leader") return "dot-pink";
    if (role === "Co-Leader") return "dot-plum";
    return "dot-muted";
}

function renderActivityList(activity) {
    const listEl = document.getElementById("activity-list");
    listEl.innerHTML = "";

    if (!activity || activity.length === 0) {
        const emptyItem = document.createElement("li");
        emptyItem.className = "activity-item";

        const dot = document.createElement("span");
        dot.className = "activity-dot dot-muted";

        const text = document.createElement("span");
        text.textContent = "No activity recorded today yet.";

        emptyItem.appendChild(dot);
        emptyItem.appendChild(text);
        listEl.appendChild(emptyItem);
        return;
    }

    for (const entry of activity) {
        const item = document.createElement("li");
        item.className = "activity-item";

        const dot = document.createElement("span");
        dot.className = `activity-dot ${getActivityDotClass(entry.role)}`;

        const text = document.createElement("span");
        const timeStrong = document.createElement("strong");
        timeStrong.textContent = entry.time;

        const actionLabel = entry.action === "OUT" ? "checked out" : "checked in";
        text.appendChild(timeStrong);
        text.appendChild(document.createTextNode(` \u2014 ${entry.fullName} (${entry.role}) ${actionLabel}`));

        item.appendChild(dot);
        item.appendChild(text);
        listEl.appendChild(item);
    }
}

const statusScanBtn = document.getElementById("status-scan-btn");
let statusNextAction = "in";

async function loadRoomStatus() {
    showSection("loading-section");
    const savedUserId = localStorage.getItem("user_id") || "";

    try {
        const data = await apiGet("status", savedUserId ? { userId: savedUserId } : {});
        if (!data.ok) {
            const title = data.accessDenied ? "Access Restricted" : "Notice";
            showResultError(
                data.error || "Could not load room status.",
                Boolean(data.accessDenied),
                title
            );
            return;
        }

        const isLeaderRole = data.currentUserRole === "Leader" || data.currentUserRole === "Co-Leader";
        if (!savedUserId || !isLeaderRole) {
            showResultError(
                "Access restricted. Live Room Status is only available for the Leader and Co-Leader.",
                true,
                "Access Restricted"
            );
            return;
        }

        const badge = document.getElementById("room-badge");
        const badgeText = document.getElementById("room-badge-text");
        const heading = document.getElementById("room-status-heading");

        if (data.isOpen) {
            badge.className = "status-badge is-open";
            badgeText.textContent = "OPEN";
            heading.textContent = "Club Room is Open";
        } else {
            badge.className = "status-badge is-closed";
            badgeText.textContent = "CLOSED";
            heading.textContent = "Club Room is Closed";
        }

        document.getElementById("occupancy-count").textContent =
            `${data.occupancy} ${data.occupancy === 1 ? "Person" : "People"} Inside`;

        const respNameEl = document.getElementById("live-responsible-name");
        const respRoleEl = document.getElementById("live-responsible-role");

        if (data.responsible) {
            respNameEl.textContent = data.responsible.fullName;
            respRoleEl.textContent = data.responsible.role;
            respRoleEl.hidden = false;
        } else {
            respNameEl.textContent = "None";
            respRoleEl.hidden = true;
        }

        if (savedUserId && data.currentUserRole) {
            if (data.isCurrentUserInside) {
                statusNextAction = "out";
                statusScanBtn.textContent =
                    data.isCurrentUserResponsible && data.occupancy > 1
                        ? `Close Room & Check Out All (${data.occupancy})`
                        : "Check Out";
                statusScanBtn.hidden = false;
            } else if (data.isOpen || isLeaderRole) {
                statusNextAction = "in";
                statusScanBtn.textContent = data.isOpen ? "Check In" : "Open Room & Check In";
                statusScanBtn.hidden = false;
            } else {
                statusScanBtn.hidden = true;
            }
        } else {
            statusScanBtn.hidden = true;
        }

        renderActivityList(data.activity);
        document.getElementById("last-updated").textContent = `Updated: ${data.updatedAt}`;
        showSection("room-status-section");
    } catch (err) {
        showResultError("Connection error while loading room status.");
    }
}

statusScanBtn.addEventListener("click", async () => {
    statusScanBtn.disabled = true;
    await runScan(statusNextAction);
    statusScanBtn.disabled = false;
});

const refreshStatusBtn = document.getElementById("refresh-status-btn");
refreshStatusBtn.addEventListener("click", () => {
    loadRoomStatus();
});

/* ==================== Start App ==================== */
startApp();
