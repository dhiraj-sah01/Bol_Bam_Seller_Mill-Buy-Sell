# Bol Bam Mill — Buy & Sell Website

A responsive, browser-based mill desk for managing separate buying and selling product lists, live weight calculations, worker charges, daily totals, and compact two-copy A4 bills.

## Project structure

```text
bol-bam-mill/
├── index.html                 # Page structure
├── css/
│   └── styles.css             # All page styling and print layout
├── js/
│   ├── firebase-config.js     # Your Firebase Web App configuration
│   └── app.js                 # UI, calculations, printing and data logic
└── README.md                  # Setup instructions
```

## 1. Add your Firebase Web App settings

The Realtime Database shown in your screenshot is already reflected in `js/firebase-config.js`:

```text
https://bol-bam-mill-default-rtdb.asia-southeast1.firebasedatabase.app
```

You must still copy the remaining settings from your Firebase Web App:

1. Open Firebase Console → click the gear beside Project Overview → **Project settings**.
2. Under **General → Your apps**, select your Web App. If there is no Web App, click `</>` to register one.
3. Find **SDK setup and configuration** and select the config snippet.
4. Copy these values into `js/firebase-config.js`: `apiKey`, `authDomain`, `projectId`, and `appId`. Keep the `databaseURL` already in that file.

Do not put a Firebase service-account JSON or private server key in this website. The Web App config is intended for client-side use; database access must be controlled by Authentication and Rules.

## 2. Enable Anonymous Authentication for this starter build

The current app signs into Firebase anonymously before reading or writing the database:

1. Firebase Console → **Build → Authentication**.
2. Click **Get started** if prompted.
3. Open **Sign-in method** (or **Sign-in providers**).
4. Enable **Anonymous** and save.

If you prefer staff logins instead of anonymous access, the app will need an email/password login screen and UID-based rules before it is shared with staff.

## 3. Set Realtime Database rules for initial testing

Open **Build → Realtime Database → Rules**. For a private local test only, these rules allow signed-in Firebase users to use this app's data path:

```json
{
  "rules": {
    "bolBamMill": {
      ".read": "auth != null",
      ".write": "auth != null"
    }
  }
}
```

Click **Publish**. Important: because this starter version uses anonymous sign-in, a person who can load the website can obtain an anonymous session. These rules are suitable only for testing, not for protecting business records on a publicly accessible website. Before publishing or sharing the website, use named staff accounts and restrict access to the approved Firebase UIDs.

## 4. Run the website

Keep the folder structure intact. Do not move `app.js` or `firebase-config.js` out of the `js` folder.

Recommended: open the folder in VS Code and use the Live Server extension, then visit the local URL it opens. You can also run a local server from this folder:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000` in your browser.

The status chip in the top bar indicates whether Firebase is configured, connecting, or synced. If it says **Firebase config incomplete**, check the four Web App settings in `js/firebase-config.js`. If it says sign-in failed, make sure Anonymous Authentication is enabled. If saving is blocked, check the Realtime Database Rules.

## 5. Confirm that data is saved

1. Open the website and wait for the top-bar status to show **Firebase synced**.
2. Add a test product under Buy or Sell.
3. Open Firebase Console → **Realtime Database → Data**.
4. Expand `bolBamMill` → `data`.

The app stores products and transactions under `/bolBamMill/data`. Expected children include `buy`, `sell`, `transactions`, and `updatedAt`. The database can show `null` until the first successful save.

## Features

- Separate Buy and Sell product lists and rates.
- Product icons, search, add, edit and delete.
- Live calculations with quick step buttons and weight shortcuts.
- Buy bag notation: `14.6` means 14 full bags plus 6 loose kg.
- Worker charge per full bag.
- Daily buying spend (red) and selling earnings (green), hidden by default behind the eye control.
- Two compact bill copies on one A4 sheet, separated by a tear/cut line.
- Local browser backup plus Firebase Realtime Database sync.

## Printing

Use **Save & print bill** in the calculator. In the printer dialog, select A4 paper, portrait orientation, 100% scale, and turn off browser headers/footers. The page is divided into two copies: customer and mill.

## Notes

- Firebase sync needs an internet connection.
- The app also keeps a local browser backup for continuity.
- The initial sync currently writes the app's combined data object to `/bolBamMill/data`. For a single shop using a trusted set of staff devices this is convenient, but a multi-user production system should use authenticated staff accounts and stronger role-based access rules.


## Bill actions and printing

- **Save bill** records the current calculation in the local transaction history and syncs it to Realtime Database when Firebase is connected.
- **Print bill** prints the current calculation only; it does not create a transaction. Save first when you want the amount included in daily totals.
- The print layout uses **A4 landscape**. It places two upright copies one above the other in the left/front half of the sheet, leaving the other half blank, with a dashed tear/cut guide between copies.
- In the printer dialog, keep paper size set to A4 and orientation set to Landscape (the page stylesheet also requests this).
