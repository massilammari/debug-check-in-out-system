# Debug Check-In / Check-Out System

A smart, mobile-first QR check-in and check-out web application designed for managing club room access, live occupancy, and attendance logging using a static frontend paired with Google Apps Script and Google Sheets.

## Features

- **Single QR Code Workflow**: Automatically detects whether a registered user is checking in or checking out based on live room state.
- **One-Time Device Registration & Email OTP**:
  - Verifies identity using a 6-digit OTP sent via email (`10-minute` expiry, resend cooldown, and attempt limiting).
  - Restores existing accounts automatically if a user switches devices or clears browser storage.
- **Role-Based Room Access Control**:
  - Supports **Leader**, **Co-Leader**, **Member**, and **Other** roles.
  - Leadership roles (`Leader` and `Co-Leader`) are protected by an Admin PIN and limited to one user each.
  - Only a **Leader** or **Co-Leader** can open a closed club room.
- **Safe Room Closing & Auto-Sync**:
  - The active responsible person (`Leader`, or `Co-Leader` when the `Leader` is absent) cannot leave without either waiting for members to check out or using **Close Room & Check Out Everyone**.
  - Checked-in members' open pages automatically detect when the responsible person closes the room and update to **Check-Out Confirmed**.
- **Live Room Status Dashboard**:
  - Restricted to `Leader` and `Co-Leader` accounts.
  - Displays room status (`OPEN` / `CLOSED`), current occupancy, active responsible person, and today's activity feed.
- **Mobile & Desktop Friendly**:
  - Responsive layout tailored for smartphones, with dark mode by default and a persistent light/dark theme toggle.

## Project Structure

```text
├── index.html   # Main application UI (6-step state-driven views)
├── style.css    # Responsive dark/light theme styles & animations
├── app.js       # Frontend logic, localStorage device memory, and API calls
└── README.md    # Project documentation
```

> **Note:** The Google Apps Script backend (`Code.gs`) is deployed separately inside Google Apps Script and should **not** be committed to a public repository, as it contains private configuration such as the Admin PIN.

## Google Sheets Setup

Create a Google Sheet with two tabs and the following headers in row 1:

1. **`Users`**
   `Signed_At` | `User_ID` | `Full_Name` | `Email` | `Role` | `Verified`
2. **`Logs`**
   `Timestamp` | `User_ID` | `Full_Name` | `Role` | `Action` | `Responsible_Now`

## Deployment

1. **Backend (Google Apps Script)**:
   - Open **Extensions → Apps Script** from your Google Sheet.
   - Paste your backend script, set your `ADMIN_PIN`, and deploy as a **Web app** (`Execute as: Me`, `Who has access: Anyone`).
   - Copy the generated Web App `/exec` URL into `API_URL` at the top of `app.js`.
2. **Frontend (GitHub Pages)**:
   - Push `index.html`, `style.css`, `app.js`, and `README.md` to this repository.
   - Go to **Settings → Pages**, select the `main` branch and `/ (root)` folder, and save.
   - Generate a QR code pointing to your live GitHub Pages URL and place it at the club room entrance.
