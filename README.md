# TalkRoll

A voice-first attendance and marks register for Indian teachers and lecturers. A single Node 20 service runs Express, serves plain HTML/CSS/JavaScript and stores records in SQLite. No bundler, external fonts, CDN, AI key or frontend build is required.

## Start

Install Docker with Compose v2. From the directory containing docker-compose.yml, run:

```sh
docker compose up
```

Open http://localhost:3000. The first image build downloads dependencies. The one-second splash leads to login. Changes persist in ./data on the host. Stop with Ctrl+C and use the same command to restart. After changing application code, run docker compose up --build.

Choose **Try demo teacher**. Each demo login creates a private sample workspace for Meera with 90 CSE-A, 60 CSE-B and 60 ECE-A students, three earlier attendance dates and two quizzes per class. No demo password is required. Refreshing retains the session. For a permanent login, choose **Sign up** with a name, email or Indian mobile number, and a password of at least eight characters.

## Take a register

1. From Home choose CSE-A or open Take. Select the date and Attendance or Marks. For marks, enter an exam name and maximum.
2. Choose English (India), Telugu or Hindi. In Chrome, tap **Start listening** and allow microphone access. Speak a short command, then pause. The transcript appears above the typed input. **Type instead → Apply** uses exactly the same parser.
3. Review the summary and table. Tap ambiguous names to choose a roll, fix amber suggestions, or add an unknown student to the draft. Red marks need correction. Tap a row’s status or mark to edit it. Read back repeats the spoken summary.
4. Tap **Confirm**, or tap the mic and say yes, haan or avunu. Newly added draft students and register entries are committed together. **Undo** is available for ten seconds after saving. Reopening an existing class/date/exam loads its current entries. Saving replaces that register.
5. Open **Reports**, select the date range, then **Export → Excel (.xlsx)**. The workbook has attendance totals, daily records and exam marks. CSV downloads the active attendance summary or filtered exam marks.

### Ten example commands

| Mode | Say or type |
| --- | --- |
| Attendance | Sita absent, roll 14 late, Rahul absent |
| Attendance | change Rahul to present |
| Attendance | roll teen नहीं आया, roll నాలుగు late |
| Attendance | సీత లేదు, रोल सात देर से |
| Attendance | Ravi absent |
| Attendance | everyone else present |
| Marks | Anil 18, Sita 15, Ravi 20 out of 20 |
| Marks | roll 7 got 12 |
| Marks | roll rendu got aath |
| Confirm a reviewed draft | avunu |

Ravi opens a choice between Ravi Kumar (roll 12) and Ravi Teja (roll 45) in the demo class. Try “Pranav absent” for an unknown name and “Anil 180” in a 20-mark exam to see a correction. Open Profile to change the voice language, speed or default for unmentioned students. Switching the default off leaves those students unmarked. Report percentages count late as attended and exclude unmarked entries. A student with no recorded dates displays a dash.

## Import a roster

In Students, choose a class and click Import. Select a CSV or the first worksheet of an XLSX workbook, with headings in the first row. For example:

```csv
Roll No,Student Name,Section
1,Sita Reddy,A
2,Rahul Nair,A
```

Review blank rows, missing names, roll conflicts, other sections and similar spellings. Edit values, accept the suggested spelling, keep distinct students or skip a row. Click Confirm import to save the selected rows together. Existing rolls are never silently overwritten. Manual student deletion asks for confirmation and removes that student's records.

## Configuration and tests

The app starts without .env. Optionally copy .env.example to .env and set a private SESSION_SECRET. The built-in default is for local development. The container listens on 3000. PORT also controls a direct Node launch. GEMINI_API_KEY is optional and unused by the parser. No recordings are stored by TalkRoll.

Run the tests in the running container:

```sh
docker compose exec talkroll node --test
```

For direct local development with Node 20, run npm ci, npm test and npm start. Passwords use salted scrypt. Sessions use signed HTTP-only, SameSite cookies with opaque server-side tokens. Database operations are scoped to the signed-in teacher.

## Known limits

- Use desktop Chrome for the most predictable voice support. Recognition typically requires internet access and may send audio to the browser provider. Allow the microphone on localhost or HTTPS. Device, browser and language support vary. Typing works without speech services.
- Read-back uses the browser's installed voices. Language selection controls recognition. The summary is in English. Real classroom noise and mixed-language transcription accuracy depend on the device.
- Names can be stored in any of the three scripts. Cross-script matching uses explicit aliases in public/keywords.js. A roll number works independently of spelling. The same file contains the extensible vocabulary. Say one status or score per student.
- A draft belongs to the currently open class, date and exam. Confirm before leaving or switching registers. Undo is session-time limited and becomes unavailable after a server restart or a conflicting save.
- This is a local classroom app. Keep the data directory private and back it up with the service stopped.

## Browser smoke check

Start the app on localhost:3000, then run the following command on a machine with Playwright and Chromium available. Playwright is used only by the smoke script. The app's package manifest, lockfile and Docker image require no additional dependencies.

~~~sh
node smoke.cjs
~~~

Set NODE_PATH if Playwright is installed in a separate test-tools directory, CHROMIUM_PATH to use a system Chromium executable, or TALKROLL_URL to target a different local port. Use a disposable database for this check. Each run creates demo workspaces and test signups.

The script runs at 390 and 1440 pixels, opens every demo class, exercises roster and register row actions, changes and checks preferences, imports rosters, saves and undoes a register, and reads the actual Excel and CSV downloads. It checks visible button labels, icons and height, tracks exercised action types, checks horizontal overflow and verifies that the final table row scrolls above the navigation. Browser errors and unexpected failed responses fail the run. A separate recovery scenario deliberately fails requests and expires the session. Speech recognition events are simulated so no microphone is required.

## Interface and recovery

| Screen | Behavior |
| --- | --- |
| Splash and sign-in | The splash dismisses while the session check runs. Login, sign-up and demo entry show request progress. |
| Home and navigation | Each class card opens that register. Empty workspaces offer Add class. Fast tab changes keep the latest selection. Failed navigation offers Retry. |
| Take | Empty classes link to Students. The review explains what enables Confirm. Unrecognized input shows three examples. The typed command works with microphone permission denied or recognition unavailable. Undo appears beside the review and stays accessible after navigating. |
| Students and import preview | Empty rosters explain how to add students. Preview shows why an import is blocked. The same file can be selected again after cancellation or correction. |
| Reports and export | Empty reports link to the corresponding register. Failed report loads offer Retry. Download errors appear in the export dialog. |
| Profile | Logout and session expiry clear the open workspace, dismiss dialogs and stop the recorder. |
| Long lists | Content reserves space for the measured tab bar and device safe area. Narrow tables wrap within the viewport. |
